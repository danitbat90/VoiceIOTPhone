# GAIA V1.2 QA Coverage

Original audit date: 29 December 2026. Original audited commit: `10af1f0` (27 December 2026), clean working tree.
Specification: `docs/blueprint/GAIA_Simple_Spec_v1.2.pdf` (61 pages, 14 December 2026).
Revision: updated 29 December 2026 for the approved multi-restaurant architecture, the R21 drink timing decision and optional PayPlus.
Working baseline: GitHub commit `fe3021020c71ccab5ab5487baf29e9fc8e75727a` plus local changes through IMP-61. Earlier package verification and audit evidence retain their historical scope.

V1 status: 67 of 82 implementation stories passed focused checks (81.7%); 15 remain open. Six of 25 QA-only stories passed locally; 19 remain open. IMP-49 and BLK-03 are deferred until PayPlus activation and excluded from V1 totals.

Earlier package verification through IMP-54: 67 focused tests passed (41 guest UI, 2 manager and runner UI, 18 standalone server and 6 Firestore emulator). Guest-web and manager-console TypeScript checks passed. Full regression, browser acceptance, physical-device checks and deployment remain pending.

## Focused checks on fe30210 plus local changes

| Story | Local evidence |
|---|---|
| IMP-04 | Four focused emulator checks covered tenant IDs, legacy payment reconciliation and client read denials. |
| IMP-06 | Twelve focused checks covered named corrections, branch-scoped approvals, localized audit actions and 125 events across three pages. |
| IMP-24 | Six guest checks, two emulator checks and the Edge journey in `e2e/tests/imp-24.spec.ts` passed. Verified stock, cash availability and bill updates across guest screens, and payment blocking until resync. |
| IMP-25 | Eleven guest checks, a provider test, an emulator test and the English and Hebrew Edge journey in `e2e/tests/imp-25.spec.ts` passed. Verified 17 translated allergens, visit-only free text and filter enforcement in both live search tools. |
| QA-24 | Edge Playwright passed against local Auth, Firestore and Functions on fe30210 plus local changes. Four isolated browser contexts in `e2e/tests/qa-24.spec.ts` verified one cash payment from Dana covering Ben. Dana, Ben after reconnect and Cara on Menu each received one notice. A separate table received none. Refresh produced no duplicate. Hebrew and Arabic notices were localized and right-to-left. Six related guest component checks passed. Commit verification remains pending. |
| QA-23 | Edge Playwright passed against local Auth, Firestore and Functions on fe30210 plus local changes. All three journeys in `e2e/tests/qa-23.spec.ts` passed. Cash settled with no configuration. The owner Settings form saved PayPlus ON and OFF. The guest saw the sandbox card only when enabled, cash remained available, and the backend rejected direct checkout when disabled. Focused Firestore rules covered the full Settings payload, malformed values and unauthorized writes. Synthetic PayPlus integration checks passed. See [QA-23 defect](../qa/QA-23-owner-settings-defect.md). Commit verification remains pending. |
| IMP-60 | Five emulator tests covered manager payment alerts, runner exclusion and cash requests. |
| IMP-59 | Seven emulator, six course linkage and fourteen runner job checks passed. Claimed drinks remain untouched and runner reloads restore recalls. |
| IMP-61 | Thirteen emulator and twenty-six runner checks passed for closing pickup undo, idempotency, stale visit rejection and clearing behavior. |

## Focused checks on 136027f plus local changes

| Story | Focused evidence |
|---|---|
| IMP-09 | GuestExperience preserves the payment summary and removes actions on closure. phoneOrdering rejects a stale cart write. |
| IMP-10 | GuestExperience covers cart and payment cancellation errors in six locales, cached descriptions and modifier fallback. evidenceRecovery covers operations and profile replies in Arabic, Spanish and French. |
| IMP-11 | menuNames tests cover mixed-script requests, full sentences in six languages and an English grounded reply to “I want חומוס”. |
| IMP-12 | guestExperience tests cover a period-ended add confirmation, available required options from canonical menu evidence, localized taps through the typed chat path and removal of quick replies on open questions. |
| IMP-13 | GuestExperience tests cover localized selected modifiers on the unsent card, a cancelled course-linked drink and the Order sent indicator for the viewer versus a tablemate. |
| IMP-14 | JoinTableScreen retries a failed preview after five seconds and shows the form when the table opens without joining. |
| IMP-18 | conversationEvalMatrix checks text identity, Gemini Live instructions and verified menu reasons with no invented reason for a dish lacking evidence. Live audio was not exercised. |
| IMP-19 | restaurantInfo tests cover 30 topic and language combinations with NOOP actions, scoped FAQ fallback, combined questions, missing information and Hebrew-to-English translation with a stub provider and number preservation checks. |
| IMP-20 | Guest menu projection uses the effective transcript policy, defaulting to storage for 30 days. GuestExperience checks disabled and enabled notices with a custom 17-day window in all six languages. |
| IMP-23 | guestMenuBrowse and GuestExperience tests cover cross-category search, restoring the selected category, an empty bar after submission and totals for unsent quantities including extras. |
| IMP-26 | GuestExperience checks separate Review and Bill views, personal locked lines, rejection of a draft edit, and the transition to the bill after submission. Updated affected Playwright navigation without running E2E. |
| IMP-27 | GuestExperience checks named stock failures, menu refresh, paused stations, unavailable ordering, generic failures, retained drafts, retry keys and stale drink timing. phoneOrdering checks item and branch stock error details. |
| IMP-33 | alcohol tests verify explicit false wins over category, course and portion markers, explicit true is honored and legacy category detection still applies. |
| IMP-34 | GuestExperience checks typed and final voice transcript yes/no, partial transcript blocking, separate submission, aggregate quantities, and renewed confirmation after edits even when reverted. Voice callbacks were simulated. |
| IMP-35 | guestTableView and GuestTableView checks cover shared sender status and confirmation counts, pending approval badges, course-timed drinks and one chat nudge per diner and visit across reloads in the same browser tab. |
| IMP-51 | Firestore emulator coverage in phoneFloor verifies collection and replay of a pre-existing cash request after cash is disabled, while new guest requests and manual cash payments are rejected. |
| IMP-52 | Firestore emulator and floor/runner tests cover audited manager reversal of earlier cash, manual cash, replay, latest eligible collection, account closure protection and closed-seat safeguards. |
| IMP-53 | Firestore emulator checks cover failed item quantities, individual shares, different payers and methods, unrelated payments and reservation release. The incident resolves when the affected units are paid even with an outstanding table balance. |
| IMP-54 | GuestExperience checks one goodbye per settled payment for the payer and covered guests across repeated refreshes, using PayPlus, Demo Card and cash fixtures. The immediate checkout result and refreshed bill share the same payment ID. |

The package rerun used story-name filters in Vitest and Node, plus the Firestore emulator for IMP-51 through IMP-53. Voice callbacks, translation responses and PayPlus payment records used fixtures. The revised Playwright navigation was not executed. Earlier sections and test line references describe their respective historical runs.

## Local verification on eeed675 plus guest entry and voice changes

Guest-web and ai-providers type checks passed. Guest-web passed 202 tests before two additional cases were added. The final focused runs passed 93 GuestExperience tests and 20 JoinTableScreen tests. All 35 ai-providers tests and 20 server provider tests passed. Firestore integration passed 174 of 175 tests. After adding a required name to the moved-visit fixture, all 54 seating and table-session tests passed on rerun. Firebase CLI reported a configuration directory access error after the test results.

Full regression, browser acceptance, physical-device audio and deployment checks remain open.

## Focused verification on eeed675 plus the latest three batches

- IMP-21 and IMP-22 passed 89 firebase-data tests, 11 agent tests, 23 Firestore ordering and reporting cases and voice scenario 44. Firebase-data type checking passed.
- IMP-28 and IMP-29 passed 17 timing and course-link tests, 91 focused guest tests, guest type checking and the focused Firestore cases. The link tests exercise `functions/courseLinks.js`.
- QA-08 passed in Edge against local Auth, Firestore, Functions and both Vite apps. Four of five cases passed initially. The Bar showed the Hebrew heading and the test expected English. The corrected test verified both languages and passed on rerun. The cart retained the drink and blocked stale submission until a new choice. Screenshots were written to test output.
- IMP-41 and IMP-48 passed all 258 manager tests, manager type checking and six Firestore cases. The Edge test in `e2e/tests/corrections.spec.ts` verified pricing on Floor and Approvals and the paid-dish restriction in English and Hebrew.
- Some Firebase CLI runs exited with a configuration directory access error after the test runner reported zero failures. Full regression and deployment checks remain open.

## Owner menu editing on eeed675 plus local changes

IMP-69 and IMP-70 passed focused checks. Manager-console and firebase-data type checks passed, along with nine RestaurantOperations tests, 89 firebase-data tests, three Firestore menu catalog rules tests and one ordering integration case. The order test checked menu changes, removal of an option and original versus current prices. The rules tests checked owner access, manager denials and category boundaries.

The Edge case in `e2e/tests/menu-stations.spec.ts` passed on rerun after correcting the expected allergen list to include the existing gluten selection. It checked the saved dish and option price and the Hebrew edit label. Full owner acceptance remains in QA-17.

## Service requests and complaints on eeed675 plus local changes

- IMP-40 passed the six-language phrase matrix, guest chat and voice tests and Firestore retry checks. Live microphone and full multilingual browser acceptance remain open.
- IMP-42 passed guest and manager type checks, 212 guest tests, 18 focused manager tests, 11 incident tests and the Firestore custom routing and closure test. Firebase CLI reported a configuration access error after successful server tests. The collection-group index still needs deployment verification.
- QA-12 passed both Edge cases in floor.spec.ts and corrections.spec.ts against local Auth, Firestore, Functions and both apps. Full regression remains open.

## Payment selection on eeed675 plus local changes

IMP-47 and IMP-50 passed guest type checking, 214 guest tests, 27 standalone tests and the Firestore reservation cancellation case. Firebase CLI reported a configuration access error after the server test passed. Edge verified the cash-only Pay step, whole-diner selection, a single payment action and English and Hebrew labels in corrections.spec.ts. Full regression and QA-13 remain open.

## Local verification on e1b303ce plus fixes

| Story | Local status | Evidence and remaining checks |
|---|---|---|
| IMP-01 | FOCUSED_QA_PASSED | Legacy and membership-based accounts passed scoped role changes, deactivation, reactivation, staff listing and last-owner protection in staffAccounts.test.js. Broader isolation remains in QA-01. |
| IMP-03 | FOCUSED_QA_PASSED | Firestore rules tests cover owner write denials, weekly hours, valid stock changes, extra field rejection and inherited preparation times. Station link replacement is owner-only. Corrected the stock field allowlist in firestore.rules. |
| IMP-55 | FOCUSED_QA_PASSED | Custom Kitchen and Bar drink routing and Ready passed in phoneFloor.test.js. StationPairing and usePreparationFeed tests cover type selection and displayed routing. Tablet acceptance remains in QA-15. |
| IMP-56 | FOCUSED_QA_PASSED | All three previous handoff failures now pass as ordinary assertions. The feed retains the newest version for up to one second, expires cancellations and suppresses stale history. The allergy disclosure subscription and deployed indexes still need verification. |
| IMP-77 | FOCUSED_QA_PASSED | Order depletion writes a stock event atomically. Manual changes use the menu triggers with retry-safe IDs. Report and CSV tests cover stock times, remake charge decisions and note-only edits. Deployed triggers and report acceptance remain in QA-18. |
| IMP-82 | FOCUSED_QA_PASSED | Missing and null flags default to OFF. Server, profile and settings tests passed. Existing explicit opt-ins are preserved. Deployment without provider secrets and existing stored opt-ins still need checking. |

The earlier IMP-55 and IMP-56 tables below describe previous runs. Four manager-console failures were corrected in the test fixtures. The three former expected failures now run as normal tests. Four rules failures led to updated tests and a fix to the stock creation rule. The 57 security tests passed on rerun.

| Story | Local status | Evidence and remaining checks |
|---|---|---|
| IMP-17 | FOCUSED_QA_PASSED | 66 server cases including F4, F10, E5 and shared flows passed. Live-model evaluation remains open. |
| IMP-83 | FOCUSED_QA_PASSED | Drink timing and ordering tests passed. The earlier browser ordering run is documented below. |

- Typecheck passed. Unit suites passed: 88 firebase-data, 35 ai-providers, 200 guest-web, 251 manager-console, 379 Functions and 26 standalone tests. The 272 emulator-dependent skips in the offline run were covered by the local integration run.
- The IMP-02 run used local Firestore and passed all 57 security and 660 Functions tests with zero skips. The earlier isolated E5 failure did not recur.
- The full browser stack was blocked by unavailable local emulator ports 4400, 4500 and 8080. Separate Edge component checks used simulated data. No deployed environment was verified.

