import { menuDisplayName } from "@voice-iot-waiter/firebase-data";
import { LanguageSwitcher, LOCALES, ThemeToggle, useI18n, useTheme } from "@voice-iot-waiter/i18n";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  classifyGuestError,
  formatMenuPrice,
  guestShellCompact,
  type GuestAnswer,
  type GuestChatMessage,
  type GuestComplaintKind,
  type GuestCartLine,
  type GuestDrinkTiming,
  type GuestJoinResult,
  type GuestMenuItem,
  type GuestTableBill,
  type GuestMenuResult,
  type GuestNotice,
  type GuestOrder,
  type GuestServices,
} from "./entryFlow";
import { billFigures, billRows, hasHeld } from "./guestBillSummary";
import { isStaffRecordedCash, paymentCoveredNames, sharedBillRows, sharedBillSplits } from "./guestBillCards";
import { GuestDinerBill } from "./GuestDinerBill";
import { currentTarget, remainderKey, useGuestBill, type PaymentTarget } from "./useGuestBill";
import { guestFlowLabels } from "./guestFlowLabels";
import { clearRetryKey, readRetryKey, writeRetryKey } from "./retryKey";
import { noticeText } from "./guestNotice";
import { placeLiveChatLine } from "./liveChatOrder";
import { useGuestChatVoice } from "./useGuestChatVoice";
import { cashPaymentIntent, type CashPaymentIntent } from "./cashPaymentIntent";
import { GuestChatScreen, GuestChatMute } from "./GuestChatScreen";
import { DemoCardForm } from "./DemoCardForm";
import { shownModifiers } from "./GuestDinerBill";
import { GuestDishCard } from "./GuestDishCard";
import { GuestDishDetailsSheet } from "./GuestDishDetailsSheet";
import { GuestServiceScreen, submittedBillDishes } from "./GuestServiceScreen";
import { chatServiceIntent, type ChatServiceIntent } from "./chatServiceIntent";
import { GuestTableAllocationEditor, GuestTableView } from "./GuestTableView";
import { groundedSafeAlternative } from "./guestRejection";
import { availableDrinkTimings, drinkCourseUnavailable, matchDrinkTiming, matchNamedDrinkTiming, staleCourseTarget } from "./guestDrinkTiming";
import { useGuestTableView } from "./useGuestTableView";
import {
  blankDraft,
  clampDishNote,
  type DishDraft,
  draftIssue,
  draftOptionIds,
  groupRule,
  orderedGuestAllergens,
  selectionFromCart,
  selectedOptionNames,
} from "./guestDishDetails";
import {
  shownDishName,
  allergenPickerOptions,
  cartItemCount,
  cartTotalAmount,
  categoryDishCount,
  lineUnitPrice,
  childCategories,
  dishStockState,
  isServiceCategory,
  itemCartQuantity,
  quantityCap,
  topLevelCategories,
  topLevelIdFor,
  visibleMenuItems,
} from "./guestMenuBrowse";

type Flow =
  | { step: "menu"; visit: GuestJoinResult }
  | { step: "ready"; visit: GuestJoinResult; menu: GuestMenuResult }
  | { step: "menu-error"; visit: GuestJoinResult; notice: GuestNotice };

function LeafMark({ className = "" }: { className?: string }) {
  return (
    <span className={["guest-mark", className].filter(Boolean).join(" ")} aria-hidden="true">
      <svg viewBox="0 0 32 32" width="22" height="22">
        <path fill="currentColor" d="M16 3c7 4 11 10 11 16 0 5-3 9-8 10-1-6-4-11-9-15 2-4 4-8 6-11Z" />
        <path fill="currentColor" d="M15.2 14.2c-3 5-4.2 9-4.2 13.2-4-.6-7-3.4-7-7.6C4 13.2 9 7.2 15.2 14.2Z" />
      </svg>
    </span>
  );
}

function VisitHeader({ visit, menu, chatAudio }: {
  visit: GuestJoinResult;
  menu: GuestMenuResult | null;
  chatAudio?: { muted: boolean; enabled: boolean; onToggle: () => void };
}) {
  const { t, locale } = useI18n();
  const settings = { he: "הגדרות", en: "Settings", ru: "Настройки", ar: "الإعدادات", es: "Ajustes", fr: "Paramètres" }[locale];
  const restaurantName = menu?.restaurantName || visit.session.restaurantName;
  const branchName = menu?.branchName || visit.session.branchName;
  const tableLabel = menu?.tableLabel || visit.session.tableLabel;
  return (
    <header className="guest-header">
      <div className="guest-header-row">
        <div className="guest-header-id">
          <LeafMark />
          <div>
            <h1>{restaurantName || t.guest.menuTitle}</h1>
            <p className="guest-header-meta">
              <span className="guest-table">{tableLabel ? t.common.tableWithLabel(tableLabel) : t.common.table}</span>
              {chatAudio && visit.displayName ? <bdi className="guest-branch">{visit.displayName}</bdi> : branchName ? <span className="guest-branch">{branchName}</span> : null}
            </p>
          </div>
        </div>
        {chatAudio ? (
          <div className="guest-chat-header-actions">
            {chatAudio.enabled && <GuestChatMute muted={chatAudio.muted} onToggle={chatAudio.onToggle} />}
            <details className="guest-chat-settings">
              <summary aria-label={settings} title={settings}>☰</summary>
              <div className="guest-toolbar"><LanguageSwitcher locales={LOCALES} /><ThemeToggle /></div>
            </details>
          </div>
        ) : <div className="guest-toolbar"><LanguageSwitcher locales={LOCALES} /><ThemeToggle /></div>}
      </div>
      <p className="guest-connected" role="status">{t.guest.connected}</p>
    </header>
  );
}

function revealMenu() {
  const target = document.getElementById("guest-menu");
  if (target && typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "start" });
}

function billedTicketCount(ticket: GuestTableBill["orders"][number]): number {
  if (ticket.status === "CANCELLED") return 0;
  return ticket.lines.reduce((sum, line) => sum + Math.max(0, line.quantity || 0), 0);
}

function staleRejectedBillCount(bill: GuestTableBill | null, view: { participants: Array<{ dishes: Array<{ name: string; quantity: number; approvalRejected?: boolean }> }> } | null): number {
  if (!bill || !view) return 0;
  const rejected = new Map<string, number>();
  for (const person of view.participants) {
    for (const dish of person.dishes) {
      if (!dish.approvalRejected) continue;
      const name = dish.name.trim();
      if (!name) continue;
      rejected.set(name, (rejected.get(name) ?? 0) + Math.max(0, dish.quantity || 0));
    }
  }
  let drop = 0;
  for (const ticket of bill.orders) {
    if (ticket.status === "CANCELLED") continue;
    for (const line of ticket.lines) {
      const name = line.name.trim();
      const rejectedQty = rejected.get(name) ?? 0;
      const take = Math.min(Math.max(0, line.quantity || 0), rejectedQty);
      drop += take;
      rejected.set(name, rejectedQty - take);
    }
  }
  return drop;
}

function guestOrderCount(cart: GuestCartLine[], order: GuestOrder | null, bill: GuestTableBill | null): number {
  const draft = cart.reduce((sum, line) => sum + (line.quantity || 0), 0);
  if (bill) return draft + bill.orders.reduce((sum, ticket) => sum + billedTicketCount(ticket), 0);
  const live = order?.status === "CANCELLED" ? 0 : order?.items.reduce((sum, line) => sum + (line.quantity || 0), 0) ?? 0;
  return draft + live;
}

function useRetryKey(scope: string) {
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  return {
    get(input: unknown) {
      const signature = JSON.stringify(input);
      if (attempt.current?.signature === signature) return attempt.current.key;
      const restored = readRetryKey(scope, signature);
      const key = restored ?? crypto.randomUUID();
      attempt.current = { signature, key };
      writeRetryKey(scope, signature, key);
      return key;
    },
    reset() {
      attempt.current = null;
      clearRetryKey(scope);
    },
  };
}

function matchingOrderLine(order: GuestOrder | null, line: GuestCartLine) {
  if (!order) return undefined;
  return order.items.find((item) => item.lineId && item.lineId === line.lineId)
    ?? order.items.find((item) => item.menuItemId === line.menuItemId);
}

function unsentLineName(line: GuestCartLine, items: GuestMenuItem[], order: GuestOrder | null, locale: string): string {
  const named = shownDishName("", items, locale, line.menuItemId);
  if (named && items.some((candidate) => candidate.id === line.menuItemId)) return named;
  const fallback = matchingOrderLine(order, line)?.name?.trim();
  return fallback || line.menuItemId;
}

function chatDraftLines(
  cart: GuestCartLine[],
  menu: GuestMenuResult | null,
  order: GuestOrder | null,
  locale: string,
  sharedLabel: (line: GuestCartLine) => string,
  allergyHold: string,
) {
  return cart.flatMap((line) => {
    const quantity = Math.max(0, Number(line.quantity) || 0);
    if (quantity < 1) return [];
    const item = menu?.items.find((candidate) => candidate.id === line.menuItemId);
    const detail = matchingOrderLine(order, line);
    const optionNames = selectedOptionNames(item, line.modifierOptionIds, locale);
    const modifiers = optionNames.length ? optionNames : detail?.modifiers
      ?.filter(option => line.modifierOptionIds.includes(option.optionId))
      .map(option => option.optionName) ?? [];
    const name = unsentLineName(line, menu?.items ?? [], order, locale);
    if (!name) return [];
    const currency = item?.currency || menu?.currency || order?.currency || "ILS";
    let priceLabel: string | null = null;
    if (item) {
      const unit = lineUnitPrice(item, line);
      if (unit !== null) priceLabel = formatMenuPrice(unit * quantity, currency, locale);
    } else if (detail) {
      const unit = Number(detail.unitPrice);
      const total = Number(detail.lineTotal);
      if (Number.isFinite(unit) && unit > 0) priceLabel = formatMenuPrice(unit * quantity, order?.currency || currency, locale);
      else if (Number.isFinite(total) && total > 0 && detail.quantity === quantity) {
        priceLabel = formatMenuPrice(total, order?.currency || currency, locale);
      }
    }
    return [{
      id: line.lineId || line.menuItemId,
      name,
      note: [
        modifiers.join(", "),
        line.shared && sharedLabel(line),
        line.allergyFlag ? allergyHold : null,
        line.notes,
      ].filter(Boolean).join(" · "),
      quantity,
      imageUrl: item?.imageUrl?.trim() ? item.imageUrl : undefined,
      priceLabel,
    }];
  });
}

function cartLineSignature(menuItemId: string, modifierOptionIds: string[], allergyFlag: boolean, notes: string, guestAllergens: readonly string[], allergyText = ""): string {
  return `${menuItemId}\0${[...modifierOptionIds].sort().join("\0")}\0${allergyFlag ? "1" : "0"}\0${notes.trim()}\0${orderedGuestAllergens(guestAllergens).join("\0")}\0${allergyText}`;
}

