# GAIA V1.2 Audit Summary

Original audit date: 29 December 2026. Original audited commit: `10af1f0` (27 December 2026), clean working tree.
Specification: `docs/blueprint/GAIA_Simple_Spec_v1.2.pdf` (61 pages, 14 December 2026).
Revision: updated 29 December 2026 for the approved multi-restaurant architecture, the R21 drink timing decision and optional PayPlus.
Working baseline: GitHub commit `fe3021020c71ccab5ab5487baf29e9fc8e75727a` plus local changes through IMP-61. Earlier package verification and audit evidence retain their historical scope.

V1 status: 67 of 82 implementation stories passed focused checks (81.7%); 15 remain open. Six of 25 QA-only stories passed locally; 19 remain open. IMP-49 and BLK-03 are deferred until PayPlus activation and excluded from V1 totals.

Earlier package verification through IMP-54: 67 focused tests passed (41 guest UI, 2 manager and runner UI, 18 standalone server and 6 Firestore emulator). Guest-web and manager-console TypeScript checks passed. Full regression, browser acceptance, physical-device checks and deployment remain pending.

## Local changes on fe30210

- IMP-04 and IMP-06 passed focused checks for tenant identifiers and owner audit history.
- IMP-24 passed focused checks for live menu and bill updates, including payment blocking on reconnect.
- IMP-25 passed focused checks for localized allergen selection, visit-only free text and voice search filters.

- QA-24 passed locally. Edge Playwright passed against local Auth, Firestore and Functions on fe30210 plus local changes. Four isolated browser contexts in `e2e/tests/qa-24.spec.ts` verified one cash payment from Dana covering Ben. Dana, Ben after reconnect and Cara on Menu each received one notice. A separate table received none. Refresh produced no duplicate. Hebrew and Arabic notices were localized and right-to-left. Six related guest component checks passed. Commit verification remains pending.

- QA-23 passed locally. Edge Playwright passed against local Auth, Firestore and Functions on fe30210 plus local changes. All three journeys in `e2e/tests/qa-23.spec.ts` passed. Cash settled with no configuration. The owner Settings form saved PayPlus ON and OFF. The guest saw the sandbox card only when enabled, cash remained available, and the backend rejected direct checkout when disabled. Focused Firestore rules covered the full Settings payload, malformed values and unauthorized writes. Synthetic PayPlus integration checks passed. See [QA-23 defect](../qa/QA-23-owner-settings-defect.md). Commit verification remains pending.

- IMP-60, IMP-59 and IMP-61 passed focused checks for manager-only payment incidents, linked drink handling, recalled pickups and reopening paid visits before clearing. QA-15 and QA-25 remain open.

## Changes on 136027f

- **Guest entry and chat (IMP-09 to IMP-14).** Closed visits show a read-only payment summary. Closed tables retry previews every five seconds. Guests see localized errors, translated menu labels, context-sensitive quick replies and corrected chat order statuses.
- **Gaia and privacy (IMP-18 to IMP-20).** Gaia identifies as an AI assistant, uses verified menu facts for recommendations and answers restaurant questions with a scoped FAQ fallback. The chat notice reflects the effective transcript policy.
- **Menu and ordering (IMP-23, IMP-26, IMP-27).** Search spans categories. The cart bar totals unsent items only. Review separates locked items from editable drafts and Bill displays the shared balance. Submission failures retain the draft and retry key.
- **Approvals and table view (IMP-33 to IMP-35).** Explicit alcohol settings take precedence. Large quantities require renewed confirmation after changes. Shared submissions count for their sender. Approval and timing badges are visible, and the nudge is limited to one per visit and diner in the same tab.
- **Payments (IMP-51 to IMP-54).** Existing cash requests remain collectible after cash is disabled. Managers can reverse earlier payments with an audited reason. Failure alerts follow affected quantities and shares. Gaia adds one goodbye per settled payment for the payer and covered diners.

## Guest entry and voice on eeed675

