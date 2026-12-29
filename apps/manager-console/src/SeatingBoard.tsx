import {
  addWaitlistEntry,
  clearTable,
  customTableArea,
  type TableArea,
  getSeatingBoard,
  guestLimitChangeAllowed,
  mayEditFloorPlan,
  mayManageTableEntry,
  maySeatParty,
  moveTable,
  openTableSession,
  removeWaitlistEntry,
  saveFloorPlan,
  seatWaitlistParty,
  updateTableGuestLimit,
  type FloorPlanTableUpdate,
  type MoveTableInput,
  type SeatingBoardSnapshot,
  type SeatingTableView,
  type SeatingVisualStatus,
  type TableProfile,
  type TableSettings,
  type UserProfile,
  type WaitlistEntryView,
} from "@voice-iot-waiter/firebase-data";
import type { Locale } from "@voice-iot-waiter/i18n";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { changedFloorPlacements, draftsFromTables, positionFromPointer, type FloorDraft } from "./floorPlan";
import { useUnsavedNavigationGuard } from "./navigationGuard";
import { TableSettingsFields, tableSettingsFromForm, tableSettingsLabels, customAreaLabels } from "./TableSettingsFields";
import { TableEntryCard } from "./TableEntryCard";
import { getFirebaseFunctions } from "./firebase";
import type { PlatformLabels } from "./platformLabels";
import { seatingLabels } from "./seatingLabels";
import { statusLabel } from "./floorStatus";
import type { FloorDetail } from "./FloorPanel";

type AreaTab = TableArea | "UNASSIGNED";

const visitUnavailable: Record<Locale, string> = {
  en: "Visit unavailable. Contact the shift manager.",
  fr: "Visite indisponible. Contactez le responsable de service.",
  es: "Visita no disponible. Contacta con el responsable del turno.",
  he: "הביקור לא זמין. פנו למנהל המשמרת.",
  ar: "الزيارة غير متاحة. تواصل مع مدير الوردية.",
  ru: "Визит недоступен. Обратитесь к менеджеру смены.",
};

const unpaidBill: Record<Locale, string> = {
  en: "Unpaid bill",
  fr: "Addition impayée",
  es: "Cuenta pendiente",
  he: "חשבון לא שולם",
  ar: "فاتورة غير مدفوعة",
  ru: "Счёт не оплачен",
};

const unplacedFallback: Record<Locale, string> = {
  en: "These tables have no saved floor position, so they are listed below the map.",
  fr: "Ces tables n'ont pas de position enregistrée, elles sont listées sous le plan.",
  es: "Estas mesas no tienen una posición guardada, así que aparecen debajo del plano.",
  he: "לשולחנות האלה אין מיקום שמור, ולכן הם מופיעים מתחת למפה.",
  ar: "هذه الطاولات بلا موضع محفوظ، لذلك تظهر أسفل المخطط.",
  ru: "У этих столов нет сохранённой позиции, поэтому они показаны под картой.",
};

function boardLabels(locale: Locale): ReturnType<typeof seatingLabels> {
  const copy = seatingLabels(locale);
  if (locale !== "ru") return copy;
  return {
    ...copy,
    title: "Рассадка", intro: "Выберите стол для посадки гостей, просмотра списка или уборки.",
    inside: "Зал", patio: "Терраса", unassigned: "Без зоны",
    layoutMissing: "Позиции столов ещё не заданы. Столы показаны сеткой.",
    emptyArea: "В этой зоне нет столов.", legend: "Состояние столов",
    status: { FREE: "Свободен", SEATED: "Занят", PAYING: "Оплата", NEEDS_CLEARING: "Нужна уборка", NEEDS_ATTENTION: "Нужно внимание" },
    joined: "Подключились", guests: "За столом", limit: "Лимит гостей", seatedFor: "Время за столом",
    minutes: "мин", balance: "Остаток", paid: "Оплачено", orders: "Открытые заказы", noBill: "Счёта пока нет",
    open: "Открыть стол", seatedGuests: "Количество гостей", saveLimit: "Сохранить лимит",
    closeSession: "Закрыть стол", closeConfirm: "Закрыть этот стол?", clear: "Стол убран",
    clearUnpaid: "Есть неоплаченный остаток.", move: "Пересадить",
    details: "Информация о столе", guestLink: "Ссылка для гостей", waitlist: "Очередь",
    waitlistHostess: "Только хостес может менять очередь.", addParty: "Добавить в очередь",
    guestName: "Имя гостя", partySize: "Человек", phone: "Телефон", notes: "Заметки",
    waiting: "Ожидают", remove: "Удалить", seat: "Посадить", seatHint: "Выберите свободный стол",
    seating: "Рассадка…", noWait: "Никто не ожидает.", selectFree: "Выберите свободный стол.",
    inactive: "Стол отключён.", denied: "Недостаточно прав.", failed: "Действие не выполнено.",
    full: "Нет свободных мест.", keptWaitlist: "Стол не открыт. Гости остались в очереди.",
    opened: "Стол открыт.", cleared: "Стол убран.", closed: "Стол закрыт.", limitSaved: "Лимит сохранён.",
    unnamedGuest: "Гость", loading: "Загрузка зала…", refreshStale: "Не удалось обновить зал. Данные могут быть устаревшими.",
    alreadyOpen: "Стол уже открыт.", currentLimit: "Текущий лимит:", noGuestLimit: "Лимит не задан.",
    balanceBlocksClose: "Остаток не оплачен. Обратитесь к менеджеру.", ordersBlockClose: "Есть открытые заказы.",
    closeNeedsManager: "Обратитесь к менеджеру для закрытия стола.", alreadySeating: "Гостей уже рассаживают.",
    waitlistKeptOpen: "Стол уже открыт. Гости остались в очереди.", seatIncomplete: "Проверьте стол и очередь.",
    editFloor: "Изменить план", saveLayout: "Сохранить", cancelEdit: "Отмена", unsaved: "Есть изменения",
    editingBanner: "Перетащите столы и сохраните план.", discardLayout: "Отменить изменения плана?",
    layoutSaved: "План сохранён.", layoutInvalid: "Ошибка размещения. План не сохранён.",
    assignArea: "Зона", unplaced: "Перетащите стол на план.", leaveTitle: "План не сохранён",
    leaveMessage: "Выйти без сохранения изменений?", leaveStay: "Продолжить", leaveDiscard: "Выйти без сохранения",
  };
}

