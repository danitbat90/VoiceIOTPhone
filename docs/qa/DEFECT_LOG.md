# V1.2 defect log — 2026-12-19

## QA-23 · P1 · R41/R42/R81 · Owner cannot save the PayPlus toggle

[Standalone defect report](QA-23-owner-settings-defect.md) · [Cursor fix prompt](QA-23-Cursor-prompt.md)

**Status:** Closed. Local Edge Playwright against demo Auth, Firestore and Functions on `fe30210` plus local changes. Not VERIFIED.

- **Reproduction:** Run `e2e/tests/qa-23.spec.ts` with a unique synthetic sandbox restaurant. As the owner, open Settings, select PayPlus card and press Save.
- **Expected:** The owner flag becomes true, the guest sees the sandbox card method, and cash stays available.
- **Original actual:** The settings form returned `PERMISSION_DENIED` after Firestore reached its 1,000-expression limit for the restaurant update. The flag remained unset. The cash-only journey passed.
- **Cause:** Restaurant updates revalidated the full merged document, then repeated profile reads and affected-key diffs. The full Settings payload exhausted the 1,000-expression budget.
- **Fix:** Updates validate changed fields and dependents, reuse one affected-key set and one profile read. Creates still use full restaurant validation. Allowlist, types, tenant isolation and protected fields stay enforced.
- **Retest 2027-01-01:** Focused Firestore rules **62 passed**. Synthetic PayPlus backend checks **11 passed**. `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- qa-23.spec.ts --workers=1 --reporter=list --output=test-results/qa-23-fix` — exit **0**, **3 passed**. The owner form saved ON and OFF. The guest saw the sandbox card only when enabled. Direct checkout was rejected while OFF. Cash remained available and settled.
- **Retest status:** Closed on this local evidence. R41/R42/R81 are not marked VERIFIED.

## QA-06 · P1 · R25/R28 · Table view hides a rejected-only order

**Status:** closed. Independent rendered Playwright 2026-12-19 passed scenario **58**. Not VERIFIED.

- **Title:** After the manager rejects the guest's only held item, Table shows Dana as Choosing with no dish and no rejection reason.
- **Related requirement:** R25 rejection excludes the item from preparation and billing; R28 guest sees accurate per-line outcomes. Guest Table and Chat should show the recorded short reason. If no grounded same-category available alternative exists, ask staff rather than invent a dish.
- **Environment:** local demo stack Auth 9099 / Firestore 8080 / Functions 5001 / manager 5174 / guest 5175; Edge via `PW_CHANNEL=msedge`; uncommitted tree on `feature/gaia-v1.2-product-completion` at `c073f41` plus current guest rejection work.
- **Preconditions:** isolated venue with only Hummus; table opened; Dana joined; Hummus added with an allergy flag and sent; manager rejects with `Cannot confirm ingredients`.
- **Original reproduction:**
  1. `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --workers=1 --reporter=list --output=test-results/timing-rejection-r4`
  2. Observe `timing-rejection.spec.ts` › `58 R25 R28 Table and Chat show the manager rejection reason and ask staff`
- **Expected:** Table guest card and Dana's order detail show `Not approved: Cannot confirm ingredients` and `This item was not approved. You can ask staff.` Chat shows the same. No `From the menu:` invented alternative.
- **Original actual:** Firestore task `CANCELLED` with `rejectedReason` `Cannot confirm ingredients`. Chat showed `Hummus declined by the manager · Not approved: Cannot confirm ingredients · This item was not approved. You can ask staff.` Table showed Dana **Choosing…** with no dish. Opening My order showed `Nothing has been sent yet`. `functions/guestTableView.js` `personalOrders` drops `order.status === "CANCELLED"`. Rejecting the only line cancels the order in `refreshOrderStatus`.
- **Independent retest 2026-12-19:**
  1. `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --workers=1 --reporter=list --output=test-results/timing-rejection-qa-retest` — exit **0**, **3 passed, 0 failed**, scenario **58** passed (11.0s)
  2. After capture-timing adjustment only: `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --grep "58 R25 R28" --workers=1 --reporter=list --output=test-results/timing-rejection-qa-retest-chat-recapture` — exit **0**, **1 passed**
