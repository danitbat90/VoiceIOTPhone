import { isPrivateLanHostname } from "@voice-iot-waiter/firebase-data/emulatorHost";
import { LanguageSwitcher, ThemeToggle, useI18n, useTheme } from "@voice-iot-waiter/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  classifyGuestError,
  formatMenuPrice,
  guestShellCompact,
  type GuestAnswer,
  type GuestChatMessage,
  type GuestCartLine,
  type GuestJoinResult,
  type GuestMenuItem,
  type GuestTableBill,
  type GuestMenuResult,
  type GuestNotice,
  type GuestOrder,
  type GuestServices,
  type GuestVoiceVisual,
} from "./entryFlow";
import { GuestOrb } from "./GuestOrb";
import { DemoCardForm } from "./DemoCardForm";
import { GuestDishCard } from "./GuestDishCard";
import {
  allergenPickerOptions,
  cartItemCount,
  cartTotalAmount,
  categoryDishCount,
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
  | { step: "auth" | "join" }
  | { step: "menu"; visit: GuestJoinResult }
  | { step: "ready"; visit: GuestJoinResult; menu: GuestMenuResult }
  | { step: "blocked"; notice: GuestNotice }
  | { step: "menu-error"; visit: GuestJoinResult; notice: GuestNotice };

function noticeText(notice: GuestNotice, t: ReturnType<typeof useI18n>["t"]): string {
  switch (notice) {
    case "invalid-token": return t.guest.invalidToken;
    case "revoked-token": return t.guest.revokedToken;
    case "disabled-token": return t.guest.disabledToken;
    case "ordering-disabled": return t.guest.orderingDisabled;
    case "table-unavailable": return t.guest.tableUnavailable;
    case "table-not-open": return t.guest.tableNotOpen;
    case "network": return t.guest.network;
    case "auth": return t.guest.authFailed;
    case "menu-failed": return t.guest.menuFailed;
    case "assistant-unavailable": return t.guest.assistantUnavailable;
    case "session-closed": return t.guest.sessionClosed;
    default: return t.guest.tableUnavailable;
  }
}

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

function VisitHeader({ visit, menu }: { visit: GuestJoinResult; menu: GuestMenuResult | null }) {
  const { t } = useI18n();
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
              {branchName ? <span className="guest-branch">{branchName}</span> : null}
            </p>
          </div>
        </div>
        <div className="guest-toolbar">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>
      <p className="guest-connected" role="status">{t.guest.connected}</p>
    </header>
  );
}

function revealMenu() {
  const target = document.getElementById("guest-menu");
  if (target && typeof target.scrollIntoView === "function") target.scrollIntoView({ block: "start" });
}

function guestOrderCount(cart: GuestCartLine[], order: GuestOrder | null, bill: GuestTableBill | null): number {
  const draft = cart.reduce((sum, line) => sum + (line.quantity || 0), 0);
  const billed = bill?.orders.reduce((sum, ticket) => sum + ticket.lines.reduce((inner, line) => inner + (line.quantity || 0), 0), 0) ?? 0;
  if (billed > 0) return draft + billed;
  const live = order?.items.reduce((sum, line) => sum + (line.quantity || 0), 0) ?? 0;
  return draft + live;
}

type BillLine = GuestTableBill["orders"][number]["lines"][number];

function payKey(orderId: string, lineId: string) {
  return `${orderId}:${lineId}`;
}

function lineAvailable(line: BillLine): number {
  if (typeof line.availableQuantity === "number") return Math.max(0, line.availableQuantity);
  return line.lineId ? line.quantity : 0;
}

function lineUnitMinor(line: BillLine): number {
  return Math.max(0, Number(line.unitPriceMinor ?? 0) + Number(line.extrasMinor ?? 0));
}

function canSplitLine(line: BillLine): boolean {
  return Boolean(line.lineId) && typeof line.unitPriceMinor === "number" && lineAvailable(line) > 0;
}

