import { StationRecoveryAlerts } from "./StationRecoveryAlerts";
import { StationPairing, type StationDeviceStatus } from "./StationPairing";
import { effectiveStationType, stationModeFor } from "./stationTickets";
import {
  getApprovalHistory,
  resolveMenuItemForBranch,
  resolveMenuStock,
  subscribeBranchResources,
  subscribeRestaurantProfile,
  subscribeMenuData,
  subscribeMenuStock,
  setMenuItemBranchStock,
  updateBranchOperations,
  type ApprovalHistoryEntry,
  type BranchProfile,
  type Menu,
  type MenuCategory,
  type MenuItem,
  type MenuItemBranchSetting,
  type MenuStockMaps,
  type MenuStockStatus,
  type RestaurantProfile,
  type TableProfile,
  type UserProfile,
} from "@voice-iot-waiter/firebase-data";
import { useI18n } from "@voice-iot-waiter/i18n";
import { httpsCallable } from "firebase/functions";
import { useCallback, useEffect, useState } from "react";
import { getDb, getFirebaseFunctions } from "./firebase";
import { useRequestNavigation } from "./navigationGuard";
import { platformLabels } from "./platformLabels";
import { ConversationsPanel } from "./ConversationsPanel";
import { FloorPanel } from "./FloorPanel";
import { EndOfDayReport } from "./EndOfDayReport";
import { KitchenBoard } from "./KitchenBoard";
import { ApprovalsBoard } from "./ApprovalsBoard";
import { RunnersBoard } from "./RunnersBoard";
import { SeatingBoard } from "./SeatingBoard";
import { useRestaurantThemeId } from "./useRestaurantTheme";
import { AuditHistory } from "./AuditHistory";

type Tab = "floor" | "approvals" | "kitchen" | "bar" | "runners" | "conversations" | "operations" | "entry" | "report" | "stations";
type Conn = "connected" | "reconnecting" | "disconnected";
import type { ComplaintIssue } from "./approvalQueue";

interface BranchIncident {
  closedComplaint?: ComplaintIssue;
  id: string;
  tableId: string;
  tableLabel: string;
  sessionId: string;
  kinds: string[];
  destination: "approvals" | "runners" | "floor";
  approval: boolean;
  reminderDue: boolean;
  reminderOrdinal?: number;
  startedAtMs: number;
  ageMs: number;
  payment?: { guestName: string; amountMinor: number; pendingVerification: boolean };
}

interface Props {
  profile: UserProfile;
  restaurantId: string;
  branchId: string;
  initialTab?: Tab;
  initialSessionId?: string;
  onBack?: () => void;
}

export function ManagerQueue(props: Props) {
  const { profile, restaurantId, branchId } = props;
  const allowed = profile.active && (profile.role === "PLATFORM_ADMIN"
    || (profile.role === "RESTAURANT_OWNER" && profile.restaurantIds.includes(restaurantId))
    || (profile.role === "SHIFT_MANAGER" && profile.restaurantId === restaurantId && profile.branchId === branchId));
  return allowed ? <BranchQueue key={`${restaurantId}/${branchId}`} {...props} /> : null;
}

