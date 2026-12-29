import { StationPairing } from "./StationPairing";
import {
  createBranch,
  createRestaurant,
  createTable,
  customTableArea,
  normalizeTableArea,
  updateTableSettings,
  deleteTable,
  guestTableEntryUrl,
  setBranchActive,
  setTableActive,
  subscribeRestaurantResources,
  subscribeRestaurants,
  subscribeRestaurantUsers,
  updateBranchOperations,
  canEditRestaurantTheme,
  type BranchProfile,
  type KitchenStatus,
  type RestaurantProfile,
  type TableProfile,
  type UserProfile,
  type WeeklyOperatingHours,
} from "@voice-iot-waiter/firebase-data";
import { useI18n, type Locale } from "@voice-iot-waiter/i18n";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { entryQrSvg } from "./entryQr";
import { downloadBytes, tableQrPdf, tableQrSheetSvg } from "./qrPdf";
import { getDb } from "./firebase";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "./firebase";
import { AuditHistory } from "./AuditHistory";
import { retainControlledValue, useRequestNavigation } from "./navigationGuard";
import { platformLabels } from "./platformLabels";
import { RestaurantOperations } from "./RestaurantOperations";
import { ConversationsPanel } from "./ConversationsPanel";
import { KnowledgePanel } from "./KnowledgePanel";
import { TableSettingsFields, tableSettingsFromForm, customAreaLabels } from "./TableSettingsFields";
import { SeatingBoard } from "./SeatingBoard";
import { AdminSettings } from "./AdminSettings";
import { ThemeSettings } from "./ThemeSettings";
import { useRestaurantThemeId } from "./useRestaurantTheme";

type Section = "overview" | "profile" | "menu" | "settings" | "conversations" | "knowledge" | "branches" | "tables" | "theme" | "team" | "audit";
type FormKind = "restaurant" | "branch" | "table" | "user" | null;
type RestaurantRole = "RESTAURANT_OWNER" | "SHIFT_MANAGER";