## IMP-30 to IMP-32 and QA-09 local verification

- IMP-30 Station reads allow PENDING, IN_PROGRESS, READY and SERVED. Managers retain HELD access. Firestore tests verify rejection of held reads and visibility after release.
- IMP-31 The bill resolves menu IDs from the task or the original order line and includes the viewer’s own visit-wide allergy context. Alternatives exclude declared allergens and unknown disclosures. Legacy requiresManagerApproval alone no longer holds orders.
- IMP-32 The console uses server reminder ordinals for the configured interval. The manager and guest notices refresh at each new interval and clear after a decision.
- QA-09 Five Edge Playwright cases passed against local Auth, Firestore and Functions and both apps. They cover Kitchen allergy identities, repeat alcohol rejection and visit reset, mixed quantities, safe Chat alternatives and reminders at 4, 5 and 10 minutes followed by resolution.

57 Firestore rules tests, 26 ordering and incident tests, 87 guest tests, 15 manager tests and 4 preparation tests passed. Both app type checks passed.

## IMP-66 to IMP-68 local verification

- IMP-66 The manager serves the selected versioned ready batch. A retry leaves one audit record and no duplicate runner work.
- IMP-67 The map shows alert types, guest dishes and preparation states. The station list shows connectivity and opens individual boards. Menu stock uses Hide.
- IMP-68 Each correction requires its own reason. Seat closure shows the guest and unpaid balance, and the server rejects a changed balance. Cancellation sends no mutation.

Manager type checking and all 257 manager tests passed. Two targeted Firestore cases passed for grouped service and seat balances. All six Playwright cases in e2e/tests/qa-16.spec.ts passed in Edge against the local Auth, Firestore and Functions emulators and both Vite apps on e1b303ce with the working-tree changes. The cases cover two areas, guest stock, edit, void, comp and the closed seat report. The run took 1.3 minutes.

## IMP-02 local verification

The full local integration run passed all 717 checks. The browser checks below used simulated data.

- 31 console, floor and navigation tests passed. Owner tests cover five tabs, default floor map, station recovery alerts, station navigation, rejection of mismatched branches and hidden unpaid seat closure. The manager layout and navigation guard tests passed.
- Ten branch incident tests passed. Two emulator cases confirmed the owner's access to an authorized branch, rejection of another restaurant's owner and denial of unpaid seat closure without changing the balance.
- Local Edge checks in English and Hebrew verified the tab labels, active floor view, station navigation and return to the floor. The browser fixture used simulated branch data and panel components. QA-16 passed locally. QA-17 remains open.

## IMP-05 local retest

- Nine component tests in apps/manager-console/src/App.access.test.tsx cover revocation, push cleanup, deleted accounts, role and branch updates, membership fallback, late callbacks, initial server confirmation and retry after failure or timeout. The tests use simulated Firestore snapshots and a mocked push endpoint.
- Edge in Hebrew and English verified role changes, a blocked console on listener failure, manual retry and sign-out with simulated profile data and stubbed dashboard panels. No external push was sent.
- Full staff lifecycle acceptance remains in QA-02. The account screen was tested with simulated profile events.

## IMP-46 local retest

- 93 tests passed across GuestExperience, guestBillCards and guestBillSummary, including a regression that previously kept only the last payment notice. Tests cover mixed payers, staff cash, missing coverage, reversals, partial payments and written-off shares.
- 11 related Firestore emulator cases passed. A local Edge fixture rendered GuestExperience in English and Hebrew with simulated bills. Both runs checked two notices, the amount and split count, the written-off label, payment attribution and diner-card expansion and collapse.
- This browser check did not use the full Firebase browser stack. QA-24 subsequently passed locally. QA-13 remains open for the complete flows.

## Test execution in this audit

| Suite | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm run test:contracts` | Passed: 88 firebase-data, 35 ai-providers |
| `npm run test:frontend` | Passed: 154 guest-web, 180 manager-console |
| `npm run test:standalone` | Passed: 26 |
| `npm run test:functions` | Passed: 354, with 137 emulator-dependent tests skipped |
| `npm run test:integration` | Passed: 57 Firestore security tests and 507 function tests on the emulator. A first attempt failed with security-suite setup timeouts; the rerun passed. |
| `npm test --prefix e2e` | Passed: 90 Playwright tests in Chromium (Edge channel), including the visual and accessibility suites |

`e2e/tests/timing-rejection.spec.ts` (E2E 56-58) was not run because it writes screenshots into `docs/qa/captures/timing-rejection`. Staging suites were not run.

## Test execution after IMP-83 (R21)

| Suite | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm run test:contracts` | Passed: 88 firebase-data, 35 ai-providers |
| `npm run test:frontend` | Passed: 161 guest-web, 181 manager-console |
| `npm run test:standalone` | Passed: 26 |
| `node --test functions/drinkTiming.test.js` | Passed: 11 |
| `npm run test:functions` | Passed: 365, with 138 emulator-dependent tests skipped |
| `npm run test:integration` | Passed: 57 Firestore security tests and 512 function tests on the emulator |
| `e2e/tests/ordering.spec.ts` | Passed: 15 Playwright tests, including E2E 70 and 71 |

The rest of the e2e suite was not completed after IMP-83. The first 11 tests of a wider run passed before that run was stopped.

## Focused QA after the IMP-45 and IMP-65 decisions

| Story | Approved decision | Status | Tests passed | Tests failed |
|---|---|---|---|---|
| IMP-45 | Exceptional recovery is for the `Shift Manager` only; `Platform Admin` is not authorized | FOCUSED_QA_PASSED | 6 story tests, 5 related existing | 0 |
| IMP-65 | Unpaid-seat closure is financial only; preparation tasks remain unchanged; explicit Void is separate | FOCUSED_QA_PASSED | 10 story tests, 5 related existing | 0 |

- IMP-45 coverage: the active branch Shift Manager can recover; Platform Admins, Shift Managers of another restaurant or branch, inactive Shift Managers and Owners get `permission-denied`, including on replay; recovery stays idempotent; closure metadata, payments and the end-of-day write-off stay correct; the console offers recovery only to a Shift Manager.
- IMP-65 coverage: Kitchen and Bar tasks in pending, in-progress, ready, served and cancelled states are unchanged, and no task is created, deleted or cancelled; explicit Void keeps its authorization, reason, audit and idempotency; payment, balance and closed-seat protections still hold.
- `npm run typecheck --workspace manager-console` passed.
- Limits: Firestore emulator and jsdom with mocked callables only. The `closeTableSession` callable wrapper and a browser were not exercised. Full-system regression was not run, so neither story is fully verified.
- Known gap: Void cannot be applied to a line after it is written off. The backend task cancellation in `advancePreparationTask` still works for an unpaid personal line after closure, but no console control exposes it.

## Focused QA after IMP-38

| Story | Status | Tests passed | Tests failed |
|---|---|---|---|
| IMP-38 | FOCUSED_QA_PASSED | 19 new, 41 related existing | 0 |

- New tests: 3 in `functions/phoneFloor.test.js`, 5 in `runnerJobs.test.ts`, 8 in `stationTickets.test.ts`, 2 in `KitchenBoard.test.tsx` and 1 in `RunnersBoard.test.tsx`.
- Coverage: approved allergy text, guest and approver on remakes; separate Kitchen, Bar and Runner cards; dish above nested options; remake icon, reason and priority; retry-safe creation; unchanged ordinary cards.
- `npm run typecheck --workspace manager-console` passed.
- Limits: Firestore emulator and jsdom only. No browser check or full-system regression was run.

## Focused QA after IMP-39

| Story | Status | Tests passed | Tests failed |
|---|---|---|---|
| IMP-39 | FOCUSED_QA_PASSED | 10 new, 44 related existing | 0 |

- New tests: 10 `IMP-39` emulator tests in `functions/phoneFloor.test.js`.
- Coverage: paid extras, comped dishes, partial payments and reservations, reduced and cancelled quantities, full guest payment, shared remakes, unchanged original lines, repeated and concurrent pricing, replay after payment and reservation, and ordinary allocation.
- Defect fixed: an option cancelled before the whole dish was voided was billed again on the remake.
- Limits: Firestore emulator and demo card checkout only. No browser check or full-system regression was run.

## Historical review before the local IMP-55 and IMP-46 checks

| Story | Status | Tests added | Tests run |
|---|---|---|---|
| IMP-55 | IMPLEMENTED_NOT_TESTED | 0 | 0 |
| IMP-46 | IMPLEMENTED_NOT_TESTED | 0 | 0 |

- IMP-55 change: station boards follow the routed station and its stored `stationType`, Ready uses the same grouping, and stations are created and edited with an explicit Kitchen or Bar type. Changed files: `functions/stationType.js`, `functions/phoneOrdering.js`, `functions/preparationCard.js`, `functions/phoneFloor.js`, `functions/stationDevices.js`, `packages/firebase-data/src/phoneWaiter.ts`, `apps/manager-console/src/stationTickets.ts`, `apps/manager-console/src/usePreparationFeed.ts`, `apps/manager-console/src/KitchenBoard.tsx`, `apps/manager-console/src/StationConsole.tsx`, `apps/manager-console/src/StationPairing.tsx`.
- IMP-55 gaps: `StationPairing.test.tsx` "creates a branch station and selects it for pairing" expects the old create payload and select order. Legacy untyped stations rely on a name-based fallback on manager boards. Open boards pick up a changed station type only after reload.
- IMP-46 change: written-off shares are non-payable, each line shows its own payer and method, shared dishes show amount and split count, every new payment in a refresh gets a notice, and staff-recorded cash is identified. Changed files: `apps/guest-web/src/guestBillSummary.ts`, `apps/guest-web/src/guestBillCards.ts`, `apps/guest-web/src/GuestDinerBill.tsx`, `apps/guest-web/src/GuestExperience.tsx`, `apps/guest-web/src/guestFlowLabels.ts`, `apps/guest-web/src/entryFlow.ts`, `apps/guest-web/src/GuestTableView.tsx`.
- IMP-46 gaps before the local retest: paid lines without matching coverage show no payer or method, and a later batch of new payments replaces the previous notices.
- Only typecheck was run. Focused tests, the Hebrew and English browser check and full-system regression remain open for both stories.

## Historical QA before the IMP-56 handoff fix

| Story | Status | New tests passed | New tests failed | Related existing passed |
|---|---|---|---|---|
| IMP-56 | FOCUSED_QA_FAILED | 24 | 3 | 44 |
| IMP-57 | FOCUSED_QA_PASSED | 17 | 0 | 37 |