- **IMP-07** The server rejects missing and blank names. The join form retains the typed name on retry and displays a localized capacity message. JoinTableScreen, tableSession and seating tests cover capacity, retries and duplicate joins.
- **IMP-08** A verified participant resumes the open visit with the saved name and language. Language selection writes immediately via setGuestLanguage. The next click primes playback. JoinTableScreen, GuestExperience and tableSession tests cover resumption and language changes. E2E 28 and 33–35 and physical-device playback remain open.
- **IMP-15** Gemini waits for guest speech. Microphone denial rejects startup, restores typing and allows retry. geminiLive and GuestExperience.voiceTurn tests cover denial and recovery. Live first-hold and release behavior still require device checks.

## Stock, ordering, drink timing and settlement on eeed675

- **IMP-21** Orders decrement every applicable item and branch limit in one transaction. The lower limit governs availability. Depletion writes a timestamp and one branch audit event. Manual stock-out events use the source update time. Both last-unit races admitted one order.
- **IMP-22** Guest, staff and Gaia paths accept BUSY and block PAUSED, CLOSED and disabled ordering. Staff entry and the live voice cart use the same availability check as submission.
- **IMP-28** Personal and shared lines in one submission can link to the same course. A mixed card releases its linked drink regardless of task order. Voiding the only main cancels its unstarted drink and updates the bill. Another guest’s course leaves the drink held.
- **IMP-29** A natural typed answer can set one drink’s timing. A bare choice with multiple unresolved drinks prompts for the drink. Negated and uncertain answers leave the timing unchanged.
- **IMP-41** Approvals and Floor show the remake price including applicable options. Paid or reserved dishes cannot be waived. A closed seat cannot be charged twice. The visit stays open until pricing is decided.
- **IMP-48** A paid visit moves to Needs clearing when a correction settles the balance and preparation has finished. An entirely comped visit with no payment remains eligible for manual closure.
- **QA-08** Edge verified guest timing through the Bar in Hebrew and English, available choices, the stale-course message and cart retention. Screenshots use Playwright test output. Four cases passed in the initial run and the Bar case passed after correcting its language assertion.

## Owner menu editing on eeed675

- **IMP-69** Owners can edit dish details and modifier options. Category changes stay within the same restaurant and menu. Existing option IDs are preserved. The guest menu and new orders use the updated values, while submitted orders retain their original prices.
- **IMP-70** Creation and editing use predefined allergen choices, dietary toggles and a fixed course list. Legacy values are visible and retained until explicitly corrected.

## Guest service and complaints on eeed675

- **IMP-40** Chat and finalized voice transcripts recognize tested service, complaint and cash phrases across six languages. Cash opens review of the guest share. Retries reuse the event key. Long complaint notes retain the beginning and end within 240 characters.
- **IMP-42** The sheet offers enabled services and Something else. Complaints follow configured station routing and remain in Approvals after closure until acknowledged. Deployment requires the serviceRequests collection-group index in firestore.indexes.json.
- **QA-12** Both Edge journeys passed locally. The guest saw Done after runner completion. A cold-dish complaint reached Runners, Approvals and Kitchen, and charging twice updated the guest bill to 64 ILS.

## Payment selection on eeed675

- **IMP-47** Selected items go directly to payment. The guest reservation action and public creation callable were removed. Existing holds can still be cancelled. Hosted payment reservations remain internal.
- **IMP-50** Pay for others selects all available units and shares for a diner. Cash-only bills open the Pay step from Pay remaining balance. A paid share offers View receipt when payment details are available. A new payable order restores Pay my share.

## Overall assessment

The nine P0 stories have focused test evidence. Pilot readiness still requires regression, browser acceptance and deployment checks. The requirement counts below describe the original audit.

## Baseline requirement status

Requirements tracked: **80** (R01-R78, R80, R81). Mandatory V1 requirements: **79**. R81 (PayPlus) is OPTIONAL_DEFERRED and excluded from the mandatory count. R79 is excluded as out of scope.