interface Props {
  profile: UserProfile;
  onOpenBranch: (target: { restaurantId: string; branchId: string; tab?: "kitchen" }) => void;
  onSelectRestaurant?: (restaurantId: string, droppedRestaurantId?: string) => void;
  initialRestaurantId?: string;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function dashboardCopy(locale: Locale, hebrew: string, english: string, russian: string, arabic: string): string {
  if (locale === "he") return hebrew;
  if (locale === "ru") return russian;
  if (locale === "ar") return arabic;
  return english;
}

function kitchenStatusLabel(status: KitchenStatus, locale: Locale): string {
  if (status === "BUSY") return dashboardCopy(locale, "עמוס", "Busy", "Занято", "مشغول");
  if (status === "PAUSED") return dashboardCopy(locale, "מושהה", "Paused", "Приостановлено", "متوقف");
  if (status === "CLOSED") return dashboardCopy(locale, "סגור", "Closed", "Закрыто", "مغلق");
  return dashboardCopy(locale, "פתוח", "Open", "Открыто", "مفتوح");
}

export function ControlDashboard({ profile, onOpenBranch, onSelectRestaurant, initialRestaurantId }: Props) {
  const { locale, dir, t } = useI18n();
  const labels = platformLabels(locale);
  const requestNavigation = useRequestNavigation();
  const [restaurants, setRestaurants] = useState<RestaurantProfile[]>([]);
  const [selectedId, setSelectedId] = useState(initialRestaurantId ?? "");
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const droppedRef = useRef<string | undefined>(undefined);
  const [branchRows, setBranches] = useState<BranchProfile[]>([]);
  const [tableRows, setTables] = useState<TableProfile[]>([]);
  const [seatingBranchId, setSeatingBranchId] = useState("");
  const [userRows, setUsers] = useState<UserProfile[]>([]);
  const [invites, setInvites] = useState<Array<{ id: string; email: string; displayName: string; role: string; branchId: string | null }>>([]);
  const [inviteLink, setInviteLink] = useState("");
  const [auditBranchId, setAuditBranchId] = useState("");
  const [section, setSection] = useState<Section>("overview");
  const [form, setForm] = useState<FormKind>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return subscribeRestaurants(
      getDb(),
      profile,
      (rows) => {
        setRestaurants(rows);
        if (selectedRef.current && !rows.some((row) => row.id === selectedRef.current)) droppedRef.current = selectedRef.current;
        setSelectedId((current) =>
          current && rows.some((row) => row.id === current) ? current : (rows[0]?.id ?? ""),
        );
      },
      (err) => setError(err.message),
    );
  }, [profile]);

  useEffect(() => {
    const dropped = droppedRef.current;
    droppedRef.current = undefined;
    if (selectedId || dropped) onSelectRestaurant?.(selectedId, dropped);
  }, [onSelectRestaurant, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setBranches([]);
      setTables([]);
      return;
    }
    return subscribeRestaurantResources(
      getDb(),
      selectedId,
      (data) => {
        setBranches(data.branches);
        setTables(data.tables);
      },
      (err) => setError(err.message),
    );
  }, [selectedId]);

  const refreshStaff = useCallback(async (restaurantId = selectedId) => {
    if (!restaurantId) {
      setUsers([]);
      return;
    }
    const { data } = await httpsCallable<{ restaurantId: string }, { users: UserProfile[] }>(
      getFirebaseFunctions(),
      "listRestaurantStaff",
    )({ restaurantId });
    setUsers(data.users);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setUsers([]);
      return;
    }
    if (profile.role === "PLATFORM_ADMIN" || profile.role === "RESTAURANT_OWNER") {
      let cancelled = false;
      void refreshStaff(selectedId).catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : dashboardCopy(locale, "לא ניתן לטעון את הצוות.", "Unable to load staff.", "Не удалось загрузить сотрудников.", "تعذر تحميل الموظفين."));
      });
      return () => {
        cancelled = true;
      };
    }
    return subscribeRestaurantUsers(
      getDb(),
      profile,
      selectedId,
      setUsers,
      (err) => setError(err.message),
    );
  }, [locale, profile, refreshStaff, selectedId]);

  const refreshInvites = useCallback(async (restaurantId = selectedId) => {
    if (!restaurantId) {
      setInvites([]);
      return;
    }
    const { data } = await httpsCallable<{ restaurantId: string }, { invites: Array<{ id: string; email: string; displayName: string; role: string; branchId: string | null }> }>(
      getFirebaseFunctions(),
      "listStaffInvites",
    )({ restaurantId });
    setInvites(data.invites);
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId || (profile.role !== "PLATFORM_ADMIN" && profile.role !== "RESTAURANT_OWNER")) {
      setInvites([]);
      return;
    }
    void refreshInvites(selectedId).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : dashboardCopy(locale, "לא ניתן לטעון את ההזמנות.", "Unable to load invitations.", "Не удалось загрузить приглашения.", "تعذر تحميل الدعوات."));
    });
  }, [locale, profile.role, refreshInvites, selectedId]);

  const selected = restaurants.find((row) => row.id === selectedId) ?? null;
  useRestaurantThemeId(selected?.themeId);
  const branches = useMemo(() => branchRows.filter((row) => row.restaurantId === selectedId), [branchRows, selectedId]);
  const tables = tableRows.filter((row) => row.restaurantId === selectedId);
  const users = userRows.filter((row) => (row.role === "SHIFT_MANAGER" && row.restaurantId === selectedId)
    || (row.role === "RESTAURANT_OWNER" && row.restaurantIds.includes(selectedId)));
  if (profile.role === "RESTAURANT_OWNER" && profile.restaurantIds.includes(selectedId)
    && !users.some((user) => user.uid === profile.uid)) users.unshift(profile);
  const branchMap = useMemo(() => new Map(branches.map((row) => [row.id, row])), [branches]);

  function begin(kind: FormKind) {
    setNotice(null);
    setError(null);
    setForm(kind);
  }

  async function submit(action: () => Promise<void>, success = labels.created) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setNotice(success);
      setForm(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : dashboardCopy(locale, "לא ניתן לשמור את השינוי.", "Unable to save the change.", "Не удалось сохранить изменение.", "تعذر حفظ التغيير."));
    } finally {
      setBusy(false);
    }
  }

  async function handleRestaurant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await submit(async () => {
      const id = await createRestaurant(getDb(), {
        name: String(data.get("name") ?? "").trim(),
        contactEmail: String(data.get("contactEmail") ?? "").trim(),
        phone: String(data.get("phone") ?? "").trim(),
        timezone: String(data.get("timezone") ?? "Asia/Jerusalem"),
      });
      setSelectedId(id);
    });
  }

  async function handleBranch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await submit(async () => {
      await createBranch(getDb(), {
        restaurantId: selectedId,
        name: String(data.get("name") ?? "").trim(),
        address: String(data.get("address") ?? "").trim(),
        timezone: String(data.get("timezone") ?? selected?.timezone ?? "Asia/Jerusalem"),
      });
    });
  }

  async function handleTable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await submit(async () => {
      const area = String(data.get("area") ?? "");
      const resolvedArea = area === "CUSTOM" ? customTableArea(String(data.get("customArea") ?? "")) : normalizeTableArea(area);
      if (area === "CUSTOM" && !resolvedArea) throw new Error(customAreaLabels(locale).name);
      await createTable(getFirebaseFunctions(), {
        restaurantId: selectedId,
        branchId: String(data.get("branchId") ?? ""),
        ...tableSettingsFromForm(data),
        area: resolvedArea,
      });
    });
  }

  async function handleUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const role = data.get("role");
    if (role !== "SHIFT_MANAGER" && role !== "RESTAURANT_OWNER") return;
    const branchId = role === "SHIFT_MANAGER" ? String(data.get("branchId") ?? "") : null;
    if (role === "SHIFT_MANAGER" && !branches.some((branch) => branch.id === branchId)) return;
    const email = String(data.get("email") ?? "").trim().toLowerCase();
    setBusy(true);
    setError(null);
    try {
      const created = await httpsCallable<Record<string, unknown>, { token: string }>(getFirebaseFunctions(), "createStaffInvite")({
        restaurantId: selectedId,
        role,
        displayName: String(data.get("displayName") ?? "").trim(),
        email,
        branchId,
      });
      const link = `${window.location.origin}${window.location.pathname}#invite=${created.data.token}`;
      setInviteLink(link);
      setNotice(labels.inviteCreated);
      setForm(null);
      await refreshInvites();
    } catch (err) {
      setError(err instanceof Error ? err.message : dashboardCopy(locale, "לא ניתן ליצור את ההזמנה.", "Unable to create the invitation.", "Не удалось создать приглашение.", "تعذر إنشاء الدعوة."));
    } finally {
      setBusy(false);
    }
  }

  function go(next: Section) {
    if (next === section) return;
    requestNavigation(() => setSection(next));
  }

  const branchValue = branchMap.has(seatingBranchId) ? seatingBranchId : branches[0]?.id ?? "";
  const branchTables = tables.filter((table) => table.branchId === branchValue);
  const navigation: Array<{ id: Section; label: string; count?: number }> = [
    { id: "overview", label: labels.restaurants, count: restaurants.length },
    { id: "profile", label: locale === "he" ? "פרופיל המסעדה" : locale === "ar" ? "ملف المطعم" : locale === "ru" ? "Профиль ресторана" : "Restaurant profile" },
    ...(profile.role === "SHIFT_MANAGER" ? [] : [{ id: "settings" as const, label: locale === "ru" ? "Настройки" : locale === "he" ? "הגדרות" : locale === "ar" ? "الإعدادات" : "Settings" }]),
    { id: "menu", label: locale === "he" ? "תפריטים ומנות" : locale === "ar" ? "القوائم والأطباق" : locale === "ru" ? "Меню и блюда" : "Menus & dishes" },
    ...(canEditRestaurantTheme(profile.role) ? [{ id: "theme" as const, label: t.themeSection }] : []),
    { id: "conversations", label: locale === "he" ? "שיחות" : locale === "ar" ? "المحادثات" : locale === "ru" ? "Разговоры" : "Conversations" },
    ...(profile.role === "SHIFT_MANAGER" ? [] : [{ id: "knowledge" as const, label: locale === "he" ? "מאגר ידע / בינה" : locale === "ar" ? "قاعدة المعرفة / الذكاء" : locale === "ru" ? "База знаний / ИИ" : "Knowledge Base / AI" }]),
    { id: "branches", label: labels.branches, count: branches.length },
    { id: "tables", label: labels.tables, count: tables.length },
    { id: "team", label: labels.team, count: users.length },
    { id: "audit", label: locale === "he" ? "ביקורת" : locale === "ru" ? "Аудит" : locale === "ar" ? "التدقيق" : "Audit" },
  ];

  return (
    <div className="control-layout">
      <aside className="control-sidebar">
        <div className="role-badge">
          {profile.role === "PLATFORM_ADMIN" ? labels.adminTitle : labels.ownerTitle}
        </div>
        <div className="restaurant-picker">
          <label htmlFor="restaurant-picker">{labels.restaurants}</label>
          <select
            id="restaurant-picker"
            value={selectedId}
            onChange={(event) => retainControlledValue(event.currentTarget, selectedId, requestNavigation, setSelectedId)}
          >
            {restaurants.map((restaurant) => (
              <option key={restaurant.id} value={restaurant.id}>{restaurant.name}</option>
            ))}
          </select>
        </div>
        <nav className="control-nav">
          {navigation.map((item) => (
            <button
              key={item.id}
              type="button"
              className={section === item.id ? "is-active" : ""}
              onClick={() => go(item.id)}
            >
              <span>{item.label}</span>
              {item.count !== undefined && <span className="nav-count">{item.count}</span>}
            </button>
          ))}
        </nav>
      </aside>

      <section className="control-content">
        {notice && <div className="notice success">{notice}</div>}
        {error && <div className="notice error">{error}</div>}

        {restaurants.length === 0 && profile.role === "PLATFORM_ADMIN" ? (
          <div className="empty management-empty">
            <strong>{labels.emptyRestaurants}</strong>
            <button className="primary-action" type="button" onClick={() => begin("restaurant")}>
              {labels.addRestaurant}
            </button>
          </div>
        ) : !selected ? (
          <div className="empty"><strong>{labels.selectRestaurant}</strong></div>
        ) : (
          <Fragment key={selectedId}>
            <div className="section-heading">
              <div className="section-heading-identity">
                <span className="section-heading-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 20V9.5L12 4l8 5.5V20" />
                    <path d="M9.5 20v-6h5v6" />
                  </svg>
                </span>
                <div>
                  <p className="eyebrow">{labels.restaurants}</p>
                  <h2>{selected.name}</h2>
                  <p>{selected.contactEmail || selected.timezone}</p>
                </div>
              </div>
              {profile.role === "PLATFORM_ADMIN" && section === "overview" && (
                <button className="primary-action" type="button" onClick={() => begin("restaurant")}>
                  {labels.addRestaurant}
                </button>
              )}
            </div>

            {section === "overview" && (
              <div className="metric-grid">
                <button type="button" onClick={() => go("branches")}>
                  <span className="metric-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 20V9.5L12 4l8 5.5V20" />
                      <path d="M9.5 20v-6h5v6" />
                    </svg>
                  </span>
                  <strong>{branches.length}</strong>
                  <span>{labels.branches}</span>
                </button>
                <button type="button" onClick={() => go("tables")}>
                  <span className="metric-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3.5" y="7" width="17" height="4" rx="1.2" />
                      <path d="M7 11v7M17 11v7M5 18h4M15 18h4" />
                    </svg>
                  </span>
                  <strong>{tables.length}</strong>
                  <span>{labels.tables}</span>
                </button>
              </div>
            )}

            {(section === "profile" || section === "menu") && (
              <RestaurantOperations
                mode={section}
                restaurant={selected}
                branches={branches}
                locale={locale}
              />
            )}

            {section === "settings" && selected && profile.role !== "SHIFT_MANAGER" && (
              <AdminSettings restaurant={selected} branches={branches} locale={locale} dir={dir} />
            )}

            {section === "theme" && selected && canEditRestaurantTheme(profile.role) && (
              <ThemeSettings restaurant={selected} role={profile.role} />
            )}

            {section === "knowledge" && selected && profile.role !== "SHIFT_MANAGER" && (
              <KnowledgePanel restaurant={selected} branches={branches} locale={locale} actorId={profile.uid} />
            )}

            {section === "conversations" && (
              <ConversationsPanel
                restaurantId={selected.id}
                branchId={profile.role === "SHIFT_MANAGER" ? profile.branchId : undefined}
                tables={tables}
                locale={locale}
                profileUid={profile.uid}
              />
            )}

            {section === "branches" && (
              <ResourceSection title={labels.branches} action={labels.addBranch} onAction={() => begin("branch")}>
                {branches.map((branch) => (
                  <article className="branch-operations-card" key={branch.id}>
                    <div className="branch-operations-heading">
                      <div>
                        <span className={`status-chip ${branch.active && branch.orderingEnabled && branch.kitchenStatus !== "CLOSED" ? "online" : "offline"}`}>
                          {branch.active ? kitchenStatusLabel(branch.kitchenStatus, locale) : labels.disabled}
                        </span>
                        <h3>{branch.name}</h3>
                        <p>{branch.address || branch.timezone} · {dashboardCopy(locale, `${branch.estimatedWaitMinutes} דק׳ המתנה`, `${branch.estimatedWaitMinutes} min wait`, `${branch.estimatedWaitMinutes} мин ожидания`, `${branch.estimatedWaitMinutes} د انتظار`)}</p>
                      </div>
                      <div className="device-actions">
                        <button type="button" onClick={() => requestNavigation(() => onOpenBranch({ restaurantId: branch.restaurantId, branchId: branch.id }))}>{labels.openQueue}</button>
                        <button type="button" onClick={() => requestNavigation(() => onOpenBranch({ restaurantId: branch.restaurantId, branchId: branch.id, tab: "kitchen" }))}>{labels.openKitchen}</button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void submit(
                            () => setBranchActive(getDb(), branch.id, !branch.active),
                            branch.active
                              ? dashboardCopy(locale, "הסניף הושבת.", "Branch disabled.", "Филиал отключён.", "تم إيقاف الفرع.")
                              : dashboardCopy(locale, "הסניף הופעל.", "Branch enabled.", "Филиал включён.", "تم تفعيل الفرع."),
                          )}
                        >
                          {branch.active ? labels.disable : labels.enable}
                        </button>
                      </div>
                    </div>
                    {profile.role === "RESTAURANT_OWNER" && selected ? (
                      <StationPairing allowCreate allowReplace={profile.restaurantIds.includes(selected.id)} key={branch.id} restaurantId={selected.id} branchId={branch.id} locale={locale} />
                    ) : null}
                    <BranchOperationsForm
                      key={`${branch.id}-${branch.orderingEnabled}-${branch.kitchenStatus}-${branch.estimatedWaitMinutes}-${JSON.stringify(branch.weeklyHours)}`}
                      branch={branch}
                      locale={locale}
                      busy={busy}
                      onSave={(patch) => submit(
                        () => updateBranchOperations(getDb(), branch.id, patch),
                        dashboardCopy(locale, "הגדרות הסניף נשמרו.", "Branch operations saved.", "Настройки филиала сохранены.", "تم حفظ إعدادات الفرع."),
                      )}
                    />
                  </article>
                ))}
              </ResourceSection>
            )}

            {section === "tables" && (
              <ResourceSection title={labels.tables} action={labels.addTable} onAction={() => begin("table")} disabled={branches.length === 0}>
                {branches.length === 0 ? <p className="muted-copy">{labels.noBranches}</p> : (
                  <>
                    <label className="field">
                      <span>{labels.branch}</span>
                      <select value={branchValue} onChange={(event) => retainControlledValue(event.currentTarget, branchValue, requestNavigation, setSeatingBranchId)}>
                        {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                      </select>
                    </label>
                    {profile.role === "RESTAURANT_OWNER" && profile.restaurantIds.includes(selectedId) && (
                      <BranchQrPrint key={branchValue} tables={branchTables} locale={locale} />
                    )}
                    <SeatingBoard
                      restaurantId={selectedId}
                      branchId={branchValue}
                      profile={profile}
                      locale={locale}
                      dir={dir}
                      labels={labels}
                      tokenTables={branchTables}
                      onSaveTable={(tableId, settings) => updateTableSettings(getFirebaseFunctions(), tableId, settings)}
                      onDeleteTable={(tableId) => deleteTable(getFirebaseFunctions(), tableId)}
                      onSetActive={(tableId, active) => void submit(
                        () => setTableActive(getDb(), tableId, active),
                        active
                          ? dashboardCopy(locale, "השולחן הופעל.", "Table enabled.", "Стол включён.", "تم تفعيل الطاولة.")
                          : dashboardCopy(locale, "השולחן הושבת.", "Table disabled.", "Стол отключён.", "تم إيقاف الطاولة."),
                      )}
                    />
                  </>
                )}
              </ResourceSection>
            )}

            {section === "team" && (
              <ResourceSection title={labels.team} action={labels.inviteUser} onAction={() => { void refreshInvites(); begin("user"); }}>
                {inviteLink ? <div className="info-panel"><strong>{labels.inviteLink}</strong><p><bdi>{inviteLink}</bdi></p><button type="button" onClick={() => void navigator.clipboard.writeText(inviteLink).then(() => setNotice(labels.entryCopied)).catch(() => setError(labels.entryCopyFailed))}>{labels.entryCopy}</button></div> : null}
                {users.every((user) => user.uid === profile.uid) && invites.length === 0 && <div className="info-panel"><strong>{profile.role === "PLATFORM_ADMIN" ? labels.owner : labels.manager}</strong><p>{labels.inviteHint}</p></div>}
                {invites.map((invite) => (
                  <article className="resource-card" key={invite.id}>
                    <div><h3>{invite.displayName}</h3><p>{invite.email} · {invite.role === "SHIFT_MANAGER" ? labels.manager : labels.owner}{invite.branchId ? ` · ${branchMap.get(invite.branchId)?.name ?? ""}` : ""} · {labels.pendingInvite}</p></div>
                    <div className="device-actions">
                      <button type="button" disabled={busy} onClick={() => void submit(async () => {
                        const resent = await httpsCallable<{ restaurantId: string; inviteId: string }, { token: string }>(getFirebaseFunctions(), "resendStaffInvite")({ restaurantId: selectedId, inviteId: invite.id });
                        setInviteLink(`${window.location.origin}${window.location.pathname}#invite=${resent.data.token}`);
                        await refreshInvites();
                      }, labels.inviteResent)}>{labels.resendInvite}</button>
                      <button type="button" disabled={busy} onClick={() => void submit(async () => {
                        await httpsCallable(getFirebaseFunctions(), "cancelStaffInvite")({ restaurantId: selectedId, inviteId: invite.id });
                        await refreshInvites();
                      }, labels.inviteCancelled)}>{labels.cancelInvite}</button>
                    </div>
                  </article>
                ))}
                {users.map((user) => (
                  <article className="resource-card" key={user.uid}>
                    <div><h3>{user.displayName}</h3><p>{user.email} · {user.role === "SHIFT_MANAGER" ? labels.manager : labels.owner}{user.branchId ? ` · ${branchMap.get(user.branchId)?.name ?? ""}` : ""}</p></div>
                    <span className={`status-chip ${user.active ? "online" : "offline"}`}>{user.active ? labels.entryActive : labels.disabled}</span>
                    <div className="device-actions">
                      {user.role === "SHIFT_MANAGER" ? (
                        <button type="button" disabled={busy} onClick={() => void submit(async () => {
                          await httpsCallable(getFirebaseFunctions(), "changeStaffRole")({ restaurantId: selectedId, uid: user.uid, role: "RESTAURANT_OWNER" });
                          await refreshStaff();
                        }, labels.roleChanged)}>{labels.makeOwner}</button>
                      ) : user.uid !== profile.uid ? (
                        <button type="button" disabled={busy || branches.length === 0} onClick={() => void submit(async () => {
                          await httpsCallable(getFirebaseFunctions(), "changeStaffRole")({ restaurantId: selectedId, uid: user.uid, role: "SHIFT_MANAGER", branchId: branches[0]?.id });
                          await refreshStaff();
                        }, labels.roleChanged)}>{labels.makeManager}</button>
                      ) : null}
                      {user.uid !== profile.uid ? (
                        <button type="button" disabled={busy} onClick={() => void submit(async () => {
                          await httpsCallable(getFirebaseFunctions(), "setStaffActive")({ restaurantId: selectedId, uid: user.uid, active: !user.active });
                          await refreshStaff();
                        }, user.active ? labels.disabled : labels.entryActive)}>{user.active ? labels.disable : labels.enable}</button>
                      ) : null}
                    </div>
                  </article>
                ))}
              </ResourceSection>
            )}

            {section === "audit" && selectedId && (
              <section className="resource-section">
                <div className="resource-section-head"><h2>{dashboardCopy(locale, "ביקורת", "Audit", "Аудит", "التدقيق")}</h2></div>
                <label className="field">
                  <span>{labels.branch}</span>
                  <select value={auditBranchId} onChange={(event) => setAuditBranchId(event.currentTarget.value)}>
                    <option value="">{dashboardCopy(locale, "כל הסניפים", "All branches", "Все филиалы", "كل الفروع")}</option>
                    {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </select>
                </label>
                <AuditHistory restaurantId={selectedId} branchId={auditBranchId || null} locale={locale} />
              </section>
            )}
          </Fragment>
        )}
      </section>

      {form && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => !busy && setForm(null)}>
          <div className="modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            {form === "restaurant" && <RestaurantForm labels={labels} busy={busy} onSubmit={handleRestaurant} onCancel={() => setForm(null)} />}
            {form === "branch" && <BranchForm labels={labels} busy={busy} timezone={selected?.timezone ?? "Asia/Jerusalem"} onSubmit={handleBranch} onCancel={() => setForm(null)} />}
            {form === "table" && <TableForm labels={labels} busy={busy} branches={branches} onSubmit={handleTable} onCancel={() => setForm(null)} />}
            {form === "user" && <UserForm labels={labels} busy={busy} branches={branches} onSubmit={handleUser} onCancel={() => setForm(null)} />}
          </div>
        </div>
      )}
    </div>
  );
}