- IMP-56 change: station feeds load unfinished tasks, the Runner board adds 15 minutes of served history, and Approvals loads only pending approvals and undecided remakes. Four `preparationTasks` composite indexes were added; rules are unchanged. Changed files: `apps/manager-console/src/usePreparationFeed.ts`, `apps/manager-console/src/KitchenBoard.tsx`, `apps/manager-console/src/ApprovalsBoard.tsx`, `apps/manager-console/src/preparationTasks.ts`, `firestore.indexes.json`.
- IMP-56 automated tests: 21 in `usePreparationFeed.test.tsx`, 3 in `preparationTasks.test.ts`, 1 in `ApprovalsBoard.test.tsx` and 1 emulator test in `functions/phoneFloor.test.js`. The `RunnersBoard.test.tsx` mock now serves both listeners. Covered: query scope, listener counts, the 15-minute window and its handoff, cleanup on scope change and unmount, tenant and station isolation, IMP-55 routing, and the settled serve and undo transitions.
- IMP-56 defects in `usePreparationFeed.ts` `merged` and `watch`, recorded as `it.fails` cases: a task is absent when the listener dropping it delivers before the listener adding it, for both Serve and Undo Serve; and an older served version reappears when the newer live version has left and history is still behind. Firestore dispatches each listener in a separate timer.
- IMP-56 browser check: one Playwright test in `e2e/tests/imp-56-57.spec.ts` served and undid a pickup on a Runner tablet. No duplicate or missing card was observed in that run.
- IMP-56 open performance gap: `ApprovalsBoard.tsx` subscribes to every `allergyDisclosures` document in the branch. Disclosures are deleted when decided and swept after visit closure, so accumulation is limited. A safe design is to read `allergyDisclosures/{taskId}` for each pending approval with `hasAllergyDisclosure`.
- IMP-56 untested: composite index enforcement in production, Kitchen, Bar and Approvals in a browser, and the 5-minute history rotation in a browser.
- IMP-57 change: a seated guest reloading the original URL resumes the moved visit, and open service and cash runner jobs carry the Moved badge. No index or rules changes. Changed files: `functions/seating.js`, `functions/tableSession.js`, `functions/phoneFloor.js`, `apps/guest-web/src/entryFlow.ts`, `apps/guest-web/src/firebaseGuest.ts`, `apps/guest-web/src/JoinTableScreen.tsx`, `apps/manager-console/src/runnerJobs.ts`.
- IMP-57 automated tests: 6 in `functions/seating.test.js`, 2 in `functions/phoneFloor.test.js`, 1 in `runnerJobs.test.ts`, 2 in `RunnersBoard.test.tsx`, 4 in `JoinTableScreen.test.tsx` and 1 in `firebaseGuest.resume.test.ts`. Covered: idempotent resume with unchanged order and bill, direct backend denial for another phone, restaurant and branch isolation, ended visits, repeated moves, and moved service and cash jobs including cash undo.
- IMP-57 browser check: one Playwright test in `e2e/tests/imp-56-57.spec.ts` reloaded the moved guest in English and Hebrew, denied a second phone on the old link through the UI and the callable, and showed the Moved badge on service and cash jobs in both languages, including after cash undo.
- IMP-57 privacy: callers receive only a visit where their authenticated identity is seated. Missing identity, forged IDs and inconsistent seats are rejected. Several matches resolve to the caller's most recently moved visit.
- IMP-57 performance risk: `findMovedVisit` in `functions/tableSession.js` reads every open visit in the branch. With 61 open visits, preview and resume each read 61 visits and examined 1 candidate seat.
- IMP-57 separate backlog gaps: jobs created after the move, the service and cash Done strips, and `getStationServiceQueue` carry no Moved badge.
- IMP-57 untested: the existing E2E 54 was not changed, and the standard station pairing fixture failed at link creation, so the browser tests paired the tablet through a callable invite.
- `npm run typecheck` passed for `manager-console` and `guest-web`. Full-system regression was not run.

## Historical QA before the local IMP-17 retest

| Story | Status | Acceptance tests passed | Defects recorded | Shared tests passed | Related existing passed |
|---|---|---|---|---|---|
| IMP-16 | FOCUSED_QA_PASSED | 26 | 0 | 2 | 5 |
| IMP-17 | IMPLEMENTED_NOT_TESTED | 51 | 1 | 2 | 0 |

Retest of commit `7e1ebea`. The IMP-17 counts are from that retest, which ended FOCUSED_QA_FAILED; the later F4 fix passed the local retest described above. The earlier round passed 12 related existing `guestExperience.test.js` tests for both stories.

- IMP-16 change: `askGuestMenuAssistant` returns an HMAC-signed `voiceTurn` bound to the guest and visit, and `speakGuestMenuReply` speaks only a verified turn, so speech works with transcript storage off. `createGuestLiveVoiceSecret` refuses when `aiConfig.enabled` is off and passes this guest's earlier typed turns to live voice. No new transcript is stored. Changed files: `functions/guestVoiceTurn.js` (new), `functions/guestExperience.js`, `functions/providers/realtime/gemini.js`, `apps/guest-web/src/firebaseGuest.ts`, `apps/guest-web/src/useGuestChatVoice.ts`.
- IMP-16 tests: 13 in `functions/guestExperience.test.js`, 5 in `apps/guest-web/src/firebaseGuest.voiceTurn.test.ts` and 8 in `apps/guest-web/src/GuestExperience.voiceTurn.test.tsx`. Covered: speech with storage off and recorded Firestore writes across retry and error paths; tampered, expired, malformed and foreign-scope proofs; independent auth and visit checks; key rotation and missing key; the 4000-character limit; `AI_DISABLED` on a new live session in six UI languages; live context with storage on and off; memory-only client storage and reload; speech failure.
- IMP-16 fixed defect (`IMP-16 C2`, `C6`): `executeGuestLiveVoiceTool` rereads this restaurant's `aiConfig.enabled` on every call and refuses read, write and replayed calls with `AI_DISABLED` when it is off. Client-supplied flags and another restaurant's configuration have no effect, and re-enabling restores access. `IMP-16 B4` confirms that the same guest cannot reuse a proof on a later visit and that live voice turns are not stored.
- IMP-16 related tests: the 3 existing live-tool emulator tests and E2E 44 and 45 in `e2e/tests/resilience.spec.ts`, which now enable AI in setup, passed.
- IMP-16 known limitations: the same guest can replay their own proof for 5 minutes; a reload drops context with storage off; context text is cut to 600 characters; the last 10 supplied turns are taken before filtering; storage-on context follows the retention window; an idempotent retry with storage off gets no proof; an open live session stays connected after AI is disabled and receives the refusal as a tool error.
- IMP-17 change: `get_submitted_order_status` reads `orders` and `preparationTasks` for this guest's own and shared dishes in typed chat and live voice. `PENDING` and `IN_PROGRESS` are Sent; `HELD` with `approvalPending` on the dish or an option is Waiting for approval; `HELD` course-timed drinks are Sent with a note naming the course; `READY` is Ready; `SERVED` is Served. Rejected and cancelled dishes are listed separately. A missing, duplicate or unknown task is reported as unverifiable. Changed files: `functions/guestOrderStatus.js` (new), `functions/agent/orderStatus.js` (new), `functions/agent/tools.js`, `functions/agent/provider.js`, `functions/agent/safety.js`, `functions/providers/agent/gemini.js`, `functions/providers/realtime/gemini.js`, `functions/guestExperience.js`, `functions/guestLiveCart.js`.
- IMP-17 tests: 51 in `functions/guestExperience.test.js`, 1 in `apps/guest-web/src/firebaseGuest.voiceTurn.test.ts` and 1 in `apps/guest-web/src/GuestExperience.voiceTurn.test.tsx`. Covered: guest, visit and tenant isolation; shared allocation; 18 status mappings; remakes and payment; real submission, rejection and remake records; snapshot consistency; limits and query scope; six languages; empty-cart review; model tool calls; failed, timed-out and empty lookups.
- IMP-17 F4 defect found on `7e1ebea` (`IMP-17 F4`, `F10`): on unrecognized typed phrasing, an unsupported model status claim reached the guest as `GROUNDED` when no tool is called, when only `get_order_draft` is cited, or when `get_submitted_order_status` is called but `get_order_draft` is cited instead. This covers Ready and Served claims, failed and timed-out lookups, contradictions of a verified result and invented dishes. The paths are `SERVER_BACKFILLED_EVIDENCE` in `functions/agent/evidenceRecovery.js` and the status condition in `functions/agent/safety.js`. `IMP-17 F9` confirms that claims citing the status evidence are replaced.
- IMP-17 F4 developer fix, pending focused QA: `IMP-17 F4` and `F10` now assert the fixed behavior. `F11`–`F16` in `functions/guestExperience.test.js` cover blocked claims without a lookup, the tool's own summary after a lookup, unaffected cart and menu answers, the live status tool, evidence recovery and the OpenAI path in Hebrew and English, including the signed speech text. `F17`–`F20` in `functions/agent/orderStatusPolicy.test.js` cover the six status languages, ordinary wording, evidence trust and cart changes. `F21`–`F27` in `apps/guest-web/src/liveOrderStatus.test.ts` and `F7` cover routing live status questions to the signed typed-chat reply in Hebrew and English, and `F28` confirms those routed questions need no model call. Developer run: 39 `IMP-17 F` and `IMP-16` emulator tests, 29 guest-web voice tests, 35 ai-providers tests and 138 offline agent and provider tests passed.
- IMP-17 fixed defects (`IMP-17 D1`–`D5`, `E2`–`E5`): a change to orders or earlier task batches before the recheck returns `verified: false`, and the 800-task limit applies across all batches. 800 tasks over 70 orders used 1637 reads in 14 operations; 801 tasks stopped after reading 801 tasks, 876 reads in 9 operations.
- IMP-17 remaining snapshot window (`IMP-17 D6`, `D7`): a change after a document's final read still returns `verified: true` with the consistent, briefly stale state from the last task batch. Visit, participant, table and roster reads are not rechecked.
- IMP-17 read cost against `9645c51`: 0 orders 6→9 (+50%); 1 order and 4 tasks 10→13 (+30%); 3 orders and 12 tasks 20→25 (+25%); 30 orders 65→97 (+49.2%); 31 orders 67→130 (+94%); 70 orders 146→277 (+89.7%); 60 orders and 800 tasks 865→1337 (+54.6%).
- IMP-17 known limitations: live voice status routing runs in the browser, so a late transcript or an unrecognized paraphrase can let part of a Live reply through. Unrecognized typed phrasings get the cannot-verify reply when the model claims a status without calling the tool, and unusual paraphrases can escape the claim patterns. A question about one dish returns the whole list. A plain order review while the cart has items still shows the cart. Some review patterns, such as "What have I ordered?" and "What did we order?", are unreachable because `isOrderReviewRequest` rejects them. An option prepared at another station does not hold back the dish's Ready or Served status. Legacy tasks without `primaryComponent` show as unverifiable. Option names use the stored kitchen language. More than 100 orders or 80 dishes makes the lookup unverifiable, and shared visit orders the guest does not join count toward the order limit.
- Shared coverage: 2 `IMP-16/17` tests combine both stories with storage on and off and confirm neither mechanism widens the other's scope.
- The earlier `known gap` defect tests now assert the fixed F4 behavior. `guest-web` typecheck and lint of the frontend tests passed in the earlier round.
- Limits: Firestore emulator, scripted model responses, jsdom and callable-level E2E 44 and 45. No rendered browser flow, real device, live model or full-system regression was run.

## Existing test inventory

| Area | Location | Notes |
|---|---|---|
| Data contracts | `packages/firebase-data/src/*.test.ts` | Run by `test:contracts`. |
| AI providers | `packages/ai-providers/src/*.test.ts` | Run by `test:contracts`. |
| Guest UI | `apps/guest-web/src/*.test.ts(x)` | Component tests with mocked services. |
| Manager UI | `apps/manager-console/src/*.test.ts(x)` | Component tests with mocked services. |
| Localization | `packages/i18n/tests/guestMessages.test.mjs` | Run only by `test:standalone`. |
| Cloud Functions | `functions/**/*.test.js` | Emulator-backed cases are skipped by `test:functions` and run by `test:integration`. |
| Security rules | `tests/firebase/firestore.rules.test.ts`, `tests/firebase/menuCatalog.rules.test.ts` | Run by `test:security` and `test:integration`. |
| Standalone | `tests/standalone/*.test.mjs` | QR export, push worker, rejection and service intent. |
| End to end | `e2e/tests/*.spec.ts` | Runs on the local emulator stack with AI disabled. |
| Staging | `e2e/staging/*.spec.ts` | Placeholders. |

### Nature of the end-to-end suite

- Callable-level only: E2E 01-16, 18, 23-27, 31, 36-41, 44-55, 62.
- UI-driven: E2E 17, 19-22, 28-30, 32-35, 42, 43 (mocked assistant), 56-61, 67-71, `walking-skeleton.spec.ts`, `entry-regressions.spec.ts`.
- No e2e coverage: R03, R04, R12, R14, R18, R29, R30, R49, R50, R52, R54, R59, R62, R63, R64, R66, R68, R69, R78, R81 (optional; deferred provider verification).
- E2E 61 computes shared amounts locally instead of reading the server's shares.
- `functions/drinkCourseLink.test.js` tests `functions/drinkCourseLink.js`, which production code does not use.
- `e2e/tests/accessibility.spec.ts` covers only guest Join, Chat and Menu. `e2e/tests/visual.spec.ts` covers those screens and the manager floor at 768 px and above.

### CI gaps

- `.github/workflows/ci.yml` runs typecheck, contracts, frontend, `test:functions`, security and build. It does not run `test:integration`, `test:standalone` or e2e.
- `functions/package.json` `test` omits `demoCheckout.test.js`, `drinkCourseLink.test.js` and `paymentFailureAlerts.test.js`.
- `scripts/menuImageOverrides.test.mjs` is not wired to any script.

## Cross-restaurant isolation verification

One Firebase project supports multiple independent restaurants. The initial pilot starts with one restaurant, which does not change this architecture. Restaurant-level isolation and authorization are mandatory V1 requirements across Firestore Security Rules, Cloud Functions, callables and queries. Owner and Shift Manager permissions are scoped to their authorized restaurant, and only an approved platform-level role may act across restaurants. IMP-01 (P0) fixes cross-restaurant staff changes, and QA-01 adds cross-restaurant negative tests with at least two restaurants in the same project.

