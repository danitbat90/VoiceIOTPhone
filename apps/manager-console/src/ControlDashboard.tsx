import { StationPairing } from "./StationPairing";
import {
  createBranch,
  createRestaurant,
  createTable,
  createUserProfile,
  guestTableEntryUrl,
  setBranchActive,
  setTableActive,
  setUserActive,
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
import { Fragment, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { entryQrSvg } from "./entryQr";
import { getDb, provisionAuthUser } from "./firebase";
import { retainControlledValue, useRequestNavigation } from "./navigationGuard";
import { platformLabels } from "./platformLabels";
import { RestaurantOperations } from "./RestaurantOperations";
import { ConversationsPanel } from "./ConversationsPanel";
import { KnowledgePanel } from "./KnowledgePanel";
import { SeatingBoard } from "./SeatingBoard";
import { AdminSettings } from "./AdminSettings";
import { ThemeSettings } from "./ThemeSettings";
import { useRestaurantThemeId } from "./useRestaurantTheme";

type Section = "overview" | "profile" | "menu" | "settings" | "conversations" | "knowledge" | "branches" | "tables" | "theme" | "team";
type FormKind = "restaurant" | "branch" | "table" | "user" | null;
type RestaurantRole = "RESTAURANT_OWNER" | "SHIFT_MANAGER";

interface Props {
  profile: UserProfile;
  onOpenBranch: (target: { restaurantId: string; branchId: string; tab?: "kitchen" }) => void;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function ControlDashboard({ profile, onOpenBranch }: Props) {
  const { locale, dir, t } = useI18n();
  const labels = platformLabels(locale);
  const requestNavigation = useRequestNavigation();
  const [restaurants, setRestaurants] = useState<RestaurantProfile[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [branchRows, setBranches] = useState<BranchProfile[]>([]);
  const [tableRows, setTables] = useState<TableProfile[]>([]);
  const [seatingBranchId, setSeatingBranchId] = useState("");
  const [userRows, setUsers] = useState<UserProfile[]>([]);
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
        setSelectedId((current) =>
          current && rows.some((row) => row.id === current) ? current : (rows[0]?.id ?? ""),
        );
      },
      (err) => setError(err.message),
    );
  }, [profile]);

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

  useEffect(() => {
    if (!selectedId) {
      setUsers([]);
      return;
    }
    return subscribeRestaurantUsers(
      getDb(),
      profile,
      selectedId,
      setUsers,
      (err) => setError(err.message),
    );
  }, [profile, selectedId]);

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
      setError(err instanceof Error ? err.message : "Unable to save the change.");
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
      await createTable(getDb(), {
        restaurantId: selectedId,
        branchId: String(data.get("branchId") ?? ""),
        label: String(data.get("label") ?? "").trim(),
        area: area === "INSIDE" || area === "PATIO" ? area : null,
      });
    });
  }

  async function handleUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const role = data.get("role");
    if (role !== "SHIFT_MANAGER" && !(role === "RESTAURANT_OWNER" && profile.role === "PLATFORM_ADMIN")) return;
    const branchId = role === "SHIFT_MANAGER" ? String(data.get("branchId") ?? "") : null;
    if (role === "SHIFT_MANAGER" && !branches.some((branch) => branch.id === branchId)) return;
    const email = String(data.get("email") ?? "").trim().toLowerCase();
    const temporaryPassword = String(data.get("password") ?? "");
    setBusy(true);
    setError(null);
    const provisioned = await provisionAuthUser(email, temporaryPassword).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Unable to create the login.");
      return null;
    });
    if (!provisioned) {
      setBusy(false);
      return;
    }
    try {
      await createUserProfile(getDb(), {
        uid: provisioned.uid,
        role,
        displayName: String(data.get("displayName") ?? "").trim(),
        email,
        restaurantIds: role === "RESTAURANT_OWNER" ? [selectedId] : [],
        restaurantId: role === "SHIFT_MANAGER" ? selectedId : null,
        branchId,
      });
      await provisioned.complete();
      setNotice(labels.userCreated);
      setForm(null);
    } catch (err) {
      await provisioned.rollback();
      setError(err instanceof Error ? err.message : "Unable to create the user profile.");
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
    { id: "profile", label: locale === "he" ? "פרופיל המסעדה" : "Restaurant profile" },
    ...(profile.role === "SHIFT_MANAGER" ? [] : [{ id: "settings" as const, label: locale === "ru" ? "Настройки" : locale === "he" ? "הגדרות" : "Settings" }]),
    { id: "menu", label: locale === "he" ? "תפריטים ומנות" : "Menus & dishes" },
    ...(canEditRestaurantTheme(profile.role) ? [{ id: "theme" as const, label: t.themeSection }] : []),
    { id: "conversations", label: locale === "he" ? "שיחות" : "Conversations" },
    ...(profile.role === "SHIFT_MANAGER" ? [] : [{ id: "knowledge" as const, label: locale === "he" ? "Knowledge Base / AI" : "Knowledge Base / AI" }]),
    { id: "branches", label: labels.branches, count: branches.length },
    { id: "tables", label: labels.tables, count: tables.length },
    { id: "team", label: labels.team, count: users.length },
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
              <AdminSettings restaurant={selected} locale={locale} dir={dir} />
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
                          {branch.active ? branch.kitchenStatus : labels.disabled}
                        </span>
                        <h3>{branch.name}</h3>
                        <p>{branch.address || branch.timezone} · {branch.estimatedWaitMinutes} min wait</p>
                      </div>
                      <div className="device-actions">
                        <button type="button" onClick={() => requestNavigation(() => onOpenBranch({ restaurantId: branch.restaurantId, branchId: branch.id }))}>{labels.openQueue}</button>
                        <button type="button" onClick={() => requestNavigation(() => onOpenBranch({ restaurantId: branch.restaurantId, branchId: branch.id, tab: "kitchen" }))}>{labels.openKitchen}</button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void submit(
                            () => setBranchActive(getDb(), branch.id, !branch.active),
                            locale === "he"
                              ? (branch.active ? "הסניף הושבת." : "הסניף הופעל.")
                              : (branch.active ? "Branch disabled." : "Branch enabled."),
                          )}
                        >
                          {branch.active ? labels.disable : labels.enable}
                        </button>
                      </div>
                    </div>
                    {profile.role === "RESTAURANT_OWNER" && selected ? (
                      <StationPairing restaurantId={selected.id} branchId={branch.id} locale={locale} />
                    ) : null}
                    <BranchOperationsForm
                      key={`${branch.id}-${branch.orderingEnabled}-${branch.kitchenStatus}-${branch.estimatedWaitMinutes}-${JSON.stringify(branch.weeklyHours)}`}
                      branch={branch}
                      locale={locale}
                      busy={busy}
                      onSave={(patch) => submit(
                        () => updateBranchOperations(getDb(), branch.id, patch),
                        locale === "he" ? "הגדרות הסניף נשמרו." : "Branch operations saved.",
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
                      onSetActive={(tableId, active) => void submit(
                        () => setTableActive(getDb(), tableId, active),
                        locale === "he" ? (active ? "השולחן הופעל." : "השולחן הושבת.") : (active ? "Table enabled." : "Table disabled."),
                      )}
                    />
                  </>
                )}
              </ResourceSection>
            )}

            {section === "team" && (
              <ResourceSection title={labels.team} action={labels.addUser} onAction={() => begin("user")} disabled={branches.length === 0 && profile.role !== "PLATFORM_ADMIN"}>
                {users.every((user) => user.uid === profile.uid) && <div className="info-panel"><strong>{profile.role === "PLATFORM_ADMIN" ? labels.owner : labels.manager}</strong><p>{profile.role === "PLATFORM_ADMIN" ? "Create an owner for this restaurant or a manager for one of its branches." : "Create shift-manager access for a branch in this restaurant."}</p></div>}
                {users.map((user) => (
                  <article className="resource-card" key={user.uid}>
                    <div><h3>{user.displayName}</h3><p>{user.email} · {user.role === "SHIFT_MANAGER" ? labels.manager : labels.owner}{user.branchId ? ` · ${branchMap.get(user.branchId)?.name ?? ""}` : ""}</p></div>
                    <span className={`status-chip ${user.active ? "online" : "offline"}`}>{user.active ? labels.entryActive : labels.disabled}</span>
                    {user.role === "SHIFT_MANAGER" && <button type="button" disabled={busy} onClick={() => void submit(() => setUserActive(getDb(), user.uid, !user.active), user.active ? labels.disabled : labels.entryActive)}>{user.active ? labels.disable : labels.enable}</button>}
                  </article>
                ))}
              </ResourceSection>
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
            {form === "user" && <UserForm labels={labels} busy={busy} profile={profile} branches={branches} onSubmit={handleUser} onCancel={() => setForm(null)} />}
          </div>
        </div>
      )}
    </div>
  );
}