| Classification | Count | Share of mandatory V1 |
|---|---|---|
| IMPLEMENTED_AND_VERIFIED | 3 | 3.8% |
| IMPLEMENTED_TESTS_MISSING | 1 | 1.3% |
| IMPLEMENTED_TESTS_INCOMPLETE | 10 | 12.7% |
| PARTIALLY_IMPLEMENTED | 64 | 81.0% |
| NOT_IMPLEMENTED | 0 | 0.0% |
| BLOCKED | 1 | 1.3% |
| NEEDS_PRODUCT_CLARIFICATION | 0 | 0.0% |
| OPTIONAL_DEFERRED | 1 | excluded |

## Baseline readiness

- **Implementation readiness:** 14 of 79 mandatory V1 requirements (17.7%) are fully implemented in code.
- **Verified readiness:** 3 of 79 mandatory V1 requirements (3.8%) are implemented and sufficiently verified.

PARTIALLY_IMPLEMENTED covers any requirement with remaining implementation work, including those where most behavior already works. These figures are unweighted counts and are not comparable with the weighted percentages in earlier reports.

## Multi-restaurant architecture

One Firebase project supports multiple independent restaurants. The initial pilot starts with one restaurant, which does not change this architecture. Restaurant-level isolation and authorization are mandatory V1 requirements across Firestore Security Rules, Cloud Functions, callables and queries. Owner and Shift Manager permissions are scoped to their authorized restaurant, and only an approved platform-level role may act across restaurants. IMP-01 (P0) fixes cross-restaurant staff changes and has passed focused local tests, and QA-01 adds cross-restaurant negative tests with at least two restaurants in the same project.

## Payment scope for V1

1. **Core V1 payment requirements (mandatory):** R38 shared bill and table-wide payment notifications, R39 payment selection, R40 payment locks, R41 payment configuration, R42 cash collection, R43 cash correction, R44 Demo Card in demo/test environments, R45 payment recovery, R46 receipt and goodbye, and R47 paid-to-clear lifecycle. Cash is the mandatory real payment method and works without PayPlus. The default-OFF PayPlus toggle (IMP-82) and its verification (QA-23) are also mandatory V1 work.
2. **Preserved PayPlus implementation:** the existing hosted checkout, signed webhook, reconciliation, owner setting, report handling, payment-provider abstractions, configuration and tests stay in place. The preserved implementation is PARTIALLY_IMPLEMENTED and has not been verified with the provider.
3. **Deferred PayPlus activation (OPTIONAL_DEFERRED):** R81 provider integration, sandbox validation and safe release of unpaid reservations (BLK-03), and return navigation (IMP-49). Missing PayPlus credentials or sandbox access do not block V1.

**Feature toggle (required behavior, IMP-82):** the existing `restaurants.payplusPaymentsEnabled` flag, which must default to OFF. The backend enforces it through `payplusRestaurantEnabled` together with the server configuration gate `payplusEnabled`. `getGuestTableBill` hides PayPlus when it is OFF, and `createItemPaymentAccount` and `hostedCheckout` reject new PayPlus checkouts. The owner setting in `AdminSettings.tsx` and the default in `management.ts` follow the same OFF default. Payments already issued before the toggle was turned OFF can still be settled by the webhook and reconciliation. Cash uses its own `cashPaymentsEnabled` setting.

## Local story status
Earlier runs on prior working trees:

Local unit and type checks passed. The IMP-02 integration run passed all 57 security and 660 Functions tests without skips. The full browser rerun was blocked by unavailable emulator ports. Local Edge component checks passed for IMP-02, IMP-05 and IMP-46. Full acceptance remains open.

