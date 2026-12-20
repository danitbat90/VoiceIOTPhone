import { deepEqual, equal, match, notEqual, ok } from "node:assert/strict";
import test from "node:test";
import { MESSAGES } from "../src/messages.ts";

// Run with Node 22: node --experimental-strip-types --test packages/i18n/tests/guestMessages.test.mjs
const languages = ["he", "en", "ru", "ar", "es", "fr"];

function flatten(record, prefix = "") {
  return new Map(Object.entries(record).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "object" && value !== null
      ? [...flatten(value, path)]
      : [[path, value]];
  }));
}

const english = flatten(MESSAGES.en.guest);
// Shared loanwords and cognates are authentic localized labels.
const matchingEnglish = {
  ar: new Set(),
  es: new Set(["allergenLabels.gluten"]),
  fr: new Set([
    "menuTitle", "options", "navMenu", "navTable",
    "allergenLabels.gluten", "allergenLabels.lupin", "tableView.courseDessert",
  ]),
};

for (const locale of languages) {
  test(`${locale} defines every guest message and formatter`, () => {
    const dictionary = flatten(MESSAGES[locale].guest);
    deepEqual([...dictionary.keys()].sort(), [...english.keys()].sort());
    for (const [key, value] of dictionary) {
      equal(typeof value, typeof english.get(key), key);
      if (typeof value === "string") ok(value.trim(), key);
      else if (typeof value === "function") {
        ok(String(value("ARG1", "ARG2")).trim(), key);
      }
    }
  });
}

for (const locale of ["ar", "es", "fr"]) {
  test(`${locale} does not silently fall back to untranslated English guest messages`, () => {
    const dictionary = flatten(MESSAGES[locale].guest);
    for (const [key, value] of dictionary) {
      if (!matchingEnglish[locale].has(key)) notEqual(value, english.get(key), key);
    }
  });

  test(`${locale} preserves interpolated bill amounts, guest names and rejection reasons`, () => {
    const guest = MESSAGES[locale].guest;
    for (const formatter of [
      guest.billFigureTotal, guest.billFigurePaid, guest.billFigureLeft,
      guest.payRemainingBalance, guest.payChosen, guest.callRunnerCash,
    ]) match(formatter("₪42.50"), /₪42\.50/);
    match(guest.tableView.orderOf("Dana"), /Dana/);
    match(guest.tableView.approvalRejectedReason("REASON"), /REASON/);
    match(guest.payHeading("₪42.50", "SCOPE"), /SCOPE/);
    notEqual(guest.tableView.shareCount(1), guest.tableView.shareCount(2));
    equal(new Set([guest.drinkNow, guest.drinkWithStarters, guest.drinkWithMains]).size, 3);
  });
}

test("allergen filtering and free-text review clarify privacy and safety", () => {
  match(MESSAGES.ar.guest.allergenPickerNote, /لا يُحفظ/);
  match(MESSAGES.es.guest.allergenPickerNote, /no se guarda/);
  match(MESSAGES.fr.guest.allergenPickerNote, /n’est pas enregistré/);
  match(MESSAGES.ar.guest.allergyTextHint, /لا تتم المطابقة تلقائيًا/);
  match(MESSAGES.es.guest.allergyTextHint, /No se comprueba automáticamente/);
  match(MESSAGES.fr.guest.allergyTextHint, /Aucune vérification automatique/);
});