type TablePreview = Pick<FloorDetail, "orders" | "tasks" | "participants">;

export interface SeatingServices {
  loadPreview: (sessionId: string) => Promise<TablePreview>;
  load: (input: { restaurantId: string; branchId: string }) => Promise<SeatingBoardSnapshot>;
  openTable: (input: { tableId: string; guestLimit: number }) => Promise<{ sessionId: string; sessionCreated: boolean; guestLimit?: number | null }>;
  updateLimit: (input: { tableId: string; guestLimit: number }) => Promise<unknown>;
  closeSession: (input: { sessionId: string }) => Promise<unknown>;
  clearTable: (input: Parameters<typeof clearTable>[1]) => Promise<unknown>;
  moveTable: (input: MoveTableInput) => Promise<unknown>;
  addWaitlist: (input: { restaurantId: string; branchId: string; guestName: string; partySize: number; phone?: string; notes?: string }) => Promise<unknown>;
  removeWaitlist: (input: { entryId: string }) => Promise<unknown>;
  seatWaitlist: (input: { entryId: string; tableId: string }) => Promise<{
    sessionCreated?: boolean;
    entryRemoved?: boolean;
    entryRetained?: boolean;
    guestLimit?: number | null;
    outcome?: "SEATED" | "TABLE_ALREADY_OPEN";
  }>;
  saveLayout: (input: { branchId: string; tables: FloorPlanTableUpdate[] }) => Promise<unknown>;
  confirm: (message: string) => boolean;
}

function GuestDishes({ detail, locale }: { detail: TablePreview; locale: Locale }) {
  const guests = new Map((detail.participants ?? []).map(person => [person.participantId, person.displayName]));
  const dishes = new Map<string, Array<{ key: string; name: string; quantity: number; status: string }>>();
  for (const order of detail.orders) {
    if (order.status === "CANCELLED") continue;
    const id = order.shared ? "" : order.guestId ?? order.orderId;
    if (!guests.has(id)) guests.set(id, order.guestName ?? "");
    const rows = dishes.get(id) ?? [];
    for (const line of order.lines) {
      const quantity = line.quantity - (line.quantityCancelled ?? 0);
      if (quantity <= 0) continue;
      const task = detail.tasks.find(row => row.orderId === order.orderId && row.orderComponentId === line.lineId);
      rows.push({ key: order.orderId + "/" + line.lineId, name: line.name, quantity, status: task?.status ?? order.status });
    }
    dishes.set(id, rows);
  }
  const shared = { en: "For the table", he: "לשולחן", ar: "للطاولة", ru: "На стол", es: "Para la mesa", fr: "Pour la table" };
  return <ul className="floor-lines seating-dishes">
    {[...guests].map(([id, name]) => <li key={id}>
      <strong><bdi>{id ? name || boardLabels(locale).unnamedGuest : shared[locale]}</bdi></strong>
      <ul>{dishes.get(id)?.map(row => <li key={row.key}>
        {row.quantity} × {row.name} · {statusLabel(row.status, locale)}
      </li>)}</ul>
    </li>)}
  </ul>;
}

function defaultServices(): SeatingServices {
  const functions = () => getFirebaseFunctions();
  return {
    load: (input) => getSeatingBoard(functions(), input),
    loadPreview: async (sessionId) => {
      const { httpsCallable } = await import("firebase/functions");
      const { data } = await httpsCallable<{ sessionId: string }, FloorDetail>(functions(), "getTableFloor")({ sessionId });
      return { participants: data.participants, orders: data.orders, tasks: data.tasks };
    },
    openTable: (input) => openTableSession(functions(), input),
    updateLimit: (input) => updateTableGuestLimit(functions(), input),
    closeSession: async (input) => {
      const { httpsCallable } = await import("firebase/functions");
      await httpsCallable(functions(), "closeTableSession")({ sessionId: input.sessionId, mode: "NORMAL" });
    },
    clearTable: (input) => clearTable(functions(), input),
    moveTable: (input) => moveTable(functions(), input),
    addWaitlist: (input) => addWaitlistEntry(functions(), input),
    removeWaitlist: (input) => removeWaitlistEntry(functions(), input),
    seatWaitlist: (input) => seatWaitlistParty(functions(), input),
    saveLayout: (input) => saveFloorPlan(functions(), input),
    confirm: (message) => window.confirm(message),
  };
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error && "code" in error && typeof error.code === "string") {
    const code = error.code;
    const slash = code.lastIndexOf("/");
    return slash >= 0 ? code.slice(slash + 1) : code;
  }
  return "";
}