## Payment verification scope

1. **Core V1 payment requirements (mandatory):** R38 shared bill and table-wide payment notifications, R39 payment selection, R40 payment locks, R41 payment configuration, R42 cash collection, R43 cash correction, R44 Demo Card in demo/test environments, R45 payment recovery, R46 receipt and goodbye, and R47 paid-to-clear lifecycle. Cash is the mandatory real payment method and works without PayPlus. The default-OFF PayPlus toggle (IMP-82) and its verification (QA-23) are also mandatory V1 work.
2. **Preserved PayPlus implementation:** the existing hosted checkout, signed webhook, reconciliation, owner setting, report handling, payment-provider abstractions, configuration and tests stay in place. The preserved implementation is PARTIALLY_IMPLEMENTED and has not been verified with the provider.
3. **Deferred PayPlus activation (OPTIONAL_DEFERRED):** R81 provider integration, sandbox validation and safe release of unpaid reservations (BLK-03), and return navigation (IMP-49). Missing PayPlus credentials or sandbox access do not block V1.

**Feature toggle (required behavior, IMP-82):** the existing `restaurants.payplusPaymentsEnabled` flag, which must default to OFF. The backend enforces it through `payplusRestaurantEnabled` together with the server configuration gate `payplusEnabled`. `getGuestTableBill` hides PayPlus when it is OFF, and `createItemPaymentAccount` and `hostedCheckout` reject new PayPlus checkouts. The owner setting in `AdminSettings.tsx` and the default in `management.ts` follow the same OFF default. Payments already issued before the toggle was turned OFF can still be settled by the webhook and reconciliation. Cash uses its own `cashPaymentsEnabled` setting.

Mandatory V1 payment verification: QA-13 (shared bill, cash, clearing), QA-23 (PayPlus toggle and cash independence), QA-24 (table-wide payment notifications). Existing PayPlus tests remain in the suite and keep running with synthetic responses. BLK-03 and the tests listed in IMP-49 are deferred until PayPlus activation.

## Coverage by requirement

