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
- **IMP-38 Preserve allergy details and render remakes as their own cards.** Remakes lose free-text allergy context and render incorrectly.
- **IMP-39 Fix twice-charged remake lines.** The new remake line inherits stale payment state on its modifiers.
- **IMP-43 Allocate manual cash payments to items and make retries idempotent (IMPLEMENTED_NOT_TESTED).** On the audited commit, partial manual cash left items payable and a retry could record cash twice. The working tree allocates manual cash and reuses the key on retry. This change has not been tested.
- **IMP-44 Allow payment of a partially voided shared dish (IMPLEMENTED_NOT_TESTED).** On the audited commit, a partially voided shared line could never be paid. The working tree charges shares of the remaining quantity. This change has not been tested.
- **IMP-45 Remove the unrecoverable whole-table closure with a balance (IMPLEMENTED_NOT_TESTED).** On the audited commit, a table closed this way could never be cleared and active tasks were left behind. The working tree rejects this closure and adds a recovery path for tables already stuck. This change has not been tested.
- **IMP-55 Show every item on the station it is routed to.** Visibility depends on station names and item types instead of the configured station.
- **IMP-64 Fix quantity handling in edit and void (IMPLEMENTED_NOT_TESTED).** On the audited commit, station quantities diverged from the bill and repeated edits reduced again. The working tree aligns these quantities and makes corrections idempotent. This change has not been tested.
- **IMP-65 Close the unpaid remainder of a guest who paid earlier (IMPLEMENTED_NOT_TESTED).** On the audited commit, closure failed after an earlier payment and closed guests could add new debt. The working tree writes off only the unpaid remainder and blocks new debt for closed seats. This change has not been tested.
- **Limited end-to-end evidence.** Most e2e tests call backend functions directly, CI skips the emulator-backed backend tests, and no physical-device or staging results exist.

## Recommended execution order

1. **Already implemented in the working tree, pending review:** IMP-83, IMP-01 (IMPLEMENTED_NOT_TESTED), IMP-03 (IMPLEMENTED_NOT_TESTED), IMP-05 (IMPLEMENTED_NOT_TESTED), IMP-43 (IMPLEMENTED_NOT_TESTED), IMP-44 (IMPLEMENTED_NOT_TESTED), IMP-65 (IMPLEMENTED_NOT_TESTED), IMP-45 (IMPLEMENTED_NOT_TESTED), IMP-64 (IMPLEMENTED_NOT_TESTED).
2. **Resolve product clarifications in parallel with the first fixes:** CLR-01, CLR-03, CLR-04, CLR-05, CLR-06, CLR-07.
3. **Secure cross-restaurant isolation:** verify IMP-01, QA-01.
4. **Fix P0 payment integrity and balance correctness:** verify IMP-43, verify IMP-44, verify IMP-65, verify IMP-45, verify IMP-64.
5. **Fix P0 allergy and remake correctness:** IMP-38, IMP-39.
6. **Fix P0 station routing and order visibility:** IMP-55.
7. **Bring the full test suite into CI:** QA-19.
8. **Complete P1 implementation work and the prerequisites of P1 verification:** IMP-02, verify IMP-03, IMP-15, IMP-16, IMP-17, IMP-21, IMP-22, IMP-28, IMP-30, IMP-31, IMP-40, IMP-41, IMP-46, IMP-47, IMP-48, IMP-82, IMP-56, IMP-57, IMP-66, IMP-69, IMP-70, IMP-77, IMP-18, IMP-50, IMP-53, IMP-67, IMP-68.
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
- IMP-43 is IMPLEMENTED_NOT_TESTED in the working tree. Manual cash is allocated to guests, items or the full remainder, unallocated partial amounts are rejected, and an unresolved attempt is retried with the same key. Modified files: `functions/phoneFloor.js`, `apps/manager-console/src/FloorPanel.tsx`, `apps/manager-console/src/FloorCashForm.tsx` and `apps/manager-console/src/floorRetry.ts`. No tests or validation commands were run. Existing tests that record unallocated partial cash will need updating.
- IMP-44 is IMPLEMENTED_NOT_TESTED in the working tree. Shares of a partially voided shared dish cover the remaining quantity and can be paid, and reserved or paid shares still cannot be voided. Modified files: `functions/payments/allocations.js` and `functions/floorCorrections.js`. No tests or validation commands were run.
- IMP-65 is IMPLEMENTED_NOT_TESTED in the working tree. Closing a seat writes off only its unpaid remainder, closed seats cannot take on new debt, and Owners are denied. Modified files: `functions/floorCorrections.js`, `functions/phoneOrdering.js`, `functions/payments/allocations.js`, `functions/guestTableView.js`, `functions/phoneFloor.js` and `apps/manager-console/src/FloorPanel.tsx`. No tests or validation commands were run. Service charges are recomputed on the remaining bill.
- IMP-45 is IMPLEMENTED_NOT_TESTED in the working tree and depends on IMP-65. Exceptional whole-table closure is removed, and a Shift Manager can resolve a previously stuck table with a reason while keeping its history. Modified files: `functions/phoneFloor.js`, `functions/floorCorrections.js`, `functions/seating.js`, `functions/endOfDayExceptions.js`, `apps/manager-console/src/FloorPanel.tsx` and `apps/manager-console/src/AuditHistory.tsx`. No tests or validation commands were run. Existing tests that use `EXCEPTIONAL` closure will need updating.
- IMP-64 is IMPLEMENTED_NOT_TESTED in the working tree. Edits and partial voids keep bill and station quantities aligned, corrections are idempotent, and legacy cancellation requires a reason. Modified files: `functions/floorCorrections.js`, `functions/phoneFloor.js` and `apps/manager-console/src/FloorPanel.tsx`. No tests or validation commands were run. Existing tests that omit the correction key or the cancellation reason will need updating.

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