- Local batch on e1b303ce passed 257 manager tests, manager type checking and two targeted Firestore integration cases. All six Playwright cases in e2e/tests/qa-16.spec.ts passed in Edge against the local Auth, Firestore and Functions emulators and both Vite apps on e1b303ce with the working-tree changes. The cases cover two areas, guest stock, edit, void, comp and the closed seat report. The run took 1.3 minutes.
- QA-09 passed locally. Five Edge Playwright cases passed against local Auth, Firestore and Functions and both apps. They cover Kitchen allergy identities, repeat alcohol rejection and visit reset, mixed quantities, safe Chat alternatives and reminders at 4, 5 and 10 minutes followed by resolution.
- 60 of 82 implementation stories passed focused checks (73.2%). Full acceptance remains open.
- 22 mandatory implementation stories remain open. No story is marked fully verified by this update. The full Definition of Done includes regression and browser checks.
- See QA coverage for the local run and outstanding evidence.

## Backlog size

Mandatory V1 stories:

| Kind | Count |
|---|---|
| Implementation stories | 82 |
| QA-only stories | 25 total, 6 passed locally and 19 open |
| Blocked stories | 4 |
| Clarification items | 6 |
| Total | 117 |

Deferred until PayPlus activation: BLK-03 (Blocked, P0 at activation) and IMP-49 (Implementation, P1 at activation). These are retained and excluded from the V1 counts. All retained stories: 119.

| Priority | Implementation | QA-only | Blocked | Clarification | Total |
|---|---|---|---|---|---|
| P0 | 9 | 0 | 0 | 0 | 9 |
| P1 | 23 | 9 | 2 | 0 | 34 |
| P2 | 44 | 15 | 2 | 3 | 64 |
| P3 | 6 | 1 | 0 | 3 | 10 |

## Critical risks

- **IMP-01 Scope staff role and access changes to the current restaurant (FOCUSED_QA_PASSED).** On the audited commit, an owner of restaurant A could demote or deactivate a user who is also the sole owner of restaurant B, and the staff list disclosed the other restaurant IDs of that account. The working tree now scopes staff changes and the staff list to one restaurant. Focused local tests passed. Full acceptance is pending.
- **IMP-38 Preserve allergy details and render remakes as their own cards (FOCUSED_QA_PASSED).** On the audited commit, remakes lost free-text allergy context and rendered incorrectly. Remakes now keep the approved allergy context and appear as their own cards. Focused tests pass; full-system regression is pending.
- **IMP-39 Fix twice-charged remake lines (FOCUSED_QA_PASSED).** On the audited commit, the new remake line inherited stale payment state on its modifiers. That line and its options now start unpaid. Focused tests pass; full-system regression is pending.
- **IMP-43 Allocate manual cash payments to items and make retries idempotent (FOCUSED_QA_PASSED).** On the audited commit, partial manual cash left items payable and a retry could record cash twice. Manual cash is now allocated and a retry reuses the key. Focused tests pass; full-system regression is pending.
- **IMP-44 Allow payment of a partially voided shared dish (FOCUSED_QA_PASSED).** On the audited commit, a partially voided shared line could never be paid. Shares are now charged on the remaining quantity. Focused tests pass; full-system regression is pending.
- **IMP-45 Remove the unrecoverable whole-table closure with a balance (FOCUSED_QA_PASSED).** On the audited commit, a table closed this way could never be cleared and active tasks were left behind. This closure is now rejected and tables already stuck can be recovered. Recovery is for the `Shift Manager` only; `Platform Admin` is not authorized for exceptional recovery. Focused tests pass; full-system regression is pending.
- **IMP-55 Show every item on the station it is routed to (FOCUSED_QA_PASSED).** On the audited commit, visibility depended on station names and item types instead of the configured station. Boards now follow the routed station and its stored type. Focused local tests passed. Full acceptance is pending.
- **IMP-64 Fix quantity handling in edit and void (FOCUSED_QA_PASSED).** On the audited commit, station quantities diverged from the bill and repeated edits reduced again. These quantities are now aligned and corrections are idempotent. Focused tests pass; full-system regression is pending.
- **IMP-65 Close the unpaid remainder of a guest who paid earlier (FOCUSED_QA_PASSED).** On the audited commit, closure failed after an earlier payment and closed guests could add new debt. Closure now writes off only the unpaid remainder and blocks new debt for closed seats. Closure is financial only, preparation tasks remain unchanged and explicit Void is separate. Focused tests pass; full-system regression is pending.
- **IMP-66 (FOCUSED_QA_PASSED).** The manager serves the selected versioned ready batch. A retry leaves one audit record and no duplicate runner work.
- **IMP-67 (FOCUSED_QA_PASSED).** The map shows alert types, guest dishes and preparation states. The station list shows connectivity and opens individual boards. Menu stock uses Hide.
- **IMP-68 (FOCUSED_QA_PASSED).** Each correction requires its own reason. Seat closure shows the guest and unpaid balance, and the server rejects a changed balance. Cancellation sends no mutation.
- **IMP-30 (FOCUSED_QA_PASSED).** Station reads allow PENDING, IN_PROGRESS, READY and SERVED. Managers retain HELD access. Firestore tests verify rejection of held reads and visibility after release.
- **IMP-31 (FOCUSED_QA_PASSED).** The bill resolves menu IDs from the task or the original order line and includes the viewer’s own visit-wide allergy context. Alternatives exclude declared allergens and unknown disclosures. Legacy requiresManagerApproval alone no longer holds orders.
- **IMP-32 (FOCUSED_QA_PASSED).** The console uses server reminder ordinals for the configured interval. The manager and guest notices refresh at each new interval and clear after a decision.
- **Limited end-to-end evidence.** Most e2e tests call backend functions directly, CI skips the emulator-backed backend tests, and no physical-device or staging results exist.