- **Retest actual:** Table guest card showed Hummus, the recorded reason, and the ask-staff copy. Dana's order detail contained the reason. Chat held status showed the same reason and ask-staff copy. No `From the menu:` alternative. Product assertions in **58** were not weakened.
- **Evidence:** `docs/qa/captures/timing-rejection/table-rejection.png`, `docs/qa/captures/timing-rejection/chat-rejection.png`, `e2e/test-results/timing-rejection-qa-retest/`, `e2e/test-results/timing-rejection-qa-retest-chat-recapture/`
- **Suggested regression test:** keep scenario **58**. Capture Chat only after `.guest-chat-held` shows the rejection reason.
- **Retest status:** original expected Table and Chat rejection copy passed on this independent run. Closed on that evidence. R25/R28 are not marked VERIFIED. Remaining Table **Choosing…** and **Bill 1** observations are logged separately and were not original QA-06 assertions.

## QA-07 · P1 · R22 · typed chip label overwrites every drink

**Status:** closed. Independent rendered Playwright 2026-12-19 passed scenario **57**. Not VERIFIED.

- **Title:** Typing the visible timing chip label applies that timing to every current drink when each drink still needs its own choice.
- **Related requirement:** R22 typed answer uses the same eligible choices, persists timing per drink, and never silently substitutes another timing. When alternatives exist and timing is unresolved, request clarification before sending.
- **Environment:** same local demo stack and Edge channel as QA-06.
- **Preconditions:** isolated venue with Hummus, Pasta, Lemonade and Tea; mixed cart; per-drink timing still unset; Confirm blocked.
- **Original reproduction:**
  1. Same r4 command as QA-06
  2. Observe `timing-rejection.spec.ts` › `57 R22 typed chip label must not overwrite every drink when each needs a choice`
  3. In Chat, type `With mains` and Send
- **Expected:** one typed chip label does not write `WITH_MAINS` onto both Lemonade and Tea. Confirm stays blocked until each drink has a valid timing.
- **Original actual:** draft cart lines for both drinks became `WITH_MAINS`. Chat apply-all chip **With mains** was selected. `GuestExperience.tsx` `sendQuestion` calls `chooseTiming(typedTiming)` with no line id, and `chooseTiming` writes that timing onto every drink.
- **Independent retest 2026-12-19:** same independent command as QA-06. Exit **0**, **3 passed, 0 failed**, scenario **57** passed (6.2s). Product assertions in **57** were not weakened.
- **Retest actual:** after typing `With mains`, draft drink lines were not both `WITH_MAINS`. Per-drink **With mains** chips stayed unpressed. Confirm stayed disabled. No order was written.
- **Evidence:** `docs/qa/captures/timing-rejection/typed-timing.png`, `e2e/test-results/timing-rejection-qa-retest/`
- **Suggested regression test:** keep scenario **57** unchanged.
- **Retest status:** original expected typed-timing behavior passed on this independent run. Closed on that evidence. R22 is not marked VERIFIED. Spoken timing was not executed. Chat 390×844 clipping of per-drink chips is logged separately and was not the original QA-07 assertion.

## Observation · Table still shows Choosing after rejection

Independent scenario **58** capture `docs/qa/captures/timing-rejection/table-rejection.png` shows Dana **Choosing…** after the rejected-only Hummus order, while the guest card also shows the rejected dish and reason. Table header still shows **0/1**. Not part of the original QA-06 expected copy assertions. Not filed as a new defect in this cycle. Not VERIFIED.

## Observation · Chat 390×844 clips per-drink chips

Independent scenario **57** capture `docs/qa/captures/timing-rejection/typed-timing.png` at the fixture phone size 390×844 shows **Choose timing for each drink**, then the shortcut row covers the Lemonade and Tea chip groups. Confirm is also below the fold. Scenario **57** still found those chips in the accessibility tree and passed. Not part of the original QA-07 overwrite assertion. Not filed as a new defect in this cycle. Not VERIFIED.

## Observation · Bill count after rejection

Independent scenario **58** captures show nav **Bill 1** on Table and Chat after the only held Hummus was rejected. Scenario **58** did not open the Bill screen, so line-level billing exclusion was not rendered in this cycle. R25 says rejection excludes the item from billing. Unconfirmed beyond the nav badge. Not filed as a new defect in this cycle. Not VERIFIED.

## QA-01 · P0 · R44/R76 · demo activity in real report metrics

Original reproduction: `summarizeEndOfDay` counted demo-only Hummus activity as one table, one guest and one dish at 3200, and mixed cash+demo dishes as **2 / 6400**.

**Retest 2026-12-19 (full local suite):** closed on this uncommitted build.

