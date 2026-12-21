import test from "node:test";
import assert from "node:assert/strict";
import { handleStationNoteChange, translateStationNote } from "./stationNoteTranslations.js";
import { runnerCashIdentity } from "./runnerFloorIdentity.js";

const config = { translationProvider: "GEMINI", autoTranslateForStaff: true };
test("explicit owner opt-in translates only operational note and preserves script source", async () => {
  const inputs = [];
  const translate = async (_config, _secrets, input) => {
    inputs.push(input);
    return { translatedText: input.targetLanguage === "en" ? "No salt" : "بدون ملح", detectedLanguage: "he", translationNeeded: true };
  };
  const note = "בלי מלח";
  assert.deepEqual(await translateStationNote(note, config, {}, translate),
    { he: note, en: "No salt", ar: "بدون ملح" });
  assert.deepEqual(inputs.map(({ targetLanguage }) => targetLanguage).sort(), ["ar", "en"]);
  assert.ok(inputs.every(({ text, sourceLanguage }) => text === note && sourceLanguage === "he"));
  inputs.length = 0;
  assert.deepEqual(await translateStationNote(note, {}, {}, translate), {});
  assert.deepEqual(await translateStationNote(note, { ...config, autoTranslateForStaff: false }, {}, translate), {});
  assert.deepEqual(await translateStationNote(note, { ...config, translationProvider: "NONE" }, {}, translate), {});
  assert.deepEqual(inputs, []);
});

test("translation outage or unsupported result retains original fallback; Latin source is not assumed English", async () => {
  const calls = [];
  const result = await translateStationNote("sans sel", config, {}, async (_c, _s, input) => {
    calls.push(input.sourceLanguage);
    if (input.targetLanguage === "ar") throw Error("provider unavailable");
    return input.targetLanguage === "en"
      ? { translatedText: "No salt", translationNeeded: true, detectedLanguage: "fr" }
      : { translatedText: "sans sel", translationNeeded: false, detectedLanguage: "fr" };
  });
  assert.deepEqual(result, { en: "No salt" });
  assert.deepEqual(calls, ["und", "und", "und"]);
});

test("note update is conditional on matching current text, open visit and scope", async () => {
  const note = { restaurantId: "r", branchId: "b", tableSessionId: "s", status: "PENDING", notes: "sans sel" };
  const visit = { restaurantId: "r", branchId: "b", status: "OPEN" };
  let current = note, currentVisit = visit, writes = [], calls = 0;
  const snap = (data) => ({ exists: !!data, data: () => data });
  const taskRef = { get: async () => snap(current) };
  const visitRef = { get: async () => snap(currentVisit) };
  const db = {
    collection: (kind) => ({ doc: () => kind === "tableSessions" ? visitRef : { get: async () => snap(config) } }),
    runTransaction: (run) => run({ get: (ref) => ref.get(), update: (ref, patch) => writes.push({ ref, patch }) }),
  };
  const before = snap({ ...note, notes: "" }), after = { ...snap(note), ref: taskRef };
  const deps = { translate: async (_c, _s, input) => {
    calls++; return { translatedText: input.targetLanguage, translationNeeded: true, detectedLanguage: "fr" };
  } };
  await handleStationNoteChange(db, before, after, "notes", deps);
  assert.deepEqual(writes[0].patch, { noteTranslationSource: "sans sel", noteTranslations: { he: "he", en: "en", ar: "ar" } });
  assert.equal(calls, 3);
  await handleStationNoteChange(db, after, after, "notes", deps);
  assert.equal(calls, 3);
  writes = [];
  current = { ...note, notes: "different request" };
  await handleStationNoteChange(db, before, after, "notes", deps);
  assert.deepEqual(writes, []);
  current = note; currentVisit = { ...visit, branchId: "other" };
  await handleStationNoteChange(db, before, after, "notes", deps);
  assert.deepEqual(writes, []);
  assert.equal(calls, 6);
});

test("Runner cash card attributes payer and covered diners using only scoped reserved account", () => {
  const scope = { restaurantId: "r", branchId: "b", tableSessionId: "s" };
  const session = { ...scope, id: "s" };
  const intent = { ...scope, id: "i", participantAuthUid: "payer", guestDisplayName: "Yossi", accountId: "a" };
  const account = { ...scope, id: "a", intentId: "i", status: "RESERVED", participantAuthUid: "payer",
    lines: [{ orderId: "one" }, { orderId: "two", shareParticipantId: "third" }, { orderId: "foreign" }] };
  const orders = [
    { ...scope, id: "one", participantAuthUid: "beneficiary" },
    { ...scope, id: "two", participantAuthUid: "payer" },
    { ...scope, branchId: "different", id: "foreign", participantAuthUid: "foreign" },
  ];
  const people = new Map([["payer", "Yossi"], ["beneficiary", "Mia"], ["third", "Dana"], ["foreign", "Hidden"]]);
  assert.deepEqual(runnerCashIdentity(intent, account, orders, people, session), {
    guestName: "Yossi", coveredGuestNames: ["Mia", "Dana"],
  });
  assert.deepEqual(runnerCashIdentity(intent, { ...account, branchId: "other" }, orders, people, session), {
    guestName: "Yossi", coveredGuestNames: [],
  });
  assert.deepEqual(runnerCashIdentity(intent, { ...account, lines: [{ orderId: "two" }] }, orders, people, session), {
    guestName: "Yossi", coveredGuestNames: [],
  });
});
