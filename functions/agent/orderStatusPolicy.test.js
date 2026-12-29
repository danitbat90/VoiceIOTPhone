import assert from "node:assert/strict";
import test from "node:test";
import { guestMenuAddedFollowUp } from "./guestMenuMode.js";
import { buildResolvedOrderSubmitResult, formatOrderDraftListing } from "./orderReview.js";
import { formatOrderStatusReply, ORDER_STATUS_EVIDENCE_ID } from "./orderStatus.js";
import { enforceOrderStatusPolicy, liveOrderStatusResult, orderStatusClaims } from "./orderStatusPolicy.js";
import { enforceAgentGroundingPolicies } from "./safety.js";

const LANGUAGES = ["en", "he", "ru", "ar", "es", "fr"];

function context(language, text = "Is everything I sent on track?") {
  return {
    guestMenuAssistant: true,
    guestVisit: { tableSessionId: "visit", participantId: "guest" },
    restaurant: { id: "r", name: "Harbor", defaultLanguage: language },
    branch: { id: "b" },
    table: { id: "t" },
    session: { id: "s", language, currentGuestLanguage: language },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content: text }],
  };
}

function runtime(entries = []) {
  const evidence = new Map(entries.map((entry) => [entry.evidenceId, entry]));
  const pick = (ids) => ids.map((id) => evidence.get(id)).filter(Boolean);
  return { evidence, internalEvidence: pick, publicEvidence: pick };
}

const reply = (text, extra = {}) => ({ reply: text, intent: "ORDER_REVIEW", requiresClarification: false, requiresHumanReview: false,
  groundingStatus: "GROUNDED", evidenceIds: [], actions: [{ type: "NOOP" }], summaryPatch: {}, ...extra });

const cart = { evidenceId: "order:current", trust: "CANONICAL", sourceId: "orderDrafts/x", label: "Current order draft", fieldPaths: [], facts: { prices: [] } };

test("IMP-17 F17 status claims are recognized in every status language", () => {
  const claims = {
    en: ["Your soup is ready.", "Your soup was served.", "Your soup is being prepared.", "Your order was sent.", "Your soup is waiting for staff approval.", "Your soup was cancelled.", "Soup — ready", "It's ready.",
      "Your soup was served at your table.", "Your order went to the kitchen.", "Your soup will be ready in 10 minutes."],
    he: ["המרק שלכם מוכן.", "המרק כבר הוגש.", "המרק בהכנה.", "ההזמנה נשלחה.", "המרק ממתין לאישור הצוות.", "המרק בוטל.",
      "המרק מוכן לכם.", "המרק מוכן לך.", "המרק מוכן מיד.", "מכינים את המרק שלך.", "המרק שלכם יהיה מוכן בעוד 10 דקות."],
    ru: ["Ваш суп готов.", "Ваш суп подан.", "Ваш суп готовится.", "Ваш заказ отправлен.", "Ваш заказ ожидает подтверждения персонала.", "Ваш заказ отменен."],
    ar: ["الحساء جاهز.", "تم تقديمه.", "طلبكم قيد التحضير.", "تم إرسال طلبكم.", "طلبكم بانتظار موافقة الطاقم.", "تم إلغاء طلبكم."],
    es: ["Tu sopa está lista.", "Tu sopa fue servida.", "Tu pedido está en preparación.", "Tu pedido fue enviado.", "Tu pedido está esperando la aprobación del personal.", "Tu pedido fue cancelado."],
    fr: ["Votre soupe est prête.", "Votre soupe a été servie.", "Votre commande est en cours de préparation.", "Votre commande a été envoyée.", "Votre commande est en attente de validation par le personnel.", "Votre commande a été annulée."],
  };
  for (const language of LANGUAGES) {
    for (const claim of claims[language]) {
      const enforced = enforceAgentGroundingPolicies(context(language), reply(claim, { evidenceIds: ["order:current"] }), runtime([cart]));
      assert.equal(enforced._safetyIntervention, "UNVERIFIED_ORDER_STATUS_CLAIM", claim);
      assert.equal(enforced.reply, formatOrderStatusReply({ verified: false }, language), claim);
      assert.deepEqual(enforced.evidenceIds, []);
    }
  }
});