| ID | Classification | Existing tests | Missing or incomplete coverage | QA story |
|---|---|---|---|---|
| R01 | PARTIALLY_IMPLEMENTED | `tests/firebase/firestore.rules.test.ts:151,157,1151`; `functions/appCheck.test.js:10`; E2E 39, 40 (callable) | Extend tenant-isolation coverage to untested collections and App Check; Execute the staging acceptance journeys; Run the full test suite in CI. Plus tests for the implementation changes in IMP-01, IMP-04. | QA-01, BLK-05, QA-19 |
| R02 | PARTIALLY_IMPLEMENTED | `App.access.test.tsx; profileRouting.test.ts:14,31`; `shiftManagerQueue.test.tsx`; `firestore.rules.test.ts:436`; `e2e/tests/entry-regressions.spec.ts:3` (UI) | Verify the staff-account lifecycle in the browser. Plus tests for the implementation changes in IMP-02 (FOCUSED_QA_PASSED), IMP-03, IMP-05 (FOCUSED_QA_PASSED). | QA-02 |
| R03 | PARTIALLY_IMPLEMENTED | `functions/staffAccounts.test.js:66,109,144`; `navigationGuard.test.tsx:496` | Send staff invitations by email; Verify the staff-account lifecycle in the browser. Plus tests for the implementation changes in IMP-01, IMP-03. | BLK-01, QA-02 |
| R04 | PARTIALLY_IMPLEMENTED | `AuditHistory.test.tsx:34,54`; `auditHistory.test.ts:5`; `firestore.rules.test.ts:1064,1093`; `shiftManagerQueue.test.tsx:134` | IMP-06 passed focused checks for audit attribution, labels, pagination and access. | - |
| R05 | IMPLEMENTED_AND_VERIFIED | `functions/tableSession.test.js:658,725,794`; E2E 03, 36 (callable); `walking-skeleton.spec.ts:3` (UI) | None required. | - |
| R06 | PARTIALLY_IMPLEMENTED | IMP-14 in JoinTableScreen.test.tsx; historical: `functions/tableSession.test.js:121,166,264`; `JoinTableScreen.test.tsx:92`; E2E 02 (callable) | Verify QR and NFC on physical devices. | QA-04 |
| R07 | PARTIALLY_IMPLEMENTED | `JoinTableScreen.test.tsx:48,76`; E2E 04 (callable); `entry-regressions.spec.ts:14` (UI); E2E 33-35 (UI) | Verify QR, NFC and iOS audio unlock on real phones. Focused checks passed for IMP-07. | QA-04 |
| R08 | PARTIALLY_IMPLEMENTED | IMP-09 in GuestExperience.test.tsx, functions/phoneOrdering.test.js; historical: `functions/tableSession.test.js:368,614`; E2E 28 (UI); E2E 37 (callable); `firestore.rules.test.ts:1412` | Verify rejoining, closure and playback on devices. | - |
| R09 | PARTIALLY_IMPLEMENTED | IMP-10 in GuestExperience.test.tsx, functions/agent/evidenceRecovery.test.js; IMP-11 in functions/agent/menuNames.test.js; historical: `packages/i18n/tests/guestMessages.test.mjs:29,43`; `GuestExperience.test.tsx:117`; `functions/menuTranslations.test.js:92`; E2E 33-35 (UI) | Verify full language journeys, complaint labels and split failures, and complete IMP-72. | QA-03 |
| R10 | PARTIALLY_IMPLEMENTED | IMP-12 in GuestExperience.test.tsx, functions/guestExperience.test.js; IMP-13 in GuestExperience.test.tsx; historical: `GuestExperience.test.tsx:143,310,1013,2538`; E2E 43 (UI, mocked assistant) | Verify real chat interactions and open questions in a browser. | - |
| R11 | PARTIALLY_IMPLEMENTED | `GuestExperience.test.tsx:1490,1539,2999`; `geminiLive.test.ts`; E2E 44, 45 (callable); `IMP-16` tests in `functions/guestExperience.test.js`, `firebaseGuest.voiceTurn.test.ts`, `GuestExperience.voiceTurn.test.tsx` | Verify push-to-talk and mute on supported mobile devices. Focused checks passed for IMP-15. IMP-16 (FOCUSED_QA_PASSED) enforces AI enablement in `executeGuestLiveVoiceTool`. | QA-05 |
| R12 | PARTIALLY_IMPLEMENTED | IMP-20 in GuestExperience.test.tsx, functions/guestExperience.test.js; historical: `functions/guestExperience.test.js:1482,1658,1700`; `functions/guestChatRows.test.js:12`; `firestore.rules.test.ts:679`; `IMP-16` tests in `functions/guestExperience.test.js` | Verify scheduled cleanup and clarify staff access and approved allergy text retention. | BLK-02 |
| R13 | PARTIALLY_IMPLEMENTED | IMP-11 in functions/agent/menuNames.test.js; IMP-18 in functions/agent/conversationEvalMatrix.test.js; historical: `functions/agent/conversationEvalMatrix.test.js:161,392`; `functions/guestExperience.test.js:952,1737`; E2E 43 (UI, mocked); `IMP-17` tests in `functions/guestExperience.test.js` | Evaluate the live model and verify voice routing in a browser. | QA-06 |
| R14 | PARTIALLY_IMPLEMENTED | IMP-19 in functions/agent/restaurantInfo.test.js; historical: `functions/guestExperience.test.js:915`; `functions/agent/knowledgeSearch.test.js:11` | Validate the translation provider and restaurant information in live conversations. | QA-06 |
| R15 | PARTIALLY_IMPLEMENTED | IMP-23 in guestMenuBrowse.test.ts, GuestExperience.test.tsx; historical: `GuestExperience.test.tsx:704,2464,3021`; `guestMenuBrowse.test.ts:111`; E2E 67 (UI) | IMP-24 passed focused checks for live stock updates. Verify menu journeys in QA-07. | QA-07 |
| R16 | IMPLEMENTED_AND_VERIFIED | `GuestExperience.test.tsx:670,2506,2655,2684,2769,2841,2893,2959`; `functions/phoneOrdering.test.js:858,1086`; `functions/agent/canonicalOrder.test.js:23`; E2E 68 (UI) | None required. | - |
| R17 | PARTIALLY_IMPLEMENTED | `functions/guestAllergens.test.js:41`; `GuestExperience.test.tsx:2443`; `functions/agent/safety.test.js:123`; E2E 59 (UI); E2E 12 (callable) | Owner controls, guest filtering and live voice passed focused checks. QA-06 remains open. | - |
| R18 | PARTIALLY_IMPLEMENTED | `functions/phoneOrdering.test.js:936,1008`; `functions/guestExperience.test.js:1611`; `management.stock.test.ts:5`; `firestore.rules.test.ts:473` | Verify menu, stock and order submission through the guest UI. Related stories include IMP-21 (FOCUSED_QA_PASSED), IMP-77. | QA-07 |
| R19 | PARTIALLY_IMPLEMENTED | IMP-26 in GuestExperience.test.tsx; historical: `GuestExperience.test.tsx:763,1281,2769`; E2E 10 (callable); E2E 28 (UI) | Run the revised Review and Bill browser journeys. | QA-07 |
| R20 | PARTIALLY_IMPLEMENTED | IMP-27 in GuestExperience.test.tsx, functions/phoneOrdering.test.js; historical: `GuestExperience.test.tsx:824`; E2E 09, 41 (callable); E2E 42 (UI) | Verify stock and submission failures in the browser. | QA-07 |
| R21 | IMPLEMENTED_TESTS_INCOMPLETE | `functions/drinkTiming.test.js`; `functions/phoneOrdering.test.js` (mixed-order drink timing); `functions/guestExperience.test.js`; `GuestExperience.test.tsx`; `StaffOrderEntry.test.tsx`; E2E 05 (callable); E2E 70, 71 (UI); E2E 56 (UI, passed locally) | Local browser verification passed. Focused coverage includes IMP-83. | QA-08 (FOCUSED_QA_PASSED) |
| R22 | PARTIALLY_IMPLEMENTED | `GuestExperience.test.tsx:373,932,1104`; `functions/guestExperience.test.js:1566`; E2E 57 (UI, passed locally) | Local browser verification passed. Focused coverage includes IMP-29 (FOCUSED_QA_PASSED). | QA-08 (FOCUSED_QA_PASSED) |
| R23 | PARTIALLY_IMPLEMENTED | `functions/phoneFloor.test.js:873`; `functions/phoneOrdering.test.js:360`; E2E 06-08 (callable). `functions/drinkCourseLink.test.js` exercises courseLinks.js. | Local browser verification passed. Focused coverage includes IMP-28 (FOCUSED_QA_PASSED). | QA-08 (FOCUSED_QA_PASSED) |
| R24 | PARTIALLY_IMPLEMENTED | IMP-27 in GuestExperience.test.tsx, functions/phoneOrdering.test.js; historical: `functions/phoneOrdering.test.js:60`; `functions/guestTableView.test.js:527`; E2E 09 (callable); `walking-skeleton.spec.ts:3` (UI); `IMP-17` tests in `functions/guestExperience.test.js` | Verify live voice routing and actual station behavior. | - |
| R25 | PARTIALLY_IMPLEMENTED | `functions/phoneOrdering.test.js:435`; `FloorPanel.test.tsx:176`; E2E 11, 12 (callable); E2E 60 (UI) | Verify approval edge cases across guest, manager and station screens. Plus tests for the implementation changes in IMP-30 (FOCUSED_QA_PASSED). | QA-09 (FOCUSED_QA_PASSED) |
| R26 | PARTIALLY_IMPLEMENTED | IMP-33 in functions/alcohol.test.js; historical: `functions/phoneOrdering.test.js:706`; `functions/alcohol.test.js:5,22`; E2E 31 (callable) | Retest approval routing in guest, manager and station browsers. | QA-09 (FOCUSED_QA_PASSED) |
| R27 | PARTIALLY_IMPLEMENTED | IMP-34 in GuestExperience.test.tsx; historical: `functions/phoneOrdering.test.js:593`; `GuestExperience.test.tsx:329,373`; `StaffOrderEntry.test.tsx:106`; E2E 31 (callable) | Verify quantity confirmation with a physical microphone. | QA-09 (FOCUSED_QA_PASSED) |
| R28 | PARTIALLY_IMPLEMENTED | `functions/phoneOrdering.test.js:644`; `ApprovalsBoard.test.tsx:123`; `guestRejection.test.ts:25`; E2E 60 (UI); E2E 58 (UI, not run in this audit) | Verify approval edge cases across guest, manager and station screens. Plus tests for the implementation changes in IMP-31 (FOCUSED_QA_PASSED). | QA-09 (FOCUSED_QA_PASSED) |
| R29 | PARTIALLY_IMPLEMENTED | `functions/branchIncidents.test.js:24,101`; `functions/managerPush.test.js:19,43`; `GuestExperience.test.tsx:1031` | Verify approval edge cases across guest, manager and station screens. Plus tests for the implementation changes in IMP-32 (FOCUSED_QA_PASSED). | QA-09 (FOCUSED_QA_PASSED) |
| R30 | PARTIALLY_IMPLEMENTED | IMP-35 in GuestTableView.test.tsx, functions/guestTableView.test.js; historical: `GuestTableView.test.tsx:133,496,842`; `functions/guestTableView.test.js:127`; E2E 58 (UI, not run in this audit) | Verify shared submissions and splits across multiple devices. | QA-10 |
| R31 | IMPLEMENTED_TESTS_INCOMPLETE | `functions/phoneOrdering.test.js:919`; `functions/guestTableView.test.js:567`; E2E 61 (UI; computes shares locally); E2E 50 (callable) | Verify shared ordering and splits across multiple guest devices. | QA-10 |
| R32 | PARTIALLY_IMPLEMENTED | `StaffOrderEntry.test.tsx:50,75`; `functions/phoneOrdering.test.js:304`; E2E 14 (callable) | Verify Staff order entry end to end in the browser. Plus tests for the implementation changes in IMP-36. | QA-11 |
| R33 | PARTIALLY_IMPLEMENTED | `StaffOrderEntry.test.tsx:106,166,190`; E2E 14 (callable) | Verify Staff order entry end to end in the browser. Plus tests for the implementation changes in IMP-37. | QA-11 |
| R34 | PARTIALLY_IMPLEMENTED | `GuestServiceScreen.test.tsx:28,82`; `functions/guestExperience.test.js:867`; `tests/standalone/chatServiceIntent.test.mjs`; E2E 15, 16 (callable) | Edge journeys passed. Focused coverage includes IMP-40 (FOCUSED_QA_PASSED), IMP-42 (FOCUSED_QA_PASSED). | QA-12 (FOCUSED_QA_PASSED) |
| R35 | PARTIALLY_IMPLEMENTED | `GuestExperience.test.tsx:215,265`; `tests/standalone/chatServiceIntent.test.mjs:16`; `functions/phoneFloor.test.js:2215`; E2E 51 (callable) | Edge journeys passed. Focused coverage includes IMP-40 (FOCUSED_QA_PASSED), IMP-42 (FOCUSED_QA_PASSED). | QA-12 (FOCUSED_QA_PASSED) |
| R36 | PARTIALLY_IMPLEMENTED | `functions/phoneFloor.test.js:1728`; `stationTickets.test.ts:126`; `KitchenBoard.test.tsx:45`; E2E 51 (callable); IMP-38 tests | Edge journeys passed. IMP-38 has focused coverage; full regression is pending. | QA-12 (FOCUSED_QA_PASSED) |
| R37 | PARTIALLY_IMPLEMENTED | `ApprovalsBoard.test.tsx:191`; `functions/phoneFloor.test.js:1728`; E2E 51-53 (callable); IMP-39 tests | Edge journeys passed. Related stories include IMP-41 (FOCUSED_QA_PASSED). IMP-39 has focused coverage. | QA-12 (FOCUSED_QA_PASSED) |
| R38 | PARTIALLY_IMPLEMENTED | `GuestExperience.test.tsx:1793,3147; guestBillSummary.test.ts; guestBillCards.test.ts`; `functions/phoneFloor.test.js:221`; E2E 50 (callable) | Verify shared bill, cash and clearing flows in QA-13. IMP-24, IMP-46 and QA-24 passed focused checks. | QA-13, QA-24 (FOCUSED_QA_PASSED) |
| R39 | PARTIALLY_IMPLEMENTED | `GuestExperience.test.tsx:1571,2235`; `guestBillSummary.test.ts:58`; E2E 19 (UI) | Verify the shared bill, cash and clearing flows in the browser. Whole-diner selection, cash-only payment and receipt transitions passed focused checks in IMP-50 (FOCUSED_QA_PASSED). | QA-13 |
| R40 | PARTIALLY_IMPLEMENTED | `functions/phoneFloor.test.js:1137,1214`; E2E 24, 26, 27 (callable); IMP-39 tests | Verify the shared bill, cash and clearing flows in the browser. Focused checks cover IMP-43, IMP-44 and IMP-47 (FOCUSED_QA_PASSED). IMP-39 has focused coverage. | QA-13 |
| R41 | PARTIALLY_IMPLEMENTED | IMP-51 in functions/phoneFloor.test.js; historical: `functions/phoneFloor.test.js:1538`; `AdminSettings.test.tsx:16`; `GuestExperience.test.tsx:2191`; `firestore.rules.test.ts:696`; E2E 23 (callable); `functions/phoneFloor.test.js:613`; `AdminSettings.test.tsx:86` | IMP-24 passed focused checks for live updates. QA-23 passed local owner-toggle checks. Verify cash and remaining payment configuration in QA-13. | QA-13, QA-23 (FOCUSED_QA_PASSED) |
| R42 | PARTIALLY_IMPLEMENTED | `functions/phoneFloor.test.js:993,1045`; `GuestExperience.test.tsx:1755`; `RunnersBoard.test.tsx:33`; E2E 25 (callable); E2E 61 (UI request only) | Verify the shared bill, cash and clearing flows in the browser. QA-23 passed local cash independence checks with the PayPlus toggle. Natural cash requests passed focused checks in IMP-40 (FOCUSED_QA_PASSED). | QA-13, QA-23 (FOCUSED_QA_PASSED) |
| R43 | PARTIALLY_IMPLEMENTED | IMP-52 in functions/phoneFloor.test.js, FloorPanel.test.tsx, RunnersBoard.test.tsx; historical: `functions/phoneFloor.test.js:1571`; `RunnersBoard.test.tsx:33,62`; E2E 49 (callable) | Verify cash corrections in the runner and manager browser flows. | QA-13 |
| R44 | IMPLEMENTED_AND_VERIFIED | `functions/demoCheckout.test.js:6` (integration only); `functions/phoneFloor.test.js:693,740`; E2E 19-22 (UI) | None required. | - |
| R45 | PARTIALLY_IMPLEMENTED | IMP-53 in functions/phoneFloor.test.js; historical: `functions/phoneFloor.test.js:436,1843`; `functions/branchIncidents.test.js:15`; `functions/paymentFailureAlerts.test.js` (integration only); E2E 21, 22 (UI) | Verify the payment recovery journey. PayPlus recovery remains deferred until activation. | QA-13, QA-19 |
| R46 | PARTIALLY_IMPLEMENTED | IMP-54 in GuestExperience.test.tsx; historical: `GuestExperience.test.tsx:412,1685,1936`; E2E 19 (UI); E2E 38 (callable) | Clarify Remember me and reordering after final payment. Verify receipt journeys. PayPlus return navigation remains deferred. | QA-13 |
| R47 | PARTIALLY_IMPLEMENTED | IMP-09 in GuestExperience.test.tsx, functions/phoneOrdering.test.js; historical: `functions/phoneFloor.test.js:225`; `functions/seating.test.js:350`; `RunnersBoard.test.tsx:89`; E2E 01, 46 (callable); IMP-45 tests in `functions/phoneFloor.test.js` and `FloorPaymentIntegrity.test.tsx` | Run settlement and closure regression, including QA-13 and IMP-74. | QA-13 |
| R48 | PARTIALLY_IMPLEMENTED | `functions/stationDevices.test.js:78,107`; `StationPairing.test.tsx:98`; `StationConsole.test.tsx:65`; E2E 30 (UI) | Verify station workflows through the rendered tablets. Plus tests for the implementation changes in IMP-03, IMP-63. | QA-15 |
| R49 | IMPLEMENTED_TESTS_MISSING | No direct kiosk tests. `KitchenBoard.test.tsx:134` covers only the connection label. | Verify kiosk behavior, outages and timers on station tablets. | QA-14 |
| R50 | PARTIALLY_IMPLEMENTED | `StationConsole.test.tsx:132,165`; `KitchenBoard.test.tsx:80`; `StationLine.test.tsx:45`; `functions/stationNoteTranslations.test.js:7` | Verify station workflows through the rendered tablets. Plus tests for the implementation changes in IMP-58. | QA-15 |
| R51 | IMPLEMENTED_TESTS_INCOMPLETE | `StationConsole.test.tsx:105,157`; `StationRecoveryAlerts.test.tsx:12`; `functions/managerPush.test.js:32`; E2E 29 (UI) | Verify kiosk behavior, outages and timers on station tablets. | QA-14 |
| R52 | IMPLEMENTED_TESTS_INCOMPLETE | `gaiaSettings.test.ts:5`; `stationTickets.test.ts:45,79`; `functions/branchIncidents.test.js:43,85` | Verify kiosk behavior, outages and timers on station tablets. | QA-14 |
| R53 | PARTIALLY_IMPLEMENTED | `KitchenBoard.test.tsx:45,117`; `stationTickets.test.ts:20,108`; E2E 69 (UI); IMP-38 tests | Verify station workflows through the rendered tablets. Plus tests for the implementation changes in IMP-55 (FOCUSED_QA_PASSED), IMP-56 (FOCUSED_QA_PASSED). IMP-38 has focused coverage. | QA-15 |
| R54 | PARTIALLY_IMPLEMENTED | `KitchenBoard.test.tsx:80`; `stationTickets.test.ts:45,146` | Verify station workflows through the rendered tablets. Plus tests for the implementation changes in IMP-55 (FOCUSED_QA_PASSED). | QA-15 |
| R55 | PARTIALLY_IMPLEMENTED | `RunnersBoard.test.tsx:106`; `functions/phoneFloor.test.js:793,873`; `runnerJobs.test.ts:117`; E2E 17 (UI) | Verify station workflows through the rendered tablets. Plus tests for the implementation changes in IMP-59 (FOCUSED_QA_PASSED). | QA-15 |
| R56 | PARTIALLY_IMPLEMENTED | `runnerJobs.test.ts:7,36,82,101`; E2E 17 (UI); E2E 18 (callable); IMP-38 tests | Verify station workflows through the rendered tablets. Plus tests for the implementation changes in IMP-57 (FOCUSED_QA_PASSED), IMP-60 (FOCUSED_QA_PASSED). IMP-38 has focused coverage. | QA-15 |
| R57 | PARTIALLY_IMPLEMENTED | `functions/seating.test.js:314,350`; `RunnersBoard.test.tsx:33,89,106`; E2E 15, 49 (callable) | Verify station workflows through the rendered tablets; Verify the bounded table-clearing Undo in the browser. Plus tests for the implementation changes in IMP-61 (FOCUSED_QA_PASSED). | QA-15, QA-25 |
| R58 | IMPLEMENTED_TESTS_INCOMPLETE | `SeatingBoard.test.tsx:98,312,527`; `functions/seating.test.js:94`; `walking-skeleton.spec.ts:67` (UI) | Verify station workflows through the rendered tablets. | QA-15 |
| R59 | PARTIALLY_IMPLEMENTED | `SeatingBoard.test.tsx:106,164,181,296`; `functions/seating.test.js:292,562,736` | Verify station workflows through the rendered tablets. Plus tests for the implementation changes in IMP-62. | QA-15 |
| R60 | PARTIALLY_IMPLEMENTED | `functions/seating.test.js:397,447`; `SeatingBoard.test.tsx:251`; E2E 54, 55 (callable) | Verify station workflows through the rendered tablets. Plus tests for the implementation changes in IMP-57 (FOCUSED_QA_PASSED), IMP-74. | QA-15 |
| R61 | PARTIALLY_IMPLEMENTED | `shiftManagerQueue.test.tsx`; `approvalQueue.test.ts:52`; `functions/branchIncidents.test.js:24`; `walking-skeleton.spec.ts:3` (UI) | Verify the Shift Manager console and corrections in the browser. Plus tests for the implementation changes in IMP-02 (FOCUSED_QA_PASSED), IMP-56 (FOCUSED_QA_PASSED), IMP-66 (FOCUSED_QA_PASSED), IMP-67 (FOCUSED_QA_PASSED). | QA-16 (FOCUSED_QA_PASSED) |
| R62 | BLOCKED | `functions/managerPush.test.js:7,19,32,56`; `tests/standalone/managerPushWorker.test.mjs:41` | Enable and verify Shift Manager Web Push on a real phone. | BLK-04 |
| R63 | PARTIALLY_IMPLEMENTED | `functions/phoneFloor.test.js:1682,1712`; `FloorPanel.test.tsx; FloorPaymentIntegrity.test.tsx; e2e/tests/qa-16.spec.ts`; `functions/endOfDayMath.test.js:196` | Verify the Shift Manager console and corrections in the browser. Related stories include IMP-28 (FOCUSED_QA_PASSED), IMP-44, IMP-48 (FOCUSED_QA_PASSED), IMP-64, IMP-68 (FOCUSED_QA_PASSED). | QA-16 (FOCUSED_QA_PASSED) |
| R64 | PARTIALLY_IMPLEMENTED | `functions/phoneFloor.test.js:1712,1814`; `FloorPanel.test.tsx; FloorPaymentIntegrity.test.tsx; e2e/tests/qa-16.spec.ts`; IMP-45 and IMP-65 tests in `functions/phoneFloor.test.js`, `functions/payments/allocations.test.js` and `FloorPaymentIntegrity.test.tsx` | Verify the Shift Manager console and corrections in the browser. Related stories include IMP-48 (FOCUSED_QA_PASSED), IMP-68 (FOCUSED_QA_PASSED). IMP-45 recovery authorization and IMP-65 financial-only closure have focused coverage; full regression is pending. | QA-16 (FOCUSED_QA_PASSED) |
| R65 | PARTIALLY_IMPLEMENTED | `RestaurantOperations.test.tsx:102,255`; E2E 67, 68 (UI); `menu-stations.spec.ts` (IMP-69 (FOCUSED_QA_PASSED) and IMP-70 (FOCUSED_QA_PASSED)); `menuCatalog.rules.test.ts`; `phoneOrdering.test.js` (IMP-69 (FOCUSED_QA_PASSED)) | Verify owner administration end to end. Related stories include IMP-21 (FOCUSED_QA_PASSED), IMP-69 (FOCUSED_QA_PASSED), IMP-70 (FOCUSED_QA_PASSED), IMP-71. | QA-17 |
| R66 | PARTIALLY_IMPLEMENTED | `functions/menuTranslations.test.js:78,92,112,137`; `tests/firebase/menuCatalog.rules.test.ts:61` | Verify owner administration end to end. Plus tests for the implementation changes in IMP-72. | QA-17 |
| R67 | PARTIALLY_IMPLEMENTED | `StationPairing.test.tsx:52,71,98`; `functions/stationDevices.test.js:78`; E2E 69 (UI) | Verify owner administration end to end. Plus tests for the implementation changes in IMP-02 (FOCUSED_QA_PASSED), IMP-55 (FOCUSED_QA_PASSED), IMP-73, IMP-74. | QA-17 |
| R68 | IMPLEMENTED_TESTS_INCOMPLETE | `SeatingBoard.test.tsx:141,425`; `functions/tableManagement.test.js:13`; `functions/seating.test.js:798`; `firestore.rules.test.ts:1603` | Verify owner administration end to end. | QA-17 |
| R69 | PARTIALLY_IMPLEMENTED | `TableEntryCard.test.tsx:145,231,254`; `navigationGuard.test.tsx:333`; `functions/tableSession.test.js:808`; `tests/standalone/qrExport.test.mjs` | Verify owner administration end to end. Plus tests for the implementation changes in IMP-75. | QA-17 |
| R70 | PARTIALLY_IMPLEMENTED | `AdminSettings.test.tsx:16,55,118`; `gaiaSettings.test.ts:5`; E2E 16 (callable) | Verify owner administration end to end. Plus tests for the implementation changes in IMP-76. | QA-17 |
| R71 | IMPLEMENTED_TESTS_INCOMPLETE | `ThemeSettings.test.tsx:61`; `palettes.test.ts:53`; `firestore.rules.test.ts:750`; E2E 32 (UI) | Verify theme selection and restaurant switching. | QA-22 |
| R72 | IMPLEMENTED_TESTS_INCOMPLETE | `e2e/tests/visual.spec.ts:7`; `SeatingBoard.test.tsx:572` | Verify guest journeys in Russian, Spanish and French and Hebrew RTL; Verify responsive layouts across all screens. | QA-03, QA-20 |
| R73 | PARTIALLY_IMPLEMENTED | `e2e/tests/accessibility.spec.ts:7`; `GuestExperience.test.tsx:175,190`; `SeatingBoard.test.tsx:296` | Extend accessibility verification to all screens. Plus tests for the implementation changes in IMP-79. | QA-21 |
| R74 | PARTIALLY_IMPLEMENTED | `App.access.test.tsx; RestaurantOperations.test.tsx:83`; `GuestExperience.test.tsx:824`; E2E 29, 42 (UI); E2E 37 (callable) | Execute the staging acceptance journeys; Run the full test suite in CI. Plus tests for the implementation changes in IMP-05 (FOCUSED_QA_PASSED), IMP-43, IMP-80. | BLK-05, QA-19 |
| R75 | PARTIALLY_IMPLEMENTED | `functions/endOfDayMath.test.js:15,79,103`; `EndOfDayReport.test.tsx:72`; `endOfDayCsv.test.ts:78`; E2E 38 (callable) | Verify the end-of-day report in the browser. Plus tests for the implementation changes in IMP-78. | QA-18 |
| R76 | IMPLEMENTED_TESTS_INCOMPLETE | `functions/endOfDayMath.test.js:9,112,137,160`; E2E 38 (callable) | Verify the end-of-day report in the browser. | QA-18 |
| R77 | IMPLEMENTED_TESTS_INCOMPLETE | `functions/endOfDayReport.test.js:66`; `EndOfDayReport.test.tsx:72`; E2E 38 (callable) | Verify the end-of-day report in the browser. | QA-18 |
| R78 | PARTIALLY_IMPLEMENTED | `functions/endOfDayMath.test.js:196,214`; `functions/endOfDayReport.test.js:251`; `endOfDayCsv.test.ts:58` | Verify the end-of-day report in the browser. Plus tests for the implementation changes in IMP-77. | QA-18 |
| R80 | PARTIALLY_IMPLEMENTED | `AdminSettings.test.tsx:16`; `firestore.rules.test.ts:136,830`; `functions/phoneFloor.test.js:225,845`; E2E 23 (callable) | Legacy reservation retirement passed focused checks. IMP-81 remains open. | - |
| R81 | OPTIONAL_DEFERRED | `functions/phoneFloor.test.js:436,576,613`; `functions/payments/payplus.test.js:15,48`; `GuestExperience.test.tsx:1936,2064`; `AdminSettings.test.tsx:86`; `management.paymentProvider.test.ts:109`. `e2e/staging/payplus.spec.ts` is a placeholder. | QA-23 passed local toggle and cash-independence checks. Plus tests for the implementation changes in IMP-04, IMP-82. Deferred until PayPlus activation: BLK-03, IMP-49. | QA-23 (FOCUSED_QA_PASSED) |

