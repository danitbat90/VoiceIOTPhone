import test from "node:test";
import assert from "node:assert/strict";
import { chatServiceIntent } from "../../apps/guest-web/src/chatServiceIntent.ts";

import { cashPaymentIntent } from "../../apps/guest-web/src/cashPaymentIntent.ts";

test("IMP-40 recognizes complaints, napkins and cash in the six guest languages", () => {
  for (const [noise, napkins, cash, menu] of [
    ["It's really noisy here", "Could you bring us some more napkins please?", "I'd like to pay in cash", "How much is the water?"],
    ["ממש רועש פה", "אפשר לקבל עוד מפיות בבקשה?", "אני רוצה לשלם במזומן", "כמה עולה מים?"],
    ["Здесь очень шумно", "Принесите нам ещё салфетки, пожалуйста", "Можно ли заплатить наличными?", "Сколько стоит вода?"],
    ["الضجيج شديد هنا", "هل يمكنكم إحضار بعض المناديل؟", "هل يمكنني الدفع نقداً؟", "كم سعر الماء؟"],
    ["Hay mucho ruido aquí", "¿Nos puedes traer más servilletas, por favor?", "Me gustaría pagar en efectivo", "¿Cuánto cuesta el agua?"],
    ["Il y a trop de bruit ici", "Pourriez-vous nous apporter des serviettes ?", "Je voudrais payer en espèces", "Combien coûte l’eau ?"],
  ]) {
    assert.deepEqual(chatServiceIntent(noise), { type: "complaint", kind: "OTHER" }, noise);
    assert.deepEqual(chatServiceIntent(napkins), { type: "service", kind: "NAPKINS" }, napkins);
    assert.equal(cashPaymentIntent(cash), "mine", cash);
    assert.equal(chatServiceIntent(menu), null, menu);
  }
  assert.equal(chatServiceIntent("It's really noisy here. " + "Please help. ".repeat(30))?.kind, "OTHER");
  assert.equal(chatServiceIntent("The air conditioning is not working")?.kind, "OTHER");
  assert.equal(chatServiceIntent("Is it noisy here?"), null);
  assert.equal(cashPaymentIntent("Can I pay by card?"), null);
});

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
