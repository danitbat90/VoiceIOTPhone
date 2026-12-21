import test from "node:test";
import assert from "node:assert/strict";
import { chatServiceIntent } from "../../apps/guest-web/src/chatServiceIntent.ts";

test("only explicit runner requests are routed, including six supported languages", () => {
  for (const [text, kind] of [
    ["Please bring us water", "WATER"], ["מפיות בבקשה", "NAPKINS"],
    ["детский стульчик пожалуйста", "HIGH_CHAIR"], ["أدوات المائدة من فضلك", "CUTLERY"],
    ["caja para llevar por favor", "TAKEAWAY"], ["appelez le serveur", "STAFF"],
  ]) assert.deepEqual(chatServiceIntent(text), { type: "service", kind });
  for (const text of ["Where are the toilets?", "How much is water?", "I want a bottle of water", "What is the Wi-Fi password?", "Can you recommend a dish?", "Is the soup served cold?"]) {
    assert.equal(chatServiceIntent(text), null, text);
  }
});

test("cold, wrong, missing, return and non-food complaints are distinct", () => {
  for (const [text, kind] of [
    ["My soup is cold", "COLD"], ["מנה לא נכונה", "WRONG"], ["I never received my order", "MISSING_ITEM"],
    ["renvoyer le plat", "RETURN_DISH"], ["tengo una queja", "OTHER"],
  ]) assert.deepEqual(chatServiceIntent(text), { type: "complaint", kind });
});