## Required QA work

### QA-01 – Extend tenant-isolation coverage to untested collections and App Check

- **Requirements:** R01
- **Implementation under test:** `firestore.rules`; `functions/index.js`; `functions/appCheck.js`
- **Existing coverage:** `tests/firebase/firestore.rules.test.ts` covers the main collections. `modifierGroups`, `agentCommands`, `agentRuns`, `idempotency`, `internalNotes` and most server-only collections have no denial test.
- **Uncovered scenarios:** Untested collections, no check that every exported callable enforces App Check, and no systematic cross-restaurant negative coverage of callables and queries.
- **Required test type:** Security tests in `tests/firebase/firestore.rules.test.ts`; cross-restaurant callable and query integration tests in `functions/`; unit test in `functions/appCheck.test.js`. Expected: all denials hold and every callable is covered.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given an owner of restaurant A, when reading or writing `modifierGroups` of restaurant B, then access is denied.
  - Given an authenticated guest or manager, when reading `cashCounts`, `paymentFailureIncidents`, `payplusReceipts`, `managerPushSubscriptions`, `branchServiceRoutes` or `guestEvents`, then access is denied.
  - Given the exported callables in `functions/index.js`, when inspected by a test, then each one enforces App Check outside the emulator.
  - Given restaurants A and B in the same Firebase project, when an owner or shift manager of A reads, lists, creates, updates or deletes B's documents in each restaurant-owned collection, then access is denied.
  - Given an owner or shift manager of A, when they call each restaurant-scoped callable with B's restaurant, branch, table, session, order or task identifiers, then the call is denied and B's data is unchanged.
  - Given a query issued for restaurant A, when it runs, then it returns no documents of restaurant B.
  - Given a Platform Admin, when they access either restaurant, then only the approved platform-level operations succeed.
- **Dependencies:** IMP-01

### QA-02 – Verify the staff-account lifecycle in the browser

- **Requirements:** R03, R02
- **Implementation under test:** `apps/manager-console/src/ControlDashboard.tsx`; `apps/manager-console/src/InviteAccept.tsx`; `functions/staffAccounts.js`
- **Existing coverage:** `functions/staffAccounts.test.js` covers the backend; `navigationGuard.test.tsx:496` covers part of the UI. No e2e exists.
- **Uncovered scenarios:** Invite redemption, resend rotation, UI role change and shift-manager exclusion from admin screens are not exercised in a browser.
- **Required test type:** New UI e2e spec under `e2e/tests/`. Expected: the journey passes on the emulator stack.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given an owner creates an invite, when the invitee redeems it in a new browser, then they sign in with the invited role.
  - Given an invite was resent, when the old link is opened, then redemption fails.
  - Given a signed-in shift manager, when navigating, then no Admin setup screen is reachable.
- **Dependencies:** IMP-01

### QA-03 – Verify guest journeys in Russian, Spanish and French and Hebrew RTL

- **Requirements:** R09, R72
- **Implementation under test:** `e2e/tests/resilience.spec.ts`; `e2e/viewports.ts`; `packages/i18n/src/locales.ts`
- **Existing coverage:** E2E 33-35 cover only he, en and ar through join and refresh. `visual.spec.ts` pairs each viewport with one language.
- **Uncovered scenarios:** ru, es and fr journeys and RTL on Table, Bill, Pay and Service screens are unverified.
- **Required test type:** UI e2e tests. Expected: localized labels, correct `dir`, no horizontal overflow.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given each of ru, es and fr, when a guest joins, orders and opens Bill, then all labels are in that language and direction is LTR.
  - Given he and ar, when opening Table, My order, Bill, Pay and Service requests, then direction is RTL and no content overflows.
  - Given a language switch with items in the cart, when applied, then cart and payment state are preserved.
- **Dependencies:** IMP-10

### QA-04 – Verify QR, NFC and iOS audio unlock on real phones

- **Requirements:** R06, R07
- **Implementation under test:** `apps/guest-web/src/JoinTableScreen.tsx`; `apps/guest-web/src/firebaseGuest.ts`; `functions/tableSession.js` `guestTableEntryPath`
- **Existing coverage:** `apps/guest-web/src/firebaseGuest.ts` `preparePlayback` (165) is called on Join. No physical-device run is recorded in `docs/qa/MANUAL_QA_CHECKLIST.md`.
- **Uncovered scenarios:** Physical QR/NFC scanning and iOS Safari audio unlock are unverified.
- **Required test type:** Manual device testing on iOS Safari and Android Chrome. Evidence: device, OS, browser version and result per case.
- **Evidence:** a manual test record listing device, OS, browser version, date and result per case.
- **Expected results:**
  - Given a printed table QR and an NFC tag with the same link, when scanned on iOS and Android, then the correct table opens.
  - Given iOS Safari, when the guest taps Join, then Gaia's spoken reply is audible.
- **Dependencies:** None

### QA-05 – Verify push-to-talk and mute on supported mobile devices

- **Requirements:** R11
- **Implementation under test:** `apps/guest-web/src/useGuestChatVoice.ts`; `packages/ai-providers/src/geminiLive.ts`
- **Existing coverage:** Existing tests simulate voice tools (`e2e/tests/resilience.spec.ts:134,160`).
- **Uncovered scenarios:** Mute, release behavior and real speech on phones are unverified.
- **Required test type:** Add a mute-toggle component test; manual device testing on iOS and Android in Hebrew and English.
- **Evidence:** committed tests and a passing run on the audited commit or later; a manual test record listing device, OS, browser version, date and result per case.
- **Expected results:**
  - Given iOS Safari and Android Chrome, when the guest holds the mic and speaks an order, then the transcript appears and the item is added to the unsent cart.
  - Given mute is on, when Gaia replies, then no audio plays; unmuting restores speech.
  - Given the restaurant disables voice, when the guest opens chat, then the mic is unavailable.
- **Dependencies:** IMP-15, IMP-16