function money(minor: number, currency: string, locale: Locale): string {
  const intl = locale === "he" ? "he-IL" : locale === "ar" ? "ar" : locale === "ru" ? "ru-RU" : "en-US";
  try {
    return new Intl.NumberFormat(intl, { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

function minutesSince(iso: string | null): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.floor((Date.now() - at) / 60000));
}

function seatedDuration(iso: string | null, minutesLabel: string, locale: Locale): string {
  if (!iso) return "—";
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "—";
  const total = Math.max(0, Math.floor((Date.now() - at) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const secondLabel = locale === "he" ? "שנ׳" : locale === "ar" ? "ث" : locale === "ru" ? "с" : "s";
  if (minutes <= 0) return `${seconds} ${secondLabel}`;
  return `${minutes} ${minutesLabel} ${String(seconds).padStart(2, "0")} ${secondLabel}`;
}

function areaOf(table: SeatingTableView): AreaTab {
  return table.area ?? "UNASSIGNED";
}

export function SeatingBoard({
  restaurantId,
  branchId,
  profile,
  locale,
  dir,
  labels,
  tokenTables,
  tableAlerts = {},
  incidentCounts = {},
  onOpenBill,
  alertLabel = (kind) => kind,
  services,
  onSetActive,
  onSaveTable,
  onDeleteTable,
}: {
  restaurantId: string;
  branchId: string;
  profile: UserProfile;
  locale: Locale;
  dir: "rtl" | "ltr";
  labels: PlatformLabels;
  tokenTables: TableProfile[];
  tableAlerts?: Record<string, string[]>;
  incidentCounts?: Record<string, number>;
  onOpenBill?: (sessionId: string) => void;
  alertLabel?: (kind: string) => string;
  services?: Partial<SeatingServices>;
  onSetActive?: (tableId: string, active: boolean) => void;
  onSaveTable?: (tableId: string, settings: TableSettings) => Promise<void>;
  onDeleteTable?: (tableId: string) => Promise<void>;
}) {
  const copy = boardLabels(locale);
  const settingsCopy = tableSettingsLabels(locale);
  const areaCopy = customAreaLabels(locale);
  const [customAreaName, setCustomAreaName] = useState("");
  const areaLabel = (key: AreaTab): string => key === "INSIDE" ? copy.inside : key === "PATIO" ? copy.patio : key === "UNASSIGNED" ? copy.unassigned : key.slice(7);
  const servicesRef = useRef(services);
  servicesRef.current = services;
  const api = { ...defaultServices(), ...services };
  const [board, setBoard] = useState<SeatingBoardSnapshot | null>(null);
  const [area, setArea] = useState<AreaTab>("INSIDE");
  const areaChosen = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ sessionId: string; data: TablePreview | null }>();
  const [moveTarget, setMoveTarget] = useState<{ sessionId: string; id: string } | null>(null);
  const [pendingEntry, setPendingEntry] = useState<string | null>(null);
  const [guestCount, setGuestCount] = useState("");
  const [nextLimit, setNextLimit] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [refreshStale, setRefreshStale] = useState(false);
  const [seatingEntryId, setSeatingEntryId] = useState<string | null>(null);
  const seatingLock = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, FloorDraft>>({});
  const [layoutSelection, setLayoutSelection] = useState<string | null>(null);
  const hasBoard = useRef(false);
  const mapRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const dragCleanup = useRef<(() => void) | null>(null);

  const generation = useRef(0);
  const actionLock = useRef(false);
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const refresh = () => refreshRef.current();

  useEffect(() => {
    if (!board || areaChosen.current) return;
    const populated = (["INSIDE", "PATIO", ...board.tables.map(areaOf), "UNASSIGNED"] as AreaTab[]).find((key) => board.tables.some((table) => areaOf(table) === key));
    if (populated) setArea(populated);
  }, [board]);

  useEffect(() => {
    let stop = false;
    let pending = false;
    hasBoard.current = false;
    setLoaded(false);
    setRefreshStale(true);
    setSelectedId(null);
    setBoard(null);
    setError(null);
    const offline = () => {
      generation.current++;
      pending = false;
      setLoaded(true);
      setRefreshStale(true);
    };
    const load = async () => {
      if (stop) return;
      if (!navigator.onLine) { offline(); return; }
      const version = ++generation.current;
      pending = true;
      try {
        const next = await (servicesRef.current?.load ?? defaultServices().load)({ restaurantId, branchId });
        if (stop || version !== generation.current) return;
        if (next.restaurantId !== restaurantId || next.branchId !== branchId) throw new Error("Scope changed");
        if (!hasBoard.current) setError(null);
        hasBoard.current = true;
        setBoard(next);
        setRefreshStale(false);
      } catch (caught) {
        if (stop || version !== generation.current) return;
        setRefreshStale(true);
        if (!hasBoard.current) setError(messageFor(caught, boardLabels(locale), profile.role));
      } finally {
        if (!stop && version === generation.current) { pending = false; setLoaded(true); }
      }
    };
    refreshRef.current = load;
    const reconnect = () => { setRefreshStale(true); void load(); };
    window.addEventListener("offline", offline);
    window.addEventListener("online", reconnect);
    void load();
    const timer = window.setInterval(() => {
      if (!pending && !actionLock.current) void load();
    }, 12000);
    return () => {
      stop = true;
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", reconnect);
      window.clearInterval(timer);
    };
  }, [restaurantId, branchId, locale, profile.role]);

  useEffect(() => () => dragCleanup.current?.(), []);

  const tables = board?.tables ?? [];
  const canEdit = mayEditFloorPlan(profile, { restaurantId });
  const placementOf = (table: SeatingTableView): FloorDraft => (
    editing && drafts[table.id] ? drafts[table.id] : { area: table.area, posX: table.posX, posY: table.posY }
  );
  const areaTabOf = (table: SeatingTableView): AreaTab => {
    const next = placementOf(table).area;
    return next ?? "UNASSIGNED";
  };
  const pendingLayout = changedFloorPlacements(tables, editing ? drafts : {});
  const dirty = pendingLayout.length > 0;
  const visible = tables.filter((table) => areaTabOf(table) === area);
  const anyPlaced = visible.some((table) => {
    const pos = placementOf(table);
    return pos.posX !== null && pos.posY !== null;
  });
  const [narrowFloorView, setNarrowFloorView] = useState(() => window.innerWidth <= 600);
  useEffect(() => {
    const update = () => setNarrowFloorView(window.innerWidth <= 600);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  // Preserve positioned layout editing, but give staff usable touch targets on phones.
  const showMap = editing ? area !== "UNASSIGNED" : anyPlaced && !narrowFloorView;
  const selected = tables.find((table) => table.id === selectedId) ?? null;
  const canSeat = !refreshStale && maySeatParty(profile, { restaurantId, branchId });
  const partySize = Math.max(selected?.session?.guestLimit ?? 0, selected?.session?.seatedGuestCount ?? 0,
    selected?.session?.participantCount ?? 0);
  const destinations = selected?.session ? tables.filter((table) => table.active && table.id !== selected.id
    && table.seatingStatus === "FREE" && !table.session && !table.clearingSessionId && table.clearingOutstandingMinor === 0
    && (table.seats == null || table.seats >= partySize)) : [];
  const destination = destinations.find((table) => table.id === moveTarget?.id && moveTarget.sessionId === selected?.session?.sessionId);
  const showWaitlist = board?.canManageWaitlist === true;
  const previewId = onOpenBill ? selected?.session?.sessionId : undefined;
  useEffect(() => {
    setPreview(undefined);
    if (!previewId) return;
    let stopped = false;
    let pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      try {
        const data = await (servicesRef.current?.loadPreview ?? defaultServices().loadPreview)(previewId);
        if (!stopped) setPreview({ sessionId: previewId, data });
      } catch {
        if (!stopped) setPreview({ sessionId: previewId, data: null });
      } finally {
        pending = false;
      }
    };
    void load();
    const timer = window.setInterval(load, 5000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [previewId]);
  const selectedTableId = selected?.id;
  useEffect(() => {
    if (!selectedTableId) return;
    const trigger = document.activeElement;
    dialogRef.current?.focus();
    return () => { if (trigger instanceof HTMLElement) trigger.focus(); };
  }, [selectedTableId]);

  const tokenProfile = useMemo(() => {
    if (!selected) return null;
    return tokenTables.find((table) => table.id === selected.id) ?? {
      id: selected.id,
      restaurantId,
      branchId,
      label: selected.label,
      active: selected.active,
      area: selected.area,
      posX: selected.posX,
      posY: selected.posY,
      publicToken: selected.publicToken,
      publicTokenState: selected.publicTokenState,
    };
  }, [selected, tokenTables, restaurantId, branchId]);

  async function run(action: () => Promise<string | void>, onError?: (caught: unknown) => string) {
    if (actionLock.current || refreshStale || !navigator.onLine) return;
    actionLock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const success = await action();
      if (typeof success === "string" && success) setNotice(success);
      try {
        await refresh();
      } catch {
        setRefreshStale(true);
      }
    } catch (caught) {
      setError(onError ? onError(caught) : messageFor(caught, copy, profile.role));
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  function openFeedback(result: { sessionCreated: boolean; guestLimit?: number | null }): string {
    if (result.sessionCreated) return copy.opened;
    const limitText = typeof result.guestLimit === "number" ? `${copy.currentLimit} ${result.guestLimit}.` : copy.noGuestLimit;
    return `${copy.alreadyOpen} ${limitText}`;
  }

  function seatFeedback(result: {
    sessionCreated?: boolean;
    entryRemoved?: boolean;
    entryRetained?: boolean;
    guestLimit?: number | null;
    outcome?: "SEATED" | "TABLE_ALREADY_OPEN";
  }): string {
    if (result.outcome === "TABLE_ALREADY_OPEN" || result.sessionCreated === false) {
      const limitText = typeof result.guestLimit === "number" ? `${copy.currentLimit} ${result.guestLimit}.` : copy.noGuestLimit;
      return `${copy.waitlistKeptOpen} ${limitText}`;
    }
    if (result.entryRemoved !== true) return copy.seatIncomplete;
    return copy.opened;
  }

  function chooseTable(table: SeatingTableView) {
    if (pendingEntry && table.seatingStatus === "FREE" && table.active) {
      if (busy || refreshStale || seatingLock.current) return;
      const entryId = pendingEntry;
      seatingLock.current = true;
      setPendingEntry(null);
      setSeatingEntryId(entryId);
      void run(async () => seatFeedback(await api.seatWaitlist({ entryId, tableId: table.id })), waitlistFailure(copy)).finally(() => {
        seatingLock.current = false;
        setSeatingEntryId(null);
      });
      return;
    }
    setSelectedId(table.id);
    setMoveTarget(null);
    setGuestCount("");
    setNextLimit(table.session?.guestLimit ? String(table.session.guestLimit) : "");
  }

  useEffect(() => {
    if (!editing || !dirty) return undefined;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [editing, dirty]);

  useEffect(() => {
    if (!editing || !board) return;
    setDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      const ids = new Set(board.tables.map((table) => table.id));
      for (const table of board.tables) {
        if (!next[table.id]) {
          next[table.id] = { area: table.area, posX: table.posX, posY: table.posY };
          changed = true;
        }
      }
      for (const id of Object.keys(next)) {
        if (!ids.has(id)) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [editing, board]);

  function clearLayoutDraft() {
    dragCleanup.current?.();
    dragCleanup.current = null;
    setEditing(false);
    setDrafts({});
    setLayoutSelection(null);
  }

  const clearLayoutRef = useRef(clearLayoutDraft);
  clearLayoutRef.current = clearLayoutDraft;
  useUnsavedNavigationGuard({
    when: editing && dirty,
    dir,
    title: copy.leaveTitle,
    message: copy.leaveMessage,
    stay: copy.leaveStay,
    discard: copy.leaveDiscard,
    onDiscard: () => clearLayoutRef.current(),
  });
  const scopeRef = useRef(`${restaurantId}:${branchId}`);
  useEffect(() => {
    const scope = `${restaurantId}:${branchId}`;
    if (scopeRef.current === scope) return;
    scopeRef.current = scope;
    clearLayoutRef.current();
  }, [restaurantId, branchId]);

  function enterEdit() {
    if (!canEdit || !board) return;
    setSelectedId(null);
    setDrafts(draftsFromTables(board.tables));
    setLayoutSelection(null);
    setEditing(true);
  }

  function cancelEdit() {
    if (dirty && !api.confirm(copy.discardLayout)) return;
    clearLayoutDraft();
  }

  async function saveLayoutChanges() {
    if (!dirty || busy || refreshStale || !navigator.onLine) return;
    const changes = pendingLayout;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.saveLayout({ branchId, tables: changes });
      setBoard((current) => current ? {
        ...current,
        tables: current.tables.map((table) => {
          const change = changes.find((row) => row.tableId === table.id);
          return change ? { ...table, area: change.area, posX: change.posX, posY: change.posY } : table;
        }),
      } : current);
      setEditing(false);
      setDrafts({});
      setLayoutSelection(null);
      setNotice(copy.layoutSaved);
      try {
        await refresh();
      } catch {
        setRefreshStale(true);
      }
    } catch (caught) {
      setError(errorCode(caught) === "invalid-argument" ? copy.layoutInvalid : messageFor(caught, copy, profile.role));
    } finally {
      setBusy(false);
    }
  }

  function assignDraftArea(tableId: string, next: AreaTab) {
    areaChosen.current = true;
    setArea(next);
    setDrafts((prev) => {
      const current = prev[tableId] ?? { area: null, posX: null, posY: null };
      if (next === "UNASSIGNED") return { ...prev, [tableId]: { area: null, posX: null, posY: null } };
      return { ...prev, [tableId]: { area: next, posX: current.posX, posY: current.posY } };
    });
  }

  function beginDrag(event: ReactPointerEvent<HTMLButtonElement>, tableId: string) {
    if (!editing || event.button !== 0) return;
    event.preventDefault();
    dragCleanup.current?.();
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 8) return;
      const map = mapRef.current;
      if (!map) return;
      const point = positionFromPointer(ev.clientX, ev.clientY, map.getBoundingClientRect());
      if (!point) return;
      moved = true;
      setDrafts((prev) => {
        const current = prev[tableId];
        if (!current || !current.area) return prev;
        if (current.posX === point.posX && current.posY === point.posY) return prev;
        return { ...prev, [tableId]: { ...current, posX: point.posX, posY: point.posY } };
      });
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      dragCleanup.current = null;
      setLayoutSelection(tableId);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    dragCleanup.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }

  const customAreas = Array.from(new Set(tables.map(areaTabOf).filter((key) => key.startsWith("CUSTOM:")))).sort();
  const areas: AreaTab[] = ["INSIDE", "PATIO", ...customAreas, ...(editing || tables.some((table) => areaOf(table) === "UNASSIGNED") ? ["UNASSIGNED" as const] : [])];
  const areaMissing = area.startsWith("CUSTOM:") && !areas.includes(area);
  useEffect(() => {
    if (areaMissing) setArea("INSIDE");
  }, [areaMissing]);
  const layoutTable = editing ? tables.find((table) => table.id === layoutSelection) ?? null : null;
  const placed = visible.filter((table) => {
    const pos = placementOf(table);
    return pos.posX !== null && pos.posY !== null;
  });
  const unplaced = visible.filter((table) => {
    const pos = placementOf(table);
    return pos.posX === null || pos.posY === null;
  });

  function renderTable(table: SeatingTableView, onMap: boolean) {
    const pos = placementOf(table);
    const style = onMap && pos.posX !== null && pos.posY !== null
      ? { left: `${pos.posX}%`, top: `${pos.posY}%` }
      : undefined;
    const pressed = editing ? layoutSelection === table.id : selectedId === table.id;
    return (
      <button
        key={table.id}
        type="button"
        className={`seating-table shape-${(table.tableShape ?? "ROUND").toLowerCase()} size-${(table.tableSize ?? "MEDIUM").toLowerCase()} is-${table.seatingStatus.toLowerCase()}${pressed ? " is-selected" : ""}${!editing && pendingEntry && table.seatingStatus === "FREE" ? " is-target" : ""}`}
        style={style}
        aria-pressed={pressed}
        onPointerDown={(event) => { if (editing) beginDrag(event, table.id); }}
        onClick={() => { if (editing) setLayoutSelection(table.id); else chooseTable(table); }}
      >
        <strong>{table.label}</strong>
        <span>{copy.status[table.seatingStatus]}</span>
        {table.session ? <small>{table.session.participantCount}/{table.seats ?? table.session.guestLimit ?? "-"}</small> : table.seats ? <small>{settingsCopy.seats}: {table.seats}</small> : null}
        {(table.session?.outstandingMinor ?? 0) > 0 || table.clearingOutstandingMinor > 0
          ? <small>{unpaidBill[locale]}</small> : null}
        {!editing && tableAlerts[table.id]?.length ? (
          <span className="seating-incident-badge" aria-label={tableAlerts[table.id].map(alertLabel).join(", ")} title={tableAlerts[table.id].map(alertLabel).join(", ")}>{tableAlerts[table.id].map(kind => (
            <span key={kind} data-alert={kind}>{alertLabel(kind)}</span>
          ))}</span>
        ) : null}
      </button>
    );
  }

  return (
    <section className={editing ? "seating-board is-editing" : "seating-board"} dir={dir}>
      <header className="seating-head">
        <div>
          <h2>{copy.title}</h2>
          <p>{copy.intro}</p>
        </div>
        <div className="seating-edit-actions">
          {editing ? (
            <>
              {dirty ? <span className="seating-unsaved" role="status">{copy.unsaved}</span> : null}
              <button type="button" className="primary-action seating-save-layout" disabled={busy || refreshStale || !dirty} onClick={() => void saveLayoutChanges()}>{copy.saveLayout}</button>
              <button type="button" className="secondary-action seating-cancel-edit" disabled={busy} onClick={cancelEdit}>{copy.cancelEdit}</button>
            </>
          ) : canEdit ? (
            <button type="button" className="secondary-action seating-edit-floor" disabled={busy || !loaded} onClick={enterEdit}>{copy.editFloor}</button>
          ) : null}
          <button type="button" className="secondary-action" disabled={busy} onClick={() => void refresh().catch(() => setRefreshStale(true))}>
            {locale === "he" ? "רענון" : locale === "ar" ? "تحديث" : locale === "ru" ? "Обновить" : "Refresh"}
          </button>
        </div>
      </header>
      {editing ? <p className="seating-edit-banner" role="status">{copy.editingBanner}</p> : null}
      {!selected && error ? <p className="table-entry-error" role="alert">{error}</p> : null}
      {!selected && refreshStale ? <p className="table-entry-error" role="alert">{copy.refreshStale}</p> : null}
      {!selected && notice ? <p className="table-entry-notice" role="status">{notice}</p> : null}
      {seatingEntryId ? <p className="seating-seat-hint" role="status">{copy.seating}</p> : pendingEntry ? <p className="seating-seat-hint" role="status">{copy.seatHint}</p> : null}
      {!loaded ? <div className="empty" role="status"><strong>{copy.loading}</strong></div> : null}
      {loaded && board ? <div className="seating-layout">
        <div className="seating-floor">
          <div className="seating-areas" role="tablist" aria-label={copy.title}>
            {areas.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={area === key}
                tabIndex={area === key ? 0 : -1}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  const step = event.key === (dir === "rtl" ? "ArrowLeft" : "ArrowRight") ? 1 : -1;
                  const index = (areas.indexOf(key) + step + areas.length) % areas.length;
                  areaChosen.current = true;
                  setArea(areas[index]);
                  event.currentTarget.parentElement?.querySelectorAll("button")[index]?.focus();
                }}
                className={area === key ? "tab is-active" : "tab"}
                onClick={() => { areaChosen.current = true; setArea(key); }}
              >
                {areaLabel(key)}
                {tables.filter(table => areaOf(table) === key).reduce((sum, table) => sum + (incidentCounts[table.id] ?? (tableAlerts[table.id]?.length ? 1 : 0)), 0) > 0
                  ? <span className="area-incident-badge"> ({tables.filter(table => areaOf(table) === key).reduce((sum, table) => sum + (incidentCounts[table.id] ?? (tableAlerts[table.id]?.length ? 1 : 0)), 0)})</span> : null}
              </button>
            ))}
          </div>
          <ul className="seating-legend" aria-label={copy.legend}>
            {(["FREE", "SEATED", "PAYING", "NEEDS_CLEARING", "NEEDS_ATTENTION"] as SeatingVisualStatus[]).map((status) => (
              <li key={status}><i className={`seating-swatch is-${status.toLowerCase()}`} />{copy.status[status]}</li>
            ))}
          </ul>
          {editing && layoutTable ? (
            <div className="seating-assign" role="group" aria-label={copy.assignArea}>
              <strong>{labels.table} {layoutTable.label}</strong>
              {areas.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={areaTabOf(layoutTable) === key ? "tab is-active" : "tab"}
                  aria-pressed={areaTabOf(layoutTable) === key}
                  onClick={() => assignDraftArea(layoutTable.id, key)}
                >
                  {areaLabel(key)}
                </button>
              ))}
              <label className="field"><span>{areaCopy.name}</span><input maxLength={40} value={customAreaName} onChange={(event) => setCustomAreaName(event.target.value)} /></label>
              <button type="button" disabled={!customTableArea(customAreaName)} onClick={() => {
                const custom = customTableArea(customAreaName);
                if (custom) { assignDraftArea(layoutTable.id, custom); setCustomAreaName(""); }
              }}>{areaCopy.assign}</button>
            </div>
          ) : null}
          {!editing && !anyPlaced && visible.length > 0 ? <p className="muted-copy">{copy.layoutMissing}</p> : null}
          {visible.length === 0 ? <div className="empty"><strong>{copy.emptyArea}</strong></div> : showMap ? (
            <>
              <div className="seating-map-scroll">
                <div className={editing ? "seating-map is-editing" : "seating-map"}>
                  <div className="seating-map-bounds" ref={mapRef}>
                    {placed.map((table) => renderTable(table, true))}
                  </div>
                </div>
              </div>
              {unplaced.length > 0 ? (
                <div className="seating-unplaced">
                  <p className="muted-copy">{editing ? copy.unplaced : unplacedFallback[locale]}</p>
                  {unplaced.map((table) => renderTable(table, false))}
                </div>
              ) : null}
            </>
          ) : (
            <div className="seating-grid">
              {visible.map((table) => renderTable(table, false))}
            </div>
          )}
        </div>
        <aside className="seating-waitlist" aria-label={copy.waitlist}>
          <h3>{copy.waitlist}</h3>
          {showWaitlist ? (
            <>
              <form className="seating-wait-form" onSubmit={(event) => {
                event.preventDefault();
                if (refreshStale || busy) return;
                const data = new FormData(event.currentTarget);
                const form = event.currentTarget;
                void run(async () => {
                  await api.addWaitlist({
                    restaurantId,
                    branchId,
                    guestName: String(data.get("guestName") ?? ""),
                    partySize: Number(data.get("partySize") ?? 0),
                    phone: String(data.get("phone") ?? ""),
                    notes: String(data.get("notes") ?? ""),
                  });
                  form.reset();
                  return copy.addParty;
                });
              }}>
                <label className="field"><span>{copy.guestName}</span><input name="guestName" required maxLength={80} /></label>
                <label className="field"><span>{copy.partySize}</span><input name="partySize" type="number" min={1} max={40} required /></label>
                <label className="field"><span>{copy.phone}</span><input name="phone" maxLength={30} /></label>
                <label className="field"><span>{copy.notes}</span><input name="notes" maxLength={200} /></label>
                <button type="submit" className="primary-action" disabled={busy || refreshStale}>{copy.addParty}</button>
              </form>
              {(board?.waitlist.length ?? 0) === 0 ? <p className="muted-copy">{copy.noWait}</p> : (
                <ul className="seating-wait-list">
                  {board?.waitlist.map((entry) => (
                    <WaitRow
                      key={entry.entryId}
                      entry={entry}
                      copy={copy}
                      busy={busy || refreshStale}
                      pending={pendingEntry === entry.entryId || seatingEntryId === entry.entryId}
                      seatLocked={busy || refreshStale || seatingEntryId !== null || (pendingEntry !== null && pendingEntry !== entry.entryId)}
                      onSeat={() => {
                        if (busy || seatingLock.current || seatingEntryId || (pendingEntry && pendingEntry !== entry.entryId)) return;
                        setPendingEntry(entry.entryId);
                      }}
                      onRemove={() => void run(async () => {
                        await api.removeWaitlist({ entryId: entry.entryId });
                        return copy.remove;
                      })}
                    />
                  ))}
                </ul>
              )}
            </>
          ) : <p className="muted-copy">{copy.waitlistHostess}</p>}
        </aside>
      </div> : null}
      {selected ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => !busy && setSelectedId(null)}>
          <article
            ref={dialogRef}
            className="modal seating-detail"
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={`${copy.details} ${selected.label}`}
            onMouseDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !busy) { setSelectedId(null); return; }
              if (event.key !== "Tab") return;
              const focusable = event.currentTarget.querySelectorAll<HTMLElement>("button:enabled,input:enabled,select:enabled,a[href]");
              const first = focusable[0];
              const last = focusable[focusable.length - 1];
              if (event.shiftKey && (event.target === first || event.target === event.currentTarget)) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && event.target === last) {
                event.preventDefault();
                first?.focus();
              }
            }}
          >
            {error ? <p className="table-entry-error" role="alert">{error}</p> : null}
            {refreshStale ? <p className="table-entry-error" role="alert">{copy.refreshStale}</p> : null}
            {notice ? <p className="table-entry-notice" role="status">{notice}</p> : null}
            <header className="seating-detail-head">
              <div>
                <h3>{labels.table} {selected.label}</h3>
                <p>{areaLabel(areaOf(selected))}</p>
                {tableAlerts[selected.id]?.length ? <p className="floor-alerts">{tableAlerts[selected.id].map((kind) => <span key={kind} className="floor-alert" data-alert={kind}>{alertLabel(kind)}</span>)}</p> : null}
              </div>
              <span className={`seating-status is-${selected.seatingStatus.toLowerCase()}`}>{copy.status[selected.seatingStatus]}</span>
            </header>
            <dl className="seating-facts">
              <div><dt>{copy.guests}</dt><dd>{selected.session?.seatedGuestCount ?? "—"}</dd></div>
              <div><dt>{copy.joined}</dt><dd>{selected.session ? `${selected.session.participantCount}${selected.session.guestLimit ? ` / ${selected.session.guestLimit}` : ""}` : "—"}</dd></div>
              <div><dt>{copy.limit}</dt><dd>{selected.session?.guestLimit ?? "—"}</dd></div>
              <div><dt>{copy.seatedFor}</dt><dd>{selected.session ? seatedDuration(selected.session.openedAt, copy.minutes, locale) : "—"}</dd></div>
              <div><dt>{copy.balance}</dt><dd>{selected.session && selected.session.outstandingMinor > 0 ? money(selected.session.outstandingMinor, selected.session.currency, locale) : selected.session ? copy.noBill : selected.clearingOutstandingMinor > 0 ? money(selected.clearingOutstandingMinor, "ILS", locale) : "—"}</dd></div>
              {(selected.session?.outstandingMinor ?? 0) > 0 || selected.clearingOutstandingMinor > 0
                ? <div><dt>{unpaidBill[locale]}</dt><dd>{copy.clearUnpaid}</dd></div> : null}
              <div><dt>{copy.orders}</dt><dd>{selected.session?.openOrderCount ?? 0}</dd></div>
            </dl>
            {previewId && preview?.sessionId === previewId && (preview.data
              ? <GuestDishes detail={preview.data} locale={locale} />
              : <p role="status">{copy.refreshStale}</p>)}
            {selected.session && onOpenBill && <button type="button" className="primary-action" onClick={() => {
              onOpenBill(selected.session!.sessionId);
              setSelectedId(null);
            }}>{locale === "he" ? "חשבון והזמנות" : locale === "ar" ? "الفاتورة والطلبات" : "Bill and orders"}</button>}
            {profile.role === "SHIFT_MANAGER" && selected.session && selected.previousClearing && (
              <details key={selected.previousClearing.eventId}>
                <summary>{locale === "he" ? "תיקון פינוי קודם" : locale === "ar" ? "تصحيح التنظيف السابق" : "Correct previous clearing"}</summary>
                <p>{locale === "he" ? "הפינוי יסומן כשגוי. החשבונות וההושבה הנוכחית יישארו ללא שינוי." : locale === "ar" ? "سيُسجّل الخطأ دون تغيير الحسابات أو الجلسة الحالية." : "Mark the previous clearing as mistaken. Both bills and the current seating remain unchanged."}</p>
                <bdi>{selected.previousClearing.sessionId}</bdi>
                {selected.previousClearing.at && <p>{new Date(selected.previousClearing.at).toLocaleString(locale)}</p>}
                <form onSubmit={event => {
                  event.preventDefault();
                  const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
                  if (!reason || !canSeat || busy || !selected.previousClearing || !selected.session) return;
                  const input = { tableId: selected.id, clearingSessionId: selected.previousClearing.sessionId,
                    correction: { currentSessionId: selected.session.sessionId, eventId: selected.previousClearing.eventId, reason } };
                  void run(async () => {
                    await api.clearTable(input);
                    return locale === "he" ? "התיקון נרשם ביומן הפעולות" : locale === "ar" ? "تم تسجيل التصحيح" : "Correction recorded in the audit log";
                  });
                }}>
                  <label className="field">{locale === "he" ? "סיבת התיקון" : locale === "ar" ? "سبب التصحيح" : "Reason for correction"}
                    <input name="reason" required maxLength={300} disabled={!canSeat || busy} />
                  </label>
                  <button type="submit" disabled={!canSeat || busy} className="secondary-action">{locale === "he" ? "סימון הפינוי כשגוי" : locale === "ar" ? "تسجيل الخطأ" : "Mark clearing as mistaken"}</button>
                </form>
              </details>
            )}
            {selected.session && selected.session.participants.length > 0 ? (
              <ul className="seating-names">
                {selected.session.participants.map((person, index) => (
                  <li key={person.authUid}>{person.displayName || `${copy.unnamedGuest} ${index + 1}`}</li>
                ))}
              </ul>
            ) : null}
            {canSeat && selected.seatingStatus === "FREE" && selected.active ? (
              <form className="seating-inline" onSubmit={(event) => {
                event.preventDefault();
                const limit = Number(guestCount);
                void run(async () => openFeedback(await api.openTable({ tableId: selected.id, guestLimit: limit })));
              }}>
                <label className="field"><span>{copy.seatedGuests}</span>
                  <input type="number" min={1} max={40} required value={guestCount} onChange={(event) => setGuestCount(event.target.value)} />
                </label>
                <button type="submit" className="primary-action" disabled={busy}>{copy.open}</button>
              </form>
            ) : null}
            {!selected.active ? <p className="muted-copy">{copy.inactive}</p> : null}
            {canSeat && selected.session ? (
              <form className="seating-inline" onSubmit={(event) => {
                event.preventDefault();
                const limit = Number(nextLimit);
                if (!guestLimitChangeAllowed(limit, selected.session?.participantCount ?? 0)) {
                  setError(copy.failed);
                  return;
                }
                void run(async () => {
                  await api.updateLimit({ tableId: selected.id, guestLimit: limit });
                  return copy.limitSaved;
                });
              }}>
                <label className="field"><span>{copy.limit}</span>
                  <input type="number" min={selected.session.participantCount || 1} max={40} required value={nextLimit} onChange={(event) => setNextLimit(event.target.value)} />
                </label>
                <button type="submit" disabled={busy}>{copy.saveLimit}</button>
              </form>
            ) : null}
            {canSeat && selected.active && selected.session ? (
              <form className="seating-inline" onSubmit={(event) => {
                event.preventDefault();
                const sessionId = selected.session?.sessionId;
                if (busy || !sessionId || !destination) return;
                const transfer = `${selected.label} → ${destination.label}`;
                if (!api.confirm(`${copy.move}: ${transfer}?`)) return;
                void run(async () => {
                  await api.moveTable({ sessionId, fromTableId: selected.id, toTableId: destination.id });
                  areaChosen.current = true;
                  setArea(areaTabOf(destination));
                  setMoveTarget(null);
                  setSelectedId(null);
                  return `${copy.move}: ${transfer}`;
                });
              }}>
                <label className="field"><span>{copy.selectFree}</span>
                  <select value={destination?.id ?? ""} disabled={busy || !destinations.length} required
                    onChange={(event) => setMoveTarget({ sessionId: selected.session!.sessionId, id: event.target.value })}>
                    <option value="">{destinations.length ? copy.selectFree : copy.full}</option>
                    {destinations.map((table) => (
                      <option key={table.id} value={table.id}>
                        {labels.table} {table.label} · {areaLabel(areaOf(table))}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" disabled={busy || !destination}>{copy.move}</button>
              </form>
            ) : null}
            <div className="device-actions">
              {canSeat && selected.session ? (
                <button type="button" disabled={busy} onClick={() => {
                  if (!api.confirm(copy.closeConfirm)) return;
                  void run(async () => {
                    await api.closeSession({ sessionId: selected.session!.sessionId });
                    return copy.closed;
                  });
                }}>{copy.closeSession}</button>
              ) : null}
              {canSeat && selected.seatingStatus === "NEEDS_CLEARING" ? (
                <form className="seating-inline" onSubmit={(event) => {
                  event.preventDefault();
                  const clearingSessionId = selected.clearingSessionId;
                  if (busy || !clearingSessionId || selected.clearingOutstandingMinor !== 0) return;
                  void run(async () => {
                    await api.clearTable({ tableId: selected.id, clearingSessionId });
                    return copy.cleared;
                  });
                }}>
                  {selected.clearingOutstandingMinor !== 0 || !selected.clearingSessionId ? (
                    <p className="table-entry-error" role="alert">
                      {selected.clearingOutstandingMinor !== 0 ? copy.balanceBlocksClose : visitUnavailable[locale]}
                    </p>
                  ) : null}
                  <button type="submit" className="primary-action" disabled={busy || !selected.clearingSessionId || selected.clearingOutstandingMinor !== 0}>{copy.clear}</button>
                </form>
              ) : null}
              {onSetActive && selected.seatingStatus === "FREE" && !selected.session ? (
                <button type="button" disabled={busy || refreshStale} onClick={() => onSetActive(selected.id, !selected.active)}>
                  {selected.active ? labels.disable : labels.enable}
                </button>
              ) : null}
            </div>
            {mayEditFloorPlan(profile, { restaurantId }) && selected.seatingStatus === "FREE" && !selected.session && onSaveTable ? (
              <section className="seating-table-settings">
                <h4>{settingsCopy.title}</h4>
                <form key={`${selected.id}:${selected.label}:${selected.seats}:${selected.tableShape}:${selected.tableSize}`} onSubmit={(event) => {
                  event.preventDefault();
                  const settings = tableSettingsFromForm(new FormData(event.currentTarget));
                  void run(async () => { await onSaveTable(selected.id, settings); return settingsCopy.saved; });
                }}>
                  <TableSettingsFields locale={locale} tableLabel={labels.tableLabel} initial={{ label: selected.label, seats: selected.seats ?? undefined, tableShape: selected.tableShape, tableSize: selected.tableSize }} />
                  <button className="primary-action" type="submit" disabled={busy || refreshStale}>{settingsCopy.save}</button>
                </form>
                {onDeleteTable ? <button type="button" disabled={busy || refreshStale} onClick={() => {
                  if (!api.confirm(settingsCopy.confirm)) return;
                  void run(async () => { await onDeleteTable(selected.id); setSelectedId(null); return settingsCopy.removed; });
                }}>{settingsCopy.remove}</button> : null}
              </section>
            ) : null}
            {tokenProfile && mayManageTableEntry(profile, tokenProfile) ? (
              <div className="seating-qr">
                <h4>{copy.guestLink}</h4>
                <TableEntryCard table={tokenProfile} profile={profile} labels={labels} showHeading={false} includeOpen={false} />
              </div>
            ) : null}
            <button type="button" onClick={() => setSelectedId(null)}>{labels.cancel}</button>
          </article>
        </div>
      ) : null}
    </section>
  );
}