- Independent in-memory reproduction: demo-only sales/VAT/tables/guests/dishes = `0 / 0 / 0 / 0 / []`. Mixed cash+demo = sales 3200, VAT 488, tables 1, guests 1, dishes `Hummus 1 / 3200`.
- `node --test functions/endOfDayMath.test.js functions/agent/liveVoiceOrder.test.js` — **20 passed, 0 failed**. Includes `QA-01: real settlements alone count guests, tables and partial quantities`.
- Independent Playwright re-run 2026-12-19: E2E **38** `getEndOfDayReport` passed on the first `npm run test:e2e` pass.

**Retest 2026-12-19 independent Playwright after QA-04/QA-05 cycle:** scenario **38** **passed** again on `$env:PW_CHANNEL='msedge'; npm run test:e2e` (3.2s). QA-01 stays closed.

Not executed: `functions/endOfDayReport.test.js` emulator slices. Spreadsheet export remains on the manual checklist.

## QA-02 · P1 · R09/R11/R13 · English voice add rejected

Original: `add_order_item` returned `ok: false` for “Add hummus”.

**Retest 2026-12-19:** closed earlier the same day on tool/authorization evidence.

- `isLiveVoiceAddAuthorized("Add hummus")` is true; `"Maybe add hummus"` and `"Add hummus?"` stay false; `"Add hummus"` does not authorize kitchen submit.
- `liveVoiceOrder.test.js` scenario 44 case passed.

Independent Playwright later the same day: E2E **44** failed at the earlier `get_order_draft` gate, so “Add hummus” was not reached. That gate failure was logged as **QA-05**.

**Retest 2026-12-19 independent Playwright:** current scenario **44** reached “Add hummus” and **passed** on the isolated rerun (exit **0**) and on the full suite. QA-02 stays closed. Voice evidence remains tool simulation, not live speech.

## QA-03 · P2 · walking-skeleton Refresh locator · test alignment

First `npm run test:e2e` on an earlier snapshot failed `manager orders queue…` because Tables now shows two **Refresh** buttons (Seating and Floor). Locator aligned in `e2e/tests/walking-skeleton.spec.ts` to `.floor-head` Refresh.

**Retest 2026-12-19 independent Playwright:** `manager orders queue is reachable and receives a guest order` **passed** on the first `npm run test:e2e` pass (16.1s). Closed as a test-alignment item.

**Retest 2026-12-19 independent Playwright after QA-04/QA-05 cycle:** the same walking-skeleton test **passed** (11.1s). QA-03 stays closed.

## QA-04 · P1 · R51/R74 · kitchen stays offline after reconnect

**Status:** closed. Independent Playwright retest 2026-12-19 passed.

- **Title:** Kitchen station remains in offline alert after the browser reconnects.
- **Related requirement:** R51 (auto-resync on reconnect), R74 (reconnect retrieves authoritative state).
- **Environment:** local demo stack Auth 9099 / Firestore 8080 / Functions 5001 / manager 5174 / guest 5175; Edge via `PW_CHANNEL=msedge`; commit `c073f41`.
- **Preconditions:** staff-opened table, guest joined, kitchen station paired and showing the board.
- **Original reproduction:**
  1. `$env:PW_CHANNEL='msedge'; npm run test:e2e`
  2. Observe `floor.spec.ts` › `29 R51 R74 offline station blocks work then resynchronizes a new ticket`
  3. Isolated rerun of scenario **29**
- **Expected:** after `kitchen.context().setOffline(false)`, `getByRole("alert")` count is 0 and the resynchronized hummus ticket can be marked Ready.
- **Original actual:** first pass and isolated rerun both failed at `e2e/tests/floor.spec.ts:77`. Expected alert count **0**, received **1**, timeout 20000ms. Kitchen still showed “Station offline. The display will refresh on reconnect.” and **Retry connection**. The new hummus ticket was already visible.
- **Independent retest 2026-12-19:**
  1. `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- floor.spec.ts --grep "29 R51 R74" --output=test-results/functional-29-qa` — exit **0**, **1 passed**, 9.3s
  2. `$env:PW_CHANNEL='msedge'; npm run test:e2e` — scenario **29** **passed** (6.6s); suite **52 passed, 0 failed**, exit **0**
- **Evidence:** passing Playwright list output for `functional-29-qa` and the full functional suite. Scenario **29** was not changed for this retest.
- **Suggested regression test:** keep scenario **29** unchanged.
- **Retest status:** passed on isolated rerun and on the full suite. Closed on this independent evidence. R51/R74 are not marked VERIFIED.