## Recommended execution order

1. **Focused checks passed, pending full acceptance:** IMP-01, IMP-02, IMP-03, IMP-05, IMP-07, IMP-08, IMP-09, IMP-10, IMP-11, IMP-12, IMP-13, IMP-14, IMP-15, IMP-16, IMP-17, IMP-18, IMP-19, IMP-20, IMP-21, IMP-22, IMP-23, IMP-26, IMP-27, IMP-28, IMP-29, IMP-30, IMP-31, IMP-32, IMP-33, IMP-34, IMP-35, IMP-38, IMP-39, IMP-40, IMP-41, IMP-42, IMP-43, IMP-44, IMP-45, IMP-46, IMP-47, IMP-48, IMP-50, IMP-51, IMP-52, IMP-53, IMP-54, IMP-55, IMP-56, IMP-57, IMP-64, IMP-65, IMP-66, IMP-67, IMP-68, IMP-69, IMP-70, IMP-77, IMP-82, IMP-83.
2. **Resolve product clarifications in parallel with the first fixes:** CLR-01, CLR-03, CLR-04, CLR-05, CLR-06, CLR-07.
3. **Secure cross-restaurant isolation:** complete QA-01.
4. **Fix P0 payment integrity and balance correctness:** complete full-system regression and the Definition of Done for IMP-43, IMP-44, IMP-65, IMP-45 and IMP-64.
5. **Fix P0 allergy and remake correctness:** complete full-system regression and the Definition of Done for IMP-38 and IMP-39.
6. **Fix P0 station routing and order visibility:** verify the rendered tablets in QA-15.
7. **Bring the full test suite into CI:** QA-19.
8. **P1 implementation prerequisites:** IMP-18 and IMP-53 passed focused checks. Continue with the related verification.
9. **Run P1 verification:** QA-05, QA-06, QA-13, QA-14.
10. **Deliver P2 implementation and verification:** QA-02, QA-03, QA-04, QA-07, IMP-36, IMP-37, QA-10, QA-11, IMP-58, IMP-62, QA-15, QA-25, IMP-71, IMP-72, IMP-73, IMP-74, IMP-75, IMP-76, QA-17, IMP-78, QA-18, IMP-79, IMP-80, IMP-81, QA-20, QA-21.
11. **Finish P3 items:** IMP-63, QA-22.
12. **Complete blocked work as each external dependency becomes available (start arranging these now):** BLK-01, BLK-02, BLK-04, BLK-05.
13. **Before activating PayPlus (outside V1):** BLK-03, IMP-49.