function ResourceSection({ title, action, onAction, disabled = false, children }: { title: string; action: string; onAction: () => void; disabled?: boolean; children: React.ReactNode }) {
  return <section className="resource-section"><div className="resource-section-head"><h2>{title}</h2><button className="primary-action" type="button" onClick={onAction} disabled={disabled}>+ {action}</button></div><div className="resource-list">{children}</div></section>;
}

const WEEK_DAYS: Array<{ key: keyof WeeklyOperatingHours; he: string; en: string }> = [
  { key: "sun", he: "א׳", en: "Sun" },
  { key: "mon", he: "ב׳", en: "Mon" },
  { key: "tue", he: "ג׳", en: "Tue" },
  { key: "wed", he: "ד׳", en: "Wed" },
  { key: "thu", he: "ה׳", en: "Thu" },
  { key: "fri", he: "ו׳", en: "Fri" },
  { key: "sat", he: "ש׳", en: "Sat" },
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
  const he = locale === "he";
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
        <label className="checkbox-field"><input name="orderingEnabled" type="checkbox" defaultChecked={branch.orderingEnabled} />{he ? "קבלת הזמנות" : "Accept orders"}</label>
        <Field label={he ? "מצב מטבח" : "Kitchen status"}>
          <select name="kitchenStatus" defaultValue={branch.kitchenStatus}>
            <option value="OPEN">OPEN</option>
            <option value="BUSY">BUSY</option>
            <option value="PAUSED">PAUSED</option>
            <option value="CLOSED">CLOSED</option>
          </select>
        </Field>
        <Field label={he ? "זמן המתנה נוסף (דקות)" : "Extra wait (minutes)"}>
          <input name="estimatedWaitMinutes" type="number" min="0" defaultValue={branch.estimatedWaitMinutes} />
        </Field>
      </div>
      <div className="weekly-hours-grid">
        {WEEK_DAYS.map(({ key, he: heLabel, en }) => {
          const first = branch.weeklyHours[key]?.[0];
          return (
            <div className="weekly-hours-row" key={key}>
              <strong>{he ? heLabel : en}</strong>
              <input aria-label={`${key} open`} name={`${key}Open`} type="time" defaultValue={first?.open ?? ""} />
              <span>–</span>
              <input aria-label={`${key} close`} name={`${key}Close`} type="time" defaultValue={first?.close ?? ""} />
            </div>
          );
        })}
      </div>
      <p className="muted-copy">{he ? "ריק = אין שעות שירות מוגדרות לאותו יום. בפיילוט נשמר חלון שירות אחד לכל יום." : "Blank means no service hours configured for that day. Pilot supports one service window per day."}</p>
      <button type="submit" disabled={busy}>{he ? "שמירת תפעול סניף" : "Save branch operations"}</button>
    </form>
  );
}

