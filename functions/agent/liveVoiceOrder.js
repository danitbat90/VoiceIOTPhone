import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { resolveAgentActionsInTransaction } from "./actions.js";
import { menuDisplayName } from "./menuNames.js";
import { guestAddCommand, splitDishCount, uncertainOrder } from "./orderUtterance.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeUtterance(value) {
  return String(value ?? "").trim().replace(/\s+/gu, " ");
}

function requireGuestConfirmation(rawArgs, { actionLabel, authorize }) {
  const guestUtterance = normalizeUtterance(rawArgs.guestUtterance);
  const guestConfirmed = rawArgs.guestConfirmed === true;
  if (!guestConfirmed) {
    throw new Error(`guestConfirmed must be true after the guest explicitly confirms the ${actionLabel}.`);
  }
  if (!guestUtterance) {
    throw new Error("guestUtterance is required so the server can verify explicit guest authorization.");
  }
  if (!authorize(guestUtterance)) {
    throw new Error(`Guest utterance does not look like an explicit ${actionLabel}. Ask the guest to confirm first.`);
  }
  return guestUtterance;
}

/**
 * Live Voice cannot rely on a prior Agent Gateway guest-message anchor.
 * Require an explicit affirmative add/confirm phrase in the utterance the model
 * reports from the guest, plus guestConfirmed=true from the tool args.
 */
export function isLiveVoiceAddAuthorized(guestUtterance) {
  const value = normalizeUtterance(guestUtterance).toLocaleLowerCase();
  if (!value || value.length > 500 || uncertainOrder(value)) return false;
  if (/\badd\b/u.test(value)) return Boolean(guestAddCommand(value));
  if (guestAddCommand(guestUtterance)) return true;
  if (/^(?:תוסיף|תוסיפ|אקח|ניקח|תביא|תזמין|להוסיף|אני רוצה|אנחנו רוצים|order the |get me |give me |i'll have |i will have |we'll have |we will have |i want (?!to know|to ask)|добав|закаж|хочу|возьм|ajoute[z]? |añade |agrega |أضف )/u.test(value)) {
    return true;
  }
  return shortConfirmation(value);
}

function shortConfirmation(value) {
  return /^(?:yes|yeah|yep|ok|okay|sure|please|go ahead|כן|בטח|סבבה|בבקשה|יופי|תאשרי|תאשר|да|хорошо|давай|oui|sí|نعم)(?:,? please)?[!.]*$/u.test(value);
}