export function GuestExperience({
  joinedVisit,
  openChatOnEntry = false,
  services,
  viewportWidth = typeof window === "undefined" ? 390 : window.innerWidth,
}: {
  joinedVisit: GuestJoinResult;
  openChatOnEntry?: boolean;
  services: GuestServices;
  viewportWidth?: number;
}) {
  const { t, dir, locale } = useI18n();
  const labels = guestFlowLabels(locale);
  const sessionId = joinedVisit.session.id;
  const { syncSavedPalette } = useTheme();
  const [flow, setFlow] = useState<Flow>(() => joinedVisit.menu
    ? { step: "ready", visit: joinedVisit, menu: joinedVisit.menu }
    : { step: "menu", visit: joinedVisit });
  const [chatOpen, setChatOpen] = useState(openChatOnEntry);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<GuestChatMessage[]>(joinedVisit.menu?.messages ?? []);
  const [submittedInChat, setSubmittedInChat] = useState(false);
  const [chatComplaint, setChatComplaint] = useState<{ kind: GuestComplaintKind; note: string; requestId: string } | null>(null);
  const [remakeChoice, setRemakeChoice] = useState("");
  const serviceAttempt = useRetryKey(`service:${sessionId}`);
  const servicePending = useRef(false);
  const handledVoiceServiceTurns = useRef(new Set<number>());
  const [chatBusy, setChatBusy] = useState(false);
  const [chatNotice, setChatNotice] = useState<GuestNotice | null>(null);
  const [chatCashIntent, setChatCashIntent] = useState<CashPaymentIntent | null>(null);
  const [mode, setMode] = useState<"text" | "voice">("text");
  const [orderOverride, setOrderOverride] = useState<GuestOrder | null>(null);
  const [cart, setCart] = useState<GuestCartLine[]>(() => joinedVisit.menu?.order?.unsentCart ?? []);
  const [submitting, setSubmitting] = useState(false);
  const [checkedCart, setCheckedCart] = useState<string | null>(null);
  const [savingTiming, setSavingTiming] = useState(false);
  const orderAttempt = useRetryKey(`order:${sessionId}`);
  const addLineAttempt = useRetryKey(`add-line:${sessionId}`);
  const chatAttempt = useRetryKey(`chat:${sessionId}`);
  const chatPending = useRef(false);
  const [editingSplit, setEditingSplit] = useState<string | null>(null);
  const checkoutAttempt = useRetryKey(`checkout:${sessionId}`);
  const cashAttempt = useRetryKey(`cash:${sessionId}`);
  const sending = useRef(false);
  const paying = useRef(false);
  const cartRevision = useRef(0);
  const [orderPage, setOrderPage] = useState<"review" | "bill" | null>(null);
  const orderOpen = orderPage !== null;
  const [orderError, setOrderError] = useState<string | null>(null);
  const { bill, billUnavailable, refreshBill, menuRevision, disconnected } = useGuestBill(services, sessionId, flow.step === "ready" && !submitting);
  const canDraftShared = Boolean(services.saveDraftCart && (!services.loadBill || (bill && !billUnavailable && bill.sharedDraftsEnabled !== false)));
  const [billPayMode, setBillPayMode] = useState<null | "others">(null);
  const [splitQty, setSplitQty] = useState<Record<string, number>>({});
  const [cardPay, setCardPay] = useState<PaymentTarget | null>(null);
  const [demoDeclined, setDemoDeclined] = useState(false);
  useEffect(() => { if (!cardPay) setDemoDeclined(false); }, [cardPay]);
  const [payMethod, setPayMethod] = useState<null | PaymentTarget & {
    scope: "mine" | "selection" | "remainder";
    covered: string[];
  }>(null);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<null | {
    amountMinor: number;
    currency: string;
    last4: string;
    method: string;
    recordingSource?: string | null;
    paymentId?: string;
    payer?: string;
    staffRecorded?: boolean;
    covered: string[];
  }>(null);
  const payplusSandbox = bill?.checkout?.environment !== "production";
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [dishSheet, setDishSheet] = useState<null | { itemId: string; lineId?: string }>(null);
  const [dishError, setDishError] = useState<string | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [menuQuery, setMenuQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [hiddenAllergens, setHiddenAllergens] = useState<string[]>([]);
  const [otherAllergens, setOtherAllergens] = useState("");
  const [allergenPickerOpen, setAllergenPickerOpen] = useState(false);
  const allergenButton = useRef<HTMLButtonElement>(null);
  const allergenPanel = useRef<HTMLDivElement>(null);
  const previousSplit = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (allergenPickerOpen && allergenPanel.current) {
      allergenPanel.current.focus();
      return () => { allergenButton.current?.focus(); };
    }
  }, [allergenPickerOpen]);
  useLayoutEffect(() => {
    if (previousSplit.current && !editingSplit) {
      const buttons = document.querySelectorAll<HTMLButtonElement>("[data-split-opener]");
      const opener = Array.from(buttons).find(button => button.dataset.splitOpener === previousSplit.current);
      if (opener && !opener.disabled) opener.focus();
      else document.getElementById("guest-order")?.focus();
    }
    previousSplit.current = editingSplit;
  }, [editingSplit]);
  const [tableOpen, setTableOpen] = useState(false);
  const [serviceOpen, setServiceOpen] = useState(false);
  const [serviceFromChat, setServiceFromChat] = useState(false);
  const [sharingDish, setSharingDish] = useState(false);
  const [tableReload, setTableReload] = useState(0);
  const compact = guestShellCompact(viewportWidth);
  const tableState = useGuestTableView(tableOpen || chatOpen || orderOpen ? sessionId : null, services, tableReload);
  useEffect(() => {
    if (!tableState.view?.participants.some((person) => person.dishes.some((dish) => dish.approvalRejected))) return;
    void refreshBill();
  }, [tableState.view, refreshBill]);
  const rows = bill ? billRows(bill).filter(({ ticket, line }) => ticket.status !== "CANCELLED" && (line.quantity || 0) > 0) : [];
  const billedOrders = bill?.orders.filter((ticket) => billedTicketCount(ticket) > 0) ?? [];
  const splitSelection = rows.flatMap(row => {
    const quantity = Math.min(splitQty[row.key] ?? 0, row.available);
    if (quantity < 1) return [];
    return [{ ...row, selection: { ...row.selection, quantity }, amountMinor: row.unitMinor * quantity }];
  });
  const selections = splitSelection.map(row => row.selection);
  const splitTotalMinor = splitSelection.reduce((sum, line) => sum + line.amountMinor, 0);
  const hosted = bill?.checkout?.providerId === "payplus" && bill.checkout.mode === "hosted" && Boolean(services.payplusCheckout);
  const payplusService = Boolean(services.payplusCheckout);
  const demoCheckout = bill?.checkout?.providerId === "demo" && bill.checkout.mode === "demo_card" && Boolean(services.completeCheckout);
  const cashCheckout = Boolean(services.requestPayment && bill && bill.cashEnabled !== false);
  const sharedPayableMinor = Math.max(0, bill?.sharedPayableMinor ?? bill?.outstandingMinor ?? 0);
  const viewerId = services.viewerId?.() ?? null;
  const sentOrders = billedOrders.filter(ticket => viewerId && ticket.guestId === viewerId && ticket.status !== "DRAFT");
  const paymentScope = JSON.stringify([sessionId, viewerId]);
  const paymentHistory = useRef<{ scope: string; ids: Set<string> } | null>(null);
  const [paymentUpdate, setPaymentUpdate] = useState<{ scope: string; ids: string[] } | null>(null);
  useEffect(() => {
    if (!bill || billUnavailable || !viewerId) return;
    const previous = paymentHistory.current;
    const visible = bill.payments ?? [];
    const ids = previous?.scope === paymentScope ? previous.ids : new Set<string>();
    if (previous?.scope === paymentScope) {
      const active = new Set(visible.map(payment => payment.paymentId));
      const fresh = [...active].filter(id => !ids.has(id));
      setPaymentUpdate(current => {
        const existing = current?.scope === paymentScope ? current.ids : [];
        const retained = existing.filter(id => active.has(id));
        if (!fresh.length && retained.length === existing.length) return current;
        return { scope: paymentScope, ids: [...retained, ...fresh] };
      });
    } else {
      setPaymentUpdate(null);
    }
    for (const payment of visible) ids.add(payment.paymentId);
    paymentHistory.current = { scope: paymentScope, ids };
  }, [bill, billUnavailable, paymentScope, viewerId]);
  const addGoodbyes = useCallback((paymentIds: string[]) => {
    if (!paymentIds.length) return;
    setMessages(current => {
      const seen = new Set(current.map(message => message.goodbyeKey));
      const additions: GuestChatMessage[] = [];
      for (const id of paymentIds) {
        const goodbyeKey = JSON.stringify([paymentScope, id]);
        if (seen.has(goodbyeKey)) continue;
        seen.add(goodbyeKey);
        additions.push({
          role: "ASSISTANT", text: labels.goodbye, goodbyeKey,
          menuInformationUnavailable: false, orderingUnavailable: false, assistantUnavailable: false,
        });
      }
      return additions.length ? [...current, ...additions] : current;
    });
  }, [paymentScope, labels.goodbye]);
  useEffect(() => {
    if (!viewerId || !bill || billUnavailable) return;
    const covered = (bill.payments ?? []).filter(payment => payment.payerId === viewerId
      || payment.coverage.some(line => line.guestId === viewerId));
    addGoodbyes(covered.map(payment => payment.paymentId));
  }, [bill, billUnavailable, viewerId, addGoodbyes, messages]);
  const participants = tableState.view?.participants;
  const shouldNudge = participants?.some((person) => person.id === viewerId && person.status === "CHOOSING")
    && participants.some((person) => person.id !== viewerId && person.status !== "CHOOSING");
  const nudged = useRef<string | null>(null);
  useEffect(() => {
    if (!shouldNudge || !chatOpen || nudged.current === paymentScope || submittedInChat
      || tableState.view?.sessionId !== sessionId || tableState.error || tableState.loading || billUnavailable) return;
    nudged.current = paymentScope;
    const key = `gaia:order-nudge:${paymentScope}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // The in-memory guard still applies when browser storage is unavailable.
    }
    noteOrderChange(labels.nudge);
  }, [shouldNudge, chatOpen, submittedInChat, tableState.error, tableState.loading, tableState.view?.sessionId, sessionId, paymentScope, billUnavailable, labels.nudge]);
  const figures = bill ? billFigures(bill) : null;
  const myShare = rows.filter(row => viewerId && row.guestId === viewerId && row.available);
  const myTotal = myShare.reduce((sum, row) => sum + row.unitMinor * row.available, 0);
  const shareReceipt = viewerId && !myTotal && rows.some(row => row.guestId === viewerId && row.lock === "paid")
    ? bill?.payments?.slice().reverse().find(payment => payment.coverage.some(row => row.guestId === viewerId)
      && ["CASH", "DEMO_CARD", "PAYPLUS_CARD"].includes(payment.method))
    : undefined;
  const heldBill = bill && hasHeld(bill);
  const splitPayableMinor = splitTotalMinor <= sharedPayableMinor ? splitTotalMinor : 0;
  const payScopeLabel = payMethod?.scope === "mine"
    ? t.guest.payScopeMine
    : payMethod?.scope === "remainder"
      ? t.guest.payScopeRemainder
      : t.guest.payScopeSelection;

  const paymentTarget = cardPay ?? payMethod;
  const staleTarget = bill && ((paymentTarget && (!currentTarget(bill, paymentTarget) || (cardPay && !demoCheckout)))
    || (receiptOpen && receipt?.paymentId && !bill.payments?.some(p => p.paymentId === receipt.paymentId)));
  const payBlocked = submitting || billUnavailable || Boolean(staleTarget || editingSplit);
  const checkoutView = receiptOpen && receipt ? "receipt" : cardPay ? "demo" : payMethod ? "method" : "bill";
  const surface = orderPage === "review" ? "review" : orderOpen ? checkoutView : serviceOpen ? "service" : chatOpen ? "chat" : tableOpen ? "table" : "menu";
  const previousSurface = useRef(surface);
  const returnTo = useRef<"menu" | "chat">("menu");
  const paymentOpener = useRef<string | null>(null);

  function leavePayment() {
    setCardPay(null);
    setPayMethod(null);
    setReceiptOpen(false);
    setOrderError(null);
  }

  useLayoutEffect(() => {
    if (previousSurface.current === surface) return;
    const from = previousSurface.current;
    previousSurface.current = surface;
    if ((surface === "bill" || surface === "review") && (from === "chat" || from === "menu")) returnTo.current = from;
    const restored = surface === "bill" && paymentOpener.current
      ? document.querySelector<HTMLElement>(`#guest-order [data-pay-action="${paymentOpener.current}"]`) : null;
    if (surface === "bill") paymentOpener.current = null;
    const focusTarget = restored ?? document.querySelector<HTMLElement>(orderOpen ? "#guest-order h2, #guest-order h3"
        : serviceOpen ? ".guest-service h2" : from === "service" && chatOpen ? ".guest-chat-actions button:last-child"
        : from === "service" ? ".guest-chip.is-service" : (from === "bill" || from === "review") && !chatOpen ? ".guest-cartbar button"
        : ".guest-topnav [aria-pressed=true]");
    if (focusTarget) {
      if (focusTarget.tagName.startsWith("H")) focusTarget.tabIndex = -1;
      focusTarget.focus({ preventScroll: true });
      focusTarget.scrollIntoView?.({ block: "nearest" });
    }
  }, [surface, orderOpen, serviceOpen, chatOpen]);

  useEffect(() => {
    if (!orderOpen) {
      setEditingSplit(null);
      setCardPay(null);
      setPayMethod(null);
      setReceiptOpen(false);
      setBillPayMode(null);
      setSplitQty({});
    } else if (staleTarget && !submitting) {
      leavePayment();
      setSplitQty({});
      setBillPayMode(null);
      setOrderError(labels.stale);
    }
  }, [orderOpen, staleTarget, submitting, labels.stale]);

  async function payplus(target: PaymentTarget, resumeLink = false, cancelLink = false) {
    const reservedHosted = Boolean(target.accountId && bill?.accounts?.some((account) =>
      account.accountId === target.accountId && account.hosted === true && account.status === "RESERVED"
      && account.participantAuthUid === viewerId));
    if ((!hosted && !reservedHosted) || !services.payplusCheckout || payBlocked || paying.current || !bill
      || (!target.accountId && !currentTarget(bill, target))) return;
    paying.current = true;
    setSubmitting(true);
    setOrderError(null);
    try {
      const result = await services.payplusCheckout({ sessionId, billAmountMinor: target.amountMinor,
        ...(target.accountId ? { accountId: target.accountId } : {}),
        ...(target.selections ? { selections: target.selections } : {}),
        idempotencyKey: checkoutAttempt.get(["payplus", sessionId, target]), returnPath: window.location.pathname, resumeLink, cancelLink });
      if (result.url && ["https://paymentsdev.payplus.co.il", "https://payments.payplus.co.il"].includes(new URL(result.url).origin)) {
        window.location.assign(result.url);
      } else if (!result.paid && !result.cancelPending && !result.released) setOrderError(labels.unconfirmed);
      if (result.paid || result.released) checkoutAttempt.reset();
      setPayMethod(null);
    } catch { setOrderError(labels.unconfirmed); }
    finally {
      await refreshBill();
      paying.current = false;
      setSubmitting(false);
    }
  }

  async function requestCash(target: PaymentTarget) {
    if (!services.requestPayment || !cashCheckout || payBlocked || paying.current || !bill || !currentTarget(bill, target)) return;
    const { amountMinor, selections } = target;
    paying.current = true;
    setSubmitting(true);
    setOrderError(null);
    try {
      await services.requestPayment(sessionId, amountMinor, 0, cashAttempt.get([sessionId, amountMinor, selections, target.remainderKey]), selections);
      cashAttempt.reset();
      setSplitQty({});
      setBillPayMode(null);
      setPayMethod(null);
      setCheckoutNotice(t.guest.cashWaiting);
    } catch {
      setOrderError(labels.unconfirmed);
    } finally {
      await refreshBill();
      paying.current = false;
      setSubmitting(false);
    }
  }

  async function completeDemo(last4: string, simulateFailure = false) {
    if (paying.current || payBlocked || !services.completeCheckout || !demoCheckout || !cardPay || !bill) return;
    paying.current = true;
    setSubmitting(true);
    setOrderError(null);
    const paid = cardPay;
    setDemoDeclined(false);
    const covered = payMethod?.covered ?? bill.accounts?.find((entry) => entry.accountId === paid.accountId)?.lines.map(accountLabel) ?? [];
    try {
      const result = await services.completeCheckout(sessionId, {
        providerId: "demo", last4, billAmountMinor: paid.amountMinor, selections: paid.selections, accountId: paid.accountId,
        ...(simulateFailure ? { simulateFailure: true } : {}),
      }, checkoutAttempt.get([sessionId, paid, bill.paidMinor, simulateFailure]));
      if (simulateFailure) {
        setOrderError(labels.unconfirmed);
        return;
      }
      checkoutAttempt.reset();
      setCardPay(null);
      setPayMethod(null);
      setSplitQty({});
      setBillPayMode(null);
      if (result?.paymentId) addGoodbyes([result.paymentId]);
      setReceipt({ amountMinor: paid.amountMinor, currency: bill.currency, last4, method: "DEMO_CARD", covered, payer: joinedVisit.displayName });
      setReceiptOpen(true);
    } catch (cause) {
      if (simulateFailure && cause instanceof Error && /^Simulated payment declined\./i.test(cause.message)) {
        checkoutAttempt.reset();
        setDemoDeclined(true);
      } else {
        setOrderError(labels.unconfirmed);
      }
    } finally {
      await refreshBill();
      paying.current = false;
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (joinedVisit.menu) return;
    let cancelled = false;
    services.loadMenu(joinedVisit.session.id, locale).then((menu) => {
      if (cancelled) return;
      setMessages(menu.messages);
      setFlow({ step: "ready", visit: joinedVisit, menu });
      if (Array.isArray(menu.order?.unsentCart)) {
        setCart((current) => current.length ? current : menu.order!.unsentCart!);
      }
    }).catch((error: unknown) => {
      if (!cancelled) setFlow({ step: "menu-error", visit: joinedVisit, notice: classifyGuestError(error, "menu") });
    });
    return () => { cancelled = true; };
  }, [joinedVisit, locale, services]);

  const restaurantThemeId = flow.step === "ready"
    ? (flow.menu.themeId ?? flow.visit.session.themeId ?? null)
    : flow.step === "menu" || flow.step === "menu-error"
      ? (flow.visit.session.themeId ?? null)
      : null;
  const restaurantThemeReady = flow.step === "ready" || flow.step === "menu" || flow.step === "menu-error";
  useEffect(() => {
    syncSavedPalette(restaurantThemeReady ? restaurantThemeId : null);
  }, [restaurantThemeId, restaurantThemeReady, syncSavedPalette]);

  const readySessionId = flow.step === "ready" ? flow.visit.session.id : null;
  const previousMenuLocale = useRef(locale);
  const [menuRefreshFailed, setMenuRefreshFailed] = useState(false);
  const [menuRetry, setMenuRetry] = useState(0);
  const languageWrite = useRef(Promise.resolve());
  useEffect(() => {
    if (previousMenuLocale.current === locale || !services.saveLanguage) return;
    const save = () => services.saveLanguage!(sessionId, locale);
    languageWrite.current = languageWrite.current.then(save).catch(() => setOrderError(t.guest.network));
  }, [locale, services, sessionId, t]);
  useEffect(() => {
    const languageChanged = previousMenuLocale.current !== locale;
    previousMenuLocale.current = locale;
    if (!readySessionId) return undefined;
    const sessionId = readySessionId;
    let cancelled = false;
    let sequence = 0;
    const refreshAvailability = () => {
      if (cancelled || document.hidden || disconnected) return;
      const currentRequest = ++sequence;
      void services.loadMenu(sessionId, locale).then((menu) => {
        if (cancelled || currentRequest !== sequence) return;
        setMenuRefreshFailed(false);
        setFlow((current) => {
          if (current.step !== "ready" || current.visit.session.id !== sessionId) return current;
          return { ...current, menu: { ...menu, messages: current.menu.messages } };
        });
      }).catch(() => {
        if (!cancelled && currentRequest === sequence) setMenuRefreshFailed(true);
      });
    };
    if (languageChanged || menuRevision || menuRetry) refreshAvailability();
    const timer = services.subscribeGuestUpdates ? undefined : window.setInterval(refreshAvailability, 5000);
    document.addEventListener("visibilitychange", refreshAvailability);
    window.addEventListener("online", refreshAvailability);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshAvailability);
      window.removeEventListener("online", refreshAvailability);
    };
  }, [locale, readySessionId, services, menuRevision, disconnected, menuRetry]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const sync = () => {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      document.documentElement.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
    };
  }, []);

  useEffect(() => () => { void services.stopVoice?.(); }, [services]);

  const refreshVisit = useCallback((sessionId: string) => {
    const tasks: Array<Promise<unknown>> = [refreshBill()];
    if (services.loadOrder) {
      const revision = ++cartRevision.current;
      tasks.push(services.loadOrder(sessionId).then((next) => {
        if (cartRevision.current !== revision || sending.current) return;
        if (next.orderId) setOrderOverride(next);
        if (Array.isArray(next.unsentCart)) setCart(next.unsentCart);
      }).catch(() => undefined));
    }
    return Promise.all(tasks);
  }, [services, refreshBill]);

  useEffect(() => {
    if (services.subscribeGuestUpdates || mode !== "voice" || savingTiming || submitting
      || flow.step !== "ready" || !services.loadOrder) return undefined;
    const sessionId = flow.visit.session.id;
    const timer = window.setInterval(() => {
      void refreshVisit(sessionId);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [mode, flow, services, refreshVisit, savingTiming, submitting]);

  async function reloadMenu(visit: GuestJoinResult) {
    setFlow({ step: "menu", visit });
    try {
      const menu = await services.loadMenu(visit.session.id, locale);
      setMessages(menu.messages);
      setFlow({ step: "ready", visit, menu });
    } catch (error) {
      setFlow({ step: "menu-error", visit, notice: classifyGuestError(error, "menu") });
    }
  }

  const { voiceVisual, muted, held, setHolding, toggleMute, speakAssistant, startVoice, stopVoice } =
    useGuestChatVoice({ services, setOrderError, setChatOpen, rememberLiveLine, refreshVisit,
      reviewSubmission: () => ({ blocked: submitBlocked || cart.length === 0, drinkTiming: drinkTimingForCart, quantityConfirmed: largeItems.length > 0 && quantityChecked }) });
  const closed = bill?.sessionStatus === "CLOSED";
  const voiceAllowed = !closed && bill?.voiceEnabled !== false;
  useEffect(() => {
    if (closed) {
      services.stopSpeech?.();
      void services.stopVoice?.();
    }
  }, [closed, services]);
  useEffect(() => {
    if (!voiceAllowed && mode === "voice") {
      setMode("text");
      void stopVoice();
    }
  }, [voiceAllowed, mode, stopVoice]);

  function answerQuantityCheck(text: string) {
    if (!largeItems.length || timingRequired || savingTiming || submitting || addingId || editingSplit
      || chatComplaint || chatCashIntent || messages.at(-1)?.addConfirmation || messages.at(-1)?.quickReplies?.length) return false;
    const answer = text.trim().replace(/[.!?؟。]+$/u, "").toLowerCase();
    const yes = /^(?:yes|כן|да|نعم|sí|si|oui)$/u.test(answer);
    const no = /^(?:no|לא|нет|لا|non)$/u.test(answer);
    if ((!yes && !no) || (yes && quantityChecked)) return false;
    setCheckedCart(yes ? cartIdentity : null);
    setOrderError(null);
    return true;
  }

  function rememberLiveLine(role: GuestChatMessage["role"], text: string, turn: number, final = true, turnId?: string | null) {
    if (!text.trim()) return;
    if (role === "GUEST") {
      if (final && answerQuantityCheck(text)) {
        setMessages(current => placeLiveChatLine(current, role, text, turn));
        return;
      }
      const service = final ? chatServiceIntent(text) : null;
      if (service && !handledVoiceServiceTurns.current.has(turn)) {
        handledVoiceServiceTurns.current.add(turn);
        void processServiceIntent(text, service, true, turnId);
      }
      const cash = final ? cashPaymentIntent(text) : null;
      if (cash) setChatCashIntent(cash);
      else {
        const timing = matchingTiming(text);
        if (timing) applyChannelTiming(timing);
      }
    }
    setChatOpen(true);
    setMessages((current) => placeLiveChatLine(current, role, text, turn));
  }

  function openDish(item: GuestMenuItem, lineId?: string) {
    setDishError(null);
    setOrderError(null);
    setDishSheet({ itemId: item.id, lineId });
  }

  function quickAdd(visit: GuestJoinResult, item: GuestMenuItem) {
    const needsDetails = (item.modifierGroups ?? []).some((group) => groupRule(group).required);
    if (needsDetails || sharingDish) {
      openDish(item);
      return;
    }
    void commitDish(visit, item, blankDraft(sharingDish));
  }

  function noteOrderChange(text: string) {
    setMessages((current) => [...current, {
      role: "ASSISTANT",
      text,
      menuInformationUnavailable: false,
      orderingUnavailable: false,
      assistantUnavailable: false,
    }]);
  }

  function dishLabel(item: GuestMenuItem) {
    return menuDisplayName(item.name, item.localizedNames, locale);
  }

  function cartLineLabel(line: GuestCartLine) {
    const readyMenu = flow.step === "ready" ? flow.menu : null;
    const items = readyMenu?.items ?? [];
    const item = items.find((candidate) => candidate.id === line.menuItemId);
    if (item) return dishLabel(item);
    return unsentLineName(line, items, orderOverride ?? readyMenu?.order ?? null, locale);
  }

  function confirmAdded(item: GuestMenuItem, forTheTable: boolean) {
    noteOrderChange(forTheTable ? t.guest.addedForTable(dishLabel(item)) : t.guest.addedDish(dishLabel(item)));
  }

  async function commitDish(visit: GuestJoinResult, item: GuestMenuItem, draft: DishDraft, editingLineId?: string): Promise<boolean> {
    const stock = dishStockState(item);
    const forTheTable = draft.forTheTable && !editingLineId;
    if (addingId || (stock !== "available" && stock !== "limited")) return false;
    if (forTheTable && !canDraftShared) {
      setDishError(t.guest.orderFailed);
      return false;
    }
    const issue = draftIssue(item, draft);
    if (issue === "stock") {
      setDishError(t.guest.dishOutOfStock);
      return false;
    }
    if (issue) {
      setDishError(issue === "required" ? t.guest.chooseRequired : t.guest.optionLimit);
      return false;
    }
    const modifierOptionIds = draftOptionIds(item, draft);
    const notes = clampDishNote(draft.notes);
    const allergyText = draft.allergyText.trim();
    const allergyFlag = draft.allergyFlag === true || draft.guestAllergens.length > 0 || Boolean(allergyText);
    const guestAllergens = allergyFlag ? orderedGuestAllergens(draft.guestAllergens) : [];
    const cap = quantityCap(item);
    const quantity = Math.max(1, Math.min(cap, draft.quantity || 1));
    setAddingId(editingLineId ?? item.id);
    cartRevision.current++;
    setOrderError(null);
    setDishError(null);
    try {
      if (editingLineId && services.saveDraftCart) {
        const previous = cart.find((line) => line.lineId === editingLineId);
        const nextSignature = cartLineSignature(item.id, modifierOptionIds, allergyFlag, notes, guestAllergens, allergyText);
        const previousSignature = previous
          ? cartLineSignature(previous.menuItemId, previous.modifierOptionIds, previous.allergyFlag === true, previous.notes, previous.guestAllergens ?? [], previous.allergyText)
          : "";
        const next = cart.map((line) => (
          line.lineId === editingLineId ? { ...line, modifierOptionIds, notes, allergyFlag, guestAllergens, allergyText } : line
        ));
        await services.saveDraftCart(visit.session.id, next);
        setCart(next);
        if (nextSignature !== previousSignature) noteOrderChange(t.guest.updatedDish(dishLabel(item)));
        return true;
      }
      if (services.saveDraftCart) {
        const signature = cartLineSignature(item.id, modifierOptionIds, allergyFlag, notes, guestAllergens, allergyText);
        const existing = cart.find((line) => !forTheTable && !line.shared && (
          cartLineSignature(line.menuItemId, line.modifierOptionIds, line.allergyFlag === true, line.notes, line.guestAllergens ?? [], line.allergyText) === signature
        ));
        const currentQty = itemCartQuantity(cart, item.id);
        if (currentQty >= cap) {
          setDishError(t.guest.dishOutOfStock);
          return false;
        }
        const nextQuantity = (existing?.quantity ?? 0) + Math.min(cap - currentQty, quantity);
        const line: GuestCartLine = existing
          ? { ...existing, quantity: nextQuantity }
          : {
            lineId: crypto.randomUUID(),
            menuItemId: item.id,
            quantity: nextQuantity,
            ...(forTheTable ? { shared: true } : {}),
            modifierOptionIds,
            notes,
            allergyFlag,
            guestAllergens,
          ...(allergyText ? { allergyText } : {}),
          };
        const next = existing
          ? cart.map((row) => (row.lineId === existing.lineId ? line : row))
          : [...cart, line];
        await services.saveDraftCart(visit.session.id, next);
        setCart(next);
        confirmAdded(item, forTheTable);
        if (forTheTable) {
          noteOrderChange(t.guest.shareAskPrompt);
          setSharingDish(false);
          setOrderPage("review");
          setEditingSplit(line.lineId);
        }
        return true;
      }
      if (!services.addOrderLine) return false;
      const clientMutationId = addLineAttempt.get([
        visit.session.id, item.id, quantity, modifierOptionIds, notes, allergyFlag, guestAllergens, allergyText,
      ]);
      const next = await services.addOrderLine(visit.session.id, {
        menuItemId: item.id,
        quantity,
        modifierOptionIds,
        clientMutationId,
      });
      if (next.ok === false) {
        setDishError(next.error || t.guest.orderFailed);
        return false;
      }
      addLineAttempt.reset();
      setOrderOverride(next);
      setOrderPage("review");
      setChatOpen(false);
      confirmAdded(item, false);
      return true;
    } catch (error) {
      const message = t.guest.orderFailed;
      setDishError(message);
      setOrderError(message);
      return false;
    } finally {
      setAddingId(null);
    }
  }

  async function adjustQuantity(visit: GuestJoinResult, item: GuestMenuItem, delta: number) {
    const stock = dishStockState(item);
    if (stock !== "available" && stock !== "limited") return;
    const cap = quantityCap(item);
    const draftQty = itemCartQuantity(cart, item.id);
    if (services.saveDraftCart && draftQty > 0) {
      if (addingId) return;
      const related = cart.filter((line) => line.menuItemId === item.id);
      const target = related[related.length - 1];
      if (!target) return;
      let next: GuestCartLine[];
      if (delta > 0) {
        if (draftQty >= cap) return;
        next = cart.map((line) => (line.lineId === target.lineId ? { ...line, quantity: target.quantity + 1 } : line));
      } else if (target.quantity <= 1) {
        next = cart.filter((line) => line.lineId !== target.lineId);
      } else {
        next = cart.map((line) => (line.lineId === target.lineId ? { ...line, quantity: target.quantity - 1 } : line));
      }
      setAddingId(item.id);
      setOrderError(null);
      try {
        await services.saveDraftCart(visit.session.id, next);
        setCart(next);
        const name = dishLabel(item);
        if (delta > 0) {
          const updated = next.find((line) => line.lineId === target.lineId);
          noteOrderChange(t.guest.updatedDishQuantity(name, updated?.quantity ?? target.quantity + 1));
        } else if (target.quantity <= 1) {
          noteOrderChange(t.guest.removedDish(name));
        } else {
          noteOrderChange(t.guest.updatedDishQuantity(name, target.quantity - 1));
        }
      } catch (error) {
        setOrderError(t.guest.orderFailed);
      } finally {
        setAddingId(null);
      }
    }
  }

  async function saveAllocation(id: string, mode: "ALL" | "SUBSET", participantIds: string[], draft = false, expectedVersion?: number) {
    if (submitting) return;
    setSubmitting(true);
    setOrderError(null);
    try {
      if (draft && services.saveDraftCart) {
        const next = cart.map(line => line.lineId === id
          ? { ...line, allocationMode: mode, allocationParticipantIds: participantIds } : line);
        cartRevision.current++;
        await services.saveDraftCart(sessionId, next);
        setCart(next);
      } else if (!draft && services.setSharedAllocation) {
        await services.setSharedAllocation(sessionId, id, mode, participantIds, expectedVersion);
        setSplitQty({});
        setTableReload(current => current + 1);
        await refreshBill();
      }
      setEditingSplit(null);
    } catch {
      setOrderError(t.guest.orderFailed);
      if (!draft) {
        setEditingSplit(null);
        setTableReload(current => current + 1);
        await refreshBill();
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function changeCartLine(visit: GuestJoinResult, lineId: string, nextQuantity: number) {
    if (!services.saveDraftCart || addingId) return;
    const line = cart.find((candidate) => candidate.lineId === lineId);
    if (!line) return;
    const item = (flow.step === "ready" ? flow.menu.items : []).find((candidate) => candidate.id === line.menuItemId);
    const cap = item ? quantityCap(item) : 20;
    const others = cart
      .filter((candidate) => candidate.menuItemId === line.menuItemId && candidate.lineId !== lineId)
      .reduce((sum, candidate) => sum + Math.max(0, candidate.quantity || 0), 0);
    if (nextQuantity > line.quantity && others + nextQuantity > cap) return;
    const next = nextQuantity < 1
      ? cart.filter((candidate) => candidate.lineId !== lineId)
      : cart.map((candidate) => (candidate.lineId === lineId ? { ...candidate, quantity: nextQuantity } : candidate));
    setAddingId(lineId);
    setOrderError(null);
    try {
      await services.saveDraftCart(visit.session.id, next);
      setCart(next);
      const name = cartLineLabel(line);
      noteOrderChange(nextQuantity < 1 ? t.guest.removedDish(name) : t.guest.updatedDishQuantity(name, nextQuantity));
    } catch (error) {
      setOrderError(t.guest.orderFailed);
    } finally {
      setAddingId(null);
    }
  }

  async function processServiceIntent(text: string, intent: ChatServiceIntent, fromVoice = false, turnId?: string | null) {
    if (servicePending.current) return false;
    servicePending.current = true;
    setChatBusy(true);
    setChatNotice(null);
    setChatCashIntent(null);
    if (fromVoice) {
      setMode("text");
      await stopVoice();
    }
    try {
      if (intent.type === "service") {
        if (!services.requestService || billUnavailable || bill?.serviceButtons?.[intent.kind] === false) {
          noteOrderChange(labels.serviceDisabled);
          return true;
        }
        await services.requestService(sessionId, intent.kind, "", turnId ?? serviceAttempt.get([sessionId, text, intent]));
        noteOrderChange(labels.serviceSent);
      } else {
        if (!services.requestComplaint) { noteOrderChange(labels.serviceDisabled); return true; }
        const note = text.replace(/\s+/g, " ");
        const report = note.length <= 240 ? note : note.slice(0, 117) + " … " + note.slice(-120);
        const result = await services.requestComplaint(sessionId, { kind: intent.kind, note: report, remakeRequested: false },
          turnId ?? serviceAttempt.get([sessionId, text, intent]));
        noteOrderChange(labels.complaintApology);
        // An explicitly filed issue stays visible to staff even if the guest declines a remake or leaves.
        if (result && result.requestId && intent.kind !== "OTHER") {
          setRemakeChoice("");
          setChatComplaint({ kind: intent.kind, note: report, requestId: result.requestId });
        }
      }
      serviceAttempt.reset();
      return true;
    } catch (error) {
      if (error instanceof Error && error.message.includes("This request is turned off.")) {
        noteOrderChange(labels.serviceDisabled);
        return true;
      }
      setChatNotice(classifyGuestError(error, "assistant"));
      setDraft(text);
      return false;
    } finally {
      servicePending.current = false;
      setChatBusy(false);
    }
  }

  async function chooseComplaintRemake() {
    const complaint = chatComplaint;
    const dish = submittedBillDishes(bill, viewerId).find((entry) => `${entry.orderId}:${entry.lineId}` === remakeChoice);
    if (!complaint || !dish || !services.requestComplaint || servicePending.current || billUnavailable) return;
    servicePending.current = true;
    setChatBusy(true);
    setChatNotice(null);
    try {
      await services.requestComplaint(sessionId, { ...complaint, remakeRequested: true, orderId: dish.orderId, lineId: dish.lineId },
        serviceAttempt.get([sessionId, complaint.requestId, dish.orderId, dish.lineId]));
      serviceAttempt.reset();
      setChatComplaint(null);
      noteOrderChange(labels.complaintRemakeSent);
    } catch (error) {
      setChatNotice(classifyGuestError(error, "assistant"));
    } finally {
      servicePending.current = false;
      setChatBusy(false);
    }
  }

  async function declineComplaintRemake() {
    if (!chatComplaint || !services.requestComplaint || servicePending.current) return;
    const complaint = chatComplaint;
    servicePending.current = true;
    setChatBusy(true);
    setChatNotice(null);
    try {
      await services.requestComplaint(sessionId, { ...complaint, remakeRequested: false, remakeDeclined: true },
        serviceAttempt.get([sessionId, complaint.requestId, "decline"]));
      serviceAttempt.reset();
      setChatComplaint(null);
      noteOrderChange(labels.complaintApology);
    } catch (error) {
      setChatNotice(classifyGuestError(error, "assistant"));
    } finally {
      servicePending.current = false;
      setChatBusy(false);
    }
  }

  async function sendQuestion(visit: GuestJoinResult, quickReply?: string) {
    const text = (quickReply ?? draft).trim();
    if (!text || chatBusy || savingTiming || submitting || chatPending.current) return;
    const service = chatServiceIntent(text);
    if (service) {
      setDraft("");
      setMessages((current) => [...current, { role: "GUEST", text,
        menuInformationUnavailable: false, orderingUnavailable: false, assistantUnavailable: false }]);
      if (!await processServiceIntent(text, service)) {
        setMessages((current) => current.at(-1)?.role === "GUEST" && current.at(-1)?.text === text ? current.slice(0, -1) : current);
      }
      return;
    }
    const cash = cashPaymentIntent(text);
    if (cash) {
      setDraft("");
      setChatNotice(null);
      setChatCashIntent(cash);
      setMessages((current) => [...current, { role: "GUEST", text, menuInformationUnavailable: false,
        orderingUnavailable: false, assistantUnavailable: false }]);
      return;
    }
    setChatCashIntent(null);
    const namedChoice = matchNamedDrinkTiming(text, drinkLines.flatMap((line) => {
      if (!line.lineId) return [];
      const item = cartItems[cart.findIndex((entry) => entry.lineId === line.lineId)];
      return item ? [{ lineId: line.lineId, names: [dishLabel(item), item.name] }] : [];
    }), drinkTimingChoices);
    if (namedChoice) {
      await chooseTiming(namedChoice.timing, namedChoice.lineId);
      setDraft("");
      return;
    }
    const typedTiming = matchingTiming(text);
    if (typedTiming) {
      applyChannelTiming(typedTiming);
      setDraft("");
      return;
    }
    if (answerQuantityCheck(text)) {
      setDraft("");
      setChatNotice(null);
      setMessages(current => [...current, { role: "GUEST", text, menuInformationUnavailable: false,
        orderingUnavailable: false, assistantUnavailable: false }]);
      return;
    }
    if (cart.length && (submitBlocked || largeItems.length) && /^(?:yes|confirm|send|confirm and send|כן|אישור|שליחה|да|подтвердить|نعم|تأكيد|sí|confirmar|oui|confirmer)[.!?]*$/iu.test(text)) {
      if (submitBlocked) setOrderError(timingRequired ? t.guest.drinkTiming : labels.quantityCheck);
      else {
        setDraft("");
        await submitCart(visit.session.id, drinkTimingForCart);
      }
      return;
    }
    chatPending.current = true;
    // A typed turn uses the menu assistant and its read-aloud. An accidental mic
    // press leaves mode on "voice", which would skip that speech until reload.
    if (mode === "voice") {
      setMode("text");
      await stopVoice();
    }
    services.preparePlayback?.();
    setDraft("");
    setChatBusy(true);
    setChatNotice(null);
    setMessages((current) => [...current, {
      role: "GUEST",
      text,
      menuInformationUnavailable: false,
      orderingUnavailable: false,
      assistantUnavailable: false,
    }]);
    try {
      const key = chatAttempt.get([visit.session.id, text, locale, drinkTimingForCart]);
      const answer: GuestAnswer = await services.ask(visit.session.id, text, locale, drinkTimingForCart, key);
      chatAttempt.reset();
      cartRevision.current++;
      if (Array.isArray(answer.unsentCart)) setCart(answer.unsentCart);
      if (answer.orderSubmitted) {
        setSubmittedInChat(true);
        setCart(answer.unsentCart ?? []);
        setCheckedCart(null);
        await refreshBill();
      }
      setMessages((current) => [...current, {
        role: "ASSISTANT",
        text: answer.sessionClosed ? t.guest.sessionClosed : answer.reply,
        quickReplies: answer.quickReplies,
        addConfirmation: answer.addConfirmation,
        menuInformationUnavailable: answer.sessionClosed ? false : answer.menuInformationUnavailable,
        orderingUnavailable: answer.sessionClosed ? false : answer.orderingUnavailable,
        assistantUnavailable: answer.sessionClosed ? false : answer.assistantUnavailable,
      }]);
      if (voiceAllowed && !answer.sessionClosed && !answer.assistantUnavailable && answer.reply.trim()) {
        speakAssistant(visit.session.id);
      }
    } catch (error) {
      setDraft((value) => value || text);
      setMessages((current) => current.at(-1)?.role === "GUEST" && current.at(-1)?.text === text ? current.slice(0, -1) : current);
      setChatNotice(classifyGuestError(error, "assistant"));
    } finally {
      chatPending.current = false;
      setChatBusy(false);
    }
  }

  const visit = flow.step === "ready" || flow.step === "menu" || flow.step === "menu-error" ? flow.visit : null;
  const menu = flow.step === "ready" ? flow.menu : null;
  const cartItems = cart.map((line) => menu?.items.find((item) => item.id === line.menuItemId));
  const hasDrinks = cartItems.some((item) => item?.isDrink === true);
  const timingLabels = [
    ["NOW", t.guest.drinkNow],
    ["WITH_STARTERS", t.guest.drinkWithStarters],
    ["WITH_MAINS", t.guest.drinkWithMains],
  ] as const;
  const offeredTimings = availableDrinkTimings(cart, cartItems, bill?.activeFoodCourses);
  const drinkTimingChoices = timingLabels.filter(([timing]) => offeredTimings.includes(timing));
  const drinkLines = cart.filter((_, index) => cartItems[index]?.isDrink);
  const availableTiming = (line: GuestCartLine) => staleCourseTarget(line, bill?.activeCourseTargets)
    ? undefined : drinkTimingChoices.find(([choice]) => line.drinkTiming === choice)?.[0];
  const staleTiming = drinkLines.some((line) => line.drinkTiming && !availableTiming(line));
  const automaticNow = !staleTiming && drinkTimingChoices.length === 1 && !billUnavailable && (bill || !services.loadBill);
  const timingRequired = hasDrinks && !automaticNow && drinkLines.some((line) => !availableTiming(line));
  const perDrinkTimingNeeded = drinkLines.length > 1 && (drinkTimingChoices.length > 1 || staleTiming) && Boolean(services.saveDraftCart);
  const drinkTimingForCart = automaticNow ? "NOW" : !timingRequired && new Set(drinkLines.map(availableTiming)).size === 1
    ? availableTiming(drinkLines[0]) : undefined;
  const largeItems = [...new Set(cart.map((line) => line.menuItemId))]
    .map((id) => ({ id, quantity: itemCartQuantity(cart, id) })).filter(({ quantity }) => quantity > 3);
  const cartIdentity = JSON.stringify(cart);
  useLayoutEffect(() => { setCheckedCart(null); }, [sessionId, cartIdentity]);
  const quantityChecked = checkedCart === cartIdentity;
  const submitBlocked = Boolean(submitting || chatBusy || addingId || savingTiming || timingRequired || editingSplit
    || (!canDraftShared && cart.some(line => line.shared))
    || cart.some((line) => line.shared && line.allocationMode !== "ALL" && line.allocationMode !== "SUBSET")
    || (largeItems.length && !quantityChecked) || (hasDrinks && services.loadBill && (!bill || billUnavailable)));

  function matchingTiming(text: string) {
    if (drinkTimingChoices.length < 2 && !staleTiming) return;
    return matchDrinkTiming(text, drinkTimingChoices);
  }

  async function chooseTiming(timing: GuestDrinkTiming, lineId?: string) {
    if (submitting || savingTiming || addingId || !drinkTimingChoices.some(([option]) => option === timing)) return;
    const next = cart.map((line, index) => {
      if (!cartItems[index]?.isDrink || (lineId && line.lineId !== lineId)) return line;
      const changed = { ...line, drinkTiming: timing };
      delete changed.serviceOrderId;
      return changed;
    });
    setSavingTiming(true);
    setOrderError(null);
    cartRevision.current++;
    try {
      await services.saveDraftCart?.(sessionId, next);
      cartRevision.current++;
      setCart(next);
    } catch {
      setOrderError(labels.submitFailed);
    } finally {
      setSavingTiming(false);
    }
  }

  function applyChannelTiming(timing: GuestDrinkTiming) {
    if (drinkLines.length === 1) {
      void chooseTiming(timing);
      return;
    }
    const remaining = drinkLines.filter((line) => !availableTiming(line));
    if (remaining.length === 1 && remaining[0].lineId) void chooseTiming(timing, remaining[0].lineId);
    else setOrderError(t.guest.whichDrink);
  }

  const timingBusy = savingTiming || submitting || chatBusy || Boolean(addingId);
  const drinkTimingShortcut = drinkTimingChoices.length > 1 || staleTiming ? (
    <div className="guest-drink-timing" role="group" aria-label={perDrinkTimingNeeded ? t.guest.drinkTimingAll : t.guest.drinkTiming}>
      <p>{perDrinkTimingNeeded ? t.guest.drinkTimingAll : t.guest.drinkTiming}</p>
      {staleTiming && !billUnavailable && (bill || !services.loadBill) && orderError !== labels.drinkCourseUnavailable ? <p role="status">{labels.drinkCourseUnavailable}</p> : null}
      {drinkTimingChoices.map(([timing, label]) => (
        <button key={timing} type="button" className="guest-chip"
          disabled={timingBusy}
          aria-pressed={drinkTimingForCart === timing} onClick={() => void chooseTiming(timing)}>
          {label}
        </button>
      ))}
    </div>
  ) : null;
  function lineTimingControls(line: GuestCartLine, lineItem: GuestMenuItem | undefined) {
    if (!lineItem?.isDrink || !perDrinkTimingNeeded) return null;
    const name = dishLabel(lineItem);
    return (
      <div className="guest-drink-timing guest-line-timing" role="group" aria-label={`${name} · ${t.guest.drinkTiming}`}>
        <p>{name}</p>
        {drinkTimingChoices.map(([timing, label]) => (
          <button key={timing} type="button" className="guest-chip"
            disabled={timingBusy}
            aria-pressed={availableTiming(line) === timing}
            onClick={() => void chooseTiming(timing, line.lineId)}>
            {label}
          </button>
        ))}
      </div>
    );
  }
  const perDrinkTimingControls = perDrinkTimingNeeded ? (
    <div className="guest-drink-timing-each">
      <p>{t.guest.drinkTimingEach}</p>
      {drinkLines.map((line) => lineTimingControls(line, cartItems[cart.findIndex((entry) => entry.lineId === line.lineId)]))}
    </div>
  ) : null;
  const drinkTimingControls = <>
    {drinkTimingShortcut}
    {perDrinkTimingControls}
  </>;
  const quantityCheck = largeItems.length > 0 ? <label className="guest-quantity-check">
    <input type="checkbox" checked={quantityChecked} disabled={submitting}
      onChange={(event) => { setOrderError(null); setCheckedCart(event.target.checked ? cartIdentity : null); }} />
    <span>{labels.quantityCheck}: {largeItems.map(({ id, quantity }) =>
      `${quantity} × ${cartLineLabel(cart.find((line) => line.menuItemId === id)!)}`).join(", ")}
      {chatOpen && !quantityChecked && !timingRequired && <small> {labels.quantityQuestion}</small>}
    </span>
  </label> : null;
  const orderChecks = <>
    {drinkTimingShortcut}
    {quantityCheck}
  </>;
  const chatOrderChecks = <>
    {drinkTimingControls}
    {quantityCheck}
  </>;
  const order = orderOverride ?? menu?.order ?? null;
  const visitId = flow.step === "ready" || flow.step === "menu" ? flow.visit.session.id : null;
  const legacyOrder = !bill && order && order.status !== "CANCELLED" && order.items.length > 0 ? order : null;

  useEffect(() => {
    setHiddenAllergens([]);
    setOtherAllergens("");
    setAllergenPickerOpen(false);
  }, [sessionId]);

  useEffect(() => {
    if (!visitId || !services.loadOrder) return;
    let active = true;
    const revision = ++cartRevision.current;
    void services.loadOrder(visitId).then((next) => {
      if (!active || revision !== cartRevision.current) return;
      if (next.orderId) setOrderOverride(next);
      if (Array.isArray(next.unsentCart)) setCart(next.unsentCart);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [visitId, services]);

  async function submitCart(sessionId: string, timing?: GuestDrinkTiming) {
    if (!services.submitOrder || sending.current || submitBlocked || cart.length === 0) return;
    sending.current = true;
    cartRevision.current++;
    setSubmitting(true);
    setOrderError(null);
    try {
      const key = orderAttempt.get([sessionId, cartIdentity, timing]);
      await services.submitOrder(sessionId, key, timing, largeItems.length ? true : undefined);
      orderAttempt.reset();
      setSubmittedInChat(true);
      setCheckedCart(null);
      setCart([]);
      if (orderPage === "review") setOrderPage("bill");
      await refreshBill();
    } catch (error) {
      const details = (error as { details?: { reason?: string; menuItemId?: string } } | null)?.details;
      const message = error instanceof Error ? error.message : "";
      const unavailable = cart.find(line => {
        if (details?.reason === "ITEM_UNAVAILABLE") return line.menuItemId === details.menuItemId;
        const item = menu?.items.find(candidate => candidate.id === line.menuItemId);
        return item && message === `${item.name} is unavailable.`;
      });
      if (drinkCourseUnavailable(error)) {
        setOrderError(labels.drinkCourseUnavailable);
      } else if (unavailable) {
        setOrderError(`${cartLineLabel(unavailable)} · ${t.guest.dishOutOfStock}`);
        await services.loadMenu(sessionId, locale).then(updated => {
          setFlow(current => current.step === "ready" && current.visit.session.id === sessionId
            ? { ...current, menu: { ...updated, messages: current.menu.messages } } : current);
        }).catch(() => undefined);
      } else if (details?.reason === "STATION_PAUSED" || message.endsWith(" is not accepting new orders.")) {
        setOrderError(labels.stationPaused);
      } else if (details?.reason === "ORDERING_UNAVAILABLE" || message === "Ordering is not currently available.") {
        setOrderError(labels.orderingUnavailable);
      } else {
        setOrderError(labels.submitFailed);
      }
      await refreshBill();
    } finally {
      cartRevision.current++;
      sending.current = false;
      setSubmitting(false);
    }
  }
  const screen = flow.step === "ready" ? "ready" : flow.step === "menu-error" ? "menu-error" : "loading";
  const itemCount = Math.max(0, guestOrderCount(cart, order, bill) - staleRejectedBillCount(bill, tableState.view));
  const canOrder = Boolean(visit && (services.addOrderLine || services.saveDraftCart));
  const draftCount = cartItemCount(cart);
  const draftTotal = menu ? cartTotalAmount(cart, menu.items) : null;
  const barTotalLabel = draftTotal !== null && menu ? formatMenuPrice(draftTotal, menu.currency, locale) : null;
  const categoryChoices = menu
    ? topLevelCategories(menu.categories).filter((category) => categoryDishCount(menu.items, menu.categories, category.id) > 0)
    : [];
  const serviceChoices = menu ? categoryChoices.filter((category) => isServiceCategory(category, menu.categories, menu.items)) : [];
  const foodChoices = categoryChoices.filter((category) => !serviceChoices.some((service) => service.id === category.id));
  const selectedCategoryKnown = Boolean(menu?.categories.some((category) => category.id === selectedCategoryId));
  const resolvedCategoryId = selectedCategoryKnown ? selectedCategoryId : (foodChoices[0]?.id ?? serviceChoices[0]?.id ?? null);
  const viewingService = serviceChoices.some((category) => category.id === topLevelIdFor(menu?.categories ?? [], resolvedCategoryId));
  const browseFilters = {
    query: menuQuery,
    categoryId: resolvedCategoryId,
    vegOnly: viewingService ? false : vegOnly,
    hiddenAllergens: [...hiddenAllergens, ...otherAllergens.split(",")],
  };
  const listedDishes = menu ? visibleMenuItems(menu, browseFilters) : [];
  const activeTopId = menu ? topLevelIdFor(menu.categories, resolvedCategoryId) : null;
  const childChoices = menu && activeTopId
    ? childCategories(menu.categories, activeTopId).filter((category) => categoryDishCount(menu.items, menu.categories, category.id) > 0)
    : [];
  const allergenOptions = menu ? allergenPickerOptions(menu.items) : [];
  const priceMinor = (amount: number) => formatMenuPrice(amount / 100, bill?.currency ?? "ILS", locale) ?? "";
  const amountLeft = bill && !billUnavailable ? t.guest.billFigureLeft(priceMinor(bill.outstandingMinor)) : "";
  const showRemainder = Boolean(bill && !heldBill && sharedPayableMinor > 0);
  function guestName(id?: string | null) {
    return participants?.find(person => person.id === id)?.displayName
      || bill?.participants?.find(person => person.id === id)?.displayName
      || (id && id === viewerId && joinedVisit.displayName)
      || (id && bill?.orders.find(ticket => ticket.guestId === id && !ticket.shared)?.guestName)
      || t.guest.tableView.guestFallback;
  }
  function sharedLabel(line: GuestCartLine) {
    const diners = line.allocationMode === "SUBSET"
      ? line.allocationParticipantIds?.map(guestName).join(", ") : t.guest.tableView.allocationAll;
    return `${t.guest.forTheTable} · ${diners || t.guest.tableView.allocationSome}`;
  }
  function accountLabel(line: NonNullable<GuestTableBill["accounts"]>[number]["lines"][number]) {
    const id = line.shareParticipantId ?? bill?.orders.find(ticket => ticket.orderId === line.orderId)?.guestId;
    const diner = id ? `${guestName(id)} · ` : "";
    const part = line.shareParticipantId ? t.guest.forTheTable : `${line.quantity} ×`;
    const amount = line.amountMinor != null ? ` · ${priceMinor(line.amountMinor)}` : "";
    return `${diner}${part} ${shownDishName(line.name, menu?.items ?? [], locale)}${amount}`;
  }
  function coverage(row: typeof rows[number]) {
    const { selection, line, guestId, unitMinor } = row;
    const part = selection.shareParticipantId ? t.guest.forTheTable : `${selection.quantity} ×`;
    return `${guestName(guestId)} · ${part} ${shownDishName(line.name, menu?.items ?? [], locale)} · ${priceMinor(unitMinor * selection.quantity)}`;
  }
  function openReceipt(payment: NonNullable<GuestTableBill["payments"]>[number]) {
    if (!bill) return;
    const staffRecorded = isStaffRecordedCash(payment);
    const covered = payment.coverage.map(row => {
      const shared = bill.orders.some(ticket => ticket.orderId === row.orderId && ticket.shared);
      return `${labels.forGuest}: ${guestName(row.guestId)} · ${shared ? t.guest.forTheTable : `${row.quantity} ×`} ${shownDishName(row.name, menu?.items ?? [], locale)} · ${priceMinor(row.amountMinor)}`;
    });
    setReceipt({
      paymentId: payment.paymentId, payer: staffRecorded ? "" : payment.payerName || guestName(payment.payerId),
      staffRecorded, amountMinor: payment.amountMinor, currency: bill.currency,
      last4: payment.method === "DEMO_CARD" ? "4242" : "", method: payment.method,
      recordingSource: payment.recordingSource, covered,
    });
    setReceiptOpen(true);
  }
  function reviewRemainder() {
    if (!bill || !showRemainder) return;
    paymentOpener.current = "remainder";
    setCheckoutNotice(null);
    setBillPayMode(null);
    setSplitQty({});
    setCardPay(null);
    const open = rows.filter(row => row.available);
    const covered = open.map(coverage);
    const difference = sharedPayableMinor - open.reduce((sum, row) => sum + row.available * row.unitMinor, 0);
    if (difference > 0 && difference === bill.serviceChargeMinor) covered.push(`${labels.serviceCharge} · ${priceMinor(difference)}`);
    // The server's remainder operation covers all open shares plus any service balance.
    setPayMethod({ scope: "remainder", amountMinor: sharedPayableMinor, remainderKey: remainderKey(bill), covered });
  }
  function reviewMyPayment() {
    if (!bill || myTotal <= 0 || myTotal > sharedPayableMinor) return;
    paymentOpener.current = "mine";
    setBillPayMode(null);
    setSplitQty({});
    setCardPay(null);
    setPayMethod({
      scope: "mine",
      amountMinor: myTotal,
      selections: myShare.map(row => row.selection),
      covered: myShare.map(coverage),
    });
  }

  function reviewChatCash() {
    if (!chatCashIntent || !bill || !cashCheckout || payBlocked) return;
    const intent = chatCashIntent;
    setChatCashIntent(null);
    leavePayment();
    returnTo.current = "chat";
    setMode("text");
    void stopVoice();
    setChatOpen(false);
    setOrderPage("bill");
    if (intent === "remainder") reviewRemainder();
    else if (intent === "mine") reviewMyPayment();
  }

  const closeOrder = () => {
    leavePayment();
    setOrderPage(null);
    setChatOpen(returnTo.current === "chat");
  };

  if (closed) {
    const payments = bill?.payments?.filter(payment => viewerId &&
      (payment.payerId === viewerId || payment.coverage.some(row => row.guestId === viewerId)));
    return (
      <main className="guest-shell" dir={dir}>
        <h1 role="alert">{t.guest.visitEnded}</h1>
        {payments?.map(payment => (
          <article className="guest-receipt" key={payment.paymentId}>
            <h2>{t.guest.receiptTitle}</h2>
            <p>{priceMinor(payment.amountMinor)}</p>
            <p>{labels.paidBy}: <bdi>{payment.payerName || guestName(payment.payerId)}</bdi></p>
            <ul>{payment.coverage.map((row, index) => (
              <li key={index}>{row.quantity} × {shownDishName(row.name, menu?.items ?? [], locale)} · {priceMinor(row.amountMinor)}</li>
            ))}</ul>
          </article>
        ))}
        {!payments?.length && receipt && (
          <article className="guest-receipt">
            <h2>{t.guest.receiptTitle}</h2>
            <p>{priceMinor(receipt.amountMinor)}</p>
            <ul>{receipt.covered.map((line, index) => <li key={index}>{line}</li>)}</ul>
          </article>
        )}
      </main>
    );
  }

  return (
    <main className="guest-shell" dir={dir} data-guest-screen={screen} data-mode={mode} data-chat-open={chatOpen} data-compact={compact ? "true" : "false"} data-tabbar={menu && !orderOpen ? "true" : "false"}>
      {visit ? <VisitHeader visit={visit} menu={menu} chatAudio={menu ? { muted, enabled: voiceAllowed, onToggle: toggleMute } : undefined} /> : (
        <div className="guest-toolbar">
          <LanguageSwitcher locales={LOCALES} />
          <ThemeToggle />
        </div>
      )}

      {paymentUpdate?.scope === paymentScope && bill?.payments && !billUnavailable ? paymentUpdate.ids.map((id) => {
        const payment = bill.payments?.find((entry) => entry.paymentId === id);
        if (!payment) return null;
        const payer = payment.payerName || guestName(payment.payerId);
        const covered = paymentCoveredNames(payment, guestName).join(", ");
        const amount = priceMinor(payment.amountMinor);
        const notice = isStaffRecordedCash(payment) ? labels.staffCashNotice(amount, covered)
          : covered ? labels.paymentNotice(payer, covered, amount)
            : payment.payerId || payment.payerName ? labels.paymentWithoutCoverage(payer, amount) : labels.paymentUpdated;
        return <p className="guest-note" role="status" key={id}>{notice}</p>;
      }) : null}
      {menu && (menuRefreshFailed || disconnected) && <div role="alert" className="guest-error-inline">
        <p>{disconnected ? t.guest.network : t.guest.menuFailed}</p>
        <button type="button" onClick={() => setMenuRetry(value => value + 1)}>{t.guest.retry}</button>
      </div>}
      {flow.step === "menu" ? <p className="guest-status" role="status">{t.guest.loadingMenu}</p> : null}

      {flow.step === "menu-error" ? (
        <section className="guest-card guest-error" role="alert">
          <p>{noticeText(flow.notice, t)}</p>
          <button type="button" onClick={() => void reloadMenu(flow.visit)}>{t.guest.retry}</button>
        </section>
      ) : null}

      {menu && visit ? (
        <nav className="guest-topnav" aria-label={t.guest.menuTitle}>
          <button type="button" aria-pressed={chatOpen} onClick={() => {
            setOrderPage(null);
            setTableOpen(false);
            setSharingDish(false);
            setServiceOpen(false);
            setChatOpen(true);
          }}
          >
            {t.guest.navChat}
          </button>
          <button type="button" aria-pressed={!chatOpen && !orderOpen && !tableOpen && !serviceOpen} onClick={() => {
            setChatOpen(false);
            setOrderPage(null);
            setTableOpen(false);
            setSharingDish(false);
            setServiceOpen(false);
            setMode("text");
            void stopVoice();
            revealMenu();
          }}
          >
            {t.guest.navMenu}
          </button>
          <button type="button" aria-pressed={tableOpen} onClick={() => {
            setChatOpen(false);
            setOrderPage(null);
            setSharingDish(false);
            setServiceOpen(false);
            setMode("text");
            void stopVoice();
            setTableOpen((open) => !open);
          }}
          >
            {t.guest.navTable}
          </button>
          <button type="button" className="guest-order-toggle" aria-pressed={orderPage === "bill"} onClick={() => {
            if (orderOpen && checkoutView !== "bill") {
              leavePayment();
              return;
            }
            setChatOpen(false);
            setTableOpen(false);
            setSharingDish(false);
            setServiceOpen(false);
            setMode("text");
            void stopVoice();
            if (!orderOpen) void refreshVisit(visit.session.id);
            setOrderPage(orderPage === "bill" ? null : "bill");
          }}
          >
            {t.guest.navBill}
            {itemCount > 0 ? <span className="guest-tab-count">{itemCount}</span> : null}
          </button>
        </nav>
      ) : null}
      {orderError && !orderOpen && !chatOpen ? <p className="guest-error-inline" role="alert">{orderError}</p> : null}
      {menu && visit && serviceOpen ? (
        <GuestServiceScreen
          sessionId={visit.session.id}
          services={services}
          t={t}
          locale={locale}
          enabledButtons={bill?.serviceButtons}
          onBack={() => { setServiceOpen(false); setChatOpen(serviceFromChat); }}
          onOpenChat={() => {
            setServiceOpen(false);
            setTableOpen(false);
            setOrderPage(null);
            setSharingDish(false);
            setChatOpen(true);
          }}
        />
      ) : null}
      {menu && visit && tableOpen && !serviceOpen ? (
        <GuestTableView
          view={tableState.view}
          menuItems={menu?.items ?? []}
          loading={tableState.loading}
          error={tableState.error}
          locale={locale}
          t={t}
          busy={submitting}
          onRetry={() => setTableReload((current) => current + 1)}
          onSaveAllocation={(id, mode, ids, version) => void saveAllocation(id, mode, ids, false, version)}
          viewerId={services.viewerId?.() ?? null}
          onAddDish={canDraftShared ? () => {
            setSharingDish(true);
            setTableOpen(false);
            setChatOpen(false);
            setOrderPage(null);
          } : undefined}
        />
      ) : null}

      {menu && visit && !tableOpen && !serviceOpen && !orderOpen ? (
        <section className="guest-menu" id="guest-menu" aria-label={t.guest.menuTitle}>
          {sharingDish ? (
            <div className="guest-table-sharing" role="status">
              <p>{t.guest.tableView.addingShared}</p>
              <button type="button" onClick={() => { setSharingDish(false); setTableOpen(true); }}>{t.guest.tableView.cancelShared}</button>
            </div>
          ) : null}
          <div className="guest-menu-tools">
            <div className="guest-search" role="search">
              <span className="guest-search-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18">
                  <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M16 16.5 20 20.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </span>
              <label className="guest-sr" htmlFor="guest-menu-search">{t.guest.searchDishes}</label>
              <input
                id="guest-menu-search"
                type="search"
                enterKeyHint="search"
                value={menuQuery}
                placeholder={t.guest.searchDishes}
                onChange={(event) => setMenuQuery(event.target.value)}
              />
              {menuQuery ? (
                <button type="button" onClick={() => setMenuQuery("")}>{t.guest.clearSearch}</button>
              ) : null}
            </div>
            <div className="guest-menu-chip-stack">
              <div className="guest-chip-row" role="group" aria-label={t.guest.menuTitle}>
                {foodChoices.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className="guest-chip"
                    aria-pressed={activeTopId === category.id}
                    onClick={() => setSelectedCategoryId(category.id)}
                  >
                    {menuDisplayName(category.name, category.localizedNames, locale)}
                  </button>
                ))}
              </div>
              <div className="guest-chip-row is-service-row" role="group" aria-label={t.guest.serviceRequests}>
                <button
                  type="button"
                  className="guest-chip is-service"
                  aria-pressed={serviceOpen}
                  onClick={() => {
                    setServiceFromChat(false);
                    setServiceOpen(true);
                    setChatOpen(false);
                    setTableOpen(false);
                    setOrderPage(null);
                    setSharingDish(false);
                  }}
                >
                  {t.guest.serviceRequests}
                </button>
              </div>
              {childChoices.length > 0 ? (
                <div className="guest-chip-row is-child" role="group" aria-label={(() => {
                  const parent = menu.categories.find((category) => category.id === activeTopId);
                  return parent ? menuDisplayName(parent.name, parent.localizedNames, locale) : t.guest.menuTitle;
                })()}>
                  {childChoices.map((category) => (
                    <button
                      key={category.id}
                      type="button"
                      className="guest-chip"
                      aria-pressed={selectedCategoryId === category.id}
                      onClick={() => setSelectedCategoryId(category.id)}
                    >
                      {menuDisplayName(category.name, category.localizedNames, locale)}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="guest-chip-row guest-filter-row" role="group" aria-label={t.guest.filters}>
              <button type="button" className="guest-chip is-veg" aria-pressed={vegOnly} onClick={() => setVegOnly((current) => !current)}>
                <LeafMark className="is-inline" />
                {t.guest.vegVegan}
              </button>
              <button type="button" ref={allergenButton} className="guest-chip is-alert" aria-expanded={allergenPickerOpen} aria-controls={allergenPickerOpen ? "guest-allergen-options" : undefined} aria-pressed={hiddenAllergens.length > 0 || Boolean(otherAllergens.trim())} onClick={() => setAllergenPickerOpen((open) => !open)}>
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                  <path fill="currentColor" d="M12 3.2 2.8 20h18.4L12 3.2Zm0 6.2a1 1 0 0 1 1 1v4.2a1 1 0 0 1-2 0v-4.2a1 1 0 0 1 1-1Zm0 8.1a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3Z" />
                </svg>
                {t.guest.hideAllergens}
              </button>
            </div>
            {allergenPickerOpen ? (
              <div ref={allergenPanel} id="guest-allergen-options" tabIndex={-1} className="guest-allergen-picker" role="region" aria-label={t.guest.allergenPickerTitle}
                onKeyDown={event => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    setAllergenPickerOpen(false);
                  }
                }}>
                <p>{t.guest.allergenPickerTitle}</p>
                <p className="guest-note">{t.guest.allergenPickerNote}</p>
                <p className="guest-note">{t.guest.hideAllergensUnsafe}</p>
                <label className="guest-other-allergy">
                  {t.guest.allergyTextLabel}
                  <input type="text" value={otherAllergens} maxLength={160} autoComplete="off"
                    aria-describedby="guest-other-allergy-note"
                    onChange={event => setOtherAllergens(event.target.value)} />
                </label>
                <p id="guest-other-allergy-note" className="guest-note">{t.guest.allergenFilterHint}</p>
                <ul>
                  {allergenOptions.map((allergen) => (
                    <li key={allergen}>
                      <label>
                        <input
                          type="checkbox"
                          checked={hiddenAllergens.includes(allergen)}
                          onChange={(event) => {
                            setHiddenAllergens((current) => (
                              event.target.checked
                                ? [...current, allergen]
                                : current.filter((value) => value !== allergen)
                            ));
                          }}
                        />
                        <span>{t.guest.allergenLabels[allergen as keyof typeof t.guest.allergenLabels] ?? allergen}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => setAllergenPickerOpen(false)}>{t.guest.closeChat}</button>
              </div>
            ) : null}
          </div>
          {menu.empty ? <p className="guest-empty">{t.guest.emptyMenu}</p> : null}
          {!menu.empty && listedDishes.length === 0 ? <p className="guest-empty">{t.guest.noDishesMatch}</p> : null}
          <ul className="guest-dish-list">
            {listedDishes.map((item) => (
              <GuestDishCard
                key={item.id}
                item={item}
                visit={visit}
                currency={menu.currency}
                locale={locale}
                cart={cart}
                addingId={addingId}
                canOrder={canOrder}
                usingDraftCart={Boolean(services.saveDraftCart)}
                t={t}
                formatPrice={formatMenuPrice}
                onOpen={openDish}
                onQuickAdd={quickAdd}
                onAdjust={(nextVisit, nextItem, delta) => { void adjustQuantity(nextVisit, nextItem, delta); }}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {menu && orderOpen ? (
        <section className="guest-order" id="guest-order" tabIndex={-1} data-step={surface}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || submitting) return;
            if (cardPay && payMethod) setCardPay(null);
            else if (checkoutView !== "bill") leavePayment();
            else closeOrder();
          }}>
          {billUnavailable ? <div className="guest-error-inline" role="alert">
            <p>{t.guest.billUnavailable}</p>
            <button type="button" disabled={submitting} onClick={() => void refreshBill()}>{t.guest.retry}</button>
          </div> : null}
          {orderError ? <p className="guest-error-inline" role="alert">{orderError}</p> : null}
          {receiptOpen && receipt ? (
            <article className="guest-receipt" aria-label={t.guest.receiptTitle}>
              <h2 tabIndex={-1}>{t.guest.receiptTitle}</h2>
              <p className="guest-receipt-amount"><bdi>{formatMenuPrice(receipt.amountMinor / 100, receipt.currency, locale)}</bdi></p>
              <p>{receipt.method === "PAYPLUS_CARD" ? labels.payplusCard
                : receipt.method === "DEMO_CARD" || receipt.last4 ? t.guest.receiptMethod(receipt.last4)
                  : labels.cashCollected}</p>
              {receipt.staffRecorded ? <p>{labels.staffRecorded}</p> : receipt.payer && <p>{labels.paidBy}: <bdi>{receipt.payer}</bdi></p>}
              <p>{labels.summaryOnly}</p>
              {receipt.method === "DEMO_CARD" || (receipt.last4 && receipt.method !== "PAYPLUS_CARD") ? <p role="status">{t.guest.demoPaid}</p> : null}
              {receipt.method === "PAYPLUS_CARD" && receipt.recordingSource === "PAYPLUS_LIVE" ? <p role="status">{labels.payplusPaid}</p> : null}
              {receipt.method === "PAYPLUS_CARD" && receipt.recordingSource !== "PAYPLUS_LIVE" ? <p role="status">{labels.payplusSandboxPaid}</p> : null}
              {receipt.covered.length > 0 ? <ul>{receipt.covered.map((line, i) => <li key={i}>{line}</li>)}</ul> : null}
              {!submitting && amountLeft && bill ? <><strong>{amountLeft}</strong>
                <p>{bill.outstandingMinor > 0 ? t.guest.receiptOthers : t.guest.receiptTablePaid}</p></> : null}
              <button type="button" disabled={submitting} onClick={leavePayment}>{t.guest.receiptOpenBill}</button>
            </article>
          ) : cardPay && demoCheckout ? (
            <DemoCardForm amountLabel={priceMinor(cardPay.amountMinor)} busy={submitting} blocked={payBlocked}
              failed={Boolean(orderError)} declined={demoDeclined} balance={amountLeft}
              onBack={() => { setOrderError(null); setCardPay(null); setDemoDeclined(false); }}
              onCancel={() => { setDemoDeclined(false); leavePayment(); }}
              onSubmit={completeDemo} onDecline={() => completeDemo("4242", true)} />
          ) : payMethod ? (
            <section className="guest-pay-method" aria-labelledby="guest-payment-heading">
              <button type="button" className="guest-back" disabled={submitting} onClick={leavePayment}>{t.guest.serviceBack}</button>
              <h2 id="guest-payment-heading" tabIndex={-1}>{t.guest.payHeading(priceMinor(payMethod.amountMinor), payScopeLabel)}</h2>
              {payMethod.covered.length ? <ul>{payMethod.covered.map((line, i) => <li key={i}>{line}</li>)}</ul> : null}
              {amountLeft && <p role="status">{amountLeft}</p>}
              {hosted && <button type="button" disabled={payBlocked} onClick={() => void payplus(payMethod)}>
                {labels.payplusPay(payplusSandbox)}
              </button>}
              {demoCheckout ? (
                <button type="button" disabled={payBlocked} onClick={() => {
                  setCheckoutNotice(null);
                  setOrderError(null);
                  setCardPay({ amountMinor: payMethod.amountMinor, selections: payMethod.selections, remainderKey: payMethod.remainderKey });
                }}>{t.guest.demoPay}</button>
              ) : null}
              {cashCheckout ? (
                <button type="button" disabled={payBlocked} onClick={() => void requestCash(payMethod)}>
                  {t.guest.callRunnerCash(priceMinor(payMethod.amountMinor))}
                </button>
              ) : null}
              {!demoCheckout && !hosted && !cashCheckout ? <p role="status">{labels.noMethods}</p> : null}
            </section>
          ) : <>
            <div className="guest-order-head">
              <h2 tabIndex={-1}>{orderPage === "review" ? t.guest.tableView.myOrder : t.guest.tableBill}</h2>
              <button type="button" className="guest-sheet-close" aria-label={t.guest.closeChat} onClick={closeOrder}>×</button>
            </div>
              {orderPage === "review" && cart.length > 0 ? (
                <fieldset className="guest-draft" disabled={submitting || savingTiming || Boolean(addingId) || chatBusy}>
                  <legend>{t.guest.unsentCart}</legend>
                  <ul>
                    {cart.map((line) => {
                      const lineItem = menu.items.find((candidate) => candidate.id === line.menuItemId);
                      const optionNames = selectedOptionNames(lineItem, line.modifierOptionIds, locale);
                      const cap = lineItem ? quantityCap(lineItem) : 20;
                      const itemQty = itemCartQuantity(cart, line.menuItemId);
                      const unit = lineItem ? lineUnitPrice(lineItem, line) : null;
                      return (
                        <li key={line.lineId} className="guest-unsent-line">
                          <span>
                            {line.shared && <strong>{sharedLabel(line)}</strong>}
                            {line.quantity} × {unsentLineName(line, menu.items, order, locale)}
                            {optionNames.length ? ` (${optionNames.join(", ")})` : ""}
                            {unit != null ? <bdi className="guest-line-price">{formatMenuPrice(unit * line.quantity, menu.currency, locale)}</bdi> : null}
                            {lineTimingControls(line, lineItem) ?? (lineItem?.isDrink && drinkTimingForCart ? <em className="guest-line-note">{timingLabels.find(([value]) => value === drinkTimingForCart)?.[1]}</em> : null)}
                            {line.notes.trim() ? <em className="guest-line-note">{line.notes}</em> : null}
                            {line.allergyText ? <em className="guest-line-note">{t.guest.allergyTextLabel}: {line.allergyText}</em> : null}
                      {line.guestAllergens?.length ? (
                              <em className="guest-line-note">{orderedGuestAllergens(line.guestAllergens).map((id) => t.guest.allergenLabels[id]).join(", ")}</em>
                            ) : null}
                          </span>
                          {!editingSplit && <div className="guest-line-tools">
                            {line.shared && services.saveDraftCart && participants?.length ? (
                              <button type="button" className="guest-chip" data-split-opener={line.lineId} onClick={() => setEditingSplit(line.lineId)}>
                                {t.guest.tableView.editAllocation}
                              </button>
                            ) : null}
                            {services.saveDraftCart ? (
                              <div className="guest-stepper" role="group" aria-label={t.guest.quantity}>
                                <button
                                  type="button"
                                  aria-label={t.guest.decreaseQuantity}
                                  disabled={addingId === line.lineId}
                                  onClick={() => {
                                    if (flow.step !== "ready") return;
                                    void changeCartLine(flow.visit, line.lineId, line.quantity - 1);
                                  }}
                                >
                                  −
                                </button>
                                <span>{line.quantity}</span>
                                <button
                                  type="button"
                                  aria-label={t.guest.increaseQuantity}
                                  disabled={addingId === line.lineId || itemQty >= cap}
                                  onClick={() => {
                                    if (flow.step !== "ready") return;
                                    void changeCartLine(flow.visit, line.lineId, line.quantity + 1);
                                  }}
                                >
                                  +
                                </button>
                              </div>
                            ) : null}
                            {lineItem && services.saveDraftCart ? (
                              <button type="button" className="guest-chip" onClick={() => openDish(lineItem, line.lineId)}>
                                {t.guest.editDish}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="guest-chip guest-allergy-flag"
                              aria-pressed={line.allergyFlag === true}
                              disabled={addingId === line.lineId}
                              onClick={() => {
                                if (flow.step !== "ready" || !lineItem) return;
                                openDish(lineItem, line.lineId);
                              }}
                            >
                              {t.guest.allergyFlag}
                            </button>
                            {services.saveDraftCart ? (
                              <button
                                type="button"
                                className="guest-chip"
                                disabled={addingId === line.lineId}
                                onClick={() => {
                                  if (flow.step !== "ready") return;
                                  void changeCartLine(flow.visit, line.lineId, 0);
                                }}
                              >
                                {t.guest.removeDish}
                              </button>
                            ) : null}
                          </div>}
                          {line.shared && editingSplit === line.lineId && <GuestTableAllocationEditor
                            item={{ orderId: line.lineId, name: unsentLineName(line, menu.items, order, locale),
                              allocationMode: line.allocationMode, participantIds: line.allocationParticipantIds ?? [], locked: false,
                              totalMinor: Math.round((lineItem ? lineUnitPrice(lineItem, line) ?? 0 : 0) * 100) * Math.max(1, line.quantity) }}
                            participants={participants ?? []} t={t} busy={submitting} currency={menu.currency} locale={locale}
                            onClose={() => setEditingSplit(null)}
                            onSave={(mode, ids) => void saveAllocation(line.lineId, mode, ids, true)} />}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="guest-unsent-total" aria-live="polite"><strong>{labels.unsentTotal}</strong><bdi>{formatMenuPrice(draftTotal, menu.currency, locale) ?? "—"}</bdi></p>
                  <p className={cart.some((line) => line.allergyFlag) ? "guest-allergy-notice" : "guest-allergy-guidance"} role="note">{t.guest.allergyFlagNotice}</p>
                  {orderChecks}
                  {flow.step === "ready" && services.submitOrder ? (
                    <button type="button" disabled={submitBlocked} onClick={() => void submitCart(flow.visit.session.id, drinkTimingForCart)}>
                      {submitting ? t.guest.submittingOrder : t.guest.submitOrder}
                    </button>
                  ) : null}
                </fieldset>
              ) : null}
              {orderPage === "review" && sentOrders.length > 0 && (
                <section aria-label={labels.sentLocked}>
                  <h3>{labels.sentLocked}</h3>
                  <p>{labels.sentChanges}</p>
                  <ul>
                    {sentOrders.flatMap(ticket => ticket.lines.filter(line => line.quantity > 0).map((line, index) => (
                      <li key={`${ticket.orderId}:${line.lineId ?? index}`} className="guest-unsent-line" data-status="sent">
                        <span>
                          {ticket.shared && <strong>{t.guest.forTheTable}</strong>}
                          {line.quantity} × {shownDishName(line.name, menu.items, locale)}
                          {line.modifiers.length > 0 && <em className="guest-line-note">{shownModifiers(line.name, line.modifiers, menu.items, locale).join(", ")}</em>}
                        </span>
                        <span>{labels.sentLocked}</span>
                      </li>
                    )))}
                  </ul>
                </section>
              )}
              {orderPage === "review" ? (
                legacyOrder ? (
                  <section aria-label={legacyOrder.status === "DRAFT" ? t.guest.unsentCart : labels.sentLocked}>
                    <h3>{legacyOrder.status === "DRAFT" ? t.guest.unsentCart : labels.sentLocked}</h3>
                    {legacyOrder.status !== "DRAFT" && <p>{labels.sentChanges}</p>}
                    <ul>{legacyOrder.items.map(line => (
                      <li key={line.lineId}>
                        {line.quantity} × {shownDishName(line.name, menu.items, locale, line.menuItemId)}
                        <bdi>{formatMenuPrice(line.lineTotal, legacyOrder.currency, locale)}</bdi>
                      </li>
                    ))}</ul>
                  </section>
                ) : cart.length === 0 && !sentOrders.length && <p>{t.guest.orderEmpty}</p>
              ) :
              bill && (billedOrders.length > 0 || (bill.rejectedItems ?? []).length > 0 || bill.accounts?.some(account => account.status === "RESERVED" && account.participantAuthUid === viewerId)) ? (
                <>
                  {figures ? (
                    <section className="guest-bill-summary" aria-label={t.guest.tableBill}>
                      <p className="guest-bill-figures" aria-live="polite">
                        <span>{t.guest.billFigureTotal(formatMenuPrice(figures.total / 100, bill.currency, locale) ?? "")}</span>
                        <span>{t.guest.billFigurePaid(formatMenuPrice(figures.paid / 100, bill.currency, locale) ?? "")}</span>
                        <span>{t.guest.billFigureLeft(formatMenuPrice(figures.left / 100, bill.currency, locale) ?? "")}</span>
                      </p>
                      <div
                        className="guest-bill-track"
                        role="progressbar"
                        aria-label={t.guest.tableBill}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(figures.progress * 100)}
                        style={{ "--bill-progress": String(figures.progress) } as CSSProperties}
                      >
                        <span className="guest-bill-fill" />
                      </div>
                    </section>
                  ) : null}
                  {billPayMode === "others" ? <p className="guest-note">{t.guest.selectToSplit}</p> : null}
                  {heldBill && <p className="guest-allergy-notice" role="status">{labels.held}</p>}
                  {myTotal > 0 && <p><strong>{t.guest.payScopeMine}: <bdi>{priceMinor(myTotal)}</bdi></strong></p>}
                  {checkoutNotice && bill.cashRequests?.length ? <p className="guest-note" role="status">{checkoutNotice}</p> : null}
                  {!demoCheckout && !hosted && !cashCheckout && sharedPayableMinor > 0 ? <p role="status">{labels.noMethods}</p> : null}
                  <ul>
                    {(bill.rejectedItems ?? []).map((item) => (
                      <li key={`rejected-${item.menuItemId}-${item.name}`} className="guest-pay-line">
                        <span>
                          {shownDishName(item.name, menu.items, locale, item.menuItemId)}
                          <span className="guest-status-badge">{t.guest.billNotCharged}</span>
                          {item.rejectedReason ? <em className="guest-line-note">{t.guest.tableView.approvalRejectedReason(item.rejectedReason)}</em> : null}
                        </span>
                      </li>
                    ))}
                    <li className="guest-bill-cards-wrap">
                      <GuestDinerBill
                        bill={bill}
                        diners={participants ?? bill.participants ?? []}
                        locale={locale}
                        menuItems={menu.items}
                        t={t}
                        labels={labels}
                        viewerId={viewerId}
                        onSelectDiner={(items, checked) => setSplitQty(current => ({
                          ...current,
                          ...Object.fromEntries(items.map(row => [row.key, checked ? row.available : 0])),
                        }))}
                        payOthers={billPayMode !== null}
                        splitQty={splitQty}
                        onToggle={(key, checked) => setSplitQty((current) => ({ ...current, [key]: checked ? 1 : 0 }))}
                        onQuantity={(key, quantity) => setSplitQty((current) => ({ ...current, [key]: quantity }))}
                      />
                    </li>
                    {sharedBillRows(bill).map(({ ticket, line, key, unitMinor }) => (
                      <li key={`shared-${key}`} className="guest-pay-line">
                        <span>
                          <strong>{t.guest.forTheTable}</strong>
                          {` ${line.quantity} × `}{shownDishName(line.name, menu.items, locale)}
                          {ticket.orderedByName ? <em className="guest-line-note">{t.guest.tableView.orderedBy(ticket.orderedByName)}</em> : null}
                        </span>
                        {unitMinor > 0 ? <bdi>{priceMinor(unitMinor * line.quantity)}</bdi> : null}
                      </li>
                    ))}
                    {sharedBillSplits(bill).filter(({ ticket }) => !(services.setSharedAllocation
                      && tableState.view?.sharedItems.some(item => item.orderId === ticket.orderId))).map(({ ticket, lines, amountMinor, splitCount }) => (
                      <li key={`split-${ticket.orderId}`} className="guest-pay-line">
                        <span>
                          <strong>{t.guest.forTheTable}</strong>
                          {" "}{lines.map(line => shownDishName(line.name, menu.items, locale)).join(", ")}
                          <em className="guest-line-note">{labels.splitCount(splitCount)}</em>
                        </span>
                        {amountMinor > 0 ? <bdi>{priceMinor(amountMinor)}</bdi> : null}
                      </li>
                    ))}
                    {services.setSharedAllocation && tableState.view?.sharedItems.map(item => {
                      const ticket = bill.orders.find(entry => entry.orderId === item.orderId);
                      if (!ticket) return null;
                      const locked = item.locked || ticket.lines.some(line => line.shares?.some(s => s.status !== "OPEN"));
                      const split = sharedBillSplits(bill).find(entry => entry.ticket.orderId === item.orderId);
                      const splitAmount = split?.amountMinor ?? item.totalMinor;
                      const splitSize = split?.splitCount ?? item.participantCount;
                      return <li key={item.orderId} className="guest-payment-record">
                        <span>{shownDishName(item.name, menu.items, locale, item.menuItemId)}
                          {splitAmount > 0 ? <> · <bdi>{priceMinor(splitAmount)}</bdi></> : null}
                          {splitSize > 0 ? <em className="guest-line-note">{labels.splitCount(splitSize)}</em> : null}
                        </span>
                        {locked ? <span>{t.guest.tableView.allocationLocked}</span>
                          : editingSplit === item.orderId ? <GuestTableAllocationEditor item={item} participants={participants ?? []}
                            stale={tableState.loading || tableState.error || billUnavailable}
                            busy={submitting} t={t} currency={bill.currency} locale={locale} onClose={() => setEditingSplit(null)}
                            onSave={(mode, ids) => void saveAllocation(item.orderId, mode, ids, false, item.allocationVersion)} />
                          : <button type="button" data-split-opener={item.orderId} disabled={payBlocked} onClick={() => setEditingSplit(item.orderId)}>{t.guest.tableView.editAllocation}</button>}
                      </li>;
                    })}
                    {(bill.tasks ?? []).map((task) => (
                      <li className="guest-task" key={task.taskId}><span>{t.guest.preparation}: {task.quantity} × {shownDishName(task.name, menu?.items ?? [], locale)} · {({
                        PENDING: t.guest.tableView.dishPending, IN_PROGRESS: t.guest.tableView.dishProgress, READY: t.guest.tableView.dishReady,
                        SERVED: t.guest.tableView.dishServed, CANCELLED: t.guest.tableView.dishCancelled, HELD: t.guest.tableView.dishHeld,
                      } as Record<string, string>)[task.status] ?? task.status}</span></li>
                    ))}
                    {bill.payments?.map((payment) => {
                      const cash = payment.method === "CASH";
                      const covered = payment.coverage.map(row => {
                        const shared = bill.orders.some(ticket => ticket.orderId === row.orderId && ticket.shared);
                        return `${labels.forGuest}: ${guestName(row.guestId)} · ${shared ? t.guest.forTheTable : `${row.quantity} ×`} ${shownDishName(row.name, menu.items, locale)} · ${priceMinor(row.amountMinor)}`;
                      });
                      const staffCash = isStaffRecordedCash(payment);
                      const payer = staffCash ? "" : payment.payerName || guestName(payment.payerId);
                      return <li key={payment.paymentId} className="guest-payment-record">
                        <span>{staffCash ? labels.staffRecorded : <>{labels.paidBy}: <bdi>{payer}</bdi></>} · {cash ? labels.cashCollected : payment.method === "DEMO_CARD" ? t.guest.demoPay
                        : payment.method === "PAYPLUS_CARD" ? labels.payplusCard
                        : payment.method === "EXTERNAL_CARD_TERMINAL" ? labels.externalTerminal : labels.recordedPayment}
                          {payment.method === "PAYPLUS_CARD" && payment.recordingSource !== "PAYPLUS_LIVE" && <em className="guest-line-note">{labels.payplusSandboxPaid}</em>}
                          <strong> {priceMinor(payment.amountMinor)}</strong>
                          {covered.length ? <em className="guest-line-note">{covered.join(", ")}</em> : null}
                        </span>
                        {payment !== shareReceipt && viewerId && (payment.payerId === viewerId || payment.coverage.some(row => row.guestId === viewerId)) && (cash || payment.method === "DEMO_CARD" || payment.method === "PAYPLUS_CARD") ?
                          <button type="button" className="guest-secondary" onClick={() => openReceipt(payment)}>{labels.viewReceipt}</button> : null}
                      </li>;
                    })}
                    {splitSelection.length > 0 ? (
                      <li className="guest-separate-bill">
                        <div>
                          <p>{t.guest.splitBillTitle}</p>
                          <ul>
                            {splitSelection.map((line) => (
                              <li key={line.key}>{coverage(line)}</li>
                            ))}
                          </ul>
                          <strong>{formatMenuPrice(splitTotalMinor / 100, bill.currency, locale)}</strong>
                          {flow.step === "ready" && splitPayableMinor > 0 ? (
                            <button type="button" data-pay-action="selection" disabled={payBlocked} onClick={() => {
                              paymentOpener.current = "selection";
                              setCheckoutNotice(null);
                              setCardPay(null);
                              setPayMethod({
                                scope: "selection",
                                amountMinor: splitPayableMinor,
                                selections,
                                covered: splitSelection.map(coverage),
                              });
                            }}>{t.guest.payChosen(formatMenuPrice(splitPayableMinor / 100, bill.currency, locale) ?? "")}</button>
                          ) : null}
                        </div>
                      </li>
                    ) : null}
                    {(bill.accounts ?? []).filter((account) => account.status === "RESERVED" && account.participantAuthUid === viewerId
                      && !bill.cashRequests?.some((r) => r.accountId === account.accountId)).map((account) => (
                      <li key={account.accountId} className="guest-payment-record">
                        <span>{t.guest.savedSplitBill}: {account.lines.map(accountLabel).join(", ")} · {formatMenuPrice(account.billAmountMinor / 100, bill.currency, locale)}</span>
                        {flow.step === "ready" && demoCheckout && !heldBill ? (
                          <button type="button" disabled={payBlocked} onClick={() => {
                            setCheckoutNotice(null);
                            setCardPay({ amountMinor: account.billAmountMinor, accountId: account.accountId });
                          }}>{t.guest.demoPay}</button>
                        ) : null}
                        {account.hosted && payplusService && <button type="button" disabled={payBlocked} onClick={() => void payplus({accountId: account.accountId, amountMinor: account.billAmountMinor})}>
                          {labels.payplusCheck}
                        </button>}
                        {account.hosted && payplusService && !account.cancelPending && <button type="button" disabled={payBlocked} onClick={() => void payplus({ accountId: account.accountId, amountMinor: account.billAmountMinor }, true)}>
                          {labels.payplusContinue}
                        </button>}
                        {account.hosted && payplusService && !account.cancelPending && <button type="button" disabled={payBlocked} onClick={() => void payplus({ accountId: account.accountId, amountMinor: account.billAmountMinor }, false, true)}>
                          {labels.payplusCancel}
                        </button>}
                        {account.cancelPending && <span role="status">{labels.payplusCancelPending}</span>}
                        {!account.hosted && services.cancelReservation ? (
                          <button type="button" disabled={submitting} onClick={() => void (async () => {
                            setSubmitting(true);
                            try {
                              await services.cancelReservation?.(account.accountId);
                              await refreshBill();
                            } catch {
                              setOrderError(labels.unconfirmed);
                            } finally {
                              setSubmitting(false);
                            }
                          })()}>{t.guest.cancelHold}</button>
                        ) : null}
                      </li>
                    ))}
                    {(bill.cashRequests ?? []).map((request) => (
                      <li key={request.intentId} className="guest-payment-record">
                        <span role="status">{t.guest.cash} · <bdi>{guestName(request.participantAuthUid)}</bdi>
                          <span className="guest-status-badge" data-status="waiting_for_runner">{t.guest.billWaiting}</span>
                          {bill.accounts?.find(a => a.accountId === request.accountId)?.lines.map((line, index) =>
                            <em key={index} className="guest-line-note">{accountLabel(line)}</em>)}
                        </span>
                        <span>{formatMenuPrice(request.billAmountMinor / 100, bill.currency, locale)}</span>
                        {services.cancelCashRequest && (!request.participantAuthUid || request.participantAuthUid === viewerId) ? (
                          <button type="button" disabled={submitting} onClick={() => void (async () => {
                            setSubmitting(true);
                            setOrderError(null);
                            try {
                              await services.cancelCashRequest?.(request.intentId);
                              setCheckoutNotice(null);
                              await refreshBill();
                            } catch {
                              setOrderError(labels.unconfirmed);
                            } finally {
                              setSubmitting(false);
                            }
                          })()}>{t.guest.cancelCash}</button>
                        ) : null}
                      </li>
                    ))}
                    {myTotal > 0 && myTotal <= sharedPayableMinor && (demoCheckout || hosted || cashCheckout) ? (
                      <li>
                        <button type="button" data-pay-action="mine" disabled={payBlocked} onClick={reviewMyPayment}>{t.guest.payMyShare}</button>
                      </li>
                    ) : null}
                    {shareReceipt && <li>
                      <button type="button" data-pay-action="receipt" onClick={() => openReceipt(shareReceipt)}>{labels.viewReceipt}</button>
                    </li>}
                    {rows.some(row => row.available) ? (
                      <li>
                        <button type="button" aria-pressed={billPayMode === "others"} disabled={payBlocked} onClick={() => {
                          setBillPayMode(billPayMode ? null : "others");
                          setSplitQty({});
                        }}>{t.guest.payForOthers}</button>
                      </li>
                    ) : null}
                    {flow.step === "ready" && (demoCheckout || hosted || cashCheckout) && showRemainder && !splitSelection.length ? (
                      <li>
                        <button type="button" data-pay-action="remainder" disabled={payBlocked} onClick={reviewRemainder}>
                          {t.guest.payRemainingBalance(priceMinor(sharedPayableMinor))}
                        </button>
                      </li>
                    ) : null}
                  </ul>
                </>
              ) : <p>{t.guest.orderEmpty}</p>}
            </>}
        </section>
      ) : null}

      {menu && visit && dishSheet ? (() => {
        const item = menu.items.find((candidate) => candidate.id === dishSheet.itemId);
        if (!item) return null;
        const editingLine = dishSheet.lineId ? cart.find((line) => line.lineId === dishSheet.lineId) : undefined;
        return (
          <GuestDishDetailsSheet
            key={`${item.id}:${editingLine?.lineId ?? "new"}`}
            item={item}
            currency={menu.currency}
            locale={locale}
            initial={editingLine ? selectionFromCart(item, editingLine) : blankDraft(sharingDish)}
            editing={Boolean(editingLine)}
            busy={addingId === (editingLine?.lineId ?? item.id)}
            canShare={canDraftShared && !editingLine}
            error={dishError}
            onClose={() => {
              setDishSheet(null);
              setDishError(null);
            }}
            onAskGaia={(name) => {
              setDishSheet(null);
              setDishError(null);
              setChatOpen(true);
              setTableOpen(false);
              setServiceOpen(false);
              setOrderPage(null);
              setMode("text");
              void stopVoice();
              setDraft(t.guest.askGaiaPrompt(name));
            }}
            onSubmit={draft => commitDish(visit, item, draft, editingLine?.lineId)}
          />
        );
      })() : null}

      {flow.step === "ready" && visit && !serviceOpen && (chatOpen || mode === "voice") ? (
        <GuestChatScreen
          transcriptPrivacy={menu?.transcriptPrivacy}
          displayName={visit.displayName}
          held={held}
          sent={submittedInChat || Boolean(!billUnavailable && bill?.orders.some(order => order.status !== "DRAFT" && order.status !== "CANCELLED"
            && viewerId && order.guestId === viewerId))}
          heldItems={(bill?.heldItems ?? []).map((item) => {
            const hasVisitContext = Array.isArray(bill?.visitAllergens) && bill?.visitHasUnverifiedAllergy === false;
            const alternative = item.approvalRejected && hasVisitContext ? groundedSafeAlternative({
              menuItemId: item.menuItemId,
              name: item.name,
              allergyFlag: item.allergyFlag === true,
              guestAllergens: [...(item.guestAllergens ?? []), ...(bill?.visitAllergens ?? [])],
              hasUnverifiedAllergy: item.hasUnverifiedAllergy === true
                || (item.allergyFlag === true && !(item.guestAllergens ?? []).length),
            }, menu?.items ?? []) : null;
            return {
              ...item,
              name: shownDishName(item.name, menu?.items ?? [], locale),
              alternativeName: alternative ? shownDishName(alternative.name, menu?.items ?? [], locale, alternative.id) : null,
            };
          })}
          orderError={billUnavailable && hasDrinks ? t.guest.billUnavailable : orderError}
          cashReview={chatCashIntent ? billUnavailable ? <p role="status">{t.guest.billUnavailable}</p> : cashCheckout ? (
            <button type="button" className="guest-secondary" disabled={payBlocked} onClick={reviewChatCash}>{labels.reviewCash}</button>
          ) : <p role="status">{labels.cashUnavailable}</p> : null}
          complaintReview={chatComplaint ? <section className="guest-card guest-complaint-review" role="group" aria-label={labels.complaintOffer}>
            <p>{labels.complaintOffer}</p>
            {submittedBillDishes(bill, viewerId).length ? <fieldset className="guest-service-dishes">
              <legend>{labels.remakeDish}</legend>
              {submittedBillDishes(bill, viewerId).map(dish => <label key={`${dish.orderId}:${dish.lineId}`}>
                <input type="radio" name="chat-complaint-dish" value={`${dish.orderId}:${dish.lineId}`}
                  checked={remakeChoice === `${dish.orderId}:${dish.lineId}`} onChange={event => setRemakeChoice(event.target.value)} />
                {shownDishName(dish.name, menu?.items ?? [], locale)}
              </label>)}
            </fieldset> : <p>{labels.remakeDishEmpty}</p>}
            <button type="button" className="guest-secondary" disabled={!remakeChoice || chatBusy || billUnavailable}
              onClick={() => void chooseComplaintRemake()}>{labels.remakeRequested}</button>
            <button type="button" className="guest-secondary" disabled={chatBusy} onClick={() => void declineComplaintRemake()}>{labels.complaintDecline}</button>
          </section> : null}
          drinkTimingControls={drinkTimingShortcut || perDrinkTimingControls || quantityCheck ? chatOrderChecks : undefined}
          onConfirm={services.submitOrder && cart.length ? () => void submitCart(visit.session.id, drinkTimingForCart) : undefined}
          confirming={submitBlocked}
          onHold={services.startVoice && bill?.voiceEnabled !== false ? () => {
            setHolding(true);
            if (mode !== "voice" || voiceVisual === "idle" || voiceVisual === "unavailable") {
              setMode("voice");
              void startVoice(visit, true);
            }
          } : undefined}
          onRelease={() => setHolding(false)}
          enabledButtons={bill?.serviceButtons}
          requestService={services.requestService && !billUnavailable
            ? async (kind) => {
              await services.requestService!(visit.session.id, kind, "", serviceAttempt.get([visit.session.id, kind, "button"]));
              serviceAttempt.reset();
            }
            : undefined}
          onOpenService={() => {
            setServiceFromChat(true);
            setServiceOpen(true);
            setChatOpen(false);
            setTableOpen(false);
            setOrderPage(null);
            setMode("text");
            void stopVoice();
          }}
          messages={messages}
          draft={draft}
          busy={chatBusy || submitting || savingTiming}
          notice={chatNotice}
          onDraft={setDraft}
          onSend={() => void sendQuestion(visit)}
          onQuickReply={reply => void sendQuestion(visit, reply)}
          orderLines={chatDraftLines(cart, menu, order, locale, sharedLabel, t.guest.allergyFlagNotice)}
          onReview={() => {
            setChatOpen(false);
            setMode("text");
            void stopVoice();
            void refreshVisit(visit.session.id);
            setOrderPage("review");
          }}
        />
      ) : null}

      {menu && visit && !serviceOpen && !orderOpen && !chatOpen && !tableOpen ? (
        <aside className={draftCount > 0 ? "guest-cartbar" : "guest-cartbar is-empty"} aria-live="polite">
          <p className="guest-cartbar-summary">
            <span className="guest-cartbar-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18">
                <path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" d="M6 7h12l-1 12H7L6 7Z" />
                <path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" d="M9 7V5.5A3 3 0 0 1 12 2.5 3 3 0 0 1 15 5.5V7" />
              </svg>
            </span>
            {draftCount > 0
              ? t.guest.cartSummary(draftCount, barTotalLabel ?? "–")
              : t.guest.cartEmptyBar}
          </p>
          <button
            type="button"
            onClick={() => {
              setChatOpen(false);
              setTableOpen(false);
              if (!orderOpen) void refreshVisit(visit.session.id);
              setOrderPage("review");
            }}
          >
            {t.guest.reviewOrder}
          </button>
        </aside>
      ) : null}
    </main>
  );
}