interface BasicFormProps { labels: ReturnType<typeof platformLabels>; busy: boolean; onCancel: () => void; }
function FormActions({ labels, busy, onCancel }: BasicFormProps) { return <div className="form-actions"><button type="button" onClick={onCancel}>{labels.cancel}</button><button className="primary-action" type="submit" disabled={busy}>{busy ? "…" : labels.create}</button></div>; }

function RestaurantForm({ labels, busy, onSubmit, onCancel }: BasicFormProps & { onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) { return <form onSubmit={onSubmit}><h2>{labels.addRestaurant}</h2><Field label={labels.restaurantName}><input name="name" required /></Field><Field label={labels.contactEmail}><input name="contactEmail" type="email" /></Field><Field label={labels.phone}><input name="phone" /></Field><Field label={labels.timezone}><input name="timezone" defaultValue="Asia/Jerusalem" required /></Field><FormActions labels={labels} busy={busy} onCancel={onCancel} /></form>; }
function BranchForm({ labels, busy, timezone, onSubmit, onCancel }: BasicFormProps & { timezone: string; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) { return <form onSubmit={onSubmit}><h2>{labels.addBranch}</h2><Field label={labels.branchName}><input name="name" required /></Field><Field label={labels.address}><input name="address" /></Field><Field label={labels.timezone}><input name="timezone" defaultValue={timezone} required /></Field><FormActions labels={labels} busy={busy} onCancel={onCancel} /></form>; }
function TableForm({ labels, busy, branches, onSubmit, onCancel }: BasicFormProps & { branches: BranchProfile[]; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) {
  return (
    <form onSubmit={onSubmit}>
      <h2>{labels.addTable}</h2>
      <Field label={labels.branch}><select name="branchId" required>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>
      <Field label={labels.tableLabel}><input name="label" required /></Field>
      <Field label={labels.areaInside}>
        <select name="area" defaultValue="">
          <option value="">{labels.areaUnspecified}</option>
          <option value="INSIDE">{labels.areaInside}</option>
          <option value="PATIO">{labels.areaPatio}</option>
        </select>
      </Field>
      <FormActions labels={labels} busy={busy} onCancel={onCancel} />
    </form>
  );
}
function UserForm({ labels, busy, profile, branches, onSubmit, onCancel }: BasicFormProps & { profile: UserProfile; branches: BranchProfile[]; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const [role, setRole] = useState<RestaurantRole>(profile.role === "PLATFORM_ADMIN" ? "RESTAURANT_OWNER" : "SHIFT_MANAGER");
  const needsBranch = role === "SHIFT_MANAGER";
  return (
    <form onSubmit={onSubmit}>
      <h2>{labels.addUser}</h2>
      <Field label={labels.role}>
        <select name="role" value={role} onChange={(event) => setRole(event.target.value as RestaurantRole)}>
          {profile.role === "PLATFORM_ADMIN" ? <option value="RESTAURANT_OWNER">{labels.owner}</option> : null}
          <option value="SHIFT_MANAGER">{labels.manager}</option>
        </select>
      </Field>
      <Field label={labels.displayName}><input name="displayName" required /></Field>
      <Field label={labels.email}><input name="email" type="email" required /></Field>
      <Field label={labels.temporaryPassword}><input name="password" type="password" minLength={12} required /></Field>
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
  const title = locale === "he" ? "הדפסת כל הקודים הפעילים" : locale === "ru" ? "Печать всех активных QR-кодов" : "Print all active QR codes";
  useEffect(() => {
    if (!sheet) return;
    try {
      window.print();
    } finally {
      setSheet(null);
      setBusy(false);
    }
  }, [sheet]);

  async function prepare() {
    setFailed(false);
    setBusy(true);
    try {
      const rows = await Promise.all(active.map(async (table) => {
        const url = guestTableEntryUrl(window.location.origin, table.publicToken ?? "");
        if (!url) throw new Error(labels.entryFailed);
        return { id: table.id, label: table.label, svg: await entryQrSvg(url) };
      }));
      document.querySelectorAll(".table-entry-sheet.is-print-target").forEach((node) => node.classList.remove("is-print-target"));
      setSheet(rows);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="secondary-action" disabled={!active.length || busy} onClick={() => void prepare()}>
        {busy ? labels.entryWorking : title} ({active.length})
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