test("IMP-17 F18 cart, menu and submission wording is not treated as a status claim", () => {
  const ordinary = [
    "Your cart has one soup and two breads.", "You selected the soup with bread.", "Your order is ready to send.",
    "Your current order is ready to review.", "Are you ready to order?", "I'm ready to help.", "The soup is served with fresh bread.",
    "Breakfast is served until 11.", "This dish is prepared fresh daily.", "Your cart has not been sent yet.",
    "Once you confirm, the order will be sent.", "Shall I send your order?", "When you're ready, say send.",
    "The soup is ready in 10 minutes.", "Drinks are sent to the bar.", "Your table is ready.",
    "בעגלה יש מרק ולחם.", "בחרתם מרק.", "אני מוכנה לעזור.", "ההזמנה מוכנה לשליחה.", "המרק מוגש עם לחם.",
    "ההזמנה עדיין לא נשלחה.", "בדרך כלל המרק חם.", "מוכנים להזמין?", "נעבור על ההזמנה לפני שנשלח למטבח.",
    "Your order is ready now to send.", "Your order is ready when you are.", "The drink is ready in minutes.",
    "It is ready in a few minutes.", "This dish is ready in no time.", "The bread is being baked daily.",
    "ההזמנה מוכנה כעת לשליחה.", "ההזמנה מוכנה עכשיו לשליחה.", "ההזמנה מוכנה כבר לשליחה.", "הפסטה מוכנה ב-10 דקות.",
    "המנה מוכנה במהירות.", "הפיצה מוכנה בטאבון.", "החומוס מוכן כל בוקר.", "העוגה מוכנה אצלנו.",
    "В корзине суп.", "Я готов помочь.", "Суп подаётся с хлебом.", "Заказ ещё не отправлен.",
    "Estoy listo para ayudar.", "Je suis prêt.", "أنا جاهز.",
  ];
  const order = { status: "DRAFT", currency: "ILS", subtotal: 10, items: [{ lineId: "l", name: "Soup", quantity: 1, lineTotal: 10, stationName: "Kitchen" }] };
  for (const language of LANGUAGES) {
    ordinary.push(formatOrderDraftListing(language, order), formatOrderDraftListing(language, null), guestMenuAddedFollowUp(language, "Soup"),
      formatOrderStatusReply({ verified: false }, language));
    const ctx = context(language, "send to the kitchen");
    const prefetch = { kind: "ORDER_DRAFT_PREFETCHED", evidenceId: "order:current", order };
    for (const pendingSubmit of [false, true]) {
      const submit = buildResolvedOrderSubmitResult(ctx, prefetch, { pendingSubmit });
      assert.ok(submit);
      assert.equal(enforceOrderStatusPolicy(ctx, submit, runtime([cart])), null, submit.reply);
    }
  }
  for (const text of ordinary) assert.deepEqual(orderStatusClaims(text), [], text);
});

test("IMP-17 F19 only this turn's verified status evidence is trusted", () => {
  const ctx = context("en");
  const entry = (trust, verified) => ({ evidenceId: ORDER_STATUS_EVIDENCE_ID, trust, sourceId: "orders/current-guest-visit",
    facts: { verified, orderStatusReply: "Here is where your order stands:\n• Soup × 1 — ready" } });
  const unverifiable = formatOrderStatusReply({ verified: false }, "en");
  for (const bad of [entry("UNVERIFIED", false), entry("CANONICAL", false), entry("UNVERIFIED", true)]) {
    assert.equal(enforceAgentGroundingPolicies(ctx, reply("Sure thing."), runtime([bad])).reply, unverifiable);
  }
  assert.equal(enforceAgentGroundingPolicies(ctx, reply("Sure thing."), runtime([entry("CANONICAL", true)])).reply,
    "Here is where your order stands:\n• Soup × 1 — ready");
  const { guestVisit: _visit, ...outside } = ctx;
  assert.equal(enforceOrderStatusPolicy(outside, reply("Your soup is ready."), runtime()), null);

  const live = liveOrderStatusResult({ ok: true, verified: false, items: [{ name: "Soup", status: "READY" }] }, "he");
  assert.equal(live.verified, false);
  assert.equal(live.items, undefined);
  assert.equal(live.reply, formatOrderStatusReply({ verified: false }, "he"));
});

test("IMP-17 F20 an authorized cart change keeps its action but loses an unsupported status claim", () => {
  const ctx = context("en", "What did I order?");
  const staged = reply("Your soup is ready.", { evidenceIds: ["order:current"], actions: [{ type: "REQUEST_ORDER_CONFIRMATION" }] });
  const enforced = enforceAgentGroundingPolicies(ctx, staged, runtime([cart]));
  assert.equal(enforced.reply, formatOrderStatusReply({ verified: false }, "en"));
  assert.deepEqual(enforced.actions, staged.actions);
  assert.equal(enforced.groundingStatus, "NEEDS_CLARIFICATION");
  assert.equal(enforced.requiresClarification, true);
});
