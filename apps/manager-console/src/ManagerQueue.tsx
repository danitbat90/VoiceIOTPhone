import { StationRecoveryAlerts } from "./StationRecoveryAlerts";
import { StationPairing } from "./StationPairing";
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
interface BranchIncident {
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
  const labels = platformLabels(locale);
  const requestNavigation = useRequestNavigation();
  const [flash, setFlash] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab ?? "floor");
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
  const shiftConsole = profile.role === "SHIFT_MANAGER";
  const copy = shiftCopy(locale);
  const floorAlerts = [...new Set(incidents.flatMap((incident) => incident.kinds))];
  const reminders = incidents.filter((incident) => incident.reminderDue);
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

  function openTab(next: Tab) {
    if (next === tab) return;
    requestNavigation(() => { setFocusedSession(undefined); setTab(next); });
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
        <p className="floor-alerts" aria-label={he ? "התראות משמרת" : locale === "ru" ? "Оповещения смены" : "Shift alerts"}>
          {floorAlerts.map((kind) => <span key={kind} className="floor-alert" data-alert={kind}>{queueAlertLabel(kind, locale)}</span>)}
        </p>
      ) : null}
      {reminders.length > 0 ? (
        <p className="flash" role="status">
          {he ? "עדיין ממתינים אישורים. בדקו את תור האישורים." : locale === "ru" ? "Подтверждения всё ещё ждут. Откройте очередь." : "Approvals are still waiting. Check the approval queue."}
        </p>
      ) : null}
      {incidentStale ? <p className="flash" role="status">{he ? "לא ניתן לרענן את ההתראות. מוצגים הנתונים האחרונים." : locale === "ru" ? "Не удалось обновить оповещения. Показаны последние данные." : "Alerts could not refresh. Showing last available data."}</p> : null}
      {incidents.length > 0 ? (
        <details className="floor-alerts-detail">
          <summary>{he ? "התראות לפי שולחן" : locale === "ru" ? "Оповещения по столам" : "Alerts by table"} ({incidents.length})</summary>
          <ul className="incident-list">
            {incidents.map((incident) => (
              <li key={incident.id}>
                <button type="button" className="secondary-action" onClick={() => requestNavigation(() => { setFocusedSession(incident.sessionId); setTab(incident.destination); })}>
                  <strong>{labels.table} {incident.tableLabel}</strong>{" "}
                  {incident.kinds.map((kind) => <span className="floor-alert" key={kind} data-alert={kind}>{queueAlertLabel(kind, locale)}</span>)}
                  {incident.startedAtMs > 0 ? <small> {Math.floor(incident.ageMs / 60000)}m</small> : null}
                  {incident.reminderDue ? <small className="incident-reminder"> {he ? "ממתין" : locale === "ru" ? "Ожидает" : "Still waiting"}</small> : null}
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
            <button type="button" className={tab === "stations" || tab === "kitchen" || tab === "bar" || tab === "runners" ? "tab is-active" : "tab"} onClick={() => openTab("stations")}>{copy.stations}{incidents.filter(i => i.destination === "runners").length ? ` (${incidents.filter(i => i.destination === "runners").length})` : ""}</button>
            <button type="button" className={tab === "report" ? "tab is-active" : "tab"} onClick={() => openTab("report")}>{copy.report}</button>
          </>
        ) : (
          <button type="button" className={tab === "floor" ? "tab is-active" : "tab"} onClick={() => openTab("floor")}>
            {he ? "רצפה" : "Floor"}
          </button>
        )}
        {shiftConsole ? null : (
          <>
            <button type="button" className={tab === "approvals" ? "tab is-active" : "tab"} onClick={() => openTab("approvals")}>
              {he ? "אישורים" : "Approvals"}{approvalCount > 0 ? ` (${approvalCount})` : ""}
            </button>
            <button type="button" className={tab === "kitchen" ? "tab is-active" : "tab"} onClick={() => openTab("kitchen")}>
              {he ? "מטבח" : "Kitchen"}
            </button>
            <button type="button" className={tab === "bar" ? "tab is-active" : "tab"} onClick={() => openTab("bar")}>
              {locale === "ru" ? "Бар" : he ? "בר" : "Bar"}
            </button>
            <button type="button" className={tab === "runners" ? "tab is-active" : "tab"} onClick={() => openTab("runners")}>
              {he ? "רצים" : "Runners"}
            </button>
            <button type="button" className={tab === "conversations" ? "tab is-active" : "tab"} onClick={() => openTab("conversations")}>
              {he ? "שיחות" : "Conversations"}
            </button>
            <button type="button" className={tab === "operations" ? "tab is-active" : "tab"} onClick={() => openTab("operations")}>
              {he ? "תפעול" : "Operations"}
            </button>
            <button type="button" className={tab === "entry" ? "tab is-active" : "tab"} onClick={() => openTab("entry")}>
              {labels.tables}
            </button>
            <button type="button" className={tab === "report" ? "tab is-active" : "tab"} onClick={() => openTab("report")}>
              {locale === "ru" ? "Отчёт" : he ? "דוח" : "Report"}
            </button>
          </>
        )}
      </nav>
      {shiftConsole ? <StationRecoveryAlerts key={branchId} restaurantId={restaurantId} branchId={branchId} locale={locale} /> : null}
      {shiftConsole && (tab === "kitchen" || tab === "bar" || tab === "runners") ? (
        <button type="button" className="text-button" onClick={() => openTab("stations")}>{copy.backStations}</button>
      ) : null}
      {shiftConsole && (tab === "conversations" || tab === "entry") ? (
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
        <ApprovalsBoard restaurantId={restaurantId} branchId={branchId} he={he} locale={locale} role={profile.role} focusedSession={focusedSession} />
      ) : tab === "kitchen" ? (
        <KitchenBoard restaurantId={restaurantId} branchId={branchId} locale={locale} canCook mode="kitchen" />
      ) : tab === "bar" ? (
        <KitchenBoard restaurantId={restaurantId} branchId={branchId} locale={locale} canCook mode="bar" />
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
          <ApprovalHistory restaurantId={restaurantId} branchId={branchId} locale={locale} />
          <AuditHistory restaurantId={restaurantId} branchId={branchId} locale={locale} />
        </>
      ) : tab === "stations" && shiftConsole ? (
        <>
        <ShiftStations restaurantId={restaurantId} branchId={branchId} locale={locale} copy={copy} onOpen={openTab} onError={(message) => setFlash(message)} />
          <StationPairing key={branchId} restaurantId={restaurantId} branchId={branchId} locale={locale} />
        </>
      ) : tab === "operations" ? (
        <div className="manager-operations">
          {operationsLocked && <div role="status">
            {he ? "ממתינים לעדכון הסניף והמלאי. השמירה מושבתת." : "Waiting for current branch and stock data. Saving is disabled."}
            <button type="button" onClick={() => setFeedVersion(n => n + 1)}>{he ? "ניסיון חוזר" : "Retry"}</button>
          </div>}
          <fieldset style={{display: "contents"}} disabled={operationsLocked}>
          {!branch ? (
            <div className="empty"><strong>{he ? "טוען סניף" : "Loading branch"}</strong></div>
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
                <h3>{he ? "מצב הסניף" : "Branch status"}</h3>
                <label className="checkbox-field">
                  <input name="orderingEnabled" type="checkbox" defaultChecked={branch.orderingEnabled} />
                  {he ? "קבלת הזמנות" : "Accept orders"}
                </label>
                <label className="field"><span>{he ? "מצב מטבח" : "Kitchen status"}</span>
                  <select name="kitchenStatus" defaultValue={branch.kitchenStatus}>
                    <option value="OPEN">OPEN</option>
                    <option value="BUSY">BUSY</option>
                    <option value="PAUSED">PAUSED</option>
                    <option value="CLOSED">CLOSED</option>
                  </select>
                </label>
                <label className="field"><span>{he ? "זמן המתנה נוסף" : "Extra wait"}</span>
                  <input name="estimatedWaitMinutes" type="number" min="0" defaultValue={branch.estimatedWaitMinutes} />
                </label>
                <button type="submit">{he ? "שמירה" : "Save"}</button>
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
                  const ru = locale === "ru";
                  const saveStock = (stockStatus: MenuStockStatus, stockLeft: number | null) => {
                    if (operationsLocked || !navigator.onLine) return;
                    void setMenuItemBranchStock(getDb(), {
                      restaurantId,
                      branchId,
                      menuItemId: item.id,
                      stockStatus,
                      stockLeft,
                      preparationTimeMin: current?.preparationTimeMin ?? item.preparationTimeMin,
                      preparationTimeMax: current?.preparationTimeMax ?? item.preparationTimeMax,
                      additionalDelayMinutes: current?.additionalDelayMinutes ?? 0,
                    }).catch((error) => setFlash(error instanceof Error ? error.message : t.manager.actionFailed));
                  };
                  return (
                    <article className="resource-card" key={item.id}>
                      <div>
                        <h3>{item.name}</h3>
                        <p>
                          {item.price === 0
                            ? (he ? "בקשת שירות · ₪0" : "Service request · ₪0")
                            : `${effective.preparationTimeMin}–${effective.preparationTimeMax + effective.additionalDelayMinutes} min`}
                        </p>
                        <p>
                          {stock.stockStatus === "LIMITED"
                            ? (ru ? `Осталось ${stock.stockLeft}` : he ? `נותרו ${stock.stockLeft}` : `Only ${stock.stockLeft} left`)
                            : stock.stockStatus === "OUT_OF_STOCK"
                              ? (ru ? "Нет в наличии" : he ? "אזל" : "Out of stock")
                              : stock.stockStatus === "HIDDEN"
                                ? (ru ? "Скрыто" : he ? "מוסתר" : "Hidden")
                                : (ru ? "В наличии" : he ? "זמין" : "Available")}
                        </p>
                      </div>
                      {!globallyAvailable ? (
                        <button type="button" disabled>
                          {he ? "חסום ברמת המסעדה/תפריט" : "Disabled globally/menu"}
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
                              {status === "AVAILABLE" ? (ru ? "В наличии" : he ? "זמין" : "Available")
                                : status === "LIMITED" ? (ru ? "Осталось N" : he ? "נותרו N" : "Only N left")
                                  : status === "OUT_OF_STOCK" ? (ru ? "Нет в наличии" : he ? "אזל" : "Out of stock")
                                    : (ru ? "Скрыто" : he ? "מוסתר" : "Hidden")}
                            </button>
                          ))}
                          <input
                            aria-label={he ? "כמות שנותרה" : ru ? "Остаток" : "Remaining count"}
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

function queueAlertLabel(kind: string, locale: string): string {
  const labels: Record<string, [string, string, string]> = {
    other: ["אישור", "Approval", "Подтверждение"],
    allergy: ["אלרגיה", "Allergy", "Аллергия"],
    alcohol: ["אלכוהול", "Alcohol", "Алкоголь"],
    quantity: ["כמות", "Quantity", "Количество"],
    cash: ["מזומן", "Cash", "Наличные"],
    late: ["איחור", "Late", "Опоздание"],
    remake: ["הכנה חוזרת", "Remake", "Повтор"],
    complaint: ["תלונה", "Complaint", "Жалоба"],
    payment: ["תשלום נכשל", "Failed payment", "Ошибка оплаты"],
    failedPayment: ["תשלום נכשל", "Failed payment", "Ошибка оплаты"],
  };
  const row = labels[kind];
  if (!row) return kind;
  return locale === "he" ? row[0] : locale === "ru" ? row[2] : row[1];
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

function ApprovalHistory({ restaurantId, branchId, locale }: { restaurantId: string; branchId: string; locale: string }) {
  const [rows, setRows] = useState<ApprovalHistoryEntry[] | null>(null);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const tr = (he: string, en: string, ru: string) => locale === "he" ? he : locale === "ru" ? ru : en;
  const title = tr("היסטוריית אישורים", "Approval history", "История решений");

  async function load() {
    setLoading(true);
    setFailed(false);
    try {
      const page = await getApprovalHistory(getDb(), restaurantId, branchId, cursor);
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
      {failed && <p role="alert" className="login-error">{tr("טעינת ההיסטוריה נכשלה", "Could not load history", "Не удалось загрузить историю")}</p>}
      {rows?.length === 0 && <p>{tr("אין החלטות", "No decisions recorded", "Нет решений")}</p>}
      {rows && rows.length > 0 && <ul className="floor-lines">
        {rows.map((row) => <li key={row.id}>
          <strong>{row.approved ? tr("אושר", "Approved", "Одобрено") : tr("נדחה", "Rejected", "Отклонено")}</strong>
          <span>
            <bdi>{row.actorName || row.actorId}</bdi> · {row.role.replaceAll("_", " ")}
            {row.at !== null && <> · <time>{new Date(row.at).toLocaleString(locale)}</time></>}
            <small>{tr("הזמנה", "Order", "Заказ")} <bdi>{row.orderId}</bdi> · {tr("פריט", "Item", "Позиция")} <bdi>{row.taskId}</bdi></small>
            {row.reason && <small dir="auto">{row.reason}</small>}
          </span>
        </li>)}
      </ul>}
      {(!rows || cursor) && <button type="button" className="secondary-action" disabled={loading} onClick={() => void load()}>
        {loading ? "…" : failed ? tr("ניסיון חוזר", "Retry", "Повторить") : rows ? tr("עוד החלטות", "Load more", "Загрузить ещё") : title}
      </button>}
    </section>
  );
}

function ShiftStations({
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
  onOpen: (tab: Tab) => void;
  onError: (message: string) => void;
}) {
  const [stations, setStations] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await httpsCallable<{ restaurantId: string; branchId: string }, { stations: Array<{ id: string; name: string; status: string }> }>(getFirebaseFunctions(), "listPreparationStations")({ restaurantId, branchId });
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

  return (
    <section className="shift-stations" aria-label={copy.stations}>
      <div className="shift-links">
        <button type="button" onClick={() => onOpen("kitchen")}>{copy.openKitchen}</button>
        <button type="button" onClick={() => onOpen("bar")}>{copy.openBar}</button>
        <button type="button" onClick={() => onOpen("runners")}>{copy.openRunners}</button>
      </div>
      {loading ? <div className="empty"><strong>{copy.stationsLoading}</strong></div> : null}
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      {!loading && stations.length === 0 ? <div className="empty"><strong>{copy.stationsEmpty}</strong></div> : null}
      <ul className="shift-station-list">
        {stations.map((station) => {
          const paused = station.status === "PAUSED";
          return (
            <li key={station.id}>
              <span>{station.name}</span>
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
