# GAIA V1.2 Audit Summary

Audit date: 29 December 2026. Audited commit: `10af1f0` (27 December 2026), clean working tree.
Specification: `docs/blueprint/GAIA_Simple_Spec_v1.2.pdf` (61 pages, 14 December 2026).
Revision: updated 29 December 2026 for the approved multi-restaurant architecture, the R21 drink timing decision and optional PayPlus.

## Overall assessment

The core guest, ordering, station and cash flows exist and the automated suites pass. Most requirements still have identifiable gaps, and several defects affect money, allergy safety and station routing. The product is not ready for a pilot until the P0 items are fixed.

## Requirement status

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

## Readiness

- **Implementation readiness:** 14 of 79 mandatory V1 requirements (17.7%) are fully implemented in code.
- **Verified readiness:** 3 of 79 mandatory V1 requirements (3.8%) are implemented and sufficiently verified.

PARTIALLY_IMPLEMENTED covers any requirement with remaining implementation work, including those where most behavior already works. These figures are unweighted counts and are not comparable with the weighted percentages in earlier reports.

## Multi-restaurant architecture

One Firebase project supports multiple independent restaurants. The initial pilot starts with one restaurant, which does not change this architecture. Restaurant-level isolation and authorization are mandatory V1 requirements across Firestore Security Rules, Cloud Functions, callables and queries. Owner and Shift Manager permissions are scoped to their authorized restaurant, and only an approved platform-level role may act across restaurants. IMP-01 (P0) fixes cross-restaurant staff changes and is IMPLEMENTED_NOT_TESTED in the working tree, and QA-01 adds cross-restaurant negative tests with at least two restaurants in the same project.

## Payment scope for V1

1. **Core V1 payment requirements (mandatory):** R38 shared bill and table-wide payment notifications, R39 payment selection, R40 payment locks, R41 payment configuration, R42 cash collection, R43 cash correction, R44 Demo Card in demo/test environments, R45 payment recovery, R46 receipt and goodbye, and R47 paid-to-clear lifecycle. Cash is the mandatory real payment method and works without PayPlus. The default-OFF PayPlus toggle (IMP-82) and its verification (QA-23) are also mandatory V1 work.
2. **Preserved PayPlus implementation:** the existing hosted checkout, signed webhook, reconciliation, owner setting, report handling, payment-provider abstractions, configuration and tests stay in place. The preserved implementation is PARTIALLY_IMPLEMENTED and has not been verified with the provider.
3. **Deferred PayPlus activation (OPTIONAL_DEFERRED):** R81 provider integration, sandbox validation and safe release of unpaid reservations (BLK-03), and return navigation (IMP-49). Missing PayPlus credentials or sandbox access do not block V1.

**Feature toggle (required behavior, IMP-82):** the existing `restaurants.payplusPaymentsEnabled` flag, which must default to OFF. The backend enforces it through `payplusRestaurantEnabled` together with the server configuration gate `payplusEnabled`. `getGuestTableBill` hides PayPlus when it is OFF, and `createItemPaymentAccount` and `hostedCheckout` reject new PayPlus checkouts. The owner setting in `AdminSettings.tsx` and the default in `management.ts` follow the same OFF default. Payments already issued before the toggle was turned OFF can still be settled by the webhook and reconciliation. Cash uses its own `cashPaymentsEnabled` setting.

## Backlog size

Mandatory V1 stories:

| Kind | Count |
|---|---|
| Implementation stories | 82 |
| QA-only stories | 25 |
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