Within each phase, follow the dependencies listed on each story. V1 is completed with the PayPlus toggle OFF and cash as the mandatory payment method. Phase 13 does not gate V1.

## Evidence and limits

- Findings come from reading the current source and running the suites listed in `GAIA_V1.2_QA_COVERAGE.md`.
- Earlier completion claims in `docs/product/` were not reused.
- Requirements R62 and R81 could not be fully assessed: R62 needs external configuration, and R81 is deferred until PayPlus activation.
- Live AI behavior, real devices, PayPlus and Web Push were not exercised.
- IMP-02 is FOCUSED_QA_PASSED. Owners can open their branch console with the same five tabs and floor map as shift managers. Unpaid closure stays restricted. Local console, navigation and server authorization checks passed.
- IMP-03 is FOCUSED_QA_PASSED. Firestore rules tests cover owner write denials, weekly hours, valid stock changes, extra field rejection and inherited preparation times. Station link replacement is owner-only. Corrected the stock field allowlist in firestore.rules.
- IMP-05 is FOCUSED_QA_PASSED. The console waits for server-confirmed staff access, reacts to role, branch and membership changes and clears push registrations on revocation. A listener failure or initial timeout pauses the console and offers recovery. Nine component tests and local Edge checks in Hebrew and English passed. Platform Admin sessions remain outside this listener. Real staff lifecycle acceptance remains in QA-02.
- IMP-55 is FOCUSED_QA_PASSED. Custom Kitchen and Bar drink routing and Ready passed in phoneFloor.test.js. StationPairing and usePreparationFeed tests cover type selection and displayed routing. Tablet acceptance remains in QA-15.
- IMP-46 is FOCUSED_QA_PASSED. Payment notifications persist across refreshes and disappear on reversal. Unattributed paid rows show unavailable details. Partial payments use the server paid quantity. English and Hebrew Edge checks with simulated data passed. QA-24 passed locally with four browser contexts.
- IMP-56 is FOCUSED_QA_PASSED. All three previous handoff failures now pass as ordinary assertions. The feed retains the newest version for up to one second, expires cancellations and suppresses stale history. The allergy disclosure subscription and deployed indexes still need verification.
- IMP-57 is FOCUSED_QA_PASSED. A seated guest who reloads the original URL resumes the moved visit, and open service and cash runner jobs show the Moved badge. No index or rules changes. Modified files: `functions/seating.js`, `functions/tableSession.js`, `functions/phoneFloor.js`, `apps/guest-web/src/entryFlow.ts`, `apps/guest-web/src/firebaseGuest.ts`, `apps/guest-web/src/JoinTableScreen.tsx` and `apps/manager-console/src/runnerJobs.ts`. Focused QA: 17 new tests passed, including one Hebrew and English browser test, and 37 related existing tests passed. Privacy checks found no exposure of another guest's visit. Performance risk: each preview and each resume from an unseated phone reads every open visit in the branch.
- IMP-16 is FOCUSED_QA_PASSED. Gaia replies carry an HMAC proof bound to the guest and visit, so speech works without stored transcripts. Live voice is refused when restaurant AI is off and receives this guest's earlier typed turns. No new transcript is stored. Modified files: `functions/guestVoiceTurn.js`, `functions/guestExperience.js`, `functions/providers/realtime/gemini.js`, `apps/guest-web/src/firebaseGuest.ts` and `apps/guest-web/src/useGuestChatVoice.ts`. Focused QA retest of `7e1ebea`: 26 acceptance tests, 2 shared IMP-16/17 tests, 3 related live-tool tests and E2E 44 and 45 passed. `executeGuestLiveVoiceTool` rechecks the restaurant's `aiConfig.enabled` on every tool call and refuses with `AI_DISABLED` when it is off, and transcript privacy held with storage off. Known limitations: the same guest can replay a proof for 5 minutes, a reload drops the context with retention off, and an open live session stays connected after AI is disabled.
- IMP-17 is FOCUSED_QA_PASSED. The read-only `get_submitted_order_status` tool reports this guest's own and shared submitted dishes from `orders` and `preparationTasks` as Sent, Waiting for approval, Ready or Served, and says when status cannot be verified. Modified files: `functions/guestOrderStatus.js` (new), `functions/agent/orderStatus.js` (new), `functions/agent/tools.js`, `functions/agent/provider.js`, `functions/agent/safety.js`, `functions/providers/agent/gemini.js`, `functions/providers/realtime/gemini.js`, `functions/guestExperience.js`, `functions/guestLiveCart.js`. Focused QA retest of `7e1ebea`: 51 acceptance tests and 2 shared IMP-16/17 tests passed. The snapshot-consistency and global 800-task limit fixes passed. A change after the final read still returns a verified, briefly stale but consistent result. A 70-dish lookup rose from 146 to 277 reads (+89.7%). That retest found the F4 defect: on unrecognized phrasing an unsupported model status claim could reach the guest as grounded, even after the status tool ran, failed or timed out. A developer fix in `functions/agent/orderStatusPolicy.js` (new), `functions/agent/safety.js`, `functions/agent/evidenceRecovery.js` and `functions/guestExperience.js` now answers typed turns from the status tool's own result or the localized cannot-verify reply, whatever evidence the model cites. Live voice status questions are routed in the browser by `functions/agent/liveOrderStatus.js` (new), `packages/ai-providers/src/geminiLive.ts` and `apps/guest-web/src/firebaseGuest.ts` to that typed-chat flow, and only its signed reply is played. The local retest passed F4, F10 and E5. Live-model evaluation remains in QA-06.

