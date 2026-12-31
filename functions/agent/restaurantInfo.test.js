import test from "node:test";
import assert from "node:assert/strict";
import { restaurantInfoAnswer, resolveRestaurantInfo } from "./restaurantInfo.js";

const info = { wifi: "Guest123", toilets: "2", openingHours: "10:00–20:00", kosher: "K", parking: "P3" };
const questions = {
  he: ["מה הסיסמה של הווי פיי?", "איפה השירותים?", "שעות פתיחה?", "האם המסעדה כשרה?", "יש חניה?"],
  en: ["Wi-Fi?", "Where is the bathroom?", "When do you open?", "Is this restaurant kosher?", "Parking?"],
  ru: ["вай-фай?", "Где туалет?", "Часы работы?", "Ресторан кошерный?", "Где парковка?"],
  ar: ["واي فاي؟", "أين الحمام؟", "ساعات العمل؟", "هل المطعم كوشير؟", "أين موقف السيارات؟"],
  es: ["¿WiFi?", "¿Dónde está el baño?", "¿Horarios?", "¿Es kosher el restaurante?", "¿Hay aparcamiento?"],
  fr: ["Wi-Fi ?", "Où sont les toilettes ?", "Quels sont les horaires ?", "La cuisine est-elle cachère ?", "Stationnement ?"],
};

for (const [language, prompts] of Object.entries(questions)) {
  test(`IMP-19 answers the five topics without service actions in ${language}`, () => {
    prompts.forEach((question, i) => {
      const answer = restaurantInfoAnswer(question, info, language);
      assert.equal(answer.reply, Object.values(info)[i], question);
      assert.deepEqual(answer.actions, [{ type: "NOOP" }]);
      assert.equal(answer.groundingStatus, "GROUNDED");
    });
  });
}

test("IMP-19 uses scoped active FAQ entries and preserves combined answers", async () => {
  const rows = [
    { kind: "FAQ", title: "Parking", content: "Wrong", branchId: "other" },
    { kind: "FAQ", title: "Parking", content: "Old", active: false },
    { kind: "FAQ", title: "Parking", content: "P3", branchId: "b" },
  ];
  const db = { collection: name => {
    assert.equal(name, "restaurantKnowledge");
    return { where: (field, op, id) => {
      assert.deepEqual([field, op, id], ["restaurantId", "==", "r"]);
      return { get: async () => ({ docs: rows.map(row => ({ data: () => row })) }) };
    } };
  } };
  const scope = { restaurant: { id: "r", restaurantInfo: { wifi: "Guest123" } }, branch: { id: "b" } };
  const answer = await resolveRestaurantInfo(db, scope, "WiFi and parking?", "en", {});
  assert.equal(answer.reply, "Guest123\nP3");
  assert.deepEqual(answer.actions, [{ type: "NOOP" }]);
  assert.match(restaurantInfoAnswer("Parking?", {}, "en").reply, /verified information/);
  assert.equal(restaurantInfoAnswer("Is this burger kosher?", info, "en"), null);
});

test("IMP-19 translates Hebrew owner text and rejects changed numbers", async () => {
  const scope = { restaurant: { restaurantInfo: { parking: "חניה בקומה 2" } } };
  const answer = translatedText => resolveRestaurantInfo(null, scope, "Parking?", "en", {}, async (_, __, input) => {
    assert.deepEqual(input, { text: "חניה בקומה 2", sourceLanguage: "he", targetLanguage: "en" });
    return { translatedText };
  });
  assert.equal((await answer("Parking on floor 2")).reply, "Parking on floor 2");
  assert.equal((await answer("Parking on floor 3")).groundingStatus, "NEEDS_HUMAN");
});