export function isLiveVoiceRemoveAuthorized(guestUtterance) {
  const value = normalizeUtterance(guestUtterance).toLocaleLowerCase();
  if (!value || value.length > 500 || /\badd\b/u.test(value) || uncertainOrder(value.replace(/^(?:don't want|לא רוצה|cancel)\s+/u, ""))) return false;
  if (/(תוריד|תסירי|תסיר|הסר|להסיר|בלי את|לא רוצה|תמחקי|תמחק|remove|delete|cancel (?:the |that |this )?|take (?:it |that |this )?off|don't want|убер|удал|отмени)/u.test(value)) {
    return true;
  }
  // Short confirmation after the waiter already proposed removing a specific line.
  return shortConfirmation(value);
}

export function isLiveVoiceUpdateQuantityAuthorized(guestUtterance) {
  const value = normalizeUtterance(guestUtterance).toLocaleLowerCase();
  if (!value || value.length > 500 || uncertainOrder(value) || /\badd\b/u.test(value)) return false;
  if (/(עוד אחד|עוד שתיים|עוד שניים|שניים|שלושה|רק אחד|רק אחת|תשנה כמות|כמות|another one|make (?:it |that )?two|make (?:it |that )?three|two of|three of|quantity|change (?:the )?quantity|два|три|ещ[её])/u.test(value)) {
    return true;
  }
  return shortConfirmation(value) || /^(?:make (?:it|that)|change (?:it|the quantity) to) (?:[1-9]|1\d|20|four|five|six|seven|eight|nine|ten)[.!]*$/u.test(value);
}

export function parseLiveVoiceAddOrderArgs(rawArgs = {}) {
  const menuItemId = String(rawArgs.menuItemId ?? "").trim().slice(0, 200);
  const guestUtterance = requireGuestConfirmation(rawArgs, {
    actionLabel: "add/confirm",
    authorize: isLiveVoiceAddAuthorized,
  });
  const spoken = guestAddCommand(guestUtterance)?.quantity;
  const quantity = Number(rawArgs.quantity ?? spoken ?? 1);
  if (spoken != null && quantity !== spoken) throw new Error("Confirm the requested quantity first.");
  const modifierOptionIds = asArray(rawArgs.modifierOptionIds)
    .map((id) => String(id ?? "").trim())
    .filter(Boolean)
    .slice(0, 30);
  if (!menuItemId) throw new Error("menuItemId is required.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new Error("quantity must be an integer from 1 to 20.");
  }
  return {
    menuItemId,
    quantity,
    modifierOptionIds,
    guestConfirmed: true,
    guestUtterance,
    specialInstructions: "",
  };
}

export function parseLiveVoiceRemoveOrderArgs(rawArgs = {}) {
  const lineId = String(rawArgs.lineId ?? "").trim().slice(0, 200);
  const guestUtterance = requireGuestConfirmation(rawArgs, {
    actionLabel: "remove",
    authorize: isLiveVoiceRemoveAuthorized,
  });
  if (!lineId) throw new Error("lineId is required. Call get_order_draft first and use the exact lineId.");
  return { lineId, guestConfirmed: true, guestUtterance };
}

export function parseLiveVoiceUpdateQuantityArgs(rawArgs = {}) {
  const lineId = String(rawArgs.lineId ?? "").trim().slice(0, 200);
  const guestUtterance = requireGuestConfirmation(rawArgs, {
    actionLabel: "quantity change",
    authorize: isLiveVoiceUpdateQuantityAuthorized,
  });
  const quantity = Number(rawArgs.quantity);
  if (!lineId) throw new Error("lineId is required. Call get_order_draft first and use the exact lineId.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new Error("quantity must be an integer from 1 to 20.");
  }
  const spoken = splitDishCount(guestUtterance.replace(/[.!]+$/u, "")).quantity;
  if (spoken != null && spoken !== quantity && !/another one|עוד אחד/iu.test(guestUtterance)) {
    throw new Error("Confirm the requested quantity first.");
  }
  return { lineId, quantity, guestConfirmed: true, guestUtterance };
}

/**
 * The guest has finished choosing and is confirming the cart that was just read back.
 * A request to add another dish is not permission to send the cart to the kitchen.
 */
export function isLiveVoiceCartSubmitAuthorized(guestUtterance) {
  const value = normalizeUtterance(guestUtterance).toLocaleLowerCase();
  if (!value || value.length > 500 || uncertainOrder(value)) return false;
  if (/\b(?:add|remove|change|cancel)\b|תוסיפ|להוסיף|תוריד|добав|ajoute|añade|أضف/u.test(value)) return false;
  return shortConfirmation(value)
    || /^(?:(?:yes|please|כן|אני רוצה ש|да|oui|sí|نعم)[,، ]*)?(?:זהו|זה הכל|סיימתי|סיימנו|נגמר|(?:ת?שלחי?|ת?ה?גיש|הגש|לשלוח|להגיש)(?: למטבח| לבר| את ההזמנה)?|מאשרת|מאשר|אישור|לאשר|that's all|that is all|that's it|that is it|i'm done|i am done|we're done|we are done|send(?: it| the order)?(?: to the (?:kitchen|bar))?|place the order|(?:confirm|submit)(?: the order)?|отправьте заказ|envoyer la commande|envoyez la commande|envía el pedido|أرسل الطلب)(?:,? please)?[!.]*$/u.test(value);
}

export function parseLiveVoiceSubmitOrderArgs(rawArgs = {}) {
  const guestUtterance = requireGuestConfirmation(rawArgs, {
    actionLabel: "send to the kitchen",
    authorize: isLiveVoiceCartSubmitAuthorized,
  });
  return { guestConfirmed: true, guestUtterance };
}

function writeInternalAuthMessage(tx, {
  context,
  guestMessageRef,
  guestMessageId,
  guestUtterance,
  purpose,
  actorId,
  now,
}) {
  tx.set(guestMessageRef, {
    sessionId: context.session.id,
    restaurantId: context.restaurant.id,
    branchId: context.branch.id,
    deviceAuthUid: context.session.deviceAuthUid || null,
    role: "GUEST",
    source: "DEVICE",
    visibility: "INTERNAL",
    channel: "VOICE",
    content: guestUtterance,
    originalText: guestUtterance,
    originalLanguage: context.session.currentGuestLanguage || context.session.language || "he",
    detectedLanguage: context.session.currentGuestLanguage || context.session.language || "he",
    responseLanguage: context.session.currentGuestLanguage || context.session.language || "he",
    staffTranslation: null,
    guestTranslation: null,
    translationStatus: "SKIPPED",
    translationError: null,
    voice: {
      provider: "GEMINI",
      transcriptFinal: true,
      purpose,
    },
    clientMessageId: guestMessageId,
    actorId: context.session.deviceAuthUid || actorId,
    groundingStatus: null,
    grounding: null,
    createdAt: now,
  }, { merge: false });
}

/**
 * Shared Live Voice order mutation path. Uses the same canonical resolver as Text Mode
 * and writes an INTERNAL guest auth message so the Agent Gateway trigger does not fire.
 */
async function applyLiveVoiceOrderAction(db, context, {
  action,
  guestUtterance,
  purpose,
  successInstruction,
  summarize,
  requireExistingOrder = false,
  actorId = "GEMINI_LIVE",
}) {
  const sessionRef = db.collection("conversationSessions").doc(context.session.id);
  const guestMessageId = `live_voice_auth_${randomUUID()}`;
  const guestMessageRef = sessionRef.collection("messages").doc(guestMessageId);
  const existingOrderRef = context.orderDraft?.id
    ? db.collection("orderDrafts").doc(context.orderDraft.id)
    : null;
  const now = FieldValue.serverTimestamp();

  return db.runTransaction(async (tx) => {
    const [liveSessionSnap, liveOrderSnap] = await Promise.all([
      tx.get(sessionRef),
      existingOrderRef ? tx.get(existingOrderRef) : Promise.resolve(null),
    ]);
    if (!liveSessionSnap.exists) throw new Error("Conversation disappeared before Live Voice order change.");
    const liveSession = liveSessionSnap.data();
    if (liveSession.status !== "ACTIVE") throw new Error("Conversation is no longer active.");
    if ((liveSession.controlMode ?? "AI_ACTIVE") !== "AI_ACTIVE") {
      throw new Error("A human operator currently controls this conversation.");
    }
    if ((liveSession.orderDraftId ?? null) !== (context.orderDraft?.id ?? null)) {
      throw new Error("Conversation order linkage changed while Live Voice was updating the order.");
    }
    if (requireExistingOrder && !existingOrderRef) {
      throw new Error("There is no current order draft to change. Ask the guest what they would like to order first.");
    }
    if (existingOrderRef && (!liveOrderSnap?.exists || !["DRAFT", "PENDING_CONFIRMATION"].includes(String(liveOrderSnap.data().status ?? "")))) {
      throw new Error("The linked order is no longer editable.");
    }

    const state = await resolveAgentActionsInTransaction(tx, db, context, [action], liveOrderSnap);
    if (!state.orderTouched && !state.orderTransition) {
      throw new Error("Live Voice order change did not mutate the order.");
    }

    const cancelledEmptyOrder = state.orderTransition?.toStatus === "CANCELLED" && state.items.length === 0;
    let orderDraftId = liveSession.orderDraftId ?? null;

    if (existingOrderRef) {
      const orderPatch = {};
      if (state.orderTouched) {
        Object.assign(orderPatch, {
          items: state.items,
          subtotal: state.subtotal,
          guestNotes: state.guestNotes,
          updatedAt: now,
        });
      }
      if (state.orderTransition) {
        const historyRef = existingOrderRef.collection("history").doc();
        Object.assign(orderPatch, {
          status: state.orderTransition.toStatus,
          guestConfirmed: state.orderTransition.guestConfirmed,
          confirmedAt: state.orderTransition.toStatus === "CONFIRMED" ? now : null,
          statusUpdatedAt: now,
          lastTransitionId: historyRef.id,
          updatedAt: now,
        });
        tx.set(historyRef, {
          restaurantId: context.restaurant.id,
          branchId: context.branch.id,
          fromStatus: state.orderTransition.fromStatus,
          toStatus: state.orderTransition.toStatus,
          actorType: "AI",
          actorId,
          createdAt: now,
        });
      }
      if (Object.keys(orderPatch).length) tx.update(existingOrderRef, orderPatch);
      orderDraftId = cancelledEmptyOrder ? null : existingOrderRef.id;
    } else if (state.orderTouched && state.items.length > 0) {
      const newOrderRef = db.collection("orderDrafts").doc();
      const historyRef = newOrderRef.collection("history").doc();
      tx.set(newOrderRef, {
        restaurantId: context.restaurant.id,
        branchId: context.branch.id,
        tableId: context.table.id,
        tableLabel: context.table.label,
        conversationSessionId: context.session.id,
        status: "DRAFT",
        currency: state.canonicalCurrency,
        items: state.items,
        subtotal: state.subtotal,
        guestNotes: state.guestNotes,
        guestConfirmed: false,
        confirmedAt: null,
        statusUpdatedAt: now,
        lastTransitionId: historyRef.id,
        createdAt: now,
        updatedAt: now,
      });
      tx.set(historyRef, {
        restaurantId: context.restaurant.id,
        branchId: context.branch.id,
        fromStatus: null,
        toStatus: "DRAFT",
        actorType: "AI",
        actorId,
        createdAt: now,
      });
      orderDraftId = newOrderRef.id;
    } else {
      throw new Error("Live Voice order change could not create or update an order draft.");
    }

    writeInternalAuthMessage(tx, {
      context,
      guestMessageRef,
      guestMessageId,
      guestUtterance,
      purpose,
      actorId,
      now,
    });

    tx.update(sessionRef, {
      orderDraftId,
      updatedAt: now,
      lastLiveVoiceOrderAt: now,
    });

    return {
      ok: true,
      trust: "CANONICAL",
      orderDraftId,
      subtotal: state.subtotal,
      currency: state.canonicalCurrency,
      itemCount: state.items.length,
      cancelled: cancelledEmptyOrder === true,
      items: state.items.map((line) => ({
        lineId: line.lineId,
        menuItemId: line.menuItemId,
        name: line.name,
        quantity: line.quantity,
        lineTotal: line.lineTotal,
      })),
      instruction: successInstruction,
      ...summarize(state),
    };
  });
}

/**
 * Structured Live Voice tool result when ADD_ITEM fails because a required
 * modifier/side was not selected. Returned as a normal callable result (not thrown)
 * so Gemini receives actionable options instead of a vague failure.
 */
export function buildLiveVoiceRequiredModifierResult({
  menuItemId,
  itemName,
  groups = [],
  errorMessage = "",
} = {}) {
  const requiredGroups = asArray(groups)
    .map((group) => {
      const options = asArray(group?.options)
        .filter((option) => option && option.available !== false)
        .map((option) => ({
          id: String(option.id ?? "").trim(),
          name: String(option.name ?? "").trim(),
          priceDelta: Number(option.priceDelta ?? 0) || 0,
        }))
        .filter((option) => option.id && option.name);
      const required = group?.required === true || Number(group?.minSelections ?? 0) > 0;
      return {
        groupId: String(group?.id ?? "").trim() || null,
        groupName: String(group?.name ?? "").trim() || "options",
        required,
        minSelections: Number(group?.minSelections ?? (required ? 1 : 0)) || 0,
        maxSelections: Number(group?.maxSelections ?? 1) || 1,
        options,
      };
    })
    .filter((group) => group.required && group.options.length > 0);

  const spokenChoices = requiredGroups
    .flatMap((group) => group.options.map((option) => option.name))
    .filter(Boolean);
  const choiceList = spokenChoices.length
    ? spokenChoices.join(", ")
    : "the required modifier options from the latest menu tool result";
  const safeName = String(itemName ?? "").trim() || String(menuItemId ?? "").trim() || "this dish";

  return {
    ok: false,
    code: "REQUIRED_MODIFIER",
    trust: "CANONICAL",
    menuItemId: String(menuItemId ?? "").trim() || null,
    itemName: String(itemName ?? "").trim() || null,
    requiredModifierGroups: requiredGroups,
    error: String(errorMessage ?? "").slice(0, 300) || "required modifier selection is missing",
    instruction: [
      `Do not say you do not know why the add failed.`,
      `A required side/modifier is still missing for ${safeName}.`,
      `Ask the guest to choose exactly one of: ${choiceList}.`,
      `After they explicitly confirm a choice, call add_order_item again with that option's id in modifierOptionIds, guestConfirmed=true, and guestUtterance.`,
      `Do not invent option ids. Do not claim the item was added until add_order_item returns ok=true.`,
    ].join(" "),
  };
}

async function loadLiveVoiceModifierGroups(db, context, menuItemId) {
  const itemRef = db.collection("menuItems").doc(menuItemId);
  const itemSnap = await itemRef.get();
  if (!itemSnap.exists) return { itemName: null, groups: [] };
  const item = itemSnap.data() || {};
  if (String(item.restaurantId ?? "") !== String(context.restaurant.id ?? "")) {
    return { itemName: null, groups: [] };
  }
  const groupsSnap = await db.collection("modifierGroups").where("menuItemId", "==", menuItemId).get();
  const groups = groupsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  return {
    itemName: menuDisplayName(item.name, item.localizedNames, context?.session?.currentGuestLanguage || context?.session?.language) || null,
    groups,
  };
}

function isRequiredModifierError(error) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /required modifier selection is missing/i.test(message);
}

export async function applyLiveVoiceAddItem(db, context, rawArgs, options = {}) {
  const parsed = parseLiveVoiceAddOrderArgs(rawArgs);
  // authorizationMessageId is required by the shared action shape used in Text Mode;
  // Live Voice authorization is the INTERNAL guest message written in-transaction.
  try {
    return await applyLiveVoiceOrderAction(db, context, {
      ...options,
      action: {
        type: "ADD_ITEM",
        menuItemId: parsed.menuItemId,
        quantity: parsed.quantity,
        modifierOptionIds: parsed.modifierOptionIds,
        specialInstructions: parsed.specialInstructions,
        authorizationMessageId: "live_voice",
      },
      guestUtterance: parsed.guestUtterance,
      purpose: "LIVE_VOICE_ORDER_AUTH_ADD",
      successInstruction: "Tell the guest the item was added to their order. Do not invent prices — use the tool result if you mention totals.",
      requireExistingOrder: false,
      summarize: (state) => {
        const addedLine = state.items[state.items.length - 1] ?? null;
        return {
          lineId: addedLine?.lineId ?? null,
          menuItemId: addedLine?.menuItemId ?? parsed.menuItemId,
          name: addedLine?.name ?? null,
          quantity: addedLine?.quantity ?? parsed.quantity,
        };
      },
    });
  } catch (error) {
    if (!isRequiredModifierError(error)) throw error;
    const { itemName, groups } = await loadLiveVoiceModifierGroups(db, context, parsed.menuItemId);
    return buildLiveVoiceRequiredModifierResult({
      menuItemId: parsed.menuItemId,
      itemName,
      groups,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function applyLiveVoiceRemoveItem(db, context, rawArgs, options = {}) {
  const parsed = parseLiveVoiceRemoveOrderArgs(rawArgs);
  return applyLiveVoiceOrderAction(db, context, {
    ...options,
    action: {
      type: "REMOVE_ITEM",
      lineId: parsed.lineId,
      authorizationMessageId: "pending",
    },
    guestUtterance: parsed.guestUtterance,
    purpose: "LIVE_VOICE_ORDER_AUTH_REMOVE",
    successInstruction: "Tell the guest the item was removed. If the order is now empty, say so. Do not invent remaining items — use the tool result.",
    requireExistingOrder: true,
    summarize: (state) => ({
      removedLineId: parsed.lineId,
      remainingItemCount: state.items.length,
    }),
  });
}

export async function applyLiveVoiceUpdateQuantity(db, context, rawArgs, options = {}) {
  const parsed = parseLiveVoiceUpdateQuantityArgs(rawArgs);
  return applyLiveVoiceOrderAction(db, context, {
    ...options,
    action: {
      type: "UPDATE_QUANTITY",
      lineId: parsed.lineId,
      quantity: parsed.quantity,
      authorizationMessageId: "pending",
    },
    guestUtterance: parsed.guestUtterance,
    purpose: "LIVE_VOICE_ORDER_AUTH_UPDATE_QUANTITY",
    successInstruction: "Tell the guest the quantity was updated. Use the tool result for the new quantity and totals.",
    requireExistingOrder: true,
    summarize: (state) => {
      const line = state.items.find((item) => item.lineId === parsed.lineId) ?? null;
      return {
        lineId: parsed.lineId,
        menuItemId: line?.menuItemId ?? null,
        name: line?.name ?? null,
        quantity: line?.quantity ?? parsed.quantity,
      };
    },
  });
}

/** Dispatch Live Voice order mutation tools. */
export async function applyLiveVoiceOrderTool(db, context, name, rawArgs, options = {}) {
  if (name === "add_order_item") return applyLiveVoiceAddItem(db, context, rawArgs, options);
  if (name === "remove_order_item") return applyLiveVoiceRemoveItem(db, context, rawArgs, options);
  if (name === "update_order_item_quantity") return applyLiveVoiceUpdateQuantity(db, context, rawArgs, options);
  throw new Error(`Unsupported Live Voice order tool: ${name}`);
}