### QA-06 – Run a live-model evaluation of Gaia ordering and grounding

- **Requirements:** R13, R14
- **Implementation under test:** `functions/agent/`; `scripts/test-gemini-live-smoke.mjs`; `.cursor/skills/ai-waiter/SKILL.md`
- **Existing coverage:** `functions/agent/conversationEvalMatrix.test.js` runs offline. E2E 43 mocks the assistant and the e2e venues disable AI.
- **Uncovered scenarios:** No recorded live-model evaluation on the current build.
- **Required test type:** Live-model evaluation against a staging or local stack with AI enabled. Evidence: recorded prompts, replies and pass/fail per case.
- **Evidence:** a report of each prompt, the reply and the pass/fail result, with the model and commit.
- **Expected results:**
  - Given a fixed menu fixture, when the live model receives ordering, recommendation, allergy and out-of-menu prompts in each language, then every named dish exists and prices match the backend.
  - Given an ambiguous request, when processed, then Gaia asks for clarification and does not mutate the cart.
- **Dependencies:** IMP-18, IMP-17

### QA-07 – Verify menu, stock and order submission through the guest UI

- **Requirements:** R15, R18, R19, R20
- **Implementation under test:** `e2e/tests/ordering.spec.ts`; `e2e/tests/menu-stations.spec.ts`
- **Existing coverage:** Most ordering e2e tests in `e2e/tests/ordering.spec.ts` call backend functions directly.
- **Uncovered scenarios:** Rendered stock updates, failed submission and recovery, and My order with mixed sent and unsent lines are not covered.
- **Required test type:** New UI e2e tests. Expected: visible state matches backend state.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given a guest menu is open, when the shift manager sets a dish Out of stock in the Menu tab, then the guest sees it greyed and cannot add it.
  - Given a submission fails, when the guest retries after recovery, then exactly one order exists.
  - Given sent and unsent items, when My order opens, then both states are visible.
- **Dependencies:** IMP-24, IMP-21, IMP-26, IMP-27

### QA-08 – Verify drink timing from guest choice to the Bar board

- **Requirements:** R21, R22, R23
- **Implementation under test:** `e2e/tests/timing-rejection.spec.ts`; `apps/manager-console/src/KitchenBoard.tsx`
- **Local result:** FOCUSED_QA_PASSED. `e2e/tests/timing-rejection.spec.ts` covers the Bar, available timings, stale choices and the guest cart. Captures use the test output directory.
- **Original gaps:** No rendered Bar verification of timed drinks; no browser check that unavailable courses are hidden; the existing spec writes into the docs tree.
- **Required test type:** Extend the UI e2e spec and move capture output.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given a guest chooses With Mains, when the kitchen marks the mains Ready, then the Bar board shows the drink under With Mains.
  - Given the timing spec runs, when it captures screenshots, then they are written to the test output directory.
  - Given a guest adds a main and a drink with no earlier active starter, when the cart opens, then only Now and With Mains are shown.
  - Given an earlier active course is served while the guest's cart still holds that timing, when the guest sends, then a clear timing message is shown and the cart is kept.
- **Dependencies:** IMP-28, IMP-55, IMP-83

### QA-09 (FOCUSED_QA_PASSED) – Verify approval edge cases across guest, manager and station screens

- **Requirements:** R25, R26, R27, R28, R29
- **Implementation under test:** `e2e/tests/floor.spec.ts`; `e2e/tests/p0-r17-r28-r31.spec.ts`; `functions/phoneOrdering.test.js`
- **Existing coverage:** Five Edge Playwright cases passed against local Auth, Firestore and Functions and both apps. They cover Kitchen allergy identities, repeat alcohol rejection and visit reset, mixed quantities, safe Chat alternatives and reminders at 4, 5 and 10 minutes followed by resolution.
- **Remaining scope:** Full regression and deployed verification.
- **Required test type:** UI e2e and integration tests.
- **Evidence:** Local run on e1b303ce plus working-tree updates in e2e/tests/qa-09.spec.ts. Commit verification remains pending.
- **Expected results:**
  - Given an approved allergy item, when Kitchen renders it, then the guest and approving manager are shown.
  - Given the first alcohol is rejected, when another alcohol is ordered, then it is held again; a new visit also requires approval.
  - Given two personal and two shared units of one item, when submitted, then quantity approval applies.
  - Given a safe alternative exists, when an item is rejected, then Chat shows that alternative.
  - Given a custom reminder interval, when it elapses, then manager and guest both see the reminder.
- **Dependencies:** IMP-30 (FOCUSED_QA_PASSED), IMP-31 (FOCUSED_QA_PASSED), IMP-32 (FOCUSED_QA_PASSED)

### QA-10 – Verify shared ordering and splits across multiple guest devices

- **Requirements:** R30, R31
- **Implementation under test:** `e2e/tests/p0-r17-r28-r31.spec.ts`; `functions/payments/allocations.js`; `apps/guest-web/src/GuestTableView.tsx`
- **Existing coverage:** E2E 61 computes 1334/1333/1333 locally; E2E 50 is callable-level.
- **Uncovered scenarios:** Server-computed shares in the UI, split editing from Bill, the nudge and staff-entered diners are unverified.
- **Required test type:** UI e2e with multiple browser contexts.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given three guests and a ₪40 shared dish, when the bill renders, then the server shares shown sum to 4000 agorot.
  - Given a guest changes the split from Bill, when saved, then every guest sees the new split.
  - Given one share is paid, when another guest tries to edit the split, then editing is locked.
  - Given one diner is still choosing after others confirmed, when chat opens, then that diner alone is nudged.
  - Given a staff-entered diner, when the table view renders, then they appear as a separate diner.
- **Dependencies:** IMP-35

### QA-11 – Verify Staff order entry end to end in the browser

- **Requirements:** R32, R33
- **Implementation under test:** `apps/manager-console/src/StaffOrderEntry.tsx`; `e2e/tests/`
- **Existing coverage:** E2E 14 is callable-level; `StaffOrderEntry.test.tsx` mocks the backend.
- **Uncovered scenarios:** Rendered submission with options and allergies is uncovered.
- **Required test type:** New UI e2e test.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given a shift manager, when they enter an order with a required option and an allergy, then the item is held for approval and appears for that diner in Table and Bill.
  - Given a retry after a network error, when resubmitted, then one order and one diner exist.
- **Dependencies:** IMP-36, IMP-37

### QA-12 – Verify service requests and complaints through the rendered screens

- **Requirements:** R34, R35, R36, R37
- **Implementation under test:** `e2e/tests/floor.spec.ts`; `e2e/tests/corrections.spec.ts`
- **Existing coverage:** E2E 15, 16 and 51-53 are callable-level.
- **Local result:** FOCUSED_QA_PASSED. Both Edge journeys passed locally. The guest saw Done after runner completion. A cold-dish complaint reached Runners, Approvals and Kitchen, and charging twice updated the guest bill to 64 ILS.
- **Required test type:** New UI e2e tests.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given a guest opens service requests from Menu and requests water, when a runner taps Done, then the guest sees Done.
  - Given a guest reports a cold dish and accepts a remake, when processed, then Runners, the manager queue and Kitchen each show the corresponding item.
  - Given the manager prices the remake in Approvals, when saved, then the guest bill reflects the choice.
- **Dependencies:** IMP-40, IMP-42, IMP-38, IMP-39, IMP-41

### QA-13 – Verify the shared bill, cash and clearing flows in the browser

- **Requirements:** R38, R39, R40, R41, R42, R43, R45, R46, R47
- **Implementation under test:** `e2e/tests/payment.spec.ts`; `e2e/tests/corrections.spec.ts`
- **Existing coverage:** Most payment e2e tests in `e2e/tests/payment.spec.ts` are callable-level; only E2E 19-22 drive the UI.
- **Uncovered scenarios:** Remaining balance, runner cash collection and undo, method switching, reordering and clearing are not rendered.
- **Required test type:** New UI e2e tests with multiple browser contexts.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given two guests, when one pays for the other, then both see the same totals and the expanded diner card shows who paid.
  - Given a guest requests cash, when a runner taps the card, then the bill, manager console and report show the cash.
  - Given the runner undoes that cash from Done, when processed, then the balance and request return.
  - Given a guest cancels a cash request, when they choose another method, then payment succeeds once.
  - Given a decline, when the guest switches to cash, then the manager incident appears and later clears.
  - Given the table is fully paid and served, when a runner clears it, then Hostess shows Free.
  - Given no payment method is enabled, when Pay opens, then the no-methods message is shown.
  - Given the PayPlus toggle is OFF, when these journeys run, then cash payment, undo and clearing complete without PayPlus.
- **Dependencies:** IMP-46, IMP-50, IMP-43, IMP-44, IMP-53, IMP-48

### QA-23 – Verify the PayPlus toggle and independent cash payments

- **Local result:** FOCUSED_QA_PASSED. Edge Playwright passed against local Auth, Firestore and Functions on fe30210 plus local changes. All three journeys in `e2e/tests/qa-23.spec.ts` passed. Cash settled with no configuration. The owner Settings form saved PayPlus ON and OFF. The guest saw the sandbox card only when enabled, cash remained available, and the backend rejected direct checkout when disabled. Focused Firestore rules covered the full Settings payload, malformed values and unauthorized writes. Synthetic PayPlus integration checks passed. See [QA-23 defect](../qa/QA-23-owner-settings-defect.md). Commit verification remains pending.

- **Requirements:** R41, R42, R81
- **Implementation under test:** `apps/guest-web/src/GuestExperience.tsx`; `apps/manager-console/src/AdminSettings.tsx`; `functions/payments/payplus.js`; `functions/phoneFloor.js`
- **Existing coverage:** `functions/phoneFloor.test.js:613` covers the owner flag at the backend level. `apps/guest-web/src/GuestExperience.test.tsx:2064` covers an existing reservation after checkout is hidden.
- **Uncovered scenarios:** No rendered journey covers the default-OFF toggle, a cash-only flow without PayPlus configuration, or switching the toggle ON.
- **Required test type:** UI e2e and integration tests using synthetic PayPlus responses. No provider credentials are required.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given a default restaurant and no PayPlus configuration, when a guest opens Pay, then only the enabled methods are shown and a cash payment completes.
  - Given synthetic PayPlus configuration and an unset toggle, when a guest opens Pay, then PayPlus is absent.
  - Given the owner enables the toggle with synthetic PayPlus configuration, when the guest reloads Pay, then the PayPlus action appears and cash remains available.
  - Given the owner disables the toggle, when the guest reloads Pay, then PayPlus disappears and cash still completes.
  - Given the toggle is OFF, when a direct `payplusCheckout` call is made, then it is rejected.
- **Dependencies:** IMP-82

### QA-24 – Verify table-wide payment notifications across guest devices

- **Local result:** FOCUSED_QA_PASSED. Edge Playwright passed against local Auth, Firestore and Functions on fe30210 plus local changes. Four isolated browser contexts in `e2e/tests/qa-24.spec.ts` verified one cash payment from Dana covering Ben. Dana, Ben after reconnect and Cara on Menu each received one notice. A separate table received none. Refresh produced no duplicate. Hebrew and Arabic notices were localized and right-to-left. Six related guest component checks passed. Commit verification remains pending.

- **Requirements:** R38
- **Implementation under test:** `apps/guest-web/src/GuestExperience.tsx:370-392,1403-1409`; `apps/guest-web/src/guestBillCards.ts` `paymentCoveredNames`; `apps/guest-web/src/useGuestBill.ts`; `functions/phoneOrdering.js:348`
- **Existing coverage:** `apps/guest-web/src/GuestExperience.test.tsx:3063` checks one uninvolved participant with mocked data, and line 3123 checks that another table is not notified.
- **Original coverage gap:** No multi-device journey checks that the payer, the covered diner and an uninvolved participant each receive the notice, on screens other than Bill, or after reconnecting.
- **Required test type:** UI e2e with three guest browser contexts and one context at another table.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given three guests at one table, when guest A pays cash for guest B, then A, B and C each see a notice naming A as payer and B as covered.
  - Given guest C is on Chat or Menu, when the payment is recorded, then C still sees the notice.
  - Given a guest at another table, when that payment is recorded, then that guest sees no notice.
  - Given the bill refreshes again without a new payment, when rendered, then no duplicate notice appears.
  - Given a guest was offline during a payment, when they reconnect, then the notice for that payment appears.
  - Given Hebrew and Arabic, when the notice renders, then it is localized and right-to-left.
- **Dependencies:** IMP-46

### QA-14 – Verify kiosk behavior, outages and timers on station tablets

