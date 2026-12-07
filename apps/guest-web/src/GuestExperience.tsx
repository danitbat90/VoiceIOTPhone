import { LanguageSwitcher, LOCALES, ThemeToggle, useI18n, useTheme } from "@voice-iot-waiter/i18n";
import { useCallback, useEffect, useState } from "react";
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
} from "./entryFlow";
import { noticeText } from "./guestNotice";
import { placeLiveChatLine } from "./liveChatOrder";
import { useGuestChatVoice } from "./useGuestChatVoice";
import { GuestChatScreen, GuestChatMute } from "./GuestChatScreen";
import { DemoCardForm } from "./DemoCardForm";
import { GuestDishCard } from "./GuestDishCard";
import { GuestServiceScreen } from "./GuestServiceScreen";
import { GuestTableView } from "./GuestTableView";
import { useGuestTableView } from "./useGuestTableView";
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
  chatAudio?: { muted: boolean; onToggle: () => void };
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
            <GuestChatMute muted={chatAudio.muted} onToggle={chatAudio.onToggle} />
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
) {
  return cart.flatMap((line) => {
    const quantity = Math.max(0, Number(line.quantity) || 0);
    if (quantity < 1) return [];
    const item = menu?.items.find((candidate) => candidate.id === line.menuItemId);
    const detail = matchingOrderLine(order, line);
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
      quantity,
      imageUrl: item?.imageUrl?.trim() ? item.imageUrl : undefined,
      priceLabel,
    }];
  });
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
  const { syncSavedPalette } = useTheme();
  const [flow, setFlow] = useState<Flow>(() => joinedVisit.menu
    ? { step: "ready", visit: joinedVisit, menu: joinedVisit.menu }
    : { step: "menu", visit: joinedVisit });
  const [chatOpen, setChatOpen] = useState(openChatOnEntry);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<GuestChatMessage[]>(joinedVisit.menu?.messages ?? []);
  const [confirmInChat, setConfirmInChat] = useState(false);
  const [submittedInChat, setSubmittedInChat] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatNotice, setChatNotice] = useState<GuestNotice | null>(null);
  const [mode, setMode] = useState<"text" | "voice">("text");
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
  const [serviceOpen, setServiceOpen] = useState(false);
  const [sharingDish, setSharingDish] = useState(false);
  const [tableReload, setTableReload] = useState(0);
  const [optionPromptId, setOptionPromptId] = useState<string | null>(null);
  const compact = guestShellCompact(viewportWidth);
  const tableState = useGuestTableView(tableOpen ? joinedVisit.session.id : null, services, tableReload);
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
    if (joinedVisit.menu) return;
    let cancelled = false;
    services.loadMenu(joinedVisit.session.id).then((menu) => {
      if (cancelled) return;
      setMessages(menu.messages);
      setFlow({ step: "ready", visit: joinedVisit, menu });
    }).catch((error: unknown) => {
      if (!cancelled) setFlow({ step: "menu-error", visit: joinedVisit, notice: classifyGuestError(error, "menu") });
    });
    return () => { cancelled = true; };
  }, [joinedVisit, services]);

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

  const { voiceVisual, muted, held, setHolding, toggleMute, speakAssistant, startVoice, stopVoice } =
    useGuestChatVoice({ services, setOrderError, setChatOpen, rememberLiveLine, refreshVisit });

  function rememberLiveLine(role: GuestChatMessage["role"], text: string, turn: number) {
    if (!text.trim()) return;
    setChatOpen(true);
    setMessages((current) => placeLiveChatLine(current, role, text, turn));
  }

  async function addItem(visit: GuestJoinResult, item: GuestMenuItem) {
    const stock = dishStockState(item);
    if (sharingDish) {
      if (!services.addSharedDish || addingId || (stock !== "available" && stock !== "limited")) return;
    } else if ((!services.addOrderLine && !services.saveDraftCart) || addingId || (stock !== "available" && stock !== "limited")) return;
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
      if (sharingDish && services.addSharedDish) {
        await services.addSharedDish(visit.session.id, {
          lineId: crypto.randomUUID(),
          menuItemId: item.id,
          quantity,
          modifierOptionIds,
          idempotencyKey: crypto.randomUUID(),
        });
        setOptionPromptId(null);
        setSharingDish(false);
        setTableOpen(true);
        setTableReload((current) => current + 1);
        return;
      }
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
      const answer: GuestAnswer = await services.ask(visit.session.id, text, locale);
      if (Array.isArray(answer.unsentCart)) setCart(answer.unsentCart);
      setConfirmInChat(answer.orderConfirmationRequested === true);
      if (answer.orderSubmitted) setSubmittedInChat(true);
      if (answer.orderSubmitted && services.loadBill) {
        try {
          setBill(await services.loadBill(visit.session.id));
        } catch {
          // Cart refresh still succeeded; bill can reload from the summary bar.
        }
      }
      setMessages((current) => [...current, {
        role: "ASSISTANT",
        text: answer.sessionClosed ? t.guest.sessionClosed : answer.reply,
        menuInformationUnavailable: answer.sessionClosed ? false : answer.menuInformationUnavailable,
        orderingUnavailable: answer.sessionClosed ? false : answer.orderingUnavailable,
        assistantUnavailable: answer.sessionClosed ? false : answer.assistantUnavailable,
      }]);
      if (!answer.sessionClosed && !answer.assistantUnavailable && answer.reply.trim()) {
        speakAssistant(visit.session.id);
      }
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

  useEffect(() => {
    if (!chatOpen || !visitId || !services.loadBill) return;
    let active = true;
    let loading = false;
    const timer = window.setInterval(async () => {
      if (loading) return;
      loading = true;
      try {
        const next = await services.loadBill?.(visitId);
        if (active && next) setBill(next);
      } catch {
        // Retain the last verified order state until polling recovers.
      } finally {
        loading = false;
      }
    }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [chatOpen, visitId, services]);

  async function submitCart(sessionId: string) {
    if (!services.submitOrder || submitting || cart.length === 0) return;
    setSubmitting(true);
    setOrderError(null);
    try {
      await services.submitOrder(sessionId, crypto.randomUUID());
      setSubmittedInChat(true);
      setConfirmInChat(false);
      setCart([]);
      if (services.loadBill) setBill(await services.loadBill(sessionId));
    } catch (error) {
      setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
    } finally {
      setSubmitting(false);
    }
  }
  const screen = flow.step === "ready" ? "ready" : flow.step === "menu-error" ? "menu-error" : "loading";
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
    <main className="guest-shell" dir={dir} data-guest-screen={screen} data-mode={mode} data-chat-open={chatOpen} data-compact={compact ? "true" : "false"} data-tabbar={menu ? "true" : "false"}>
      {visit ? <VisitHeader visit={visit} menu={menu} chatAudio={menu ? { muted, onToggle: toggleMute } : undefined} /> : (
        <div className="guest-toolbar">
          <LanguageSwitcher locales={LOCALES} />
          <ThemeToggle />
        </div>
      )}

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
            setOrderOpen(false);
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
            setOrderOpen(false);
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
            setOrderOpen(false);
            setSharingDish(false);
            setServiceOpen(false);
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
            setSharingDish(false);
            setServiceOpen(false);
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
      {orderError && !orderOpen && !chatOpen ? <p className="guest-error-inline" role="alert">{orderError}</p> : null}
      {menu && visit && serviceOpen ? (
        <GuestServiceScreen
          sessionId={visit.session.id}
          services={services}
          t={t}
          onBack={() => setServiceOpen(false)}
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
          onStartMains={tableState.view?.course.mainsReady && services.startMains ? () => {
            setSubmitting(true);
            setOrderError(null);
            void services.startMains?.(visit.session.id).then(() => {
              setTableReload((current) => current + 1);
            }).catch(() => {
              setOrderError(t.guest.orderFailed);
            }).finally(() => setSubmitting(false));
          } : undefined}
          onSaveAllocation={(orderId, mode, participantIds) => {
            if (!services.setSharedAllocation) return;
            setSubmitting(true);
            setOrderError(null);
            void services.setSharedAllocation(visit.session.id, orderId, mode, participantIds).then(() => {
              setTableReload((current) => current + 1);
            }).catch((error: unknown) => {
              setOrderError(error instanceof Error ? error.message : t.guest.orderFailed);
            }).finally(() => setSubmitting(false));
          }}
          viewerId={services.viewerId?.() ?? null}
          onAddDish={() => {
            setSharingDish(true);
            setTableOpen(false);
            setChatOpen(false);
            setOrderOpen(false);
          }}
        />
      ) : null}

      {menu && visit && !tableOpen && !serviceOpen ? (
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
            <div className="guest-chip-row is-service-row" role="group" aria-label={t.guest.serviceRequests}>
              <button
                type="button"
                className="guest-chip is-service"
                aria-pressed={serviceOpen}
                onClick={() => {
                  setServiceOpen(true);
                  setChatOpen(false);
                  setTableOpen(false);
                  setOrderOpen(false);
                  setSharingDish(false);
                }}
              >
                {t.guest.serviceRequests}
              </button>
            </div>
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
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                  <path fill="currentColor" d="M12 3.2 2.8 20h18.4L12 3.2Zm0 6.2a1 1 0 0 1 1 1v4.2a1 1 0 0 1-2 0v-4.2a1 1 0 0 1 1-1Zm0 8.1a1.15 1.15 0 1 1 0 2.3 1.15 1.15 0 0 1 0-2.3Z" />
                </svg>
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
            <div className="guest-order-head">
              <h2>{t.guest.yourOrder}</h2>
              <button type="button" className="guest-sheet-close" aria-label={t.guest.closeChat} onClick={() => setOrderOpen(false)}>×</button>
            </div>
            <>
              {cart.length > 0 ? (
                <>
                  <p>{t.guest.unsentCart}</p>
                  <ul>
                    {cart.map((line) => (
                      <li key={line.lineId}><span>{line.quantity} × {unsentLineName(line, menu.items, order, locale)}</span></li>
                    ))}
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
                              aria-label={shownDishName(line.name, menu?.items ?? [], locale)}
                              onChange={(event) => {
                                setSplitQty((current) => ({
                                  ...current,
                                  [key]: event.target.checked ? Math.max(1, current[key] ?? 1) : 0,
                                }));
                              }}
                            />
                          ) : null}
                          <span>
                            {line.quantity} × {shownDishName(line.name, menu?.items ?? [], locale)}{line.modifiers.length ? ` (${line.modifiers.join(", ")})` : ""}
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
                      <li key={task.taskId}><span>{t.guest.preparation}: {task.quantity} × {shownDishName(task.name, menu?.items ?? [], locale)} · {task.status}</span></li>
                    ))}
                    {splitSelection.length > 0 ? (
                      <li className="guest-separate-bill">
                        <div>
                          <p>{t.guest.splitBillTitle}</p>
                          <ul>
                            {splitSelection.map((line) => (
                              <li key={`${line.orderId}-${line.lineId}`}>
                                <span>{line.quantity} × {shownDishName(line.name, menu?.items ?? [], locale)}</span>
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
                        <span>{t.guest.savedSplitBill}: {account.lines.map((line) => `${line.quantity} × ${shownDishName(line.name, menu?.items ?? [], locale)}`).join(", ")} · {formatMenuPrice(account.billAmountMinor / 100, bill.currency, locale)}</span>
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
                      <span>{line.quantity} × {shownDishName(line.name, menu?.items ?? [], locale, line.menuItemId)}</span>
                      <span>{formatMenuPrice(line.lineTotal, order.currency, locale)}</span>
                    </li>
                  ))}
                  <li><strong>{formatMenuPrice(order.subtotal, order.currency, locale)}</strong></li>
                </ul>
              ) : cart.length === 0 ? <p>{t.guest.orderEmpty}</p> : null}
            </>
        </section>
      ) : null}

      {flow.step === "ready" && visit && !serviceOpen && (chatOpen || mode === "voice") ? (
        <GuestChatScreen
          displayName={visit.displayName}
          held={held}
          sent={submittedInChat}
          heldItems={(bill?.heldItems ?? []).map((item) => ({
            ...item,
            name: shownDishName(item.name, menu?.items ?? [], locale),
          }))}
          onStartMains={bill?.canStartMains && services.startMains ? async () => {
            setSubmitting(true);
            setOrderError(null);
            try {
              await services.startMains?.(visit.session.id);
              if (services.loadBill) setBill(await services.loadBill(visit.session.id));
            } catch {
              setOrderError(t.guest.orderFailed);
            } finally {
              setSubmitting(false);
            }
          } : undefined}
          orderError={orderError}
          onConfirm={confirmInChat && services.submitOrder && cart.length ? () => void submitCart(visit.session.id) : undefined}
          confirming={submitting}
          onHold={services.startVoice ? () => {
            setHolding(true);
            if (mode !== "voice" || voiceVisual === "idle" || voiceVisual === "unavailable") {
              setMode("voice");
              void startVoice(visit, true);
            }
          } : undefined}
          onRelease={() => setHolding(false)}
          requestService={services.requestService
            ? (kind) => services.requestService!(visit.session.id, kind)
            : undefined}
          onOpenService={() => {
            setServiceOpen(true);
            setChatOpen(false);
            setTableOpen(false);
            setOrderOpen(false);
            setMode("text");
            void stopVoice();
          }}
          messages={messages}
          draft={draft}
          busy={chatBusy}
          notice={chatNotice}
          onDraft={setDraft}
          onSend={() => void sendQuestion(visit)}
          orderLines={chatDraftLines(cart, menu, order, locale)}
          onReview={() => {
            setChatOpen(false);
            setMode("text");
            void stopVoice();
            void refreshVisit(visit.session.id);
            setOrderOpen(true);
          }}
        />
      ) : null}

      {menu && visit && !serviceOpen ? (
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