## Focused QA: payment integrity stories

FOCUSED_QA_PASSED means the focused tests for the story pass. No story is fully verified.

| Story | Implementation status | Tests added | Tests passed | Tests failed | Acceptance criteria not covered | Environment limitations |
|---|---|---|---|---|---|---|
| IMP-43 | Implemented; over-balance selection fixed during QA | 13 | 13 new, 14 existing | 0 (1 before the fix) | None | Firestore emulator; jsdom with mocked callables |
| IMP-44 | Implemented | 10 | 10 new, 3 existing | 0 | None | Firestore emulator; guest UI not exercised |
| IMP-65 | Implemented; financial only, preparation tasks unchanged, explicit Void separate | 10 | 10 new, 5 existing | 0 | None of the listed criteria | Firestore emulator; one race per run; jsdom |
| IMP-45 | Implemented; recovery for Shift Manager only, Platform Admin not authorized | 6 | 6 new, 5 existing | 0 | None of the listed criteria | Fixture-created stuck tables; Firestore emulator; jsdom |
| IMP-64 | Implemented | 6 | 6 new, 4 existing | 0 | None | Firestore emulator; jsdom with mocked callables |

- **Integration scenarios:** A (partial void, partial cash and final settlement), B (paid round then seat closure), C (seat closure then recovery), D (edit then partial void) and E (lost-response retry) passed. B and C were rerun and passed after the IMP-45 and IMP-65 decisions and are included in those stories' related existing counts.
- **Fixes from QA:** `functions/phoneFloor.js` rejects a partial manual cash selection above the remaining balance and checks held items before rejecting option selections. `apps/manager-console/src/FloorCashForm.tsx` blocks the same over-balance selection.
- **Approved decisions:** IMP-45 exceptional recovery is for the `Shift Manager` only, and `Platform Admin` is not authorized. IMP-65 unpaid-seat closure is financial only, preparation tasks remain unchanged and explicit Void is separate.
- **Open decisions:** whether Platform Admins may use Close unpaid seat itself, which they still can.
- **Remaining risks:** guest payment paths still cap a selection at the remaining balance; unresolved console attempts are kept only in the same tab; a full void still cancels served tasks; Void is unavailable on a line after seat closure writes it off, so staff must void before closing the seat to stop preparation from the console.