function ResourceSection({ title, action, onAction, disabled = false, children }: { title: string; action: string; onAction: () => void; disabled?: boolean; children: React.ReactNode }) {
  return <section className="resource-section"><div className="resource-section-head"><h2>{title}</h2><button className="primary-action" type="button" onClick={onAction} disabled={disabled}>+ {action}</button></div><div className="resource-list">{children}</div></section>;
}

const WEEK_DAYS: Array<{ key: keyof WeeklyOperatingHours; he: string; en: string; ru: string; ar: string }> = [
  { key: "sun", he: "א׳", en: "Sun", ru: "Вс", ar: "الأحد" },
  { key: "mon", he: "ב׳", en: "Mon", ru: "Пн", ar: "الاثنين" },
  { key: "tue", he: "ג׳", en: "Tue", ru: "Вт", ar: "الثلاثاء" },
  { key: "wed", he: "ד׳", en: "Wed", ru: "Ср", ar: "الأربعاء" },
  { key: "thu", he: "ה׳", en: "Thu", ru: "Чт", ar: "الخميس" },
  { key: "fri", he: "ו׳", en: "Fri", ru: "Пт", ar: "الجمعة" },
  { key: "sat", he: "ש׳", en: "Sat", ru: "Сб", ar: "السبت" },
];