function BranchQueue({ profile, restaurantId, branchId, initialTab, initialSessionId, onBack }: Props) {
  const { t, locale, dir } = useI18n();
  const [restaurant, setRestaurant] = useState<RestaurantProfile | null>(null);
  useRestaurantThemeId(restaurant?.themeId);
  const he = locale === "he";
  const mq = (hebrew: string, english: string, russian: string, arabic: string) => (
    locale === "he" ? hebrew : locale === "ru" ? russian : locale === "ar" ? arabic : english
  );
  const labels = platformLabels(locale);
  const requestNavigation = useRequestNavigation();
  const [flash, setFlash] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab ?? "floor");
  const [stationDevices, setStationDevices] = useState<StationDeviceStatus[] | null>(null);
  const [station, setStation] = useState<{ id: string; name: string }>();
  const [hostess, setHostess] = useState(false);
  const [focusedSession, setFocusedSession] = useState(initialSessionId);
  const [connection, setConnection] = useState<Conn>("reconnecting");
  const [tables, setTables] = useState<TableProfile[]>([]);
  const [branch, setBranch] = useState<BranchProfile | null>(null);
  const [menus, setMenus] = useState<Menu[]>([]);
  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [branchSettings, setBranchSettings] = useState<MenuItemBranchSetting[]>([]);
  const [menuStock, setMenuStock] = useState<MenuStockMaps>({ items: {}, branchSettings: {} });
  const [limitedCounts, setLimitedCounts] = useState<Record<string, string>>({});
  const [approvalCount, setApprovalCount] = useState(0);
  const [incidents, setIncidents] = useState<BranchIncident[]>([]);
  const [incidentStale, setIncidentStale] = useState(true);
  const shiftConsole = profile.role === "SHIFT_MANAGER" || profile.role === "RESTAURANT_OWNER";
  const copy = shiftCopy(locale);
  const floorAlerts = [...new Set(incidents.flatMap((incident) => incident.kinds))];
  const reminders = incidents.filter((incident) => incident.reminderDue);
  const reminderKey = reminders.map(incident => incident.id + ":" + incident.reminderOrdinal).sort().join("|");
  const tableAlerts: Record<string, string[]> = {};
  const incidentCounts: Record<string, number> = {};
  for (const incident of incidents) {
    incidentCounts[incident.tableId] = (incidentCounts[incident.tableId] ?? 0) + 1;
    const kinds = tableAlerts[incident.tableId] ?? [];
    tableAlerts[incident.tableId] = [...new Set([...kinds, ...incident.kinds])];
  }

  useEffect(() => subscribeRestaurantProfile(getDb(), restaurantId, setRestaurant, (error) => {
    setRestaurant(null);
    setFlash(error.message);
  }), [restaurantId]);

  useEffect(() => {
    let active = true;
    let loading = false;
    const load = () => {
      if (!active || loading) return;
      loading = true;
      void httpsCallable<{ restaurantId: string; branchId: string }, { incidents: BranchIncident[]; approvalCount: number }>(
        getFirebaseFunctions(), "getBranchIncidents",
      )({ restaurantId, branchId }).then(({ data }) => {
        if (!active) return;
        setIncidents(data.incidents ?? []);
        setApprovalCount(data.approvalCount ?? 0);
        setIncidentStale(false);
      }).catch(() => { if (active) setIncidentStale(true); })
        .finally(() => { loading = false; });
    };
    const disconnect = () => setIncidentStale(true);
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", load);
    load();
    const timer = window.setInterval(load, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", load);
    };
  }, [restaurantId, branchId]);

  const [feedVersion, setFeedVersion] = useState(0);
  const [branchLive, setBranchLive] = useState(false);
  const [menuLive, setMenuLive] = useState(false);
  const [stockLive, setStockLive] = useState(false);
  const [feedFailed, setFeedFailed] = useState(false);
  const operationsLocked = feedFailed || !branchLive || !menuLive || !stockLive;
  useEffect(() => {
    let active = true;
    const block = () => {
      setBranchLive(false);
      setMenuLive(false);
      setStockLive(false);
      setConnection("reconnecting");
    };
    const reconnect = () => { block(); setFeedVersion(n => n + 1); };
    const lost = () => { active = false; block(); };
    const fail = (error: Error) => {
      if (!active) return;
      block();
      setFeedFailed(true);
      setFlash(error.message);
    };
    block();
    setFeedFailed(false);
    window.addEventListener("offline", lost);
    window.addEventListener("online", reconnect);
    const branchFeed = subscribeBranchResources(getDb(), restaurantId, branchId, data => {
      if (!active) return;
      setBranch(data.branch);
      setTables(data.tables);
    }, fail, live => {
      if (!active) return;
      setBranchLive(live);
      setConnection(live ? "connected" : "reconnecting");
    });
    const menuFeed = subscribeMenuData(getDb(), restaurantId, data => {
      if (!active) return;
      setMenus(data.menus);
      setMenuCategories(data.categories);
      setMenuItems(data.items);
      setBranchSettings(data.branchSettings);
    }, fail, branchId, live => { if (active) setMenuLive(live); });
    const stockFeed = subscribeMenuStock(getDb(), restaurantId, data => {
      if (active) setMenuStock(data);
    }, fail, branchId, live => { if (active) setStockLive(live); });
    return () => {
      active = false;
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", reconnect);
      branchFeed(); menuFeed(); stockFeed();
    };
  }, [restaurantId, branchId, feedVersion]);

  function openTab(next: Tab, selectedStation?: { id: string; name: string }) {
    if (next === tab) return;
    requestNavigation(() => {
      setFocusedSession(undefined);
      setStation(selectedStation);
      setHostess(tab === "stations" && next === "entry");
      setTab(next);
    });
  }

  function goBack() {
    if (!onBack) return;
    requestNavigation(onBack);
  }

  const connectionText =
    connection === "connected"
      ? t.manager.live
      : connection === "reconnecting"
        ? t.manager.reconnecting
        : t.manager.offline;

  // An owner is scoped to a restaurant, so wait for the branch feed to
  // confirm that the requested branch belongs to that restaurant.
  if (profile.role === "RESTAURANT_OWNER" && !branch) {
    return (
      <div className="queue-toolbar">
        {onBack && <button type="button" onClick={goBack}>← {labels.back}</button>}
        {feedFailed || branchLive
          ? <span role="alert">{t.manager.actionFailed}</span>
          : <span role="status">{connectionText}</span>}
      </div>
    );
  }

  return (
    <div className={shiftConsole ? "queue-view shift-console" : "queue-view"}>
      <div className="queue-toolbar">
        {onBack && (
          <button type="button" onClick={goBack}>
            ← {labels.back}
          </button>
        )}
        <div className={`conn ${connection}`}>
          <span className="conn-dot" />
          {connectionText}
        </div>
      </div>
      {flash && (
        <div className="flash" role="status">
          {flash}
        </div>
      )}
      {floorAlerts.length > 0 ? (
        <p className="floor-alerts" aria-label={he ? "התראות משמרת" : locale === "ru" ? "Оповещения смены" : locale === "ar" ? "تنبيهات الوردية" : "Shift alerts"}>
          {floorAlerts.map((kind) => <span key={kind} className="floor-alert" data-alert={kind}>{queueAlertLabel(kind, locale)}</span>)}
        </p>
      ) : null}
      {reminders.length > 0 ? (
        <p key={reminderKey} className="flash" role="status">
          {mq("עדיין ממתינים אישורים. בדקו את תור האישורים.", "Approvals are still waiting. Check the approval queue.", "Подтверждения всё ещё ждут. Откройте очередь.", "لا تزال الموافقات بانتظاركم. راجعوا قائمة الموافقات.")}
        </p>
      ) : null}
      {incidentStale ? <p className="flash" role="status">{mq("לא ניתן לרענן את ההתראות. מוצגים הנתונים האחרונים.", "Alerts could not refresh. Showing last available data.", "Не удалось обновить оповещения. Показаны последние данные.", "تعذر تحديث التنبيهات. تُعرض آخر بيانات متاحة.")}</p> : null}
      {incidents.length > 0 ? (
        <details className="floor-alerts-detail">
          <summary>{mq("התראות לפי שולחן", "Alerts by table", "Оповещения по столам", "تنبيهات حسب الطاولة")} ({incidents.length})</summary>
          <ul className="incident-list">
            {incidents.map((incident) => (
              <li key={incident.id}>
                <button type="button" className="secondary-action" onClick={() => requestNavigation(() => { setFocusedSession(incident.sessionId); setStation(undefined); setHostess(false); setTab(incident.destination); })}>
                  <strong>{labels.table} {incident.tableLabel}</strong>{" "}
                  {incident.kinds.map((kind) => <span className="floor-alert" key={kind} data-alert={kind}>
                    {kind === "payment" && incident.payment
                      ? queueAlertLabel(incident.payment.pendingVerification ? "paymentReview" : "failedPayment", locale)
                      : queueAlertLabel(kind, locale)}
                  </span>)}
                  {incident.payment?.guestName && <> · <bdi>{incident.payment.guestName}</bdi></>}
                  {incident.payment && incident.payment.amountMinor > 0 && <> · <bdi>
                    {new Intl.NumberFormat(locale, { style: "currency", currency: "ILS" }).format(incident.payment.amountMinor / 100)}
                  </bdi></>}
                  {incident.startedAtMs > 0 ? <small> {Math.floor(incident.ageMs / 60000)}{mq(" דק׳", " min", " мин", " د")}</small> : null}
                  {incident.reminderDue ? <small className="incident-reminder"> {mq("ממתין", "Still waiting", "Ожидает", "ما زال بانتظار")}</small> : null}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <nav className={shiftConsole ? "tabs tabs-shift" : "tabs"} aria-label={t.manager.queueViewsAria}>
        {shiftConsole ? (
          <>
            <button type="button" className={tab === "floor" ? "tab is-active" : "tab"} onClick={() => openTab("floor")}>{copy.tables}{incidents.filter(i => i.destination === "floor").length ? ` (${incidents.filter(i => i.destination === "floor").length})` : ""}</button>
            <button type="button" className={tab === "operations" ? "tab is-active" : "tab"} onClick={() => openTab("operations")}>{copy.menu}</button>
            <button type="button" className={tab === "approvals" ? "tab is-active" : "tab"} onClick={() => openTab("approvals")}>
              {copy.approvals}{approvalCount > 0 ? ` (${approvalCount})` : ""}
            </button>
            <button type="button" className={tab === "stations" || tab === "kitchen" || tab === "bar" || tab === "runners" || hostess ? "tab is-active" : "tab"} onClick={() => openTab("stations")}>{copy.stations}{incidents.filter(i => i.destination === "runners").length ? ` (${incidents.filter(i => i.destination === "runners").length})` : ""}</button>
            <button type="button" className={tab === "report" ? "tab is-active" : "tab"} onClick={() => openTab("report")}>{copy.report}</button>
          </>
        ) : (
          <button type="button" className={tab === "floor" ? "tab is-active" : "tab"} onClick={() => openTab("floor")}>
            {mq("רצפה", "Floor", "Зал", "الصالة")}
          </button>
        )}
        {shiftConsole ? null : (
          <>
            <button type="button" className={tab === "approvals" ? "tab is-active" : "tab"} onClick={() => openTab("approvals")}>
              {mq("אישורים", "Approvals", "Подтверждения", "الموافقات")}{approvalCount > 0 ? ` (${approvalCount})` : ""}
            </button>
            <button type="button" className={tab === "kitchen" ? "tab is-active" : "tab"} onClick={() => openTab("kitchen")}>
              {mq("מטבח", "Kitchen", "Кухня", "المطبخ")}
            </button>
            <button type="button" className={tab === "bar" ? "tab is-active" : "tab"} onClick={() => openTab("bar")}>
              {mq("בר", "Bar", "Бар", "البار")}
            </button>
            <button type="button" className={tab === "runners" ? "tab is-active" : "tab"} onClick={() => openTab("runners")}>
              {mq("רצים", "Runners", "Раннеры", "طاقم الخدمة")}
            </button>
            <button type="button" className={tab === "conversations" ? "tab is-active" : "tab"} onClick={() => openTab("conversations")}>
              {mq("שיחות", "Conversations", "Разговоры", "المحادثات")}
            </button>
            <button type="button" className={tab === "operations" ? "tab is-active" : "tab"} onClick={() => openTab("operations")}>
              {mq("תפעול", "Operations", "Операции", "التشغيل")}
            </button>
            <button type="button" className={tab === "entry" ? "tab is-active" : "tab"} onClick={() => openTab("entry")}>
              {labels.tables}
            </button>
            <button type="button" className={tab === "report" ? "tab is-active" : "tab"} onClick={() => openTab("report")}>
              {mq("דוח", "Report", "Отчёт", "التقرير")}
            </button>
          </>
        )}
      </nav>
      {shiftConsole ? <StationRecoveryAlerts key={branchId} restaurantId={restaurantId} branchId={branchId} locale={locale} onDevices={setStationDevices} /> : null}
      {shiftConsole && (tab === "kitchen" || tab === "bar" || tab === "runners" || hostess) ? (
        <button type="button" className="text-button" onClick={() => openTab("stations")}>{copy.backStations}</button>
      ) : null}
      {shiftConsole && (tab === "conversations" || (tab === "entry" && !hostess)) ? (
        <button type="button" className="text-button" onClick={() => openTab("floor")}>{copy.backTables}</button>
      ) : null}
      {tab === "floor" ? (
        <>
          {shiftConsole ? (
            <div className="shift-links">
              <button type="button" onClick={() => openTab("entry")}>{copy.seating}</button>
              <button type="button" onClick={() => openTab("conversations")}>{copy.conversations}</button>
            </div>
          ) : null}
          {shiftConsole ? (
            <SeatingBoard
              restaurantId={restaurantId}
              branchId={branchId}
              profile={profile}
              locale={locale}
              dir={dir}
              labels={labels}
              tokenTables={tables}
              tableAlerts={tableAlerts}
              incidentCounts={incidentCounts}
              onOpenBill={sessionId => {
                setFocusedSession(undefined);
                window.setTimeout(() => setFocusedSession(sessionId), 0);
              }}
              alertLabel={(kind) => queueAlertLabel(kind, locale)}
            />
          ) : null}
          <FloorPanel restaurantId={restaurantId} branchId={branchId} role={profile.role} he={he} locale={locale} cashEnabled={restaurant?.cashPaymentsEnabled === true} initialSessionId={focusedSession} />
        </>
      ) : tab === "approvals" ? (
        <ApprovalsBoard closedComplaints={incidents.flatMap(row => row.closedComplaint ? [row.closedComplaint] : [])} reminderIds={reminders.map(incident => incident.id.replace(/^approval:/, ""))} restaurantId={restaurantId} branchId={branchId} he={he} locale={locale} role={profile.role} focusedSession={focusedSession} />
      ) : tab === "kitchen" ? (
        <KitchenBoard restaurantId={restaurantId} branchId={branchId} locale={locale} canCook mode="kitchen" stationId={station?.id} stationTitle={station?.name} />
      ) : tab === "bar" ? (
        <KitchenBoard restaurantId={restaurantId} branchId={branchId} locale={locale} canCook mode="bar" stationId={station?.id} stationTitle={station?.name} />
      ) : tab === "runners" ? (
        <RunnersBoard restaurantId={restaurantId} branchId={branchId} he={he} locale={locale} focusedSession={focusedSession} />
      ) : tab === "entry" ? (
        <SeatingBoard
          restaurantId={restaurantId}
          branchId={branchId}
          profile={profile}
          locale={locale}
          dir={dir}
          labels={labels}
          tokenTables={tables}
        />
      ) : tab === "conversations" ? (
        <ConversationsPanel
          restaurantId={restaurantId}
          branchId={branchId}
          tables={tables}
          locale={locale}
          profileUid={profile.uid}
        />
      ) : tab === "report" ? (
        <>
          <EndOfDayReport restaurantId={restaurantId} branchId={branchId} locale={locale} />
          <ApprovalHistory restaurantId={restaurantId} branchId={branchId} locale={locale} manager={profile.role === "SHIFT_MANAGER"} />
          {profile.role !== "SHIFT_MANAGER" && <AuditHistory restaurantId={restaurantId} branchId={branchId} locale={locale} />}
        </>
      ) : tab === "stations" && shiftConsole ? (
        <>
        <ShiftStations devices={stationDevices} restaurantId={restaurantId} branchId={branchId} locale={locale} copy={copy} onOpen={openTab} onError={(message) => setFlash(message)} />
          <StationPairing key={branchId} allowReplace={profile.role === "RESTAURANT_OWNER" && profile.restaurantIds.includes(restaurantId)} restaurantId={restaurantId} branchId={branchId} locale={locale} />
        </>
      ) : tab === "operations" ? (
        <div className="manager-operations">
          {operationsLocked && <div role="status">
            {mq("ממתינים לעדכון הסניף והמלאי. השמירה מושבתת.", "Waiting for current branch and stock data. Saving is disabled.", "Ожидание данных филиала и склада. Сохранение отключено.", "بانتظار بيانات الفرع والمخزون. الحفظ متوقف.")}
            <button type="button" onClick={() => setFeedVersion(n => n + 1)}>{mq("ניסיון חוזר", "Retry", "Повторить", "إعادة المحاولة")}</button>
          </div>}
          <fieldset style={{display: "contents"}} disabled={operationsLocked}>
          {!branch ? (
            <div className="empty"><strong>{mq("טוען סניף", "Loading branch", "Загрузка филиала", "جارٍ تحميل الفرع")}</strong></div>
          ) : (
            <>
              <form
                key={`${branch.id}-${branch.orderingEnabled}-${branch.kitchenStatus}-${branch.estimatedWaitMinutes}`}
                className="operations-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (operationsLocked || !navigator.onLine) return;
                  const data = new FormData(event.currentTarget);
                  void updateBranchOperations(getDb(), branch.id, {
                    orderingEnabled: data.get("orderingEnabled") === "on",
                    kitchenStatus: String(data.get("kitchenStatus")) as BranchProfile["kitchenStatus"],
                    estimatedWaitMinutes: Number(data.get("estimatedWaitMinutes") ?? 0),
                  }).catch((error) => setFlash(error instanceof Error ? error.message : t.manager.actionFailed));
                }}
              >
                <h3>{mq("מצב הסניף", "Branch status", "Статус филиала", "حالة الفرع")}</h3>
                <label className="checkbox-field">
                  <input name="orderingEnabled" type="checkbox" defaultChecked={branch.orderingEnabled} />
                  {mq("קבלת הזמנות", "Accept orders", "Принимать заказы", "قبول الطلبات")}
                </label>
                <label className="field"><span>{mq("מצב מטבח", "Kitchen status", "Статус кухни", "حالة المطبخ")}</span>
                  <select name="kitchenStatus" defaultValue={branch.kitchenStatus}>
                    <option value="OPEN">{mq("פתוח", "Open", "Открыто", "مفتوح")}</option>
                    <option value="BUSY">{mq("עמוס", "Busy", "Занято", "مشغول")}</option>
                    <option value="PAUSED">{mq("מושהה", "Paused", "Приостановлено", "متوقف")}</option>
                    <option value="CLOSED">{mq("סגור", "Closed", "Закрыто", "مغلق")}</option>
                  </select>
                </label>
                <label className="field"><span>{mq("זמן המתנה נוסף", "Extra wait", "Доп. ожидание", "انتظار إضافي")}</span>
                  <input name="estimatedWaitMinutes" type="number" min="0" defaultValue={branch.estimatedWaitMinutes} />
                </label>
                <button type="submit">{mq("שמירה", "Save", "Сохранить", "حفظ")}</button>
              </form>

              <div className="resource-list">
                {menuItems.map((item) => {
                  const current = branchSettings.find((setting) => setting.menuItemId === item.id);
                  const effective = resolveMenuItemForBranch(
                    item,
                    branchId,
                    branchSettings,
                    { menus, categories: menuCategories },
                  );
                  const globallyAvailable = resolveMenuItemForBranch(
                    item,
                    branchId,
                    [],
                    { menus, categories: menuCategories },
                  ).available;
                  const storedItem = menuStock.items[item.id];
                  const storedBranch = menuStock.branchSettings[`${branchId}_${item.id}`];
                  const stock = resolveMenuStock(
                    { ...item, ...storedItem },
                    storedBranch ?? current ?? null,
                  );
                  const saveStock = (stockStatus: MenuStockStatus, stockLeft: number | null) => {
                    if (operationsLocked || !navigator.onLine) return;
                    const shiftStock = profile.role === "SHIFT_MANAGER";
                    const inherited = shiftStock ? undefined : current;
                    void setMenuItemBranchStock(getDb(), {
                      restaurantId,
                      branchId,
                      menuItemId: item.id,
                      stockStatus,
                      stockLeft,
                      preparationTimeMin: inherited?.preparationTimeMin ?? item.preparationTimeMin,
                      preparationTimeMax: inherited?.preparationTimeMax ?? item.preparationTimeMax,
                      additionalDelayMinutes: inherited?.additionalDelayMinutes ?? 0,
                    }, shiftStock ? { exists: Boolean(storedBranch) } : undefined).catch((error) => setFlash(error instanceof Error ? error.message : t.manager.actionFailed));
                  };
                  return (
                    <article className="resource-card" key={item.id}>
                      <div>
                        <h3>{item.name}</h3>
                        <p>
                          {item.price === 0
                            ? mq("בקשת שירות · ₪0", "Service request · ₪0", "Запрос обслуживания · ₪0", "طلب خدمة · ₪0")
                            : `${effective.preparationTimeMin}–${effective.preparationTimeMax + effective.additionalDelayMinutes}${mq(" דק׳", " min", " мин", " د")}`}
                        </p>
                        <p>
                          {stock.stockStatus === "LIMITED"
                            ? mq(`נותרו ${stock.stockLeft}`, `Only ${stock.stockLeft} left`, `Осталось ${stock.stockLeft}`, `تبقى ${stock.stockLeft}`)
                            : stock.stockStatus === "OUT_OF_STOCK"
                              ? mq("אזל", "Out of stock", "Нет в наличии", "نفد")
                              : stock.stockStatus === "HIDDEN"
                                ? mq("הסתרה", "Hide", "Скрыть", "إخفاء")
                                : mq("זמין", "Available", "В наличии", "متاح")}
                        </p>
                      </div>
                      {!globallyAvailable ? (
                        <button type="button" disabled>
                          {mq("חסום ברמת המסעדה/תפריט", "Disabled globally/menu", "Отключено на уровне ресторана/меню", "معطّل على مستوى المطعم/القائمة")}
                        </button>
                      ) : (
                        <div className="menu-stock-controls">
                          {(["AVAILABLE", "LIMITED", "OUT_OF_STOCK", "HIDDEN"] as MenuStockStatus[]).map((status) => (
                            <button
                              key={status}
                              type="button"
                              className={stock.stockStatus === status ? "tab is-active" : "tab"}
                              onClick={() => saveStock(status, status === "LIMITED" ? Number(limitedCounts[item.id] ?? stock.stockLeft ?? 1) : null)}
                            >
                              {status === "AVAILABLE" ? mq("זמין", "Available", "В наличии", "متاح")
                                : status === "LIMITED" ? mq("נותרו N", "Only N left", "Осталось N", "تبقى N")
                                  : status === "OUT_OF_STOCK" ? mq("אזל", "Out of stock", "Нет в наличии", "نفد")
                                    : mq("הסתרה", "Hide", "Скрыть", "إخفاء")}
                            </button>
                          ))}
                          <input
                            aria-label={mq("כמות שנותרה", "Remaining count", "Остаток", "الكمية المتبقية")}
                            type="number"
                            min="1"
                            value={limitedCounts[item.id] ?? String(stock.stockLeft ?? 1)}
                            onChange={(event) => setLimitedCounts((currentCounts) => ({ ...currentCounts, [item.id]: event.target.value }))}
                          />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
          </fieldset>
        </div>
      ) : null}
    </div>
  );
}

export function queueAlertLabel(kind: string, locale: string): string {
  const labels: Record<string, [string, string, string, string]> = {
    other: ["אישור", "Approval", "Подтверждение", "موافقة"],
    allergy: ["אלרגיה", "Allergy", "Аллергия", "حساسية"],
    alcohol: ["אלכוהול", "Alcohol", "Алкоголь", "كحول"],
    quantity: ["כמות", "Quantity", "Количество", "الكمية"],
    cash: ["מזומן", "Cash", "Наличные", "نقداً"],
    late: ["איחור", "Late", "Опоздание", "تأخير"],
    kitchenLate: ["איחור במטבח", "Kitchen late", "Задержка на кухне", "تأخير في المطبخ"],
    barLate: ["איחור בבר", "Bar late", "Задержка в баре", "تأخير في البار"],
    remake: ["הכנה חוזרת", "Remake", "Повтор", "إعادة تحضير"],
    complaint: ["תלונה", "Complaint", "Жалоба", "شكوى"],
    payment: ["בעיית תשלום", "Payment issue", "Проблема с оплатой", "مشكلة في الدفع"],
    paymentReview: ["תשלום בבירור", "Payment under review", "Проверка оплаты", "الدفع قيد المراجعة"],
    failedPayment: ["תשלום נכשל", "Failed payment", "Ошибка оплаты", "فشل الدفع"],
  };
  const row = labels[kind];
  if (!row) return kind;
  if (locale === "he") return row[0];
  if (locale === "ru") return row[2];
  if (locale === "ar") return row[3];
  return row[1];
}

interface ShiftCopy {
  tables: string;
  menu: string;
  approvals: string;
  stations: string;
  report: string;
  seating: string;
  conversations: string;
  backStations: string;
  backTables: string;
  openKitchen: string;
  openBar: string;
  openRunners: string;
  pause: string;
  resume: string;
  stationActive: string;
  stationPaused: string;
  stationsEmpty: string;
  stationsLoading: string;
}

function shiftCopy(locale: string): ShiftCopy {
  if (locale === "he") {
    return {
      tables: "שולחנות",
      menu: "תפריט",
      approvals: "אישורים",
      stations: "עמדות",
      report: "דוח",
      seating: "הושבה",
      conversations: "שיחות",
      backStations: "חזרה לעמדות",
      backTables: "חזרה לשולחנות",
      openKitchen: "פתיחת מטבח",
      openBar: "פתיחת בר",
      openRunners: "פתיחת רצים",
      pause: "השהיה",
      resume: "חידוש",
      stationActive: "פעילה",
      stationPaused: "מושהית",
      stationsEmpty: "אין עמדות הכנה בסניף הזה.",
      stationsLoading: "טוען עמדות",
    };
  }
  if (locale === "ru") {
    return {
      tables: "Столы",
      menu: "Меню",
      approvals: "Подтверждения",
      stations: "Станции",
      report: "Отчёт",
      seating: "Посадка",
      conversations: "Разговоры",
      backStations: "К станциям",
      backTables: "К столам",
      openKitchen: "Открыть кухню",
      openBar: "Открыть бар",
      openRunners: "Открыть раннеров",
      pause: "Пауза",
      resume: "Возобновить",
      stationActive: "Активна",
      stationPaused: "На паузе",
      stationsEmpty: "На этом филиале нет станций подготовки.",
      stationsLoading: "Загрузка станций",
    };
  }
  if (locale === "ar") {
    return {
      tables: "الطاولات",
      menu: "القائمة",
      approvals: "الموافقات",
      stations: "المحطات",
      report: "التقرير",
      seating: "الجلوس",
      conversations: "المحادثات",
      backStations: "العودة إلى المحطات",
      backTables: "العودة إلى الطاولات",
      openKitchen: "فتح المطبخ",
      openBar: "فتح البار",
      openRunners: "فتح طاقم الخدمة",
      pause: "إيقاف مؤقت",
      resume: "استئناف",
      stationActive: "نشطة",
      stationPaused: "متوقفة",
      stationsEmpty: "لا توجد محطات تحضير في هذا الفرع.",
      stationsLoading: "جارٍ تحميل المحطات",
    };
  }
  return {
    tables: "Tables",
    menu: "Menu",
    approvals: "Approvals",
    stations: "Stations",
    report: "Report",
    seating: "Seating",
    conversations: "Conversations",
    backStations: "Back to stations",
    backTables: "Back to tables",
    openKitchen: "Open kitchen",
    openBar: "Open bar",
    openRunners: "Open runners",
    pause: "Pause",
    resume: "Resume",
    stationActive: "Active",
    stationPaused: "Paused",
    stationsEmpty: "This branch has no preparation stations.",
    stationsLoading: "Loading stations",
  };
}

function ApprovalHistory({ restaurantId, branchId, locale, manager }: { restaurantId: string; branchId: string; locale: string; manager: boolean }) {
  const [rows, setRows] = useState<ApprovalHistoryEntry[] | null>(null);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const tr = (he: string, en: string, ru: string, ar: string) => (
    locale === "he" ? he : locale === "ru" ? ru : locale === "ar" ? ar : en
  );
  const title = tr("היסטוריית אישורים", "Approval history", "История решений", "سجل الموافقات");

  async function load() {
    setLoading(true);
    setFailed(false);
    try {
      const page = manager
        ? (await httpsCallable<{ restaurantId: string; branchId: string; cursor?: string },
          { rows: ApprovalHistoryEntry[]; next?: string }>(getFirebaseFunctions(), "getBranchApprovalHistory")({
          restaurantId, branchId, ...(cursor ? { cursor } : {}),
        })).data
        : await getApprovalHistory(getDb(), restaurantId, branchId, cursor);
      setRows((previous) => [...(previous ?? []), ...page.rows].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)));
      setCursor(page.next);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="floor-section" aria-label={title}>
      {rows && <h3>{title}</h3>}
      {failed && <p role="alert" className="login-error">{tr("טעינת ההיסטוריה נכשלה", "Could not load history", "Не удалось загрузить историю", "تعذر تحميل السجل")}</p>}
      {rows?.length === 0 && <p>{tr("אין החלטות", "No decisions recorded", "Нет решений", "لا توجد قرارات")}</p>}
      {rows && rows.length > 0 && <ul className="floor-lines">
        {rows.map((row) => <li key={row.id}>
          <strong>{row.approved ? tr("אושר", "Approved", "Одобрено", "موافق عليه") : tr("נדחה", "Rejected", "Отклонено", "مرفوض")}</strong>
          <span>
            <bdi>{row.actorName || tr("לא ידוע", "Unknown", "Неизвестно", "غير معروف")}</bdi> · {row.role === "SHIFT_MANAGER" ? tr("מנהל משמרת", "Shift manager", "Менеджер смены", "مدير الوردية") : row.role === "RESTAURANT_OWNER" ? tr("בעל המסעדה", "Restaurant owner", "Владелец ресторана", "صاحب المطعم") : row.role === "PLATFORM_ADMIN" ? tr("מנהל פלטפורמה", "Platform admin", "Администратор платформы", "مسؤول المنصة") : row.role.replaceAll("_", " ")}
            {row.at !== null && <> · <time>{new Date(row.at).toLocaleString(locale)}</time></>}
            <small>{tr("הזמנה", "Order", "Заказ", "طلب")} <bdi>{row.orderId}</bdi> · {tr("פריט", "Item", "Позиция", "صنف")} <bdi>{row.taskId}</bdi></small>
            {row.reason && <small dir="auto">{row.reason}</small>}
          </span>
        </li>)}
      </ul>}
      {(!rows || cursor) && <button type="button" className="secondary-action" disabled={loading} onClick={() => void load()}>
        {loading ? "…" : failed ? tr("ניסיון חוזר", "Retry", "Повторить", "إعادة المحاولة") : rows ? tr("עוד החלטות", "Load more", "Загрузить ещё", "تحميل المزيد") : title}
      </button>}
    </section>
  );
}

function ShiftStations({
  devices,
  locale,
  restaurantId,
  branchId,
  copy,
  onOpen,
  onError,
}: {
  restaurantId: string;
  branchId: string;
  locale: string;
  copy: ShiftCopy;
  devices: StationDeviceStatus[] | null;
  onOpen: (tab: Tab, station?: { id: string; name: string }) => void;
  onError: (message: string) => void;
}) {
  const [stations, setStations] = useState<Array<{ id: string; name: string; status: string; stationType?: "KITCHEN" | "BAR" | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await httpsCallable<{ restaurantId: string; branchId: string }, { stations: Array<{ id: string; name: string; status: string; stationType?: "KITCHEN" | "BAR" | null }> }>(getFirebaseFunctions(), "listPreparationStations")({ restaurantId, branchId });
      setStations(result.data.stations);
    } catch (cause) {
      setStations([]);
      setError(cause instanceof Error ? cause.message : copy.stationsLoading);
    } finally {
      setLoading(false);
    }
  }, [restaurantId, branchId, copy.stationsLoading]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setStatus(stationId: string, status: "ACTIVE" | "PAUSED") {
    setBusyId(stationId);
    setError(null);
    try {
      await httpsCallable(getFirebaseFunctions(), "setPreparationStationStatus")({ stationId, status });
      await load();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : copy.stationsLoading;
      setError(message);
      onError(message);
    } finally {
      setBusyId(null);
    }
  }

  const text = (en: string, he: string, ru: string, ar: string) =>
    locale === "he" ? he : locale === "ru" ? ru : locale === "ar" ? ar : en;
  const connection = (online: boolean) => devices === null ? text("Unknown", "לא ידוע", "Неизвестно", "غير معروف")
    : online ? text("Online", "מחובר", "В сети", "متصل") : text("Offline", "מנותק", "Не в сети", "غير متصل");
  const boards = [
    { mode: "KITCHEN", tab: "kitchen", label: copy.openKitchen },
    { mode: "BAR", tab: "bar", label: copy.openBar },
    { mode: "RUNNERS", tab: "runners", label: copy.openRunners },
    { mode: "HOSTESS", tab: "entry", label: text("Open hostess", "פתיחת מארחת", "Открыть хостес", "فتح الاستقبال") },
  ] as const;

  return (
    <section className="shift-stations" aria-label={copy.stations}>
      <div className="shift-links">
        {boards.map(board => <div key={board.mode}>
          <button type="button" onClick={() => onOpen(board.tab)}>{board.label}</button>
          <span>{connection(Boolean(devices?.some(device => device.mode === board.mode && device.online)))}</span>
        </div>)}
      </div>
      {loading ? <div className="empty"><strong>{copy.stationsLoading}</strong></div> : null}
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      {!loading && stations.length === 0 ? <div className="empty"><strong>{copy.stationsEmpty}</strong></div> : null}
      <ul className="shift-station-list">
        {stations.map((station) => {
          const paused = station.status === "PAUSED";
          return (
            <li key={station.id}>
              <button type="button" onClick={() => onOpen(stationModeFor(effectiveStationType(station)), station)}>
                {station.name}
              </button>
              <span>{connection(Boolean(devices?.some(device => device.stationId === station.id && device.online)))}</span>
              <span className="floor-alert" data-alert={paused ? "paused" : "active"}>{paused ? copy.stationPaused : copy.stationActive}</span>
              <button type="button" disabled={busyId === station.id} onClick={() => void setStatus(station.id, paused ? "ACTIVE" : "PAUSED")}>
                {paused ? copy.resume : copy.pause}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