**Full-system regression testing:** not run. The full unit, integration, security and e2e suites and the Hebrew and English browser check remain open.

## Focused QA: IMP-38 remakes

| Story | Implementation status | Tests added | Tests passed | Tests failed | Acceptance criteria not covered | Environment limitations |
|---|---|---|---|---|---|---|
| IMP-38 | Implemented; FOCUSED_QA_PASSED | 19 | 19 new, 41 existing | 0 | None | Firestore emulator; jsdom with mocked Firebase |

- **Remaining risks:** remakes created before this change keep their missing allergy context, and Functions and the console must be released together.
- **Full-system regression testing:** not run.

## Focused QA: IMP-39 twice-charged remakes

| Story | Implementation status | Tests added | Tests passed | Tests failed | Acceptance criteria not covered | Environment limitations |
|---|---|---|---|---|---|---|
| IMP-39 | Implemented; FOCUSED_QA_PASSED | 10 | 10 new, 44 existing | 0 | None | Firestore emulator; demo card checkout |

- **Remaining risks:** remake lines created before this change are not repaired. A remake can still be priced after a full void has cancelled its tasks.
- **Full-system regression testing:** not run.

## Changes in this revision

| Item | Before | After | Reason |
|---|---|---|---|
| IMP-01 | P2 | P0 | The approved architecture is multi-restaurant within one Firebase project, and an owner of one restaurant can remove another restaurant's owner. |
| R21 | NEEDS_PRODUCT_CLARIFICATION | IMPLEMENTED_TESTS_INCOMPLETE | The product owner approved filtering timing options by existing courses, and IMP-83 was implemented in the working tree. QA-08 passed locally on the later eeed675 working tree. |
| CLR-02 | P1, Open | Resolved and removed | Replaced by the approved R21 decision. |
| IMP-83 | none | P1, implemented in working tree | Implements the approved R21 decision. |

QA-01 now includes cross-restaurant negative tests for rules, callables and queries and depends on IMP-01. QA-02 again depends on IMP-01. QA-08 covers the approved R21 behavior. The PayPlus decision is unchanged: R81 remains OPTIONAL_DEFERRED, and BLK-03 and IMP-49 remain deferred.

### Previous revision: optional PayPlus

| Item | Before | After | Reason |
|---|---|---|---|
| R81 PayPlus | BLOCKED | OPTIONAL_DEFERRED (preserved implementation PARTIALLY_IMPLEMENTED) | Product decision that PayPlus is optional for V1. |
| BLK-03 | P0, Blocked | Deferred, P0 at activation | Sandbox validation and reservation release are needed only before PayPlus activation. |
| IMP-49 | P1, Open | Deferred, P1 at activation | PayPlus return navigation is needed only before PayPlus activation. |
| IMP-01 | P0 | P2 | The scenario requires several restaurants in one Firebase project, which the approved one-project-per-restaurant model excludes. Retained as a defensive guard. |
| IMP-82 | none | P1, Open | Mandatory default-OFF PayPlus toggle with backend enforcement. |
| QA-23 | none | P1, FOCUSED_QA_PASSED | Mandatory verification of the toggle and cash independence. Local owner save, guest methods and cash independence passed. |
| QA-24 | none | P1, FOCUSED_QA_PASSED | Dedicated verification of the approved R38 table-wide payment notifications. |
| QA-25 | none | P2, Open | Rendered verification of the approved R57 clearing Undo boundary. |

R38, R57 and R21 keep their classifications. QA-02 no longer depends on IMP-01. R38 now states the expandable cards and the table-wide notification decision separately. R57 records the approved clearing Undo boundary. R21 states the exact unresolved drink-timing decision.