function BranchOperationsForm({ branch, locale, busy, onSave }: {
  branch: BranchProfile;
  locale: Locale;
  busy: boolean;
  onSave: (patch: {
    orderingEnabled: boolean;
    kitchenStatus: KitchenStatus;
    estimatedWaitMinutes: number;
    weeklyHours: WeeklyOperatingHours;
  }) => Promise<void>;
}) {
  const copy = (hebrew: string, english: string, russian: string, arabic: string) => (
    locale === "he" ? hebrew : locale === "ru" ? russian : locale === "ar" ? arabic : english
  );
  return (
    <form
      className="branch-operations-form"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const weeklyHours = Object.fromEntries(WEEK_DAYS.map(({ key }) => {
          const open = String(data.get(`${key}Open`) ?? "");
          const close = String(data.get(`${key}Close`) ?? "");
          return [key, open && close ? [{ open, close }] : []];
        })) as WeeklyOperatingHours;
        void onSave({
          orderingEnabled: data.get("orderingEnabled") === "on",
          kitchenStatus: String(data.get("kitchenStatus")) as KitchenStatus,
          estimatedWaitMinutes: Number(data.get("estimatedWaitMinutes") ?? 0),
          weeklyHours,
        });
      }}
    >
      <div className="branch-operations-controls">
        <label className="checkbox-field"><input name="orderingEnabled" type="checkbox" defaultChecked={branch.orderingEnabled} />{copy("קבלת הזמנות", "Accept orders", "Принимать заказы", "قبول الطلبات")}</label>
        <Field label={copy("מצב מטבח", "Kitchen status", "Статус кухни", "حالة المطبخ")}>
          <select name="kitchenStatus" defaultValue={branch.kitchenStatus}>
            <option value="OPEN">{copy("פתוח", "Open", "Открыто", "مفتوح")}</option>
            <option value="BUSY">{copy("עמוס", "Busy", "Занято", "مشغول")}</option>
            <option value="PAUSED">{copy("מושהה", "Paused", "Приостановлено", "متوقف")}</option>
            <option value="CLOSED">{copy("סגור", "Closed", "Закрыто", "مغلق")}</option>
          </select>
        </Field>
        <Field label={copy("זמן המתנה נוסף (דקות)", "Extra wait (minutes)", "Доп. ожидание (минуты)", "انتظار إضافي (دقائق)")}>
          <input name="estimatedWaitMinutes" type="number" min="0" defaultValue={branch.estimatedWaitMinutes} />
        </Field>
      </div>
      <div className="weekly-hours-grid">
        {WEEK_DAYS.map(({ key, he: heLabel, en, ru, ar }) => {
          const first = branch.weeklyHours[key]?.[0];
          return (
            <div className="weekly-hours-row" key={key}>
              <strong>{locale === "he" ? heLabel : locale === "ru" ? ru : locale === "ar" ? ar : en}</strong>
              <input aria-label={`${locale === "he" ? heLabel : locale === "ru" ? ru : locale === "ar" ? ar : en} ${copy("פתיחה", "open", "открытие", "فتح")}`} name={`${key}Open`} type="time" defaultValue={first?.open ?? ""} />
              <span>–</span>
              <input aria-label={`${locale === "he" ? heLabel : locale === "ru" ? ru : locale === "ar" ? ar : en} ${copy("סגירה", "close", "закрытие", "إغلاق")}`} name={`${key}Close`} type="time" defaultValue={first?.close ?? ""} />
            </div>
          );
        })}
      </div>
      <p className="muted-copy">{copy("ריק = אין שעות שירות מוגדרות לאותו יום. בפיילוט נשמר חלון שירות אחד לכל יום.", "Blank means no service hours configured for that day. Pilot supports one service window per day.", "Пусто — часы обслуживания на этот день не заданы. Пилот поддерживает одно окно в день.", "الفراغ يعني عدم تحديد ساعات خدمة لذلك اليوم. يدعم التجريب نافذة خدمة واحدة في اليوم.")}</p>
      <button type="submit" disabled={busy}>{copy("שמירת תפעול סניף", "Save branch operations", "Сохранить работу филиала", "حفظ تشغيل الفرع")}</button>
    </form>
  );
}

