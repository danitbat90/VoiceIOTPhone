# V1.2 defect log — 2026-12-19

## QA-01 · P0 · R44/R76 · demo activity in real report metrics

Original reproduction: `summarizeEndOfDay` counted demo-only Hummus activity as one table, one guest and one dish at 3200, and mixed cash+demo dishes as **2 / 6400**.

**Retest 2026-12-19 (full local suite):** closed on this uncommitted build.

- Independent in-memory reproduction: demo-only sales/VAT/tables/guests/dishes = `0 / 0 / 0 / 0 / []`. Mixed cash+demo = sales 3200, VAT 488, tables 1, guests 1, dishes `Hummus 1 / 3200`.
- `node --test functions/endOfDayMath.test.js functions/agent/liveVoiceOrder.test.js` — **20 passed, 0 failed**. Includes `QA-01: real settlements alone count guests, tables and partial quantities`.
- Independent Playwright re-run 2026-12-19: E2E **38** `getEndOfDayReport` passed on the first `npm run test:e2e` pass.

Not executed: `functions/endOfDayReport.test.js` emulator slices. Spreadsheet export remains on the manual checklist.

## QA-02 · P1 · R09/R11/R13 · English voice add rejected

Original: `add_order_item` returned `ok: false` for “Add hummus”.

**Retest 2026-12-19:** closed earlier the same day on tool/authorization evidence.

- `isLiveVoiceAddAuthorized("Add hummus")` is true; `"Maybe add hummus"` and `"Add hummus?"` stay false; `"Add hummus"` does not authorize kitchen submit.
- `liveVoiceOrder.test.js` scenario 44 case passed.

Independent Playwright re-run 2026-12-19: E2E **44** failed at the earlier `get_order_draft` gate (`e2e/tests/resilience.spec.ts:137`) on first pass and on one isolated rerun. The “Add hummus” assertion was **not reached**. QA-02 stays closed on the earlier tool evidence; the new **44** failure is logged as **QA-05**.

## QA-03 · P2 · walking-skeleton Refresh locator · test alignment

First `npm run test:e2e` on an earlier snapshot failed `manager orders queue…` because Tables now shows two **Refresh** buttons (Seating and Floor). Locator aligned in `e2e/tests/walking-skeleton.spec.ts` to `.floor-head` Refresh.

**Retest 2026-12-19 independent Playwright:** `manager orders queue is reachable and receives a guest order` **passed** on the first `npm run test:e2e` pass (16.1s). Closed as a test-alignment item.

## QA-04 · P1 · R51/R74 · kitchen stays offline after reconnect

**Status:** open. Confirmed on independent Playwright re-run 2026-12-19.

- **Title:** Kitchen station remains in offline alert after the browser reconnects.
- **Related requirement:** R51 (auto-resync on reconnect), R74 (reconnect retrieves authoritative state).
- **Environment:** local demo stack Auth 9099 / Firestore 8080 / Functions 5001 / manager 5174 / guest 5175; Edge via `PW_CHANNEL=msedge`; uncommitted `feature/gaia-v1.2-product-completion`.
- **Preconditions:** staff-opened table, guest joined, kitchen station paired and showing the board.
- **Reproduction:**
  1. `$env:PW_CHANNEL='msedge'; npm run test:e2e`
  2. Observe `floor.spec.ts` › `29 R51 R74 offline station blocks work then resynchronizes a new ticket`
  3. Isolated rerun: `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- floor.spec.ts --grep "29 R51 R74" --output=test-results/functional-29-rerun`
- **Expected:** after `kitchen.context().setOffline(false)`, `getByRole("alert")` count is 0 and the resynchronized hummus ticket can be marked Ready.
- **Actual:** first pass and isolated rerun both failed at `e2e/tests/floor.spec.ts:77`. Expected alert count **0**, received **1**, timeout 20000ms. Kitchen still showed “Station offline. The display will refresh on reconnect.” and **Retry connection**. The new hummus ticket was already visible.
- **Evidence:** `e2e/test-results/functional/floor-29-R51-R74-offline-s-0163b-resynchronizes-a-new-ticket-chromium/error-context.md` and matching `functional-29-rerun` artifacts, including `failure-kitchen-2.png`.
- **Suggested regression test:** keep scenario **29** unchanged.
- **Retest status:** failed twice on this tree. Not a flake.

## QA-05 · P1 · R11 · voice tools succeed when `voiceEnabled` is unset

**Status:** open. Confirmed on independent Playwright re-run 2026-12-19. Product/test alignment is unresolved: branch notes describe voice default-on unless `voiceEnabled === false`; scenario **44** still expects `failed-precondition` before the fixture sets `voiceEnabled: true`.

- **Title:** `executeGuestLiveVoiceTool` `get_order_draft` succeeds for a restaurant with no `voiceEnabled` field.
- **Related requirement:** R11 (voice when restaurant voice is enabled; restaurant-wide off).
- **Environment:** same local demo stack and Edge channel as QA-04.
- **Preconditions:** fixture restaurant created without `voiceEnabled`; guest joined; voice tools not yet enabled by the test.
- **Reproduction:**
  1. `$env:PW_CHANNEL='msedge'; npm run test:e2e`
  2. Observe `resilience.spec.ts` › `44 R11 R19 voice tool simulation adds, reviews and explicitly sends`
  3. Isolated rerun: `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- resilience.spec.ts --grep "44 R11 R19" --output=test-results/functional-44-rerun`
- **Expected:** `get_order_draft` rejects with `failed-precondition` until `voiceEnabled: true`.
- **Actual:** first pass and isolated rerun both failed at `e2e/tests/resilience.spec.ts:137`. The promise resolved to `{ ok: true, cart: { itemCount: 0, lines: [], sentToKitchen: false, subtotal: 0 }, trust: "CANONICAL" }`. Uncommitted `functions/guestExperience.js` now gates voice with `voiceEnabled === false` instead of `voiceEnabled !== true`. The e2e fixture omits `voiceEnabled`.
- **Evidence:** `e2e/test-results/functional/resilience-44-R11-R19-voic-c067c-eviews-and-explicitly-sends-chromium/error-context.md` and matching `functional-44-rerun` artifacts.
- **Suggested regression test:** keep scenario **44** unchanged until PM confirms whether unset `voiceEnabled` means on or off.
- **Retest status:** failed twice on this tree. Escalate default-on vs explicit-enable to the Product Manager. Do not weaken the test.

## Scenario 18 · R56/R57 · first-pass deadline

Earlier snapshot first pass: `FirebaseError: deadline-exceeded` after 1.4m. Isolated rerun then passed.

**Retest 2026-12-19 independent Playwright:** scenario **18** **passed** on the first `npm run test:e2e` pass (2.6s). Not filed as a confirmed app defect.

## Observation · seating occupancy 0/4

Walking-skeleton manager capture on an earlier run showed Table 12 **Seated 0/4** after two QR joins. Seating polls every 12s; seating Refresh was not used. Unconfirmed; not filed. Not re-observed as a dedicated check in this Playwright cycle.

## Prior findings passing on recheck

- **R02 / R07 / R09 / R08/R19 / scenario 19 join stall:** passed on this independent functional run.
- Clearing 01, 36/37, 47, 48 passed on the first full pass.
- Walking-skeleton manager orders queue passed on the first full pass.

## Test infrastructure

Use one worker and a stable emulator window. First-pass timeouts stay recorded until rerun. Scenario **29** and **44** failed on first pass and on one isolated rerun; treat them as confirmed failures on this tree.