## QA-05 · P1 · R11 · voice tools succeed when `voiceEnabled` is unset

**Status:** closed. Independent Playwright retest 2026-12-19 passed against the current scenario **44** and the current R11/R70 default-on rule.

- **Title:** `executeGuestLiveVoiceTool` `get_order_draft` succeeds for a restaurant with no `voiceEnabled` field.
- **Related requirement:** R11 (voice when restaurant voice is enabled; restaurant-wide off). Current product notes: voice defaults on unless `voiceEnabled === false`.
- **Environment:** same local demo stack and Edge channel as QA-04; commit `c073f41`.
- **Original preconditions:** fixture restaurant created without `voiceEnabled`; guest joined; voice tools not yet enabled by the test.
- **Original reproduction:**
  1. `$env:PW_CHANNEL='msedge'; npm run test:e2e`
  2. Observe `resilience.spec.ts` › `44 R11 R19 voice tool simulation adds, reviews and explicitly sends`
  3. Isolated rerun of scenario **44**
- **Original expected:** `get_order_draft` rejects with `failed-precondition` until `voiceEnabled: true`.
- **Original actual:** first pass and isolated rerun both failed at `e2e/tests/resilience.spec.ts:137`. The promise resolved to `{ ok: true, cart: { itemCount: 0, lines: [], sentToKitchen: false, subtotal: 0 }, trust: "CANONICAL" }`. `functions/guestExperience.js` gated voice with `voiceEnabled === false`. The e2e fixture omitted `voiceEnabled`.
- **Current scenario 44 (executed, not the original assertion):** unset `voiceEnabled` expects `get_order_draft` `{ ok: true }`; `voiceEnabled: false` expects `failed-precondition`; `voiceEnabled: true` then covers “Add hummus”, review, and explicit send.
- **Independent retest 2026-12-19:**
  1. `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- resilience.spec.ts --grep "44 R11 R19" --output=test-results/functional-44-qa` — exit **0**, **1 passed**, 5.3s
  2. `$env:PW_CHANNEL='msedge'; npm run test:e2e` — scenario **44** **passed** (2.3s); suite **52 passed, 0 failed**, exit **0**
- **Evidence:** passing Playwright list output for `functional-44-qa` and the full functional suite. The original “unset must reject” assertion was not re-run because the current test no longer contains it.
- **Suggested regression test:** keep the current scenario **44**, including restaurant-wide off via `voiceEnabled: false`.
- **Retest status:** current scenario **44** passed on isolated rerun and on the full suite. Closed as aligned with the current default-on rule. R11 is not marked VERIFIED. Live speech remains unverified.

## Scenario 18 · R56/R57 · first-pass deadline

Earlier snapshot first pass: `FirebaseError: deadline-exceeded` after 1.4m. Isolated rerun then passed.

**Retest 2026-12-19 independent Playwright:** scenario **18** **passed** on the earlier first `npm run test:e2e` pass (2.6s). Not filed as a confirmed app defect.

**Retest 2026-12-19 independent Playwright after QA-04/QA-05 cycle:** scenario **18** **passed** again (2.8s).

## Observation · seating occupancy 0/4

Walking-skeleton manager capture on an earlier run showed Table 12 **Seated 0/4** after two QR joins. Seating polls every 12s; seating Refresh was not used. Unconfirmed; not filed. Not re-observed as a dedicated check in this Playwright cycle.

## Prior findings passing on recheck

- **R02 / R07 / R09 / R08/R19 / scenario 19 join stall:** passed on this independent functional run.
- Clearing 01, 36/37, 47, 48 passed on the full pass this cycle.
- Walking-skeleton manager orders queue passed on the full pass this cycle.
- Scenario **29** and **44** passed on isolated rerun and on the full pass this cycle.

## Test infrastructure

Use one worker and a stable emulator window. First-pass timeouts stay recorded until rerun. Earlier same-day full functional suite: isolated **29** exit **0**, isolated **44** exit **0**, **52/52** exit **0**. Timing/rejection cycle r4: **1 passed, 2 failed**. Independent QA-06/QA-07 retest: **3 passed, 0 failed**. First two timing-rejection attempts failed on harness locators (`Add` vs `+Add`, Bill heading copy, `Send` matching `Confirm and send`) and on task `menuItemId` being unset; those test alignments were corrected before r4. Product assertions in **57** and **58** were not weakened. Scenario **58** Chat capture now waits for `.guest-chat-held` rejection text.