interface BasicFormProps { labels: ReturnType<typeof platformLabels>; busy: boolean; onCancel: () => void; }
function FormActions({ labels, busy, onCancel }: BasicFormProps) { return <div className="form-actions"><button type="button" onClick={onCancel}>{labels.cancel}</button><button className="primary-action" type="submit" disabled={busy}>{busy ? "…" : labels.create}</button></div>; }

function RestaurantForm({ labels, busy, onSubmit, onCancel }: BasicFormProps & { onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) { return <form onSubmit={onSubmit}><h2>{labels.addRestaurant}</h2><Field label={labels.restaurantName}><input name="name" required /></Field><Field label={labels.contactEmail}><input name="contactEmail" type="email" /></Field><Field label={labels.phone}><input name="phone" /></Field><Field label={labels.timezone}><input name="timezone" defaultValue="Asia/Jerusalem" required /></Field><FormActions labels={labels} busy={busy} onCancel={onCancel} /></form>; }
function BranchForm({ labels, busy, timezone, onSubmit, onCancel }: BasicFormProps & { timezone: string; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) { return <form onSubmit={onSubmit}><h2>{labels.addBranch}</h2><Field label={labels.branchName}><input name="name" required /></Field><Field label={labels.address}><input name="address" /></Field><Field label={labels.timezone}><input name="timezone" defaultValue={timezone} required /></Field><FormActions labels={labels} busy={busy} onCancel={onCancel} /></form>; }
function TableForm({ labels, busy, branches, onSubmit, onCancel }: BasicFormProps & { branches: BranchProfile[]; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const { locale } = useI18n();
  const [area, setArea] = useState("");
  const areaCopy = customAreaLabels(locale);
  return (
    <form onSubmit={onSubmit}>
      <h2>{labels.addTable}</h2>
      <Field label={labels.branch}><select name="branchId" required>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>
      <TableSettingsFields locale={locale} tableLabel={labels.tableLabel} />
      <Field label={labels.areaInside}>
        <select name="area" value={area} onChange={(event) => setArea(event.target.value)}>
          <option value="">{labels.areaUnspecified}</option>
          <option value="INSIDE">{labels.areaInside}</option>
          <option value="PATIO">{labels.areaPatio}</option>
          <option value="CUSTOM">{areaCopy.custom}</option>
        </select>
      </Field>
      {area === "CUSTOM" ? <Field label={areaCopy.name}><input name="customArea" required maxLength={40} pattern={".*\\S.*"} /></Field> : null}
      <FormActions labels={labels} busy={busy} onCancel={onCancel} />
    </form>
  );
}
function UserForm({ labels, busy, branches, onSubmit, onCancel }: BasicFormProps & { branches: BranchProfile[]; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const [role, setRole] = useState<RestaurantRole>("RESTAURANT_OWNER");
  const needsBranch = role === "SHIFT_MANAGER";
  return (
    <form onSubmit={onSubmit}>
      <h2>{labels.inviteUser}</h2>
      <Field label={labels.role}>
        <select name="role" value={role} onChange={(event) => setRole(event.target.value as RestaurantRole)}>
          <option value="RESTAURANT_OWNER">{labels.owner}</option>
          <option value="SHIFT_MANAGER">{labels.manager}</option>
        </select>
      </Field>
      <Field label={labels.displayName}><input name="displayName" required /></Field>
      <Field label={labels.email}><input name="email" type="email" required /></Field>
      {needsBranch ? <Field label={labels.branch}><select name="branchId" required>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field> : null}
      <FormActions labels={labels} busy={busy} onCancel={onCancel} />
    </form>
  );
}

function BranchQrPrint({ tables, locale }: { tables: TableProfile[]; locale: Locale }) {
  const [sheet, setSheet] = useState<Array<{ id: string; label: string; svg: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const labels = platformLabels(locale);
  const active = tables.filter((table) => table.active && table.publicTokenState === "ACTIVE" && table.publicToken);
  const title = dashboardCopy(locale, "הדפסת כל הקודים הפעילים", "Print all active QR codes", "Печать всех активных QR-кодов", "طباعة كل رموز QR النشطة");
  const pdfTitle = dashboardCopy(locale, "הורדת כל הקודים כ־PDF", "Download all QR codes as PDF", "Скачать все коды в PDF", "تنزيل كل الرموز كملف PDF");
  const svgTitle = dashboardCopy(locale, "הורדת כל הקודים כ־SVG", "Download all QR codes as SVG", "Скачать все коды в SVG", "تنزيل كل الرموز كملف SVG");
  useEffect(() => {
    if (!sheet) return;
    try {
      window.print();
    } finally {
      setSheet(null);
      setBusy(false);
    }
  }, [sheet]);

  async function collect() {
    return Promise.all(active.map(async (table) => {
      const url = guestTableEntryUrl(window.location.origin, table.publicToken ?? "");
      if (!url) throw new Error(labels.entryFailed);
      return { id: table.id, label: table.label, svg: await entryQrSvg(url) };
    }));
  }

  async function prepare() {
    setFailed(false);
    setBusy(true);
    try {
      const rows = await collect();
      document.querySelectorAll(".table-entry-sheet.is-print-target").forEach((node) => node.classList.remove("is-print-target"));
      setSheet(rows);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  async function downloadAll(kind: "pdf" | "svg") {
    setFailed(false);
    setBusy(true);
    try {
      const rows = await collect();
      if (kind === "pdf") {
        const bytes = await tableQrPdf(rows.map((row) => ({ title: `${labels.table} ${row.label}`, svg: row.svg })));
        downloadBytes("table-qr-codes.pdf", bytes, "application/pdf");
      } else {
        const svg = tableQrSheetSvg(rows.map((row) => ({ title: `${labels.table} ${row.label}`, svg: row.svg })));
        downloadBytes("table-qr-codes.svg", new TextEncoder().encode(svg), "image/svg+xml");
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="secondary-action" disabled={!active.length || busy} onClick={() => void prepare()}>
        {busy ? labels.entryWorking : title} ({active.length})
      </button>
      <button type="button" className="secondary-action" disabled={!active.length || busy} onClick={() => void downloadAll("pdf")}>
        {pdfTitle} ({active.length})
      </button>
      <button type="button" className="secondary-action" disabled={!active.length || busy} onClick={() => void downloadAll("svg")}>
        {svgTitle} ({active.length})
      </button>
      {failed && <p className="table-entry-error" role="alert">{labels.entryFailed}</p>}
      {sheet && createPortal(
        <div className="table-entry-sheet is-print-target">
          {sheet.map((row) => (
            <section key={row.id} style={{ breakInside: "avoid" }}>
              <h3>{labels.table} {row.label}</h3>
              <div className="table-entry-qr" dangerouslySetInnerHTML={{ __html: row.svg }} />
            </section>
          ))}
        </div>, document.body,
      )}
    </>
  );
}