function WaitRow({
  entry,
  copy,
  busy,
  pending,
  seatLocked,
  onSeat,
  onRemove,
}: {
  entry: WaitlistEntryView;
  copy: ReturnType<typeof seatingLabels>;
  busy: boolean;
  pending: boolean;
  seatLocked: boolean;
  onSeat: () => void;
  onRemove: () => void;
}) {
  const waited = minutesSince(entry.createdAt);
  return (
    <li className={pending ? "is-pending" : undefined}>
      <strong>{entry.guestName}</strong>
      <span>{entry.partySize} · {waited ?? 0} {copy.minutes}</span>
      {entry.phone ? <span>{entry.phone}</span> : null}
      {entry.notes ? <span>{entry.notes}</span> : null}
      <span className="device-actions">
        <button type="button" className="primary-action" disabled={seatLocked || entry.status === "SEATING"} onClick={onSeat}>
          {pending && busy ? copy.seating : pending ? copy.seatHint : copy.seat}
        </button>
        <button type="button" disabled={busy} onClick={onRemove}>{copy.remove}</button>
      </span>
    </li>
  );
}

function errorText(error: unknown): string {
  if (typeof error === "object" && error && "message" in error && typeof error.message === "string") return error.message.toLowerCase();
  return "";
}

function messageFor(error: unknown, copy: ReturnType<typeof seatingLabels>, role: UserProfile["role"]): string {
  const code = errorCode(error);
  const text = errorText(error);
  if (code === "permission-denied" || code === "unauthenticated") return copy.denied;
  if (code === "resource-exhausted") return copy.full;
  if (text.includes("not cleared") || text.includes("was not cleared")) return copy.clearUnpaid;
  if (text.includes("outstanding balance") || text.includes("unpaid")) {
    return role === "HOSTESS" ? copy.closeNeedsManager : copy.balanceBlocksClose;
  }
  if (text.includes("open order") || text.includes("payment locks")) {
    return role === "HOSTESS" ? copy.closeNeedsManager : copy.ordersBlockClose;
  }
  if (text.includes("already open")) return copy.alreadyOpen;
  if (text.includes("already being seated") || text.includes("no longer waiting")) return copy.alreadySeating;
  return copy.failed;
}

function waitlistFailure(copy: ReturnType<typeof seatingLabels>): (error: unknown) => string {
  return (error) => {
    const code = errorCode(error);
    const text = errorText(error);
    if (code === "permission-denied" || code === "unauthenticated") return copy.denied;
    if (text.includes("already being seated") || text.includes("no longer waiting")) return copy.alreadySeating;
    if (text.includes("already open")) return copy.waitlistKeptOpen;
    if (code === "failed-precondition" || code === "not-found") return copy.keptWaitlist;
    return copy.failed;
  };
}