- **IMP-01 Scope staff role and access changes to the current restaurant (IMPLEMENTED_NOT_TESTED).** On the audited commit, an owner of restaurant A could demote or deactivate a user who is also the sole owner of restaurant B, and the staff list disclosed the other restaurant IDs of that account. The working tree now scopes staff changes and the staff list to one restaurant. This change has not been tested.
- **IMP-38 Preserve allergy details and render remakes as their own cards (FOCUSED_QA_PASSED).** On the audited commit, remakes lost free-text allergy context and rendered incorrectly. Remakes now keep the approved allergy context and appear as their own cards. Focused tests pass; full-system regression is pending.
- **IMP-39 Fix twice-charged remake lines (FOCUSED_QA_PASSED).** On the audited commit, the new remake line inherited stale payment state on its modifiers. That line and its options now start unpaid. Focused tests pass; full-system regression is pending.
- **IMP-43 Allocate manual cash payments to items and make retries idempotent (FOCUSED_QA_PASSED).** On the audited commit, partial manual cash left items payable and a retry could record cash twice. Manual cash is now allocated and a retry reuses the key. Focused tests pass; full-system regression is pending.
- **IMP-44 Allow payment of a partially voided shared dish (FOCUSED_QA_PASSED).** On the audited commit, a partially voided shared line could never be paid. Shares are now charged on the remaining quantity. Focused tests pass; full-system regression is pending.
- **IMP-45 Remove the unrecoverable whole-table closure with a balance (FOCUSED_QA_PASSED).** On the audited commit, a table closed this way could never be cleared and active tasks were left behind. This closure is now rejected and tables already stuck can be recovered. Recovery is for the `Shift Manager` only; `Platform Admin` is not authorized for exceptional recovery. Focused tests pass; full-system regression is pending.
- **IMP-55 Show every item on the station it is routed to (IMPLEMENTED_NOT_TESTED).** On the audited commit, visibility depended on station names and item types instead of the configured station. Boards now follow the routed station and its stored type. This change has not been tested.
- **IMP-64 Fix quantity handling in edit and void (FOCUSED_QA_PASSED).** On the audited commit, station quantities diverged from the bill and repeated edits reduced again. These quantities are now aligned and corrections are idempotent. Focused tests pass; full-system regression is pending.
- **IMP-65 Close the unpaid remainder of a guest who paid earlier (FOCUSED_QA_PASSED).** On the audited commit, closure failed after an earlier payment and closed guests could add new debt. Closure now writes off only the unpaid remainder and blocks new debt for closed seats. Closure is financial only, preparation tasks remain unchanged and explicit Void is separate. Focused tests pass; full-system regression is pending.
- **Limited end-to-end evidence.** Most e2e tests call backend functions directly, CI skips the emulator-backed backend tests, and no physical-device or staging results exist.

## Recommended execution order

1. **Already implemented in the working tree, pending review:** IMP-83, IMP-01 (IMPLEMENTED_NOT_TESTED), IMP-03 (IMPLEMENTED_NOT_TESTED), IMP-05 (IMPLEMENTED_NOT_TESTED), IMP-43 (FOCUSED_QA_PASSED), IMP-44 (FOCUSED_QA_PASSED), IMP-65 (FOCUSED_QA_PASSED), IMP-45 (FOCUSED_QA_PASSED), IMP-64 (FOCUSED_QA_PASSED), IMP-38 (FOCUSED_QA_PASSED), IMP-39 (FOCUSED_QA_PASSED), IMP-55 (IMPLEMENTED_NOT_TESTED), IMP-46 (IMPLEMENTED_NOT_TESTED), IMP-56 (FOCUSED_QA_FAILED), IMP-57 (FOCUSED_QA_PASSED), IMP-16 (FOCUSED_QA_PASSED), IMP-17 (IMPLEMENTED_NOT_TESTED).
2. **Resolve product clarifications in parallel with the first fixes:** CLR-01, CLR-03, CLR-04, CLR-05, CLR-06, CLR-07.
3. **Secure cross-restaurant isolation:** verify IMP-01, QA-01.
4. **Fix P0 payment integrity and balance correctness:** complete full-system regression and the Definition of Done for IMP-43, IMP-44, IMP-65, IMP-45 and IMP-64.
5. **Fix P0 allergy and remake correctness:** complete full-system regression and the Definition of Done for IMP-38 and IMP-39.
6. **Fix P0 station routing and order visibility:** verify IMP-55.
7. **Bring the full test suite into CI:** QA-19.
8. **Complete P1 implementation work and the prerequisites of P1 verification:** IMP-02, verify IMP-03, IMP-15, verify IMP-17, IMP-21, IMP-22, IMP-28, IMP-30, IMP-31, IMP-40, IMP-41, verify IMP-46, IMP-47, IMP-48, IMP-82, fix IMP-56 transition defects, IMP-66, IMP-69, IMP-70, IMP-77, IMP-18, IMP-50, IMP-53, IMP-67, IMP-68.
9. **Run P1 verification:** QA-05, QA-06, QA-13, QA-23, QA-24, QA-14, QA-16.
10. **Deliver P2 implementation and verification:** IMP-04, verify IMP-05, IMP-06, QA-02, IMP-07, IMP-08, IMP-09, IMP-10, IMP-11, IMP-12, IMP-13, QA-03, QA-04, IMP-19, IMP-23, IMP-24, IMP-25, IMP-26, IMP-27, QA-07, IMP-29, QA-08, IMP-32, QA-09, IMP-35, IMP-36, IMP-37, QA-10, QA-11, IMP-42, QA-12, IMP-51, IMP-52, IMP-58, IMP-59, IMP-60, IMP-61, IMP-62, QA-15, QA-25, IMP-71, IMP-72, IMP-73, IMP-74, IMP-75, IMP-76, QA-17, IMP-78, QA-18, IMP-79, IMP-80, IMP-81, QA-20, QA-21.
11. **Finish P3 items:** IMP-14, IMP-20, IMP-33, IMP-34, IMP-54, IMP-63, QA-22.
12. **Complete blocked work as each external dependency becomes available (start arranging these now):** BLK-01, BLK-02, BLK-04, BLK-05.
13. **Before activating PayPlus (outside V1):** BLK-03, IMP-49.