- **Requirements:** R49, R51, R52
- **Implementation under test:** `apps/manager-console/src/StationConsole.tsx`; `apps/manager-console/src/useStationChime.ts`; `apps/manager-console/src/StationRecoveryAlerts.tsx`; `functions/stationDevices.js`
- **Existing coverage:** `apps/manager-console/src/StationConsole.tsx` and `apps/manager-console/src/useStationChime.ts` implement kiosk behavior without direct tests. E2E 29 covers one tablet's reconnect.
- **Uncovered scenarios:** Wake Lock, fullscreen, chimes, multi-tablet outages and live timer changes are unverified.
- **Required test type:** Component tests for kiosk controls; UI e2e for outage and timers; manual Android tablet verification.
- **Evidence:** committed tests and a passing run on the audited commit or later; a manual test record listing device, OS, browser version, date and result per case.
- **Expected results:**
  - Given an Android tablet in Chrome, when the station opens, then fullscreen and Wake Lock keep the screen on through a shift-length session.
  - Given a new ticket or a red timer, when it occurs, then one chime plays; reconnecting does not chime for old tickets.
  - Given Wake Lock or sound is unavailable, when the station loads, then work remains usable and recovery is indicated.
  - Given two runner tablets, when one disconnects, then the station stays online; when both disconnect for 60 seconds, the manager console alerts.
  - Given the owner saves a new timer threshold, when the tablet refreshes, then the new threshold applies.
- **Dependencies:** None

### QA-15 – Verify station workflows through the rendered tablets

- **Requirements:** R48, R50, R53, R54, R55, R56, R57, R58, R59, R60
- **Implementation under test:** `e2e/tests/floor.spec.ts`; `e2e/tests/menu-stations.spec.ts`; `e2e/fixtures.ts`
- **Existing coverage:** E2E 17, 29, 30 and 69 drive station UI; many runner and seating checks are callable-level.
- **Uncovered scenarios:** Bar board, shared runner list, Done-strip undo, Hostess flows, RTL order and link replacement are not rendered.
- **Required test type:** New UI e2e tests.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given a Bar tablet, when a drink is readied and undone, then the runner pickup appears and disappears.
  - Given two runner tablets, when one completes a pickup or service job, then it leaves both lists; undo restores it. Clearing undo follows QA-25.
  - Given Hebrew and Arabic, when cards render, then the oldest is on the right; in English it is on the left.
  - Given a Hostess tablet, when a party is added, seated and moved, then the map and station badges update.
  - Given a persistent link is replaced, when the old tablet reloads, then access ends and the new link shows pending work.
- **Dependencies:** IMP-55, IMP-59, IMP-61, IMP-62, IMP-57

### QA-25 – Verify the bounded table-clearing Undo in the browser

- **Requirements:** R57
- **Implementation under test:** `functions/seating.js` `performClearTable`; `apps/manager-console/src/RunnersBoard.tsx`; `apps/manager-console/src/SeatingBoard.tsx:838`; collections `tables`, `tableSessions`, `auditLogs`
- **Existing coverage:** `functions/seating.test.js:314,350` covers the server rules. `apps/manager-console/src/RunnersBoard.test.tsx:89` covers clearing only.
- **Uncovered scenarios:** No component or browser test covers clearing undo before a new seating, rejection after a new seating, or the manager correction.
- **Required test type:** UI e2e with runner and manager browser contexts, plus a direct stale callable check.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given a runner cleared a table and no new session was opened, when the runner undoes the clearing from Done, then the table returns to Needs clearing for the same closed visit and the visit stays closed.
  - Given a new session was opened at that table, when the runner views Done, then the old clearing is no longer offered; a stale undo call is rejected by the server.
  - Given that new session, when the branch Shift Manager records a clearing correction with a reason, then the correction is audited, the old visit stays closed, and the new session's guests, orders and balances are unchanged.
  - Given a runner or owner, when they attempt the manager correction, then it is denied.
  - Given the same undo or correction is repeated, when processed, then it has one effect.
- **Dependencies:** None

### QA-16 – Verify the Shift Manager console and corrections in the browser

- **Requirements:** R61, R63, R64
- **Implementation under test:** `e2e/tests/`; `apps/manager-console/src/ManagerQueue.tsx`; `apps/manager-console/src/FloorPanel.tsx`
- **Existing coverage:** All six Playwright cases in e2e/tests/qa-16.spec.ts passed in Edge against the local Auth, Firestore and Functions emulators and both Vite apps on e1b303ce with the working-tree changes. The cases cover two areas, guest stock, edit, void, comp and the closed seat report. The run took 1.3 minutes.
- **Remaining scope:** The six named scenarios passed locally. Broader regression and deployment verification remain open.
- **Required test type:** New UI e2e tests.
- **Evidence:** Six local passes on the updated ZIP baseline. Commit and deployment verification remain pending.
- **Expected results:**
  - Given incidents in two areas, when the console loads, then area and Approvals counts match.
  - Given the Menu tab, when stock is changed, then the guest menu reflects it.
  - Given an edit, void or comp, when confirmed with a reason, then bill, station and audit log agree.
  - Given an unpaid seat is closed, when the report opens, then the closed seat is listed.
- **Dependencies:** IMP-65, IMP-66 (FOCUSED_QA_PASSED), IMP-67 (FOCUSED_QA_PASSED), IMP-64, IMP-68 (FOCUSED_QA_PASSED)

### QA-17 – Verify owner administration end to end

- **Requirements:** R65, R66, R67, R68, R69, R70
- **Implementation under test:** `e2e/tests/menu-stations.spec.ts`; `e2e/tests/entry-regressions.spec.ts`
- **Existing coverage:** E2E 67-69 cover archiving, options and custom stations. Most admin coverage is component-level.
- **Uncovered scenarios:** Dish editing, translation, table layout, QR replacement and settings effects are not exercised in a browser.
- **Required test type:** New UI e2e tests; stub the translation provider for deterministic output.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given the owner edits a dish price, when saved, then a guest sees the new price.
  - Given a Hebrew dish is saved, when an English guest joins, then the translated dish is shown.
  - Given a table is created in a custom area and placed, when saved, then Hostess shows the same layout and the table has a QR.
  - Given a QR is replaced, when the old link is opened, then it fails.
  - Given settings are saved, when guests and stations load, then each changed value takes effect.
- **Dependencies:** IMP-69, IMP-70, IMP-72, IMP-73, IMP-75, IMP-76

### QA-18 – Verify the end-of-day report in the browser

- **Requirements:** R75, R76, R77, R78
- **Implementation under test:** `apps/manager-console/src/EndOfDayReport.tsx`; `functions/endOfDayReport.js`; `functions/endOfDaySettlements.js`
- **Existing coverage:** E2E 38 is callable-level; `EndOfDayReport.test.tsx` mocks data.
- **Uncovered scenarios:** Filter changes, download, count history, repeat seatings and recorded settlement inclusion are unverified in the UI.
- **Required test type:** UI e2e and integration tests.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given payments in morning and dinner, when the shift filter changes, then only that shift's totals appear.
  - Given Download is tapped, when the file is produced, then it matches the displayed report.
  - Given a cash count was saved and a later reversal occurs, when the report reloads, then the saved count and its history remain attributable.
  - Given a fixture of a live PayPlus settlement, when reported, then it is included in sales; sandbox settlements are excluded. No provider access is required.
  - Given two visits at one table in a day, when reported, then that physical table is counted once and the guests of both visits are counted.
- **Dependencies:** IMP-78, IMP-77

### QA-19 – Run the full test suite in CI

- **Requirements:** R01, R45, R74
- **Implementation under test:** `.github/workflows/ci.yml`; `package.json`; `functions/package.json`
- **Existing coverage:** `.github/workflows/ci.yml` omits `test:integration`, `test:standalone` and e2e. `functions/package.json` `test` omits `demoCheckout.test.js`, `drinkCourseLink.test.js` and `paymentFailureAlerts.test.js`. `scripts/menuImageOverrides.test.mjs` is not wired.
- **Uncovered scenarios:** Emulator-backed backend tests and several unit files are skipped by CI.
- **Required test type:** CI configuration change verified by one green pipeline run.
- **Evidence:** a green CI run that executes every listed suite.
- **Expected results:**
  - Given a pull request, when CI runs, then integration, standalone and e2e suites execute.
  - Given `npm run test:functions`, when run, then every `functions/**/*.test.js` file is included.
  - Given a new test file is added, when CI runs, then an unwired test file is detected.
- **Dependencies:** None

### QA-20 – Verify responsive layouts across all screens

- **Requirements:** R72
- **Implementation under test:** `e2e/tests/visual.spec.ts`; `e2e/viewports.ts`; `apps/guest-web/src/styles.css`; `apps/manager-console/src/styles.css`
- **Existing coverage:** `e2e/tests/visual.spec.ts` checks only guest Join, Chat and Menu and the manager floor at 768 px and above. `docs/qa/DEFECT_LOG.md` notes clipped timing chips at 390x844.
- **Uncovered scenarios:** Bill, Pay, Table, stations and owner screens lack layout coverage.
- **Required test type:** Extend visual e2e checks; manual review on one phone and one tablet.
- **Evidence:** committed tests and a passing run on the audited commit or later; a manual test record listing device, OS, browser version, date and result per case.
- **Expected results:**
  - Given each guest screen at 320-430 px, when rendered, then no content overflows or is covered.
  - Given station screens in tablet portrait and landscape, when filled with a peak queue, then every card is reachable.
  - Given owner screens on a phone, when used, then forms and dialogs are fully operable.
  - Given a rotation or zoom during entry, when applied, then the draft is preserved.
- **Dependencies:** None

### QA-21 – Extend accessibility verification to all screens

- **Requirements:** R73
- **Implementation under test:** `e2e/tests/accessibility.spec.ts`
- **Existing coverage:** `e2e/tests/accessibility.spec.ts` covers only guest Join, Chat and Menu.
- **Uncovered scenarios:** Other screens have no automated or manual accessibility checks.
- **Required test type:** Extend automated accessibility e2e; manual keyboard and screen-reader pass.
- **Evidence:** committed tests and a passing run on the audited commit or later; a manual test record listing device, OS, browser version, date and result per case.
- **Expected results:**
  - Given each screen, when navigated by keyboard, then every control is reachable with visible focus.
  - Given each preset theme, when rendered, then text meets contrast requirements.
  - Given an allergy warning on a station tablet, when viewed from two metres, then it is readable.
- **Dependencies:** IMP-79

### QA-22 – Verify theme selection and restaurant switching

- **Requirements:** R71
- **Implementation under test:** `apps/manager-console/src/ThemeSettings.tsx`; `apps/manager-console/src/useRestaurantTheme.ts`; `packages/i18n/src/ThemeProvider.tsx`
- **Existing coverage:** E2E 32 sets the palette through the backend. `packages/i18n/src/ThemeProvider.tsx:70` caches the last palette.
- **Uncovered scenarios:** Saving from the owner UI and switching restaurants are unverified.
- **Required test type:** UI e2e and component tests.
- **Evidence:** committed tests and a passing run on the audited commit or later.
- **Expected results:**
  - Given the owner saves a theme, when guest and station screens are open, then they adopt it.
  - Given an owner switches restaurants, when the second loads, then only its palette is used.
  - Given a save fails, when the error appears, then the previous theme is restored.
- **Dependencies:** None

## Manual device verification

| Area | Devices | Story |
|---|---|---|
| QR and NFC scanning, audio unlock | iOS Safari, Android Chrome | QA-04 |
| Push-to-talk and mute | iOS Safari, Android Chrome | QA-05 |
| Kiosk, Wake Lock and chimes | Android tablet | QA-14 |
| Web Push | Android and iOS installed PWA | BLK-04 |
| Responsive layout | Phone and tablet | QA-20 |
| Accessibility and allergy readability | Keyboard, screen reader, station tablet | QA-21 |

No physical-device results are recorded in `docs/qa/MANUAL_QA_CHECKLIST.md`.

## External integration verification

| Integration | Current evidence | Needed | Story |
|---|---|---|---|
| PayPlus (optional, deferred) | Synthetic responses only | Sandbox approval, decline, cancellation and timeout before PayPlus activation; not required for V1 | BLK-03 (deferred) |
| Gemini AI waiter | Offline evaluation matrix | Live-model evaluation | QA-06 |
| Firebase Cloud Messaging | Unit tests | Real push delivery | BLK-04 |
| Cloud Scheduler cleanup | Emulator tests | Deployed job run | BLK-02 |
| Email invitations | None | Delivery to a test inbox | BLK-01 |
| Deployed Firebase staging | Placeholder suite | Staging acceptance journeys | BLK-05 |
