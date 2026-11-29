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
  type GuestMenuCategory,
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

function VisitHeader({ visit, menu }: { visit: GuestJoinResult; menu: GuestMenuResult | null }) {
  const { t } = useI18n();
  const restaurantName = menu?.restaurantName || visit.session.restaurantName;
  const branchName = menu?.branchName || visit.session.branchName;
  const tableLabel = menu?.tableLabel || visit.session.tableLabel;
  return (
    <header className="guest-header">
      <div className="guest-header-row">
        <div className="guest-header-id">
          <h1>{restaurantName || t.guest.menuTitle}</h1>
          <p className="guest-header-meta">
            {branchName ? <span className="guest-branch">{branchName}</span> : null}
            <span className="guest-table">{tableLabel ? t.common.tableWithLabel(tableLabel) : t.common.table}</span>
          </p>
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

function FoodImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const photo = src.trim();
  if (!photo || failed) return <div className="guest-photo-fallback" aria-hidden="true" />;
  return <img src={photo} alt={alt} onError={() => setFailed(true)} />;
}

function CategoryPhoto({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  const photo = src.trim();
  if (!photo || failed) return <i className="guest-category-photo is-fallback" aria-hidden="true" />;
  return <img className="guest-category-photo" src={photo} alt="" aria-hidden="true" onError={() => setFailed(true)} />;
}

function categoryPath(categories: GuestMenuCategory[], categoryId: string): string[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const path: string[] = [];
  const seen = new Set<string>();
  let current = byId.get(categoryId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current.id);
    const parentId = current.parentCategoryId?.trim() ?? "";
    current = parentId ? byId.get(parentId) : undefined;
  }
  return path;
}

function descendantDishCount(menu: GuestMenuResult, categoryId: string, seen = new Set<string>()): number {
  if (seen.has(categoryId)) return 0;
  seen.add(categoryId);
  const direct = menu.items.filter((item) => item.categoryId === categoryId).length;
  return menu.categories.reduce((sum, category) => (
    category.parentCategoryId === categoryId ? sum + descendantDishCount(menu, category.id, seen) : sum
  ), direct);
}

function spotlightItems(menu: GuestMenuResult): GuestMenuItem[] {
  const categories = [...menu.categories].sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
  const ids = new Set(categories.map((category) => category.id));
  const topLevel = categories.filter((category) => {
    const parentId = category.parentCategoryId?.trim() ?? "";
    return !parentId || !ids.has(parentId);
  });
  const byCategory = new Map<string, GuestMenuItem[]>();
  for (const item of menu.items) {
    const list = byCategory.get(item.categoryId) ?? [];
    list.push(item);
    byCategory.set(item.categoryId, list);
  }
  const rank = (items: GuestMenuItem[]) => [...items].sort((left, right) => {
    const available = Number(right.available) - Number(left.available);
    if (available) return available;
    return Number(Boolean(right.imageUrl.trim())) - Number(Boolean(left.imageUrl.trim()));
  });
  const picked: GuestMenuItem[] = [];
  const seen = new Set<string>();
  for (const category of topLevel) {
    const choice = rank(byCategory.get(category.id) ?? [])[0];
    if (!choice || seen.has(choice.id)) continue;
    picked.push(choice);
    seen.add(choice.id);
  }
  if (picked.length < 4) {
    for (const item of rank(menu.items)) {
      if (seen.has(item.id)) continue;
      picked.push(item);
      seen.add(item.id);
      if (picked.length >= 6) break;
    }
  }
  return picked.slice(0, 8);
}

function revealCategories() {
  const target = document.getElementById("guest-categories");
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
  const [categoryStack, setCategoryStack] = useState<string[]>([]);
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
    if ((!services.addOrderLine && !services.saveDraftCart) || addingId || !item.available) return;
    const choice = choices[item.id] ?? { quantity: 1, options: {} };
    const missingOption = (item.modifierGroups ?? []).some((group) => (
      (group.required || group.minSelections > 0) && !choice.options[group.id]
    ));
    if (missingOption) {
      setOptionPromptId(item.id);
      setOrderError(t.guest.chooseOptions);
      return;
    }
    const modifierOptionIds = (item.modifierGroups ?? [])
      .map((group) => choice.options[group.id])
      .filter((value): value is string => Boolean(value));
    setAddingId(item.id);
    setOrderError(null);
    try {
      if (services.saveDraftCart) {
        const line: GuestCartLine = {
          lineId: crypto.randomUUID(),
          menuItemId: item.id,
          quantity: choice.quantity || 1,
          modifierOptionIds,
          notes: "",
        };
        const next = [...cart, line];
        await services.saveDraftCart(visit.session.id, next);
        setCart(next);
        setOrderOpen(true);
        setChatOpen(false);
        setOptionPromptId(null);
        return;
      }
      if (!services.addOrderLine) return;
      const next = await services.addOrderLine(visit.session.id, {
        menuItemId: item.id,
        quantity: choice.quantity || 1,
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
    if (!visitId || !services.loadBill) return;
    let cancelled = false;
    void services.loadBill(visitId).then((next) => {
      if (!cancelled) setBill(next);
    }).catch(() => undefined);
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
  const spotlight = menu && !menu.empty ? spotlightItems(menu) : [];
  const browsing = categoryStack.length > 0;
  const itemCount = guestOrderCount(cart, order, bill);
  const canOrder = Boolean(visit && (services.addOrderLine || services.saveDraftCart));

  function renderGuestCategory(category: GuestMenuCategory) {
    if (!menu) return null;
    const childCategories = menu.categories
      .filter((row) => row.parentCategoryId === category.id)
      .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
    const categoryItems = menu.items.filter((item) => item.categoryId === category.id);
    if (!descendantDishCount(menu, category.id)) return null;
    const path = categoryPath(menu.categories, category.id);
    const open = path.every((id, index) => categoryStack[index] === id);
    const drilled = open && categoryStack.length > path.length;
    const panelId = `guest-category-${category.id.replace(/[^A-Za-z0-9_-]/g, "")}`;
    const categoryPhoto = menu.items.find((item) => (
      categoryPath(menu.categories, item.categoryId).includes(category.id) && item.imageUrl.trim()
    ))?.imageUrl ?? "";
    return (
      <div key={category.id} className={["guest-category", open ? "is-open" : "", drilled ? "is-drilled" : ""].filter(Boolean).join(" ")}>
        <h3>
          <button
            type="button"
            className="guest-category-toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => {
              const exact = open && categoryStack.length === path.length;
              setCategoryStack(exact ? path.slice(0, -1) : path);
              if (!exact) revealCategories();
            }}
          >
            <span>{category.name}</span>
            <span className="guest-category-meta">
              <span>{descendantDishCount(menu, category.id)}</span>
              <span className="guest-category-chevron" aria-hidden="true" />
            </span>
            <CategoryPhoto src={categoryPhoto} />
          </button>
        </h3>
        <ul id={panelId} className={childCategories.length ? "guest-subcategory-grid" : undefined} hidden={!open}>
          {childCategories.map((child) => (
            <li key={child.id} className="guest-subcategory">{renderGuestCategory(child)}</li>
          ))}
          {categoryItems.map((item) => {
            const price = formatMenuPrice(item.price, item.currency || menu.currency, locale);
            return (
              <li key={item.id} className={item.available ? "guest-item" : "guest-item is-unavailable"}>
                <FoodImage src={item.imageUrl} alt={item.name} />
                <div className="guest-item-body">
                  <button
                    type="button"
                    className={optionPromptId === item.id ? "guest-item-main needs-options" : "guest-item-main"}
                    disabled={!item.available || addingId === item.id}
                    onClick={() => { if (visit) void addItem(visit, item); }}
                  >
                    <p className="guest-item-name">{item.name}</p>
                    {item.description ? <p className="guest-item-description">{item.description}</p> : null}
                    <p className="guest-item-meta">
                      {price ? <span className="guest-price">{price}</span> : null}
                      {item.available ? null : <span className="guest-badge">{t.guest.unavailableItem}</span>}
                    </p>
                  </button>
                  {item.available && (services.addOrderLine || services.saveDraftCart) && visit ? (
                    <div className="guest-item-actions">
                      <label>
                        {t.guest.quantity}
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={choices[item.id]?.quantity ?? 1}
                          onChange={(event) => {
                            const quantity = Math.max(1, Math.min(20, Number(event.target.value) || 1));
                            setChoices((current) => ({
                              ...current,
                              [item.id]: { quantity, options: current[item.id]?.options ?? {} },
                            }));
                          }}
                        />
                      </label>
                      {(item.modifierGroups ?? []).map((group) => (
                        <label key={group.id}>
                          {group.name || t.guest.options}
                          <select
                            value={choices[item.id]?.options?.[group.id] ?? ""}
                            onChange={(event) => {
                              const optionId = event.target.value;
                              setChoices((current) => ({
                                ...current,
                                [item.id]: {
                                  quantity: current[item.id]?.quantity ?? 1,
                                  options: { ...current[item.id]?.options, [group.id]: optionId },
                                },
                              }));
                            }}
                          >
                            <option value="">{t.guest.options}</option>
                            {group.options.map((option) => (
                              <option key={option.id} value={option.id}>{option.name}</option>
                            ))}
                          </select>
                        </label>
                      ))}
                      <button type="button" disabled={addingId === item.id} onClick={() => void addItem(visit, item)}>
                        {addingId === item.id ? t.guest.adding : t.guest.addToOrder}
                      </button>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <main className={browsing ? "guest-shell is-browsing" : "guest-shell"} dir={dir} data-guest-screen={screen} data-mode={mode} data-compact={compact ? "true" : "false"} data-tabbar={menu ? "true" : "false"}>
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
        <section className="guest-welcome">
          <p className="guest-welcome-lead">{t.guest.askPlaceholder}</p>
          <div className="guest-welcome-actions">
            <button type="button" className="guest-entry" onClick={() => {
              setCategoryStack([]);
              revealCategories();
            }}
            >
              {t.guest.browseMenu}
            </button>
            <button type="button" className="guest-entry is-accent" aria-expanded={chatOpen} onClick={() => { setOrderOpen(false); setChatOpen((open) => !open); }}>
              {chatOpen ? t.guest.closeChat : t.guest.talkToWaiter}
            </button>
          </div>
        </section>
      ) : null}
      {menu && visit ? (
        <div className="guest-modes" role="group" aria-label={t.guest.voiceMode}>
          <button type="button" aria-pressed={mode === "text"} onClick={() => { setMode("text"); void stopVoice(); }}>{t.guest.textMode}</button>
          <button type="button" aria-pressed={mode === "voice"} onClick={() => { setMode("voice"); void startVoice(visit); }}>{t.guest.voiceMode}</button>
        </div>
      ) : null}
      {orderError && !orderOpen ? <p className="guest-error-inline" role="alert">{orderError}</p> : null}
      {menu && spotlight.length > 0 ? (
        <section className="guest-featured" aria-label={t.guest.spotlightTitle}>
          <h2>{t.guest.spotlightTitle}</h2>
          <div className="guest-carousel">
            {spotlight.map((item) => {
              const price = formatMenuPrice(item.price, item.currency || menu.currency, locale);
              return (
                <article key={item.id} className={item.available ? "guest-feature-card" : "guest-feature-card is-unavailable"}>
                  <FoodImage src={item.imageUrl} alt={item.name} />
                  <div className="guest-feature-body">
                    <h3>{item.name}</h3>
                    {price ? <p className="guest-price">{price}</p> : null}
                    {item.available && canOrder && visit ? (
                      <button type="button" disabled={addingId === item.id} onClick={() => {
                        const choice = choices[item.id] ?? { quantity: 1, options: {} };
                        const missing = (item.modifierGroups ?? []).some((group) => (
                          (group.required || group.minSelections > 0) && !choice.options[group.id]
                        ));
                        if (missing && menu) setCategoryStack(categoryPath(menu.categories, item.categoryId));
                        void addItem(visit, item);
                      }}
                      >
                        {addingId === item.id ? t.guest.adding : t.guest.addToOrder}
                      </button>
                    ) : null}
                    {!item.available ? <span className="guest-badge">{t.guest.unavailableItem}</span> : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {menu ? (
        <section className="guest-menu" aria-label={t.guest.menuTitle}>
          {menu.empty ? <p className="guest-empty">{t.guest.emptyMenu}</p> : null}
          {browsing ? (
            <button type="button" className="guest-back" onClick={() => setCategoryStack((current) => current.slice(0, -1))}>
              {categoryStack.length > 1
                ? (menu.categories.find((category) => category.id === categoryStack[categoryStack.length - 2])?.name ?? t.guest.backToMenu)
                : t.guest.backToMenu}
            </button>
          ) : null}
          <div id="guest-categories" className={browsing ? "guest-category-grid is-browsing" : "guest-category-grid"}>
          {[...menu.categories]
            .filter((category) => {
              const parentId = category.parentCategoryId?.trim() ?? "";
              return !parentId || !menu.categories.some((row) => row.id === parentId);
            })
            .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name))
            .map((category) => renderGuestCategory(category))}
          </div>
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
        <nav className="guest-tabbar">
          <button type="button" className="guest-tab guest-assistant-toggle" aria-expanded={chatOpen} onClick={() => { setOrderOpen(false); setChatOpen((open) => !open); }}>
            {chatOpen ? t.guest.closeChat : t.guest.waiter}
          </button>
          <button type="button" className="guest-tab guest-order-toggle" aria-expanded={orderOpen} onClick={() => {
            setChatOpen(false);
            if (!orderOpen) void refreshVisit(visit.session.id);
            setOrderOpen((open) => !open);
          }}>
            {t.guest.yourOrder}
            {itemCount > 0 ? <span className="guest-tab-count">{itemCount}</span> : null}
          </button>
        </nav>
      ) : null}
    </main>
  );
}