Within each phase, follow the dependencies listed on each story. V1 is completed with the PayPlus toggle OFF and cash as the mandatory payment method. Phase 13 does not gate V1.

## Evidence and limits

- Findings come from reading the current source and running the suites listed in `GAIA_V1.2_QA_COVERAGE.md`.
- Earlier completion claims in `docs/product/` were not reused.
- Requirements R62 and R81 could not be fully assessed: R62 needs external configuration, and R81 is deferred until PayPlus activation.
- Live AI behavior, real devices, PayPlus and Web Push were not exercised.
- IMP-03 is IMPLEMENTED_NOT_TESTED in the working tree. It blocks direct Owner writes to `users`, removes `weeklyHours` from Shift Manager branch writes, limits Shift Manager `menuItemBranchSettings` writes to stock fields and restricts station-link replacement to the Owner. No tests or validation commands were run, and several existing tests still expect the previous behavior. Shift Managers can still disconnect station tablets.
- IMP-05 is IMPLEMENTED_NOT_TESTED in the working tree. The Manager Console watches the staff profile, re-routes or signs out when membership, role or active status changes, cleans up push, and pauses behind a recoverable error if the listener fails. Modified files: `apps/manager-console/src/App.tsx`, `apps/manager-console/src/profileRouting.ts`, `apps/manager-console/src/ControlDashboard.tsx` and `packages/firebase-data/src/management.ts`. No tests or validation commands were run. Platform Admin sessions are not watched, and offline changes apply after reconnection.
- IMP-55 is IMPLEMENTED_NOT_TESTED in the working tree. Preparation stations store an explicit `stationType`, boards show every item routed to a station, Ready uses the station's board type, and the combined manager view shows each item once. Legacy untyped stations keep their previous board type. Modified files: `functions/stationType.js` (new), `functions/phoneOrdering.js`, `functions/preparationCard.js`, `functions/phoneFloor.js`, `functions/stationDevices.js`, `packages/firebase-data/src/phoneWaiter.ts`, `apps/manager-console/src/stationTickets.ts`, `apps/manager-console/src/usePreparationFeed.ts`, `apps/manager-console/src/KitchenBoard.tsx`, `apps/manager-console/src/StationConsole.tsx` and `apps/manager-console/src/StationPairing.tsx`. Only typecheck was run, and one `StationPairing.test.tsx` case expects the previous create payload. Open boards pick up a changed station type after reload.
- IMP-46 is IMPLEMENTED_NOT_TESTED in the working tree. The shared bill treats written-off shares as non-payable, shows each line's own payer and method and each shared dish's amount and split count, announces every new payment in a refresh and identifies staff-recorded cash. Modified files: `apps/guest-web/src/guestBillSummary.ts`, `apps/guest-web/src/guestBillCards.ts`, `apps/guest-web/src/GuestDinerBill.tsx`, `apps/guest-web/src/GuestExperience.tsx`, `apps/guest-web/src/guestFlowLabels.ts`, `apps/guest-web/src/entryFlow.ts` and `apps/guest-web/src/GuestTableView.tsx`. Only typecheck was run. Paid lines without matching coverage show no payer or method.
- IMP-56 is FOCUSED_QA_FAILED. Station feeds subscribe to unfinished tasks, the Runner board adds 15 minutes of served history, and Approvals subscribes only to pending approvals and undecided remakes. Four `preparationTasks` indexes were added and rules are unchanged. Modified files: `apps/manager-console/src/usePreparationFeed.ts`, `apps/manager-console/src/KitchenBoard.tsx`, `apps/manager-console/src/ApprovalsBoard.tsx`, `apps/manager-console/src/preparationTasks.ts` and `firestore.indexes.json`. Focused QA: 24 of 27 new tests passed, including one browser test, and 44 related existing tests passed. The merge in `usePreparationFeed.ts` can briefly drop a task between the live and served listeners and can show an older version after the newer listener has dropped it. The `allergyDisclosures` query remains an open performance gap. Indexes must be deployed before the console.
- IMP-57 is FOCUSED_QA_PASSED. A seated guest who reloads the original URL resumes the moved visit, and open service and cash runner jobs show the Moved badge. No index or rules changes. Modified files: `functions/seating.js`, `functions/tableSession.js`, `functions/phoneFloor.js`, `apps/guest-web/src/entryFlow.ts`, `apps/guest-web/src/firebaseGuest.ts`, `apps/guest-web/src/JoinTableScreen.tsx` and `apps/manager-console/src/runnerJobs.ts`. Focused QA: 17 new tests passed, including one Hebrew and English browser test, and 37 related existing tests passed. Privacy checks found no exposure of another guest's visit. Performance risk: each preview and each resume from an unseated phone reads every open visit in the branch.
- IMP-16 is FOCUSED_QA_PASSED. Gaia replies carry an HMAC proof bound to the guest and visit, so speech works without stored transcripts. Live voice is refused when restaurant AI is off and receives this guest's earlier typed turns. No new transcript is stored. Modified files: `functions/guestVoiceTurn.js`, `functions/guestExperience.js`, `functions/providers/realtime/gemini.js`, `apps/guest-web/src/firebaseGuest.ts` and `apps/guest-web/src/useGuestChatVoice.ts`. Focused QA retest of `7e1ebea`: 26 acceptance tests, 2 shared IMP-16/17 tests, 3 related live-tool tests and E2E 44 and 45 passed. `executeGuestLiveVoiceTool` rechecks the restaurant's `aiConfig.enabled` on every tool call and refuses with `AI_DISABLED` when it is off, and transcript privacy held with storage off. Known limitations: the same guest can replay a proof for 5 minutes, a reload drops the context with retention off, and an open live session stays connected after AI is disabled.
- IMP-17 is IMPLEMENTED_NOT_TESTED. The read-only `get_submitted_order_status` tool reports this guest's own and shared submitted dishes from `orders` and `preparationTasks` as Sent, Waiting for approval, Ready or Served, and says when status cannot be verified. Modified files: `functions/guestOrderStatus.js` (new), `functions/agent/orderStatus.js` (new), `functions/agent/tools.js`, `functions/agent/provider.js`, `functions/agent/safety.js`, `functions/providers/agent/gemini.js`, `functions/providers/realtime/gemini.js`, `functions/guestExperience.js`, `functions/guestLiveCart.js`. Focused QA retest of `7e1ebea`: 51 acceptance tests and 2 shared IMP-16/17 tests passed. The snapshot-consistency and global 800-task limit fixes passed. A change after the final read still returns a verified, briefly stale but consistent result. A 70-dish lookup rose from 146 to 277 reads (+89.7%). That retest found the F4 defect: on unrecognized phrasing an unsupported model status claim could reach the guest as grounded, even after the status tool ran, failed or timed out. A developer fix in `functions/agent/orderStatusPolicy.js` (new), `functions/agent/safety.js`, `functions/agent/evidenceRecovery.js` and `functions/guestExperience.js` now answers typed turns from the status tool's own result or the localized cannot-verify reply, whatever evidence the model cites. Live voice status questions are routed in the browser by `functions/agent/liveOrderStatus.js` (new), `packages/ai-providers/src/geminiLive.ts` and `apps/guest-web/src/firebaseGuest.ts` to that typed-chat flow, and only its signed reply is played. The fix awaits focused QA.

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
| R21 | NEEDS_PRODUCT_CLARIFICATION | IMPLEMENTED_TESTS_INCOMPLETE | The product owner approved filtering timing options by existing courses, and IMP-83 was implemented in the working tree. QA-08 remains. |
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
| QA-23 | none | P1, Open | Mandatory verification of the toggle and cash independence. |
| QA-24 | none | P1, Open | Dedicated verification of the approved R38 table-wide payment notifications. |
| QA-25 | none | P2, Open | Rendered verification of the approved R57 clearing Undo boundary. |

R38, R57 and R21 keep their classifications. QA-02 no longer depends on IMP-01. R38 now states the expandable cards and the table-wide notification decision separately. R57 records the approved clearing Undo boundary. R21 states the exact unresolved drink-timing decision.