export function GuestExperience({
  publicToken,
  services,
  viewportWidth = typeof window === "undefined" ? 390 : window.innerWidth,
}: {
  publicToken: string | null;
  services: GuestServices;
  viewportWidth?: number;
}) {
  const { t, dir, locale } = useI18n();
  const { syncSavedPalette } = useTheme();
  const [flow, setFlow] = useState<Flow>(publicToken ? { step: "auth" } : { step: "blocked", notice: "invalid-token" });
  const [retryToken, setRetryToken] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<GuestChatMessage[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatNotice, setChatNotice] = useState<GuestNotice | null>(null);
  const [mode, setMode] = useState<"text" | "voice">("text");
  const [voiceVisual, setVoiceVisual] = useState<GuestVoiceVisual>("idle");
  const [voiceCaption, setVoiceCaption] = useState<string | null>(null);
  const [orderOverride, setOrderOverride] = useState<GuestOrder | null>(null);
  const [cart, setCart] = useState<GuestCartLine[]>([]);
  const [bill, setBill] = useState<GuestTableBill | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [splitQty, setSplitQty] = useState<Record<string, number>>({});
  const [cardPay, setCardPay] = useState<null | {
    amountMinor: number;
    selections?: Array<{ orderId: string; lineId: string; quantity: number }>;
    accountId?: string;
  }>(null);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, { quantity: number; options: Record<string, string> }>>({});
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [menuQuery, setMenuQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [hiddenAllergens, setHiddenAllergens] = useState<string[]>([]);
  const [allergenPickerOpen, setAllergenPickerOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const [optionPromptId, setOptionPromptId] = useState<string | null>(null);
  const voiceTurnRef = useRef(0);
  const compact = guestShellCompact(viewportWidth);
  const splitSelection = (bill?.orders ?? []).flatMap((ticket) => ticket.lines.flatMap((line) => {
    if (!line.lineId || !canSplitLine(line)) return [];
    const available = lineAvailable(line);
    const quantity = Math.min(splitQty[payKey(ticket.orderId, line.lineId)] ?? 0, available);
    if (quantity < 1) return [];
    return [{
      orderId: ticket.orderId,
      lineId: line.lineId,
      quantity,
      name: line.name,
      amountMinor: lineUnitMinor(line) * quantity,
    }];
  }));
  const splitTotalMinor = splitSelection.reduce((sum, line) => sum + line.amountMinor, 0);
  const demoCheckout = bill?.checkout?.mode === "demo_card" && Boolean(services.completeCheckout);
  const sharedPayableMinor = Math.max(0, bill?.sharedPayableMinor ?? bill?.outstandingMinor ?? 0);
  const splitPayableMinor = Math.min(splitTotalMinor, sharedPayableMinor);

  useEffect(() => {
    if (!publicToken) {
      setFlow({ step: "blocked", notice: "invalid-token" });
      return;
    }
    let cancelled = false;
    (async () => {
      setFlow({ step: "auth" });
      setChatNotice(null);
      let stage: "join" | "menu" = "join";
      let visit: GuestJoinResult | null = null;
      try {
        await services.ensureAnonymous();
        if (cancelled) return;
        setFlow({ step: "join" });
        visit = await services.join(publicToken);
        if (cancelled) return;
        if (visit.menu) {
          setMessages(visit.menu.messages);
          setFlow({ step: "ready", visit, menu: visit.menu });
          return;
        }
        stage = "menu";
        setFlow({ step: "menu", visit });
        const menu = await services.loadMenu(visit.session.id);
        if (cancelled) return;
        setMessages(menu.messages);
        setFlow({ step: "ready", visit, menu });
      } catch (error) {
        if (cancelled) return;
        if (stage === "menu" && visit) {
          setFlow({ step: "menu-error", visit, notice: classifyGuestError(error, "menu") });
          return;
        }
        setFlow({ step: "blocked", notice: classifyGuestError(error, "join") });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [publicToken, retryToken, services]);

  const restaurantThemeId = flow.step === "ready"
    ? (flow.menu.themeId ?? flow.visit.session.themeId ?? null)
    : flow.step === "menu" || flow.step === "menu-error"
      ? (flow.visit.session.themeId ?? null)
      : null;
  const restaurantThemeReady = flow.step === "ready" || flow.step === "menu" || flow.step === "menu-error";
  useEffect(() => {
    syncSavedPalette(restaurantThemeReady ? restaurantThemeId : null);
  }, [restaurantThemeId, restaurantThemeReady, syncSavedPalette]);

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
    const tasks: Array<Promise<unknown>> = [];
    if (services.loadOrder) {
      tasks.push(services.loadOrder(sessionId).then((next) => {
        if (next.orderId) setOrderOverride(next);
        if (Array.isArray(next.unsentCart)) setCart(next.unsentCart);
      }).catch(() => undefined));
    }
    if (services.loadBill) {
      tasks.push(services.loadBill(sessionId).then((next) => {
        setBill(next);
      }).catch(() => undefined));
    }
    return Promise.all(tasks);
  }, [services]);

  useEffect(() => {
    if (mode !== "voice" || flow.step !== "ready" || (!services.loadOrder && !services.loadBill)) return undefined;
    const sessionId = flow.visit.session.id;
    const timer = window.setInterval(() => {
      void refreshVisit(sessionId);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [mode, flow, services, refreshVisit]);

  async function reloadMenu(visit: GuestJoinResult) {
    setFlow({ step: "menu", visit });
    try {
      const menu = await services.loadMenu(visit.session.id);
      setMessages(menu.messages);
      setFlow({ step: "ready", visit, menu });
    } catch (error) {
      setFlow({ step: "menu-error", visit, notice: classifyGuestError(error, "menu") });
    }
  }

  async function stopVoice() {
    setVoiceVisual("idle");
    setVoiceCaption(null);
    try {
      await services.stopVoice?.();
    } catch (error) {
      setOrderError(error instanceof Error ? error.message : t.guest.voiceFailed);
    }
  }

  async function startVoice(visit: GuestJoinResult) {
    if (!services.startVoice) {
      setVoiceVisual("unavailable");
      setVoiceCaption(t.guest.voiceFailed);
      setOrderError(t.guest.voiceFailed);
      return;
    }
    if (typeof window !== "undefined" && window.isSecureContext === false) {
      const phoneUrl = isPrivateLanHostname(window.location.hostname)
        ? `https://${window.location.hostname}:8443${window.location.pathname}${window.location.search}`
        : "";
      const message = phoneUrl ? t.guest.voicePhone(phoneUrl) : t.guest.voiceInsecure;
      setVoiceVisual("unavailable");
      setVoiceCaption(message);
      setOrderError(message);
      return;
    }
    setOrderError(null);
    setVoiceCaption(null);
    setVoiceVisual("thinking");
    setChatOpen(true);
    try {
      await services.startVoice(visit.session.id, locale, {
        onReady: () => setVoiceVisual("listening"),
        onSpeechStarted: () => {
          voiceTurnRef.current += 1;
          setVoiceCaption(null);
          setVoiceVisual("listening");
        },
        onSpeakingChanged: (speaking) => setVoiceVisual(speaking ? "speaking" : "listening"),
        onAssistantTranscript: (text) => {
          setVoiceCaption(text);
          if (text) rememberLiveLine("ASSISTANT", text, voiceTurnRef.current);
        },
        onGuestTranscript: (text) => rememberLiveLine("GUEST", text, voiceTurnRef.current),
        onOrderChanged: () => { void refreshVisit(visit.session.id); },
        onError: (error) => {
          setVoiceVisual("unavailable");
          setOrderError(error.message || t.guest.voiceFailed);
        },
      });
    } catch (error) {
      setVoiceVisual("unavailable");
      const message = error instanceof Error && error.message ? error.message : t.guest.voiceFailed;
      setVoiceCaption(t.guest.voiceFailed);
      setOrderError(message);
    }
  }

  function rememberLiveLine(role: GuestChatMessage["role"], text: string, turn: number) {
    const line = text.trim();
    if (!line) return;
    setChatOpen(true);
    setMessages((current) => {
      const next: GuestChatMessage = {
        role,
        text: line,
        liveTurn: turn,
        menuInformationUnavailable: false,
        orderingUnavailable: false,
        assistantUnavailable: false,
      };
      const index = current.findIndex((message) => message.liveTurn === turn && message.role === role);
      if (index < 0) return [...current, next];
      return current.map((message, messageIndex) => (messageIndex === index ? { ...message, text: line } : message));
    });
  }

  async function addItem(visit: GuestJoinResult, item: GuestMenuItem) {
    const stock = dishStockState(item);
    if ((!services.addOrderLine && !services.saveDraftCart) || addingId || (stock !== "available" && stock !== "limited")) return;
    const choice = choices[item.id] ?? { quantity: 1, options: {} };
    const missingOption = (item.modifierGroups ?? []).some((group) => (
      (group.required || group.minSelections > 0) && !choice.options[group.id]
    ));
    if (missingOption) {
      setMenuQuery("");
      setSelectedCategoryId(item.categoryId);
      setOptionPromptId(item.id);
      setOrderError(t.guest.chooseOptions);
      revealMenu();
      return;
    }
    const modifierOptionIds = (item.modifierGroups ?? [])
      .map((group) => choice.options[group.id])
      .filter((value): value is string => Boolean(value));
    const cap = quantityCap(item);
    const quantity = Math.max(1, Math.min(cap, choice.quantity || 1));
    setAddingId(item.id);
    setOrderError(null);
    try {
      if (services.saveDraftCart) {
        const signature = [...modifierOptionIds].sort().join("\0");
        const existing = cart.find((line) => (
          line.menuItemId === item.id && [...line.modifierOptionIds].sort().join("\0") === signature
        ));
        const currentQty = itemCartQuantity(cart, item.id);
        if (currentQty >= cap) return;
        const nextQuantity = Math.min(cap, (existing?.quantity ?? 0) + quantity);
        const line: GuestCartLine = existing
          ? { ...existing, quantity: nextQuantity }
          : {
            lineId: crypto.randomUUID(),
            menuItemId: item.id,
            quantity: nextQuantity,
            modifierOptionIds,
            notes: "",
          };
        const next = existing
          ? cart.map((row) => (row.lineId === existing.lineId ? line : row))
          : [...cart, line];
        await services.saveDraftCart(visit.session.id, next);
        setCart(next);
        setOptionPromptId(null);
        return;
      }
      if (!services.addOrderLine) return;
      const next = await services.addOrderLine(visit.session.id, {
        menuItemId: item.id,
        quantity,
        modifierOptionIds,
        clientMutationId: crypto.randomUUID(),
      });
      if (next.ok === false) {
        setOrderError(next.error || t.guest.orderFailed);
        return;
      }
      setOrderOverride(next);
      setOrderOpen(true);
      setChatOpen(false);
      setOptionPromptId(null);
    } catch (error) {
      setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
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
      } catch (error) {
        setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
      } finally {
        setAddingId(null);
      }
      return;
    }
    const current = choices[item.id]?.quantity ?? 1;
    const nextQty = Math.max(1, Math.min(cap || 20, current + delta));
    setChoices((currentChoices) => ({
      ...currentChoices,
      [item.id]: { quantity: nextQty, options: currentChoices[item.id]?.options ?? {} },
    }));
  }

  async function sendQuestion(visit: GuestJoinResult) {
    const text = draft.trim();
    if (!text || chatBusy) return;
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
      const answer: GuestAnswer = await services.ask(visit.session.id, text, locale);
      setMessages((current) => [...current, {
        role: "ASSISTANT",
        text: answer.sessionClosed ? t.guest.sessionClosed : answer.reply,
        menuInformationUnavailable: answer.sessionClosed ? false : answer.menuInformationUnavailable,
        orderingUnavailable: answer.sessionClosed ? false : answer.orderingUnavailable,
        assistantUnavailable: answer.sessionClosed ? false : answer.assistantUnavailable,
      }]);
    } catch (error) {
      setChatNotice(classifyGuestError(error, "assistant"));
    } finally {
      setChatBusy(false);
    }
  }

  const visit = flow.step === "ready" || flow.step === "menu" || flow.step === "menu-error" ? flow.visit : null;
  const menu = flow.step === "ready" ? flow.menu : null;
  const order = orderOverride ?? menu?.order ?? null;
  const visitId = flow.step === "ready" || flow.step === "menu" ? flow.visit.session.id : null;

  useEffect(() => {
    if (!visitId || (!services.loadBill && !services.loadOrder)) return;
    let cancelled = false;
    if (services.loadBill) {
      void services.loadBill(visitId).then((next) => {
        if (!cancelled) setBill(next);
      }).catch(() => undefined);
    }
    if (services.loadOrder) {
      void services.loadOrder(visitId).then((next) => {
        if (cancelled) return;
        if (next.orderId) setOrderOverride(next);
        if (Array.isArray(next.unsentCart)) setCart(next.unsentCart);
      }).catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [visitId, services]);

  async function submitCart(sessionId: string) {
    if (!services.submitOrder || submitting || cart.length === 0) return;
    setSubmitting(true);
    setOrderError(null);
    try {
      await services.submitOrder(sessionId, crypto.randomUUID());
      setCart([]);
      if (services.loadBill) setBill(await services.loadBill(sessionId));
    } catch (error) {
      setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
    } finally {
      setSubmitting(false);
    }
  }
  const screen = flow.step === "ready" ? "ready" : flow.step === "menu-error" ? "menu-error" : flow.step === "blocked" ? "error" : "loading";
  const itemCount = guestOrderCount(cart, order, bill);
  const canOrder = Boolean(visit && (services.addOrderLine || services.saveDraftCart));
  const draftCount = cartItemCount(cart);
  const draftTotal = menu ? cartTotalAmount(cart, menu.items) : null;
  const orderCount = order?.items.reduce((sum, line) => sum + (line.quantity || 0), 0) ?? 0;
  const billCount = bill?.orders.reduce((sum, ticket) => sum + ticket.lines.reduce((inner, line) => inner + (line.quantity || 0), 0), 0) ?? 0;
  const barCount = draftCount > 0 ? draftCount : orderCount > 0 ? orderCount : billCount;
  const barTotalLabel = draftCount > 0
    ? (draftTotal !== null && menu ? formatMenuPrice(draftTotal, menu.currency, locale) : null)
    : orderCount > 0 && order
      ? formatMenuPrice(order.subtotal, order.currency, locale)
      : billCount > 0 && bill
        ? formatMenuPrice(bill.grossTotalMinor / 100, bill.currency, locale)
        : null;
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
    hiddenAllergens,
  };
  const listedDishes = menu ? visibleMenuItems(menu, browseFilters) : [];
  const activeTopId = menu ? topLevelIdFor(menu.categories, resolvedCategoryId) : null;
  const childChoices = menu && activeTopId
    ? childCategories(menu.categories, activeTopId).filter((category) => categoryDishCount(menu.items, menu.categories, category.id) > 0)
    : [];
  const allergenOptions = menu ? allergenPickerOptions(menu.items) : [];

  return (
    <main className="guest-shell" dir={dir} data-guest-screen={screen} data-mode={mode} data-compact={compact ? "true" : "false"} data-tabbar={menu ? "true" : "false"}>
      {visit ? <VisitHeader visit={visit} menu={menu} /> : (
        <div className="guest-toolbar">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      )}

      {flow.step === "auth" || flow.step === "join" || flow.step === "menu" ? (
        <p className="guest-status" role="status">
          {flow.step === "auth" ? t.guest.loadingAuth : flow.step === "join" ? t.guest.loadingJoin : t.guest.loadingMenu}
        </p>
      ) : null}

      {flow.step === "blocked" ? (
        <section className="guest-card guest-error" role="alert">
          <p>{noticeText(flow.notice, t)}</p>
          {flow.notice !== "invalid-token" ? (
            <button type="button" onClick={() => setRetryToken((value) => value + 1)}>{t.guest.retry}</button>
          ) : null}
        </section>
      ) : null}

      {flow.step === "menu-error" ? (
        <section className="guest-card guest-error" role="alert">
          <p>{noticeText(flow.notice, t)}</p>
          <button type="button" onClick={() => void reloadMenu(flow.visit)}>{t.guest.retry}</button>
        </section>
      ) : null}

      {menu && visit ? (
        <nav className="guest-topnav" aria-label={t.guest.menuTitle}>
          <button type="button" aria-pressed={chatOpen} onClick={() => {
            setOrderOpen(false);
            setTableOpen(false);
            setChatOpen((open) => !open);
          }}
          >
            {t.guest.navChat}
          </button>
          <button type="button" aria-pressed={!chatOpen && !orderOpen && !tableOpen} onClick={() => {
            setChatOpen(false);
            setOrderOpen(false);
            setTableOpen(false);
            setMode("text");
            void stopVoice();
            revealMenu();
          }}
          >
            {t.guest.navMenu}
          </button>
          <button type="button" aria-pressed={tableOpen} onClick={() => {
            setChatOpen(false);
            setOrderOpen(false);
            setMode("text");
            void stopVoice();
            setTableOpen((open) => !open);
          }}
          >
            {t.guest.navTable}
          </button>
          <button type="button" className="guest-order-toggle" aria-pressed={orderOpen} onClick={() => {
            setChatOpen(false);
            setTableOpen(false);
            setMode("text");
            void stopVoice();
            if (!orderOpen) void refreshVisit(visit.session.id);
            setOrderOpen((open) => !open);
          }}
          >
            {t.guest.navBill}
            {itemCount > 0 ? <span className="guest-tab-count">{itemCount}</span> : null}
          </button>
        </nav>
      ) : null}
      {orderError && !orderOpen ? <p className="guest-error-inline" role="alert">{orderError}</p> : null}
      {menu && visit && tableOpen ? (
        <section className="guest-table-panel" aria-label={t.guest.navTable}>
          <h2>{menu.tableLabel ? t.common.tableWithLabel(menu.tableLabel) : t.common.table}</h2>
          {menu.branchName ? <p>{menu.branchName}</p> : null}
          <p className="guest-connected" role="status">{t.guest.connected}</p>
        </section>
      ) : null}

      {menu && visit && !tableOpen ? (
        <section className="guest-menu" id="guest-menu" aria-label={t.guest.menuTitle}>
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
            <div className="guest-chip-row" role="group" aria-label={t.guest.menuTitle}>
              {foodChoices.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  className="guest-chip"
                  aria-pressed={activeTopId === category.id}
                  onClick={() => setSelectedCategoryId(category.id)}
                >
                  {category.name}
                </button>
              ))}
            </div>
            {serviceChoices.length > 0 ? (
              <div className="guest-chip-row is-service-row" role="group" aria-label={t.guest.serviceRequests}>
                {serviceChoices.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className="guest-chip is-service"
                    aria-pressed={activeTopId === category.id}
                    onClick={() => setSelectedCategoryId(category.id)}
                  >
                    {serviceChoices.length === 1 ? t.guest.serviceRequests : category.name}
                  </button>
                ))}
              </div>
            ) : null}
            {childChoices.length > 0 ? (
              <div className="guest-chip-row is-child" role="group" aria-label={menu.categories.find((category) => category.id === activeTopId)?.name ?? t.guest.menuTitle}>
                {childChoices.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className="guest-chip"
                    aria-pressed={selectedCategoryId === category.id}
                    onClick={() => setSelectedCategoryId(category.id)}
                  >
                    {category.name}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="guest-chip-row guest-filter-row" role="group" aria-label={t.guest.filters}>
              <button type="button" className="guest-chip is-veg" aria-pressed={vegOnly} onClick={() => setVegOnly((current) => !current)}>
                <LeafMark className="is-inline" />
                {t.guest.vegVegan}
              </button>
              <button type="button" className="guest-chip is-alert" aria-pressed={hiddenAllergens.length > 0} onClick={() => setAllergenPickerOpen((open) => !open)}>
                {t.guest.hideAllergens}
              </button>
            </div>
            {allergenPickerOpen ? (
              <div className="guest-allergen-picker" role="dialog" aria-label={t.guest.allergenPickerTitle}>
                <p>{t.guest.allergenPickerTitle}</p>
                <p className="guest-note">{t.guest.allergenPickerNote}</p>
                {allergenOptions.length === 0 ? <p>{t.guest.allergenPickerEmpty}</p> : (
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
                )}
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
                choices={choices}
                addingId={addingId}
                optionPromptId={optionPromptId}
                canOrder={canOrder}
                usingDraftCart={Boolean(services.saveDraftCart)}
                t={t}
                formatPrice={formatMenuPrice}
                onAdd={(nextVisit, nextItem) => { void addItem(nextVisit, nextItem); }}
                onAdjust={(nextVisit, nextItem, delta) => { void adjustQuantity(nextVisit, nextItem, delta); }}
                onOption={(itemId, groupId, optionId) => {
                  setChoices((current) => ({
                    ...current,
                    [itemId]: {
                      quantity: current[itemId]?.quantity ?? 1,
                      options: { ...current[itemId]?.options, [groupId]: optionId },
                    },
                  }));
                }}
              />
            ))}
          </ul>
        </section>
      ) : null}

      {menu && orderOpen ? (
        <section className="guest-order guest-sheet" id="guest-order">
            <h2>{t.guest.yourOrder}</h2>
            <>
              {cart.length > 0 ? (
                <>
                  <p>{t.guest.unsentCart}</p>
                  <ul>
                    {cart.map((line) => {
                      const named = menu.items.find((item) => item.id === line.menuItemId);
                      return <li key={line.lineId}><span>{line.quantity} × {named?.name ?? line.menuItemId}</span></li>;
                    })}
                  </ul>
                  {flow.step === "ready" ? (
                    <button type="button" disabled={submitting} onClick={() => void submitCart(flow.visit.session.id)}>
                      {submitting ? t.guest.submittingOrder : t.guest.submitOrder}
                    </button>
                  ) : null}
                </>
              ) : null}
              {bill && bill.orders.length > 0 ? (
                <>
                  <p>{t.guest.tableBill}</p>
                  {bill.orders.some((ticket) => ticket.lines.some(canSplitLine)) ? <p className="guest-note">{t.guest.selectToSplit}</p> : null}
                  {checkoutNotice ? <p className="guest-note">{checkoutNotice}</p> : null}
                  {orderOpen && orderError ? <p className="guest-error-inline" role="alert">{orderError}</p> : null}
                  <ul>
                    {bill.orders.flatMap((ticket) => ticket.lines.map((line, index) => {
                      const available = canSplitLine(line) ? lineAvailable(line) : 0;
                      const key = line.lineId ? payKey(ticket.orderId, line.lineId) : "";
                      const chosen = key ? Math.min(splitQty[key] ?? 0, available) : 0;
                      const unitMinor = lineUnitMinor(line);
                      return (
                        <li key={`${ticket.orderId}-${line.lineId || index}`} className={available > 0 ? "guest-pay-line" : undefined}>
                          {available > 0 ? (
                            <input
                              type="checkbox"
                              checked={chosen > 0}
                              aria-label={line.name}
                              onChange={(event) => {
                                setSplitQty((current) => ({
                                  ...current,
                                  [key]: event.target.checked ? Math.max(1, current[key] ?? 1) : 0,
                                }));
                              }}
                            />
                          ) : null}
                          <span>
                            {line.quantity} × {line.name}{line.modifiers.length ? ` (${line.modifiers.join(", ")})` : ""}
                            {available > 1 && chosen > 0 ? (
                              <input
                                className="guest-pay-qty"
                                type="number"
                                min={1}
                                max={available}
                                value={chosen}
                                aria-label={t.guest.quantity}
                                onChange={(event) => {
                                  const next = Math.min(available, Math.max(1, Number(event.target.value) || 1));
                                  setSplitQty((current) => ({ ...current, [key]: next }));
                                }}
                              />
                            ) : null}
                          </span>
                          {unitMinor > 0 ? <span>{formatMenuPrice((unitMinor * Math.max(chosen, 1)) / 100, bill.currency, locale)}</span> : null}
                        </li>
                      );
                    }))}
                    {(bill.tasks ?? []).map((task) => (
                      <li key={task.taskId}><span>{t.guest.preparation}: {task.quantity} × {task.name} · {task.status}</span></li>
                    ))}
                    {splitSelection.length > 0 ? (
                      <li className="guest-separate-bill">
                        <div>
                          <p>{t.guest.splitBillTitle}</p>
                          <ul>
                            {splitSelection.map((line) => (
                              <li key={`${line.orderId}-${line.lineId}`}>
                                <span>{line.quantity} × {line.name}</span>
                                <span>{formatMenuPrice(line.amountMinor / 100, bill.currency, locale)}</span>
                              </li>
                            ))}
                          </ul>
                          <strong>{formatMenuPrice(splitTotalMinor / 100, bill.currency, locale)}</strong>
                          {flow.step === "ready" && services.reserveItems ? (
                            <button type="button" disabled={submitting} onClick={() => void (async () => {
                              setSubmitting(true);
                              setOrderError(null);
                              try {
                                await services.reserveItems?.(
                                  flow.visit.session.id,
                                  splitSelection.map(({ orderId, lineId, quantity }) => ({ orderId, lineId, quantity })),
                                  crypto.randomUUID(),
                                );
                                setSplitQty({});
                                if (services.loadBill) setBill(await services.loadBill(flow.visit.session.id));
                              } catch (error) {
                                setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
                              } finally {
                                setSubmitting(false);
                              }
                            })()}>{t.guest.saveSplitBill}</button>
                          ) : null}
                          {flow.step === "ready" && demoCheckout && splitPayableMinor > 0 ? (
                            <button type="button" disabled={submitting} onClick={() => {
                              setCheckoutNotice(null);
                              setCardPay({
                                amountMinor: splitPayableMinor,
                                selections: splitSelection.map(({ orderId, lineId, quantity }) => ({ orderId, lineId, quantity })),
                              });
                            }}>{t.guest.demoPay}</button>
                          ) : null}
                        </div>
                      </li>
                    ) : null}
                    {(bill.accounts ?? []).filter((account) => account.status === "RESERVED").map((account) => (
                      <li key={account.accountId}>
                        <span>{t.guest.savedSplitBill}: {account.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")} · {formatMenuPrice(account.billAmountMinor / 100, bill.currency, locale)}</span>
                        {flow.step === "ready" && demoCheckout ? (
                          <button type="button" disabled={submitting} onClick={() => {
                            setCheckoutNotice(null);
                            setCardPay({ amountMinor: account.billAmountMinor, accountId: account.accountId });
                          }}>{t.guest.demoPay}</button>
                        ) : null}
                        {services.cancelReservation ? (
                          <button type="button" disabled={submitting} onClick={() => void (async () => {
                            setSubmitting(true);
                            try {
                              await services.cancelReservation?.(account.accountId);
                              if (flow.step === "ready" && services.loadBill) setBill(await services.loadBill(flow.visit.session.id));
                            } catch (error) {
                              setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
                            } finally {
                              setSubmitting(false);
                            }
                          })()}>{t.guest.cancelHold}</button>
                        ) : null}
                      </li>
                    ))}
                    <li><strong>{formatMenuPrice(bill.grossTotalMinor / 100, bill.currency, locale)}</strong></li>
                    {flow.step === "ready" && services.requestPayment && (bill.sharedPayableMinor ?? bill.outstandingMinor) > 0 ? (
                      <li>
                        <button type="button" disabled={submitting} onClick={() => void (async () => {
                          setSubmitting(true);
                          setOrderError(null);
                          try {
                            await services.requestPayment?.(flow.visit.session.id, bill.sharedPayableMinor ?? bill.outstandingMinor, 0, crypto.randomUUID());
                          } catch (error) {
                            setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
                          } finally {
                            setSubmitting(false);
                          }
                        })()}>{t.guest.askWaiter}</button>
                      </li>
                    ) : null}
                    {flow.step === "ready" && demoCheckout && sharedPayableMinor > 0 ? (
                      <li>
                        <button type="button" disabled={submitting} onClick={() => {
                          setCheckoutNotice(null);
                          setCardPay({ amountMinor: sharedPayableMinor });
                        }}>{t.guest.demoPayRemaining}</button>
                      </li>
                    ) : null}
                  </ul>
                  {cardPay && flow.step === "ready" ? (
                    <DemoCardForm
                      amountLabel={formatMenuPrice(cardPay.amountMinor / 100, bill.currency, locale) ?? ""}
                      busy={submitting}
                      onCancel={() => setCardPay(null)}
                      onSubmit={async (last4) => {
                        setSubmitting(true);
                        setOrderError(null);
                        try {
                          await services.completeCheckout?.(flow.visit.session.id, {
                            providerId: "demo",
                            last4,
                            billAmountMinor: cardPay.amountMinor,
                            selections: cardPay.selections,
                            accountId: cardPay.accountId,
                          }, crypto.randomUUID());
                          setCardPay(null);
                          setSplitQty({});
                          setCheckoutNotice(t.guest.demoPaid);
                          if (services.loadBill) setBill(await services.loadBill(flow.visit.session.id));
                        } catch (error) {
                          setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                    />
                  ) : null}
                </>
              ) : order && order.items.length > 0 ? (
                <ul>
                  {order.items.map((line) => (
                    <li key={line.lineId}>
                      <span>{line.quantity} × {line.name}</span>
                      <span>{formatMenuPrice(line.lineTotal, order.currency, locale)}</span>
                    </li>
                  ))}
                  <li><strong>{formatMenuPrice(order.subtotal, order.currency, locale)}</strong></li>
                </ul>
              ) : cart.length === 0 ? <p>{t.guest.orderEmpty}</p> : null}
            </>
        </section>
      ) : null}

      {flow.step === "ready" && visit && (chatOpen || mode === "voice") ? (
        <section className="guest-assistant guest-sheet" id="guest-chat">
          {mode === "voice" ? (
            <GuestOrb
              visual={voiceVisual}
              language={locale}
              caption={voiceCaption}
              canStart={Boolean(services.startVoice)}
              onStart={() => { void startVoice(visit); }}
              onStop={() => { void stopVoice(); }}
            />
          ) : null}
          <div className="guest-modes" role="group" aria-label={t.guest.voiceMode}>
            <button type="button" aria-pressed={mode === "text"} onClick={() => { setMode("text"); void stopVoice(); }}>{t.guest.textMode}</button>
            <button type="button" aria-pressed={mode === "voice"} onClick={() => { setMode("voice"); void startVoice(visit); }}>{t.guest.voiceMode}</button>
          </div>
          {chatOpen ? (
            <div className="guest-chat">
              <div className="guest-log" role="log" aria-live="polite">
                {messages.map((message, index) => (
                  <article key={`${message.role}-${index}`} className={message.role === "GUEST" ? "guest-bubble is-guest" : "guest-bubble is-assistant"}>
                    <p>{message.text}</p>
                    {message.menuInformationUnavailable ? <p className="guest-note">{t.guest.menuUnknown}</p> : null}
                    {message.orderingUnavailable ? <p className="guest-note">{t.guest.orderingLater}</p> : null}
                    {message.assistantUnavailable ? <p className="guest-note">{t.guest.assistantUnavailable}</p> : null}
                  </article>
                ))}
                {chatBusy ? <p className="guest-status" role="status">{t.guest.thinking}</p> : null}
                {chatNotice ? <p className="guest-error-inline" role="alert">{noticeText(chatNotice, t)}</p> : null}
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (flow.step === "ready") void sendQuestion(flow.visit);
                }}
              >
                <label className="guest-sr" htmlFor="guest-question">{t.guest.openChat}</label>
                <textarea
                  id="guest-question"
                  value={draft}
                  placeholder={t.guest.askPlaceholder}
                  rows={3}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <button type="submit" disabled={chatBusy || !draft.trim()}>{t.guest.send}</button>
              </form>
            </div>
          ) : null}
        </section>
      ) : null}

      {menu && visit ? (
        <aside className={barCount > 0 ? "guest-cartbar" : "guest-cartbar is-empty"} aria-live="polite">
          <p className="guest-cartbar-summary">
            <span className="guest-cartbar-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18">
                <path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" d="M6 7h12l-1 12H7L6 7Z" />
                <path fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" d="M9 7V5.5A3 3 0 0 1 12 2.5 3 3 0 0 1 15 5.5V7" />
              </svg>
            </span>
            {barCount > 0
              ? t.guest.cartSummary(barCount, barTotalLabel ?? "–")
              : t.guest.cartEmptyBar}
          </p>
          <button
            type="button"
            onClick={() => {
              setChatOpen(false);
              setTableOpen(false);
              if (!orderOpen) void refreshVisit(visit.session.id);
              setOrderOpen(true);
            }}
          >
            {t.guest.reviewOrder}
          </button>
        </aside>
      ) : null}
    </main>
  );
}
