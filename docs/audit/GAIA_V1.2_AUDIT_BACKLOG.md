# GAIA V1.2 Audit Backlog

Original audit date: 29 December 2026. Original audited commit: `10af1f0` (27 December 2026), clean working tree.
Specification: `docs/blueprint/GAIA_Simple_Spec_v1.2.pdf` (61 pages, 14 December 2026).
Revision: updated 29 December 2026 for the approved multi-restaurant architecture, the R21 drink timing decision and optional PayPlus.
Working baseline: GitHub commit `fe3021020c71ccab5ab5487baf29e9fc8e75727a` plus local changes through IMP-61. Earlier package verification and audit evidence retain their historical scope.

V1 status: 67 of 82 implementation stories passed focused checks (81.7%); 15 remain open. Six of 25 QA-only stories passed locally; 19 remain open. IMP-49 and BLK-03 are deferred until PayPlus activation and excluded from V1 totals.

Earlier package verification through IMP-54: 67 focused tests passed (41 guest UI, 2 manager and runner UI, 18 standalone server and 6 Firestore emulator). Guest-web and manager-console TypeScript checks passed. Full regression, browser acceptance, physical-device checks and deployment remain pending.

## Package changes on 136027f

The 19 updated stories are IMP-09, IMP-10, IMP-11, IMP-12, IMP-13, IMP-14, IMP-18, IMP-19, IMP-20, IMP-23, IMP-26, IMP-27, IMP-33, IMP-34, IMP-35, IMP-51, IMP-52, IMP-53, IMP-54. The local verification notes in each story describe the focused evidence. Current test results are in [QA coverage](GAIA_V1.2_QA_COVERAGE.md).

## Conventions

- `IMP-nn`: implementation stories (features, bugs, security, integration, performance, accessibility).
- `QA-nn`: QA-only stories that add verification without changing product behavior.
- `BLK-nn`: stories blocked on an external dependency.
- `CLR-nn`: product clarification items.
- `FOCUSED_QA_PASSED`: the story's focused tests pass. Full-system regression and the rest of the Definition of Done are still open, so the story is not fully verified.

Mandatory V1 totals: 117 stories. Implementation 82, QA-only 25, blocked 4, clarification 6. P0 9, P1 34, P2 64, P3 10.

Deferred until PayPlus activation and excluded from these totals: BLK-03 (activation priority P0), IMP-49 (activation priority P1). All retained stories: 119. Existing story IDs are unchanged; new stories continue the numbering.

## Multi-restaurant architecture

One Firebase project supports multiple independent restaurants. The initial pilot starts with one restaurant, which does not change this architecture. Restaurant-level isolation and authorization are mandatory V1 requirements across Firestore Security Rules, Cloud Functions, callables and queries. Owner and Shift Manager permissions are scoped to their authorized restaurant, and only an approved platform-level role may act across restaurants. IMP-01 (P0, FOCUSED_QA_PASSED) fixes cross-restaurant staff changes, and QA-01 adds cross-restaurant negative tests with at least two restaurants in the same project.

## Payment scope for V1

1. **Core V1 payment requirements (mandatory):** R38 shared bill and table-wide payment notifications, R39 payment selection, R40 payment locks, R41 payment configuration, R42 cash collection, R43 cash correction, R44 Demo Card in demo/test environments, R45 payment recovery, R46 receipt and goodbye, and R47 paid-to-clear lifecycle. Cash is the mandatory real payment method and works without PayPlus. The default-OFF PayPlus toggle (IMP-82) and its verification (QA-23) are also mandatory V1 work.
2. **Preserved PayPlus implementation:** the existing hosted checkout, signed webhook, reconciliation, owner setting, report handling, payment-provider abstractions, configuration and tests stay in place. The preserved implementation is PARTIALLY_IMPLEMENTED and has not been verified with the provider.
3. **Deferred PayPlus activation (OPTIONAL_DEFERRED):** R81 provider integration, sandbox validation and safe release of unpaid reservations (BLK-03), and return navigation (IMP-49). Missing PayPlus credentials or sandbox access do not block V1.

**Feature toggle (required behavior, IMP-82):** the existing `restaurants.payplusPaymentsEnabled` flag, which must default to OFF. The backend enforces it through `payplusRestaurantEnabled` together with the server configuration gate `payplusEnabled`. `getGuestTableBill` hides PayPlus when it is OFF, and `createItemPaymentAccount` and `hostedCheckout` reject new PayPlus checkouts. The owner setting in `AdminSettings.tsx` and the default in `management.ts` follow the same OFF default. Payments already issued before the toggle was turned OFF can still be settled by the webhook and reconciliation. Cash uses its own `cashPaymentsEnabled` setting.

Implementation stories include the unit or integration tests for their own change. Separate QA-only stories cover broader or cross-screen verification and list their prerequisites.

## Index

| Story | Priority | Kind | Epic | Requirements | Title |
|---|---|---|---|---|---|
| IMP-01 | P0 | Implementation | Security, Access and Audit | R03, R01 | Scope staff role and access changes to the current restaurant (FOCUSED_QA_PASSED) |
| IMP-02 | P1 | Implementation | Security, Access and Audit | R02, R61, R67 | Give the Owner the five-tab Shift Manager console (FOCUSED_QA_PASSED) |
| IMP-03 | P1 | Implementation | Security, Access and Audit | R02, R03, R48 | Restrict Shift Manager writes and direct user-account writes (FOCUSED_QA_PASSED) |
| QA-01 | P1 | QA-only | Security, Access and Audit | R01 | Extend tenant-isolation coverage to untested collections and App Check |
| IMP-04 | P2 | Implementation | Security, Access and Audit | R01, R81 | Store tenant fields on payment-page and table-lock documents (FOCUSED_QA_PASSED) |
| IMP-05 | P2 | Implementation | Security, Access and Audit | R02, R74 | Sign out staff whose access changes mid-session (FOCUSED_QA_PASSED) |
| IMP-06 | P2 | Implementation | Security, Access and Audit | R04 | Complete audit-log attribution, labels and history paging (FOCUSED_QA_PASSED) |
| BLK-01 | P2 | Blocked | Security, Access and Audit | R03 | Send staff invitations by email |
| QA-02 | P2 | QA-only | Security, Access and Audit | R03, R02 | Verify the staff-account lifecycle in the browser |
| IMP-07 | P2 | Implementation | Guest Entry, Chat and Localization | R07 | Handle Join failures precisely and keep the typed name (FOCUSED_QA_PASSED) |
| IMP-08 | P2 | Implementation | Guest Entry, Chat and Localization | R08, R09 | Return a rescanning guest to their chat and persist language changes (FOCUSED_QA_PASSED) |
| IMP-09 | P2 | Implementation | Guest Entry, Chat and Localization | R08, R47 | Show guests that their visit has ended (FOCUSED_QA_PASSED) |
| IMP-10 | P2 | Implementation | Guest Entry, Chat and Localization | R09 | Localize remaining guest content and error messages (FOCUSED_QA_PASSED) |
| IMP-11 | P2 | Implementation | Guest Entry, Chat and Localization | R09, R13 | Keep Gaia's reply language aligned with the guest's language (FOCUSED_QA_PASSED) |
| IMP-12 | P2 | Implementation | Guest Entry, Chat and Localization | R10 | Offer quick replies under Gaia's questions (FOCUSED_QA_PASSED) |
| IMP-13 | P2 | Implementation | Guest Entry, Chat and Localization | R10 | Correct the chat order card and status line (FOCUSED_QA_PASSED) |
| QA-03 | P2 | QA-only | Guest Entry, Chat and Localization | R09, R72 | Verify guest journeys in Russian, Spanish and French and Hebrew RTL |
| QA-04 | P2 | QA-only | Guest Entry, Chat and Localization | R06, R07 | Verify QR, NFC and iOS audio unlock on real phones |
| IMP-14 | P3 | Implementation | Guest Entry, Chat and Localization | R06 | Update the closed-table screen when staff open the table (FOCUSED_QA_PASSED) |
| IMP-15 | P1 | Implementation | AI Waiter and Voice | R11 | Recover from microphone denial and drop the startup greeting (FOCUSED_QA_PASSED) |
| IMP-16 | P1 | Implementation | AI Waiter and Voice | R11, R12 | Speak Gaia replies independently of transcript storage (FOCUSED_QA_PASSED) |
| IMP-17 | P1 | Implementation | AI Waiter and Voice | R13, R24 | Let Gaia report the real status of sent orders (FOCUSED_QA_PASSED) |
| QA-05 | P1 | QA-only | AI Waiter and Voice | R11 | Verify push-to-talk and mute on supported mobile devices |
| QA-06 | P1 | QA-only | AI Waiter and Voice | R13, R14 | Run a live-model evaluation of Gaia ordering and grounding |
| IMP-18 | P2 | Implementation | AI Waiter and Voice | R13 | Make Gaia identify as AI and give a reason for recommendations (FOCUSED_QA_PASSED) |
| IMP-19 | P2 | Implementation | AI Waiter and Voice | R14 | Answer restaurant-information questions reliably in all languages (FOCUSED_QA_PASSED) |
| BLK-02 | P2 | Blocked | AI Waiter and Voice | R12 | Verify scheduled transcript cleanup in a deployed environment |
| CLR-01 | P2 | Product clarification | AI Waiter and Voice | R12, R25 | Clarify staff access to guest chat and retention of approved allergy text |
| IMP-20 | P3 | Implementation | AI Waiter and Voice | R12 | Make the chat privacy notice match the retention default (FOCUSED_QA_PASSED) |
| IMP-21 | P1 | Implementation | Menu and Ordering | R18, R65 | Decrement every limited-stock count and record stock-out times (FOCUSED_QA_PASSED) |
| IMP-22 | P1 | Implementation | Menu and Ordering | R24 | Keep accepting orders when the kitchen is marked Busy (FOCUSED_QA_PASSED) |
| IMP-23 | P2 | Implementation | Menu and Ordering | R15 | Search the whole menu and show only the unsent cart in the cart bar (FOCUSED_QA_PASSED) |
| IMP-24 | P2 | Implementation | Menu and Ordering | R15, R38, R41 | Push stock and bill changes to open guest screens (FOCUSED_QA_PASSED) |
| IMP-25 | P2 | Implementation | Menu and Ordering | R17 | Complete the Hide my allergens picker and keep allergen filters in voice (FOCUSED_QA_PASSED) |
| IMP-26 | P2 | Implementation | Menu and Ordering | R19 | Provide a distinct My order view with sent and unsent markers (FOCUSED_QA_PASSED) |
| IMP-27 | P2 | Implementation | Menu and Ordering | R20, R24 | Explain why an order could not be sent (FOCUSED_QA_PASSED) |
| QA-07 | P2 | QA-only | Menu and Ordering | R15, R18, R19, R20 | Verify menu, stock and order submission through the guest UI |
| IMP-28 | P1 | Implementation | Drink Timing | R23, R63 | Fix linking, release and cancellation of course-timed drinks (FOCUSED_QA_PASSED) |
| IMP-83 | P1 | Implementation | Drink Timing | R21 | Offer only drink timing options backed by an existing course (FOCUSED_QA_PASSED) |
| IMP-29 | P2 | Implementation | Drink Timing | R22 | Accept natural typed timing answers and clarify ambiguous ones (FOCUSED_QA_PASSED) |
| QA-08 | P2 | QA-only | Drink Timing | R21, R22, R23 | Verify drink timing from guest choice to the Bar board (FOCUSED_QA_PASSED) |
| IMP-30 | P1 | Implementation | Approvals | R25 | Hide held tasks from station devices at the data layer (FOCUSED_QA_PASSED) |
| IMP-31 | P1 | Implementation | Approvals | R28 | Ground rejection alternatives and remove the legacy fourth hold (FOCUSED_QA_PASSED) |
| IMP-32 | P2 | Implementation | Approvals | R29 | Use the configured approval reminder interval everywhere (FOCUSED_QA_PASSED) |
| QA-09 | P2 | QA-only | Approvals | R25, R26, R27, R28, R29 | Verify approval edge cases across guest, manager and station screens (FOCUSED_QA_PASSED) |
| IMP-33 | P3 | Implementation | Approvals | R26 | Honor the owner's explicit alcohol setting (FOCUSED_QA_PASSED) |
| IMP-34 | P3 | Implementation | Approvals | R27 | Let Gaia double-check large quantities in chat and voice (FOCUSED_QA_PASSED) |
| CLR-03 | P3 | Product clarification | Approvals | R28 | Clarify whether a rejection reason is mandatory |
| IMP-35 | P2 | Implementation | Table View and Staff Order Entry | R30 | Correct table-view statuses and limit the nudge (FOCUSED_QA_PASSED) |
| IMP-36 | P2 | Implementation | Table View and Staff Order Entry | R32 | Provide a dedicated Staff order entry screen |
| IMP-37 | P2 | Implementation | Table View and Staff Order Entry | R33 | Support For the table items in Staff order entry |
| CLR-04 | P2 | Product clarification | Table View and Staff Order Entry | R32, R03 | Clarify who is authorized for Staff order entry |
| QA-10 | P2 | QA-only | Table View and Staff Order Entry | R30, R31 | Verify shared ordering and splits across multiple guest devices |
| QA-11 | P2 | QA-only | Table View and Staff Order Entry | R32, R33 | Verify Staff order entry end to end in the browser |
| IMP-38 | P0 | Implementation | Service Requests, Complaints and Remakes | R36, R53, R56 | Preserve allergy details and render remakes as their own cards (FOCUSED_QA_PASSED) |
| IMP-39 | P0 | Implementation | Service Requests, Complaints and Remakes | R37, R40 | Fix twice-charged remake lines (FOCUSED_QA_PASSED) |
| IMP-40 | P1 | Implementation | Service Requests, Complaints and Remakes | R34, R35, R42 | Recognize natural service, complaint and cash requests in chat and voice (FOCUSED_QA_PASSED) |
| IMP-41 | P1 | Implementation | Service Requests, Complaints and Remakes | R37 | Show the remake price and keep undecided remakes resolvable (FOCUSED_QA_PASSED) |
| IMP-42 | P2 | Implementation | Service Requests, Complaints and Remakes | R34, R35 | Align the service sheet and complaint routing (FOCUSED_QA_PASSED) |
| QA-12 | P2 | QA-only | Service Requests, Complaints and Remakes | R34, R35, R36, R37 | Verify service requests and complaints through the rendered screens (FOCUSED_QA_PASSED) |
| IMP-43 | P0 | Implementation | Bills and Payments | R40, R74 | Allocate manual cash payments to items and make retries idempotent (FOCUSED_QA_PASSED) |
| IMP-44 | P0 | Implementation | Bills and Payments | R40, R63 | Allow payment of a partially voided shared dish (FOCUSED_QA_PASSED) |
| IMP-45 | P0 | Implementation | Bills and Payments | R47, R64 | Remove the unrecoverable whole-table closure with a balance (FOCUSED_QA_PASSED) |
| IMP-46 | P1 | Implementation | Bills and Payments | R38 | Show accurate payment state on the shared bill (FOCUSED_QA_PASSED) |
| IMP-47 | P1 | Implementation | Bills and Payments | R40, R80 | Retire the legacy separate-bill reservation (FOCUSED_QA_PASSED) |
| IMP-48 | P1 | Implementation | Bills and Payments | R47, R63, R64 | Move a table to Needs clearing when a correction settles it (FOCUSED_QA_PASSED) |
| IMP-82 | P1 | Implementation | Bills and Payments | R41, R81 | Default the PayPlus feature toggle to OFF and enforce it on the backend (FOCUSED_QA_PASSED) |
| QA-13 | P1 | QA-only | Bills and Payments | R38, R39, R40, R41, R42, R43, R45, R46, R47 | Verify the shared bill, cash and clearing flows in the browser |
| QA-23 | P1 | QA-only | Bills and Payments | R41, R42, R81 | Verify the PayPlus toggle and independent cash payments (FOCUSED_QA_PASSED) |
| QA-24 | P1 | QA-only | Bills and Payments | R38 | Verify table-wide payment notifications across guest devices (FOCUSED_QA_PASSED) |
| IMP-50 | P2 | Implementation | Bills and Payments | R39 | Complete the payment selection actions (FOCUSED_QA_PASSED) |
| IMP-51 | P2 | Implementation | Bills and Payments | R41 | Allow collection of open cash requests after cash is disabled (FOCUSED_QA_PASSED) |
| IMP-52 | P2 | Implementation | Bills and Payments | R43 | Provide an audited correction for earlier cash payments (FOCUSED_QA_PASSED) |
| IMP-53 | P2 | Implementation | Bills and Payments | R45 | Clear payment-failure incidents once the items are paid (FOCUSED_QA_PASSED) |
| CLR-05 | P2 | Product clarification | Bills and Payments | R46, R47 | Clarify reordering after the final payment and the Remember me control |
| IMP-54 | P3 | Implementation | Bills and Payments | R46 | Send Gaia's goodbye for every settled payment (FOCUSED_QA_PASSED) |
| BLK-03 | Deferred (P0 at activation) | Blocked | Bills and Payments | R81, R45 | Validate PayPlus in sandbox and release unpaid reservations safely |
| IMP-49 | Deferred (P1 at activation) | Implementation | Bills and Payments | R81, R45, R46 | Return guests from PayPlus to their bill and receipt |
| IMP-55 | P0 | Implementation | Station Screens | R53, R54, R67, R24 | Show every item on the station it is routed to (FOCUSED_QA_PASSED) |
| IMP-56 | P1 | Implementation | Station Screens | R53, R61 | Bound preparation-task subscriptions to live work (FOCUSED_QA_PASSED) |
| IMP-57 | P1 | Implementation | Station Screens | R60, R56, R08 | Keep moved guests connected and badge all moved runner jobs (FOCUSED_QA_PASSED) |
| QA-14 | P1 | QA-only | Station Screens | R49, R51, R52 | Verify kiosk behavior, outages and timers on station tablets |
| IMP-58 | P2 | Implementation | Station Screens | R50 | Align guest-note translation and preserve station state on language change |
| IMP-59 | P2 | Implementation | Station Screens | R55 | Allow Ready undo when a linked drink is already claimed (FOCUSED_QA_PASSED) |
| IMP-60 | P2 | Implementation | Station Screens | R56 | Stop sending payment-failure incidents to runner devices (FOCUSED_QA_PASSED) |
| IMP-61 | P2 | Implementation | Station Screens | R57 | Allow undo of the pickup that closed a visit (FOCUSED_QA_PASSED) |
| IMP-62 | P2 | Implementation | Station Screens | R59 | Seat a waitlist party from a free table |
| QA-15 | P2 | QA-only | Station Screens | R48, R50, R53, R54, R55, R56, R57, R58, R59, R60 | Verify station workflows through the rendered tablets |
| QA-25 | P2 | QA-only | Station Screens | R57 | Verify the bounded table-clearing Undo in the browser |
| IMP-63 | P3 | Implementation | Station Screens | R48 | Retire one-time station pairing |
| CLR-06 | P3 | Product clarification | Station Screens | R58 | Clarify what makes a table Need attention on Hostess |
| IMP-64 | P0 | Implementation | Shift Manager Console | R63 | Fix quantity handling in edit and void (FOCUSED_QA_PASSED) |
| IMP-65 | P0 | Implementation | Shift Manager Console | R64 | Close the unpaid remainder of a guest who paid earlier (FOCUSED_QA_PASSED) |
| IMP-66 | P1 | Implementation | Shift Manager Console | R61 | Fix manager Mark served for batched cards (FOCUSED_QA_PASSED) |
| BLK-04 | P1 | Blocked | Shift Manager Console | R62 | Enable and verify Shift Manager Web Push on a real phone |
| QA-16 | P1 | QA-only | Shift Manager Console | R61, R63, R64 | Verify the Shift Manager console and corrections in the browser (FOCUSED_QA_PASSED) |
| IMP-67 | P2 | Implementation | Shift Manager Console | R61 | Complete the Shift Manager map, table details and station list (FOCUSED_QA_PASSED) |
| IMP-68 | P2 | Implementation | Shift Manager Console | R63, R64 | Use a per-item reason modal for corrections and seat closure (FOCUSED_QA_PASSED) |
| IMP-69 | P1 | Implementation | Owner Administration | R65 | Allow editing every field of an existing dish (FOCUSED_QA_PASSED) |
| IMP-70 | P1 | Implementation | Owner Administration | R65, R17 | Replace free-text menu attributes with structured controls (FOCUSED_QA_PASSED) |
| IMP-71 | P2 | Implementation | Owner Administration | R65 | Fix option-group creation, dish-creation retries and category reordering |
| IMP-72 | P2 | Implementation | Owner Administration | R66, R09 | Run menu translation on the backend and serve it on join |
| IMP-73 | P2 | Implementation | Owner Administration | R67 | Build the Stations and routing screen |
| IMP-74 | P2 | Implementation | Owner Administration | R67, R47, R60 | Add clearing and move table to the routing table |
| IMP-75 | P2 | Implementation | Owner Administration | R69 | Generate a QR code when a table is created |
| IMP-76 | P2 | Implementation | Owner Administration | R70 | Apply Staff screen language and gather settings on one screen |
| QA-17 | P2 | QA-only | Owner Administration | R65, R66, R67, R68, R69, R70 | Verify owner administration end to end |
| IMP-77 | P1 | Implementation | Reporting | R78, R18 | Report out-of-stock times and correct exception rows (FOCUSED_QA_PASSED) |
| IMP-78 | P2 | Implementation | Reporting | R75 | Refresh the end-of-day report live and expose it to the owner |
| QA-18 | P2 | QA-only | Reporting | R75, R76, R77, R78 | Verify the end-of-day report in the browser |
| BLK-05 | P1 | Blocked | Cross-cutting Quality and Test Infrastructure | R01, R74 | Execute the staging acceptance journeys |
| QA-19 | P1 | QA-only | Cross-cutting Quality and Test Infrastructure | R01, R45, R74 | Run the full test suite in CI |
| IMP-79 | P2 | Implementation | Cross-cutting Quality and Test Infrastructure | R73 | Fix accessibility defects in admin and bill screens |
| IMP-80 | P2 | Implementation | Cross-cutting Quality and Test Infrastructure | R74 | Add recovery states to the admin dashboard and report |
| IMP-81 | P2 | Implementation | Cross-cutting Quality and Test Infrastructure | R80 | Remove remaining legacy operational paths |
| QA-20 | P2 | QA-only | Cross-cutting Quality and Test Infrastructure | R72 | Verify responsive layouts across all screens |
| QA-21 | P2 | QA-only | Cross-cutting Quality and Test Infrastructure | R73 | Extend accessibility verification to all screens |
| CLR-07 | P3 | Product clarification | Cross-cutting Quality and Test Infrastructure | R80 | Confirm the intent of the "For V2" comments in the specification |
| QA-22 | P3 | QA-only | Cross-cutting Quality and Test Infrastructure | R71 | Verify theme selection and restaurant switching |

## Epic: Security, Access and Audit

### IMP-01 – Scope staff role and access changes to the current restaurant

**Type:** Security (Implementation)

**Epic:** Security, Access and Audit

**Requirement Reference:** R03, R01

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Local verification:** Legacy and membership-based accounts passed scoped role changes, deactivation, reactivation, staff listing and last-owner protection in staffAccounts.test.js. Broader isolation remains in QA-01.

**Implementation notes:**
- Multi-restaurant accounts store independent `users.memberships` entries (role, branch and active status per restaurant). Single-restaurant and existing legacy documents keep their current shape without migration.
- `changeStaffRole` and `setStaffActive` change only the requested restaurant's membership, check the caller and target inside the transaction, and serialize on the restaurant document through `staffRevision`. Invite mutations also authorize inside their transactions.
- `listRestaurantStaff` and staff audit entries return only the requested restaurant's data.
- Firestore rules and Cloud Functions authorization resolve the membership for the target restaurant. The manager console switches between an account's membership contexts.
- The initial implementation had no tests. See local verification above.

**User Story:**

As a restaurant owner,
I want changes to a shared staff member to affect only my restaurant,
So that one restaurant cannot remove another restaurant's owner.

**Baseline before implementation:**
`functions/staffAccounts.js` `changeStaffRole` (367) and `setStaffActive` (424) rewrite or disable the whole user document and check only the current restaurant's last owner. `users.restaurantIds` is a list, and `packages/firebase-data/src/management.ts` `createUserProfile` (545) and `firestore.rules:300` allow a Platform Admin to create an owner of several restaurants. The rules comment at `firestore.rules:304` expects every affected restaurant's last owner to be checked. `listRestaurantStaff` (160) returns the account's full `restaurantIds` list. `setStaffActive` checks membership outside its transaction (432).

**Original gap:**
An owner of restaurant A can demote or deactivate a user who is also the sole owner of restaurant B, removing B's ownership without authority over B. The staff list also discloses the other restaurant IDs of that account.

**Acceptance Criteria:**

1. Given restaurants A and B in one Firebase project and a user who owns both, When an A owner demotes or deactivates that user, Then the call is rejected or limited to A, and B's ownership and access are unchanged.
2. Given a user belonging only to A, When an A owner changes their role or access, Then the change succeeds and is audited.
3. Given two owners of A concurrently deactivating each other, When both calls run, Then at least one active owner remains.
4. Given an owner of A, When they call `changeStaffRole`, `setStaffActive`, `listRestaurantStaff` or an invite callable with restaurant B or a user who belongs only to B, Then the call is denied and B is unchanged.
5. Given a shift manager, When they call any staff-management callable, Then the call is denied.
6. Given an owner of A lists A's staff, When a listed account also owns B, Then B's ID is not disclosed.
7. Given the target's membership changes between the initial read and the transaction, When `setStaffActive` commits, Then membership is rechecked inside the transaction.
8. Given a Platform Admin, When they manage staff across restaurants, Then the approved platform-level access remains and each affected restaurant keeps an active owner.

**Technical References:**
`functions/staffAccounts.js`; `firestore.rules:300-315`; `packages/firebase-data/src/management.ts` `createUserProfile`; `apps/manager-console/src/ControlDashboard.tsx:547`; collections `users`, `restaurants`, `auditLogs`

**Testing Requirements:**
Add cross-restaurant negative cases with at least two restaurants in the same emulator project to `functions/staffAccounts.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-02 – Give the Owner the five-tab Shift Manager console

**Type:** Feature (Implementation)

**Epic:** Security, Access and Audit

**Requirement Reference:** R02, R61, R67

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** The owner uses the existing five-tab layout for an authorized branch, with the floor map as home, station recovery alerts and links to station screens. The owner view waits for a matching branch. Unpaid seat closure remains unavailable to owners. The console tests, navigation guard and server permission checks passed. English and Hebrew Edge checks used simulated branch data and panels. Full browser acceptance remains in QA-16 and QA-17.

**User Story:**

As a restaurant owner,
I want to open the same Shift Manager console and station screens,
So that I can supervise a shift as the specification allows.

**Baseline before implementation:**
`apps/manager-console/src/ManagerQueue.tsx:100` enables `shiftConsole` only for `SHIFT_MANAGER`, so an owner sees legacy tabs without the floor map or station recovery alerts.

**Original gap:**
The Owner has no access to the Tables, Menu, Approvals, Stations and Report console.

**Acceptance Criteria:**

1. Given an owner opens a branch console, When it loads, Then the five tabs Tables, Menu, Approvals, Stations and Report are shown with the floor map as home.
2. Given an owner in that console, When viewing an unpaid guest, Then Close unpaid seat remains unavailable to the owner.
3. Given an owner of another restaurant, When requesting this branch, Then access is denied.
4. Given a shift manager, When signing in, Then the existing console behavior is unchanged.

**Technical References:**
`apps/manager-console/src/ManagerQueue.tsx` `BranchQueue`; `apps/manager-console/src/App.tsx`; `apps/manager-console/src/ControlDashboard.tsx`; `apps/manager-console/src/StationRecoveryAlerts.tsx`

**Testing Requirements:**
Update `apps/manager-console/src/shiftManagerQueue.test.tsx` for the owner role.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-03 – Restrict Shift Manager writes and direct user-account writes

**Type:** Security (Implementation)

**Epic:** Security, Access and Audit

**Requirement Reference:** R02, R03, R48

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** Firestore rules tests cover owner write denials, weekly hours, valid stock changes, extra field rejection and inherited preparation times. Station link replacement is owner-only. Corrected the stock field allowlist in firestore.rules.

**Implementation notes:**
- Direct `users` writes in `firestore.rules` are limited to Platform Admin. Owners keep the staff-account callables.
- `weeklyHours` is removed from the Shift Manager branch allowlist. Shift Manager branch and stock writes use `shiftManagesBranch`, which follows the restaurant's membership when memberships are stored.
- Shift Manager `menuItemBranchSettings` writes are limited to `available`, `stockStatus`, `stockLeft` and `updatedAt`. A new document must use the canonical ID and may carry only the dish's inherited preparation times with no added delay. `ManagerQueue.tsx` now sends stock-only updates for Shift Managers.
- `createStationInvite` denies `replace: true` unless the caller is an Owner of that restaurant. `StationPairing.tsx` shows the replacement control only when `allowReplace` is set for an Owner.
- Before the local verification, existing expectations in `tests/firebase/firestore.rules.test.ts`, `functions/stationDevices.test.js` and `apps/manager-console/src/StationPairing.test.tsx` need updating.
- Remaining concerns: Shift Managers can still disconnect a tablet through `revokeStationDevice`, and the shared `managesBranch` helper still accepts legacy fields alongside memberships.

**User Story:**

As a restaurant owner,
I want setup changes to be limited to owners and audited callables,
So that shift managers cannot alter configuration.

**Baseline before implementation:**
`firestore.rules:300-312` lets an owner create or toggle users directly. Line 363 lets shift managers write `weeklyHours`. Lines 512-521 allow any fields on `menuItemBranchSettings` create. `functions/stationDevices.js:22-28` lets shift managers replace station links.

**Original gap:**
These paths bypass the audited staff-account callables or exceed the Shift Manager's operational scope.

**Acceptance Criteria:**

1. Given an owner client, When writing a `users` document directly, Then the write is denied and the staff-account callables remain the only path.
2. Given a shift manager, When updating `weeklyHours` on a branch, Then the write is denied.
3. Given a shift manager, When creating `menuItemBranchSettings` with a field outside the stock allowlist, Then the write is denied; valid stock changes still succeed.
4. Given a shift manager, When calling `createStationInvite` to replace a link, Then the call is denied and the control is hidden; opening a station screen still works.

**Technical References:**
`firestore.rules`; `functions/stationDevices.js` `assertManager`; `apps/manager-console/src/ManagerQueue.tsx:385`; `apps/manager-console/src/StationPairing.tsx`; collections `users`, `branches`, `menuItemBranchSettings`

**Testing Requirements:**
Add denial cases to `tests/firebase/firestore.rules.test.ts` and `functions/stationDevices.test.js`; update `StationPairing.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-01 – Extend tenant-isolation coverage to untested collections and App Check

**Type:** QA (QA-only)

**Epic:** Security, Access and Audit

**Requirement Reference:** R01

**Priority:** P1

**Status:** Open

**User Story:**

As a QA engineer,
I want security tests for every collection and callable,
So that tenant boundaries stay enforced as the schema grows.

**Current State:**
`tests/firebase/firestore.rules.test.ts` covers the main collections. `modifierGroups`, `agentCommands`, `agentRuns`, `idempotency`, `internalNotes` and most server-only collections have no denial test.

**Gap:**
Untested collections, no check that every exported callable enforces App Check, and no systematic cross-restaurant negative coverage of callables and queries.

**Acceptance Criteria:**

1. Given an owner of restaurant A, When reading or writing `modifierGroups` of restaurant B, Then access is denied.
2. Given an authenticated guest or manager, When reading `cashCounts`, `paymentFailureIncidents`, `payplusReceipts`, `managerPushSubscriptions`, `branchServiceRoutes` or `guestEvents`, Then access is denied.
3. Given the exported callables in `functions/index.js`, When inspected by a test, Then each one enforces App Check outside the emulator.
4. Given restaurants A and B in the same Firebase project, When an owner or shift manager of A reads, lists, creates, updates or deletes B's documents in each restaurant-owned collection, Then access is denied.
5. Given an owner or shift manager of A, When they call each restaurant-scoped callable with B's restaurant, branch, table, session, order or task identifiers, Then the call is denied and B's data is unchanged.
6. Given a query issued for restaurant A, When it runs, Then it returns no documents of restaurant B.
7. Given a Platform Admin, When they access either restaurant, Then only the approved platform-level operations succeed.

**Technical References:**
`firestore.rules`; `functions/index.js`; `functions/appCheck.js`

**Testing Requirements:**
- Implementation under test: `firestore.rules`; `functions/index.js`; `functions/appCheck.js`
- Uncovered scenarios: Untested collections, no check that every exported callable enforces App Check, and no systematic cross-restaurant negative coverage of callables and queries.
- Required testing: Security tests in `tests/firebase/firestore.rules.test.ts`; cross-restaurant callable and query integration tests in `functions/`; unit test in `functions/appCheck.test.js`. Expected: all denials hold and every callable is covered.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-01

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-04 – Store tenant fields on payment-page and table-lock documents

**Type:** Security (Implementation)

**Epic:** Security, Access and Audit

**Requirement Reference:** R01, R81

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on fe30210 plus changes:** Four focused emulator checks passed for tenant fields on PayPlus pages and table locks, reconciliation of a legacy page and client read denials.

**User Story:**

As a platform operator,
I want every restaurant-owned server document to carry its restaurant and branch,
So that tenant ownership is explicit on all stored data.

**Original audit finding:**
`functions/phoneFloor.js:1690` creates `payplusPages` with only `state` and `createdAt`. `functions/tableManagement.js:51` writes `tableStructureLocks` without tenant fields. Both are denied to clients by the catch-all rule.

**Original gap:**
These documents lack `restaurantId` and `branchId`, contrary to the repository's tenant-field rule.

**Acceptance Criteria:**

1. Given a PayPlus checkout starts, When the `payplusPages` document is created, Then it stores the account's `restaurantId` and `branchId`.
2. Given a table is created or edited, When `tableStructureLocks` is written, Then it stores `restaurantId` and `branchId`.
3. Given an existing `payplusPages` document without tenant fields, When reconciliation runs, Then it still resolves ownership through `itemPaymentAccounts`.
4. Given any client, When it reads either collection, Then access remains denied.

**Technical References:**
`functions/phoneFloor.js` `hostedCheckout`, `reconcilePayplus`; `functions/tableManagement.js` `manageTable`; collections `payplusPages`, `tableStructureLocks`

**Testing Requirements:**
Add assertions in `functions/phoneFloor.test.js` and `functions/tableManagement.test.js`. Use the existing synthetic PayPlus fixtures with the toggle enabled in the fixture; no provider credentials are required.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-05 – Sign out staff whose access changes mid-session

**Type:** Security (Implementation)

**Epic:** Security, Access and Audit

**Requirement Reference:** R02, R74

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification:** Nine component cases in App.access.test.tsx passed. The initial cached profile no longer exposes the console before server confirmation. A missing confirmation times out after 15 seconds and offers retry. Tests cover role and branch changes, deactivation, profile deletion, scoped push cleanup, membership fallback, stale callbacks and recovery. Edge checks in Hebrew and English used simulated profile updates. Real staff lifecycle acceptance remains in QA-02.

**Implementation notes:**
- The Manager Console listens to the signed-in staff member's `users` document and applies only server-confirmed snapshots. Contexts are rebuilt from `memberships`, or from the legacy fields when no memberships are stored.
- When the selected restaurant's role changes, the console switches to that restaurant's current role and remounts the shell. When that access is removed, it moves to another valid membership, or signs out if none remains.
- Push is disabled before sign-out and reconciled whenever the effective access changes.
- A listener error hides the console and shows a recoverable error with manual and automatic retry.
- Modified files: `apps/manager-console/src/App.tsx`, `apps/manager-console/src/profileRouting.ts`, `apps/manager-console/src/ControlDashboard.tsx`, `packages/firebase-data/src/management.ts`.
- Assumptions and risks: a multi-restaurant user who loses one restaurant stays signed in on another valid one. Platform Admin sessions are not watched. While offline, Firestore raises no error, so changes apply after reconnection. Recovery remounts the console and drops unsaved input. The navigation guard fixture now supplies a confirmed profile listener.

**User Story:**

As a restaurant owner,
I want a deactivated or re-roled manager to lose their current screen promptly,
So that removed access is reflected in the UI.

**Baseline before implementation:**
`apps/manager-console/src/App.tsx:79` loads the profile once at sign-in. Backend rules still reject later writes.

**Original gap:**
The open console keeps showing the previous role until reload.

**Acceptance Criteria:**

1. Given a signed-in shift manager, When the owner deactivates that account, Then the console signs out and disables push.
2. Given a signed-in owner, When their role changes to shift manager, Then the console re-routes to the new role.
3. Given a transient profile-listener error, When it occurs, Then the user sees a recoverable error and is not silently kept on stale permissions.

**Technical References:**
`apps/manager-console/src/App.tsx` `PersonalApp`; `apps/manager-console/src/profileRouting.ts`; collection `users`

**Testing Requirements:**
Add a component test for `apps/manager-console/src/App.tsx` covering deactivation and role change.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-06 – Complete audit-log attribution, labels and history paging

**Type:** Bug (Implementation)

**Epic:** Security, Access and Audit

**Requirement Reference:** R04

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on fe30210 plus changes:** 12 focused tests passed across callable, Firestore rules, data mapping and manager console. Verified named corrections and cancellations, branch-scoped approval access, localized labels in four languages and 125 mixed timestamp events across three pages. Manager console and firebase-data type checks passed. Deployment requires the new callable and updated rules.

**User Story:**

As a restaurant owner,
I want a readable and complete audit log,
So that I can see who did what and what changed.

**Original audit finding:**
`apps/manager-console/src/AuditHistory.tsx:139` renders several actions as unknown and line 178 falls back to raw uids. `packages/firebase-data/src/management.ts:636` caps history at 50. `functions/floorCorrections.js:260` stores no before/after values.

**Original gap:**
Missing actor names, before/after values, action labels and access to older entries.

**Acceptance Criteria:**

1. Given any action written by a manager callable, When viewed, Then it shows the manager's name and a localized action label.
2. Given an edit, void or comp, When audited, Then the entry stores before and after quantity, note and amount.
3. Given more than 50 entries, When the owner loads more, Then older entries appear in time order across both `createdAt` and `at` records.
4. Given a shift manager or another restaurant's owner, When reading the log, Then access remains denied.

**Technical References:**
`apps/manager-console/src/AuditHistory.tsx`; `packages/firebase-data/src/auditHistory.ts`; `packages/firebase-data/src/management.ts` `getAuditHistory`; `functions/phoneOrdering.js:57`; `functions/phoneFloor.js:1418,2198`; `functions/seating.js:95`; `firestore.rules:1516`

**Testing Requirements:**
Add a test asserting every written action has a label in `apps/manager-console/src/AuditHistory.test.tsx`; extend `packages/firebase-data/src/auditHistory.test.ts` and the rules tests.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### BLK-01 – Send staff invitations by email

**Type:** Integration (Blocked)

**Epic:** Security, Access and Audit

**Requirement Reference:** R03

**Priority:** P2

**Status:** Blocked

**User Story:**

As a restaurant owner,
I want invitations to arrive by email,
So that new managers can join without a manually shared link.

**Current State:**
`functions/staffAccounts.js` `createStaffInvite` returns a token and `apps/manager-console/src/ControlDashboard.tsx:517` shows a copyable link. Resend and Cancel already work on the token.

**Gap:**
Blocker: no transactional email provider or sender configuration exists in the project. Needed externally: an approved email delivery service and sender domain.

**Acceptance Criteria:**

1. Given an email provider is configured, When an owner invites a manager, Then an email with the chosen role and invite link is sent.
2. Given a pending invite, When Resend is tapped, Then a new email is sent and the previous link stops working.
3. Given the provider fails, When inviting, Then the owner sees a failure and the invite remains resendable.
4. Given an expired invite, When the owner opens Staff accounts, Then it can still be resent or cancelled.

**Technical References:**
`functions/staffAccounts.js`; `apps/manager-console/src/ControlDashboard.tsx`; collection `staffInvites`

**Testing Requirements:**
Unit tests with a stubbed mailer; one staging delivery to a test inbox.

**Dependencies:**
External: email delivery provider and sender domain.

**Definition of Done:**
The external dependency is available, the acceptance criteria pass in that environment, and the execution evidence is recorded.

### QA-02 – Verify the staff-account lifecycle in the browser

**Type:** QA (QA-only)

**Epic:** Security, Access and Audit

**Requirement Reference:** R03, R02

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want a browser journey for inviting, re-roling and deactivating staff,
So that account administration is proven end to end.

**Current State:**
`functions/staffAccounts.test.js` covers the backend; `navigationGuard.test.tsx:496` covers part of the UI. No e2e exists.

**Gap:**
Invite redemption, resend rotation, UI role change and shift-manager exclusion from admin screens are not exercised in a browser.

**Acceptance Criteria:**

1. Given an owner creates an invite, When the invitee redeems it in a new browser, Then they sign in with the invited role.
2. Given an invite was resent, When the old link is opened, Then redemption fails.
3. Given a signed-in shift manager, When navigating, Then no Admin setup screen is reachable.

**Technical References:**
`apps/manager-console/src/ControlDashboard.tsx`; `apps/manager-console/src/InviteAccept.tsx`; `functions/staffAccounts.js`

**Testing Requirements:**
- Implementation under test: `apps/manager-console/src/ControlDashboard.tsx`; `apps/manager-console/src/InviteAccept.tsx`; `functions/staffAccounts.js`
- Uncovered scenarios: Invite redemption, resend rotation, UI role change and shift-manager exclusion from admin screens are not exercised in a browser.
- Required testing: New UI e2e spec under `e2e/tests/`. Expected: the journey passes on the emulator stack.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-01

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

## Epic: Guest Entry, Chat and Localization

### IMP-07 – Handle Join failures precisely and keep the typed name

**Type:** Bug (Implementation)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R07

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** The server rejects missing and blank names. The join form retains the typed name on retry and displays a localized capacity message. JoinTableScreen, tableSession and seating tests cover capacity, retries and duplicate joins.

**User Story:**

As a guest,
I want a clear reason when joining fails and my name kept for retry,
So that I can recover quickly.

**Original audit finding:**
`functions/tableSession.js:205` accepts a missing name. Line 331 returns `resource-exhausted` for a full table, which `apps/guest-web/src/entryFlow.ts:462` maps to a network error. `apps/guest-web/src/JoinTableScreen.tsx:171,200` clears the preview and overwrites the name on retry.

**Original gap:**
Name is not required server-side, capacity errors are misreported, and input is lost.

**Acceptance Criteria:**

1. Given a full table, When a new guest joins, Then a localized full-table message is shown.
2. Given a join fails for a non-network reason, When the guest retries, Then the typed name is preserved.
3. Given a join call with a blank name, When received, Then the backend rejects it.
4. Given a repeated join from the same phone, When processed, Then only one participant exists.

**Technical References:**
`apps/guest-web/src/JoinTableScreen.tsx`; `apps/guest-web/src/entryFlow.ts` `classifyGuestError`; `functions/tableSession.js`

**Testing Requirements:**
Add cases to `apps/guest-web/src/JoinTableScreen.test.tsx` and `functions/tableSession.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-08 – Return a rescanning guest to their chat and persist language changes

**Type:** Bug (Implementation)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R08, R09

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** A verified participant resumes the open visit with the saved name and language. Language selection writes immediately via setGuestLanguage. The next click primes playback. JoinTableScreen, GuestExperience and tableSession tests cover resumption and language changes. E2E 28 and 33–35 and physical-device playback remain open.

**User Story:**

As a returning guest,
I want rescanning to bring me back to my chat in my saved language,
So that I continue where I left off.

**Original audit finding:**
`apps/guest-web/src/App.tsx` always opens Join. `functions/tableSession.js:277` omits the saved language and line 350 overwrites it. `functions/guestExperience.js:842` saves a switched language only on the next typed turn.

**Original gap:**
Rescanning requires re-entering the form, and language changes can be lost.

**Acceptance Criteria:**

1. Given a guest already joined this visit, When they rescan, Then their chat opens with their saved name and language.
2. Given audio playback needs a gesture after rescan, When the guest next taps, Then playback is unlocked.
3. Given a guest switches language in the ☰ menu, When the switch happens, Then the participant record stores it immediately.
4. Given the previous visit has ended, When the guest scans again, Then they start as a new guest of the new visit.

**Technical References:**
`apps/guest-web/src/App.tsx`; `apps/guest-web/src/JoinTableScreen.tsx`; `apps/guest-web/src/GuestExperience.tsx`; `functions/tableSession.js`; collection `tableSessions/{id}/participants`

**Testing Requirements:**
Extend `functions/tableSession.test.js` and update E2E 28 and 33-35 in `e2e/tests/resilience.spec.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-09 – Show guests that their visit has ended

**Type:** Bug (Implementation)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R08, R47

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** GuestExperience preserves the payment summary and removes actions on closure. phoneOrdering rejects a stale cart write.

**User Story:**

As a guest,
I want to be told when my table visit is closed,
So that I do not try to order into a closed visit.

**Original audit finding:**
`functions/phoneOrdering.js:309` returns `sessionStatus`, but the guest UI ignores it.

**Original gap:**
The open page keeps offering ordering after closure.

**Acceptance Criteria:**

1. Given a guest page is open, When the visit closes, Then ordering and service actions are disabled and a localized closed-visit message is shown.
2. Given the guest paid, When the visit closes, Then their payment summary remains viewable on that page.
3. Given a stale client submits after closure, When received, Then the backend still rejects it.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`; `apps/guest-web/src/useGuestBill.ts`; `functions/phoneOrdering.js` `getGuestTableBill`

**Testing Requirements:**
Add a component test in `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-10 – Localize remaining guest content and error messages

**Type:** Bug (Implementation)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R09

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** GuestExperience covers cart and payment cancellation errors in six locales, cached descriptions and modifier fallback. evidenceRecovery covers operations and profile replies in Arabic, Spanish and French.

**User Story:**

As a guest,
I want every guest-facing message in my language,
So that I understand the whole visit.

**Original audit finding:**
Raw `error.message` is shown at `apps/guest-web/src/GuestExperience.tsx:834,877,935,1975,2024,2049` and `apps/guest-web/src/useGuestChatVoice.ts:46,104,113`. Untranslated content appears at `apps/guest-web/src/GuestExperience.tsx:2168`, `apps/guest-web/src/GuestDinerBill.tsx:95` and `apps/guest-web/src/GuestTableView.tsx:161`. `functions/agent/evidenceRecovery.js:145-191` falls back to English for ar/es/fr.

**Original gap:**
Several errors and menu-derived labels are not localized.

**Acceptance Criteria:**

1. Given any of the six languages, When a cart, split or payment action fails, Then a localized message is shown instead of backend text.
2. Given a non-Hebrew guest, When viewing complaint dishes, sent modifiers and table descriptions, Then cached translations are used.
3. Given an Arabic, Spanish or French guest, When Gaia reports operations or profile facts, Then the reply is in that language.
4. Given a translation is missing, When displayed, Then the canonical Hebrew text is shown without invented content.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`; `apps/guest-web/src/useGuestChatVoice.ts`; `apps/guest-web/src/GuestDinerBill.tsx`; `apps/guest-web/src/GuestTableView.tsx`; `functions/agent/evidenceRecovery.js`; `packages/i18n/src/messages.ts`

**Testing Requirements:**
Add locale cases to `apps/guest-web/src/GuestExperience.test.tsx` and `functions/agent/evidenceRecovery.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-11 – Keep Gaia's reply language aligned with the guest's language

**Type:** Bug (Implementation)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R09, R13

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** menuNames tests cover mixed-script requests, full sentences in six languages and an English grounded reply to “I want חומוס”.

**User Story:**

As a guest,
I want Gaia to keep replying in my chosen language when I mention a Hebrew dish name,
So that the conversation stays understandable.

**Original audit finding:**
`functions/agent/menuNames.js` `languageFromGuestText` (43) switches to Hebrew whenever any Hebrew character appears.

**Original gap:**
A single Hebrew dish name changes the reply language.

**Acceptance Criteria:**

1. Given an English guest writes "I want חומוס", When Gaia replies, Then the reply is in English.
2. Given a guest writes a full sentence in another supported language, When Gaia replies, Then it follows that language.

**Technical References:**
`functions/agent/menuNames.js`; `functions/guestExperience.js`

**Testing Requirements:**
Add mixed-script cases to the agent tests under `functions/agent/`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-12 – Offer quick replies under Gaia's questions

**Type:** Feature (Implementation)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R10

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** guestExperience tests cover a period-ended add confirmation, available required options from canonical menu evidence, localized taps through the typed chat path and removal of quick replies on open questions.

**User Story:**

As a guest,
I want tappable answers under Gaia's questions,
So that I can respond without typing.

**Original audit finding:**
`apps/guest-web/src/GuestChatScreen.tsx:152-155` shows only Yes/No for regex-matched questions ending in "?". The confirmation wording in `functions/agent/provider.js:157` ends with a period.

**Original gap:**
Most Gaia questions, including order confirmations and option choices, have no quick replies.

**Acceptance Criteria:**

1. Given Gaia asks to confirm adding an item, When the reply is shown, Then Yes and No quick replies appear in the guest's language.
2. Given Gaia asks the guest to pick a required option, When shown, Then each valid option is offered as a quick reply.
3. Given a quick reply is tapped, When sent, Then it is processed like typed input and the buttons disappear.
4. Given Gaia asks an open question, When shown, Then no misleading quick replies appear.

**Technical References:**
`apps/guest-web/src/GuestChatScreen.tsx`; `functions/guestExperience.js` `answerGuestTurn`; `functions/agent/provider.js`

**Testing Requirements:**
Extend `apps/guest-web/src/GuestExperience.test.tsx` and `functions/guestExperience.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-13 – Correct the chat order card and status line

**Type:** Bug (Implementation)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R10

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** GuestExperience tests cover localized selected modifiers on the unsent card, a cancelled course-linked drink and the Order sent indicator for the viewer versus a tablemate.

**User Story:**

As a guest,
I want the chat card and status line to reflect my actual order,
So that I trust what has been sent.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.tsx:225` omits modifiers. Line 2141 marks "Order sent" for any shared order. `apps/guest-web/src/GuestChatScreen.tsx:73` labels a course-cancelled drink as waiting for timing.

**Original gap:**
Modifiers are missing and two status cases are inaccurate.

**Acceptance Criteria:**

1. Given an unsent item with options, When shown in chat, Then its options are listed.
2. Given a drink was cancelled because its course was cancelled, When shown, Then the status says it was cancelled.
3. Given only a tablemate sent a shared item, When this guest opens chat, Then "Order sent" is not shown for this guest.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx` `chatDraftLines`; `apps/guest-web/src/GuestChatScreen.tsx` `heldLabel`; `functions/phoneOrdering.js:271-293`

**Testing Requirements:**
Add cases to `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-03 – Verify guest journeys in Russian, Spanish and French and Hebrew RTL

**Type:** QA (QA-only)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R09, R72

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want rendered coverage of all six languages across guest screens,
So that localization and RTL defects are caught.

**Current State:**
E2E 33-35 cover only he, en and ar through join and refresh. `visual.spec.ts` pairs each viewport with one language.

**Gap:**
ru, es and fr journeys and RTL on Table, Bill, Pay and Service screens are unverified.

**Acceptance Criteria:**

1. Given each of ru, es and fr, When a guest joins, orders and opens Bill, Then all labels are in that language and direction is LTR.
2. Given he and ar, When opening Table, My order, Bill, Pay and Service requests, Then direction is RTL and no content overflows.
3. Given a language switch with items in the cart, When applied, Then cart and payment state are preserved.

**Technical References:**
`e2e/tests/resilience.spec.ts`; `e2e/viewports.ts`; `packages/i18n/src/locales.ts`

**Testing Requirements:**
- Implementation under test: `e2e/tests/resilience.spec.ts`; `e2e/viewports.ts`; `packages/i18n/src/locales.ts`
- Uncovered scenarios: ru, es and fr journeys and RTL on Table, Bill, Pay and Service screens are unverified.
- Required testing: UI e2e tests. Expected: localized labels, correct `dir`, no horizontal overflow.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-10

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### QA-04 – Verify QR, NFC and iOS audio unlock on real phones

**Type:** QA (QA-only)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R06, R07

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want device evidence for scanning and audio unlock,
So that guests can enter and hear Gaia on real phones.

**Current State:**
`apps/guest-web/src/firebaseGuest.ts` `preparePlayback` (165) is called on Join. No physical-device run is recorded in `docs/qa/MANUAL_QA_CHECKLIST.md`.

**Gap:**
Physical QR/NFC scanning and iOS Safari audio unlock are unverified.

**Acceptance Criteria:**

1. Given a printed table QR and an NFC tag with the same link, When scanned on iOS and Android, Then the correct table opens.
2. Given iOS Safari, When the guest taps Join, Then Gaia's spoken reply is audible.

**Technical References:**
`apps/guest-web/src/JoinTableScreen.tsx`; `apps/guest-web/src/firebaseGuest.ts`; `functions/tableSession.js` `guestTableEntryPath`

**Testing Requirements:**
- Implementation under test: `apps/guest-web/src/JoinTableScreen.tsx`; `apps/guest-web/src/firebaseGuest.ts`; `functions/tableSession.js` `guestTableEntryPath`
- Uncovered scenarios: Physical QR/NFC scanning and iOS Safari audio unlock are unverified.
- Required testing: Manual device testing on iOS Safari and Android Chrome. Evidence: device, OS, browser version and result per case.
- Expected results: every acceptance criterion above holds.
- Evidence: a manual test record listing device, OS, browser version, date and result per case.

**Dependencies:**
None

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-14 – Update the closed-table screen when staff open the table

**Type:** Feature (Implementation)

**Epic:** Guest Entry, Chat and Localization

**Requirement Reference:** R06

**Priority:** P3

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** JoinTableScreen retries a failed preview after five seconds and shows the form when the table opens without joining.

**User Story:**

As a guest,
I want the closed-table screen to become joinable once staff open the table,
So that I do not have to recheck manually.

**Original audit finding:**
`apps/guest-web/src/JoinTableScreen.tsx:243` requires tapping Check again.

**Original gap:**
The closed state does not refresh on its own.

**Acceptance Criteria:**

1. Given a guest sees the closed-table message, When staff open the table, Then the Join form appears without user action.
2. Given polling fails, When the network returns, Then the screen recovers and still never creates a session.

**Technical References:**
`apps/guest-web/src/JoinTableScreen.tsx`; `functions/tableSession.js` `performGuestTablePreview`

**Testing Requirements:**
Add a case to `apps/guest-web/src/JoinTableScreen.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

## Epic: AI Waiter and Voice

### IMP-15 – Recover from microphone denial and drop the startup greeting

**Type:** Bug (Implementation)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R11

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Gemini waits for guest speech. Microphone denial rejects startup, restores typing and allows retry. geminiLive and GuestExperience.voiceTurn tests cover denial and recovery. Live first-hold and release behavior still require device checks.

**User Story:**

As a guest,
I want voice to fail gracefully and listen on my first hold,
So that I can speak or fall back to typing.

**Original audit finding:**
`packages/ai-providers/src/geminiLive.ts` sets `settled` before `startMicrophone`, so denial is swallowed (486, 513, 528). `apps/guest-web/src/useGuestChatVoice.ts:51` then blocks later holds. Line 521 of `geminiLive.ts` triggers a greeting on the first hold.

**Original gap:**
Mic denial hangs voice and the first hold plays an unsolicited greeting.

**Acceptance Criteria:**

1. Given the guest denies microphone access, When holding the mic, Then a localized message appears, typing remains usable and a later hold can retry.
2. Given the first mic hold, When the session starts, Then Gaia listens without speaking a greeting.
3. Given the guest releases the mic, When released, Then no further microphone audio is sent.
4. Given a provider failure during startup, When it occurs, Then the voice state resets and text chat works.

**Technical References:**
`packages/ai-providers/src/geminiLive.ts`; `apps/guest-web/src/useGuestChatVoice.ts`; `functions/providers/realtime/gemini.js:271`

**Testing Requirements:**
Add denial and first-hold cases to `packages/ai-providers/src/geminiLive.test.ts` and `GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-16 – Speak Gaia replies independently of transcript storage

**Type:** Bug (Implementation)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R11, R12

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Implementation notes:**
- `askGuestMenuAssistant` returns a `voiceTurn` with each available reply when voice is on. It carries the question, the reply, a turn id, an issue time and an HMAC-SHA256 proof over those values plus the restaurant, branch, table session and guest uid. The signing key is derived from `GEMINI_API_KEY`. Nothing new is written to Firestore, and `rememberTurn` still follows the retention policy.
- `speakGuestMenuReply` verifies a supplied `voiceTurn` against the scope resolved from the caller's auth and active visit, then speaks that reply. A proof is valid for speech for 5 minutes, and an invalid one is refused with `permission-denied`. Without a `voiceTurn`, the stored-transcript path remains and client text is still ignored. The `voiceEnabled` and `aiConfig.enabled` checks are unchanged.
- `createGuestLiveVoiceSecret` refuses with `failed-precondition` and an `AI_DISABLED` message when the restaurant's AI is off. `useGuestChatVoice` shows the localized `assistantUnavailable` text, clears the hold state and marks voice unavailable.
- Live voice context is added to the server-locked Gemini system instruction. With retention on, it comes from this guest's own retained thread. With retention off, it comes only from verified `voiceTurns` held in page memory. Context is limited to the last 10 turns, de-duplicated by turn id, and signed turns expire after 4 hours. The instruction tells Gaia not to repeat earlier replies or act on them.
- `firebaseGuest.ts` keeps the turns in memory only, keyed by guest uid and session. A speech failure still leaves the written reply in place.
- Modified files: `functions/guestVoiceTurn.js` (new), `functions/guestExperience.js`, `functions/providers/realtime/gemini.js`, `apps/guest-web/src/firebaseGuest.ts`, `apps/guest-web/src/useGuestChatVoice.ts`.
- Assumptions and risks: the same guest can replay their own signed reply during the 5-minute window. Rotating `GEMINI_API_KEY` invalidates outstanding proofs. With retention off, a page reload drops the context. Replies over 4000 characters get no proof.

**Focused QA:**
- Result: FOCUSED_QA_PASSED on the retest of commit `7e1ebea`.
- Tests: 26 (13 emulator tests in `functions/guestExperience.test.js`, 5 in `apps/guest-web/src/firebaseGuest.voiceTurn.test.ts`, 8 in `apps/guest-web/src/GuestExperience.voiceTurn.test.tsx`), plus 2 shared IMP-16/17 emulator tests. The retest added `IMP-16 B4` and `IMP-16 C6`.
- Tests passed: all 26 story tests, both shared tests, the 3 existing live-tool emulator tests whose setup now enables AI, and E2E 44 and 45. The earlier round also passed 12 related existing `guestExperience.test.js` tests.
- Acceptance criteria: AC1–AC4 passed. With storage off, no question, reply, proof or live utterance was found in any recorded Firestore write, including retry and error paths. Tampered, expired, malformed and foreign-scope proofs were refused, including reuse by the same guest on a later visit, and a valid proof still required an authenticated, seated guest on an open visit. A speech failure left the written reply in place.
- Fixed defect: `executeGuestLiveVoiceTool` now rereads this restaurant's `aiConfig.enabled` on every call. After AI is disabled mid-session, read and write tools, replayed calls and calls with client-supplied enablement flags are refused with `AI_DISABLED`. Re-enabling restores them, and another restaurant's configuration has no effect.
- Known limitations: the same guest can replay their own proof for 5 minutes; a reload drops context when storage is off; context text is cut to 600 characters; the server takes the last 10 supplied turns before filtering; with storage on, context follows the retention window instead of 4 hours; an idempotent retry with storage off gets no proof; an open live session is not closed when AI is disabled, and `packages/ai-providers/src/geminiLive.ts` returns the refusal to the model as a tool error.
- Environment: Firestore emulator, mocked Gemini and TTS, jsdom, and the local E2E stack for callable-level E2E 44 and 45. No real device or live model check.

**Developer fix (verified by focused QA):**
- `executeGuestLiveVoiceTool` now reads `restaurantAiConfigs/{restaurantId}` for the resolved guest scope on every call, after the existing authorization and `voiceEnabled` checks and before any tool runs. When `aiConfig.enabled !== true`, it refuses with `failed-precondition` and the existing `AI_DISABLED` message. Modified file: `functions/guestExperience.js`.
- `IMP-16 C2` in `functions/guestExperience.test.js` now asserts refusal of read and write tools while AI is off, ignored client flags, isolation from another restaurant's configuration and recovery after re-enabling. Three existing live-tool tests in that file and E2E 44 and 45 in `e2e/tests/resilience.spec.ts` now enable AI in their setup.
- Developer check: the four changed `guestExperience.test.js` tests passed on the Firestore emulator. Focused QA later reran them and passed E2E 44 and 45.

**User Story:**

As a guest,
I want to hear Gaia's replies even when the restaurant does not store transcripts,
So that voice works with any retention setting.

**Current State:**
`functions/guestExperience.js` `speakGuestMenuReply` (1013) requires a stored transcript. `createGuestLiveVoiceSecret` (1341) ignores `aiConfig.enabled` and gives live voice no prior text history.

**Gap:**
Disabling transcript storage silences text replies, and live voice bypasses the AI-enabled flag.

**Acceptance Criteria:**

1. Given voice is on and transcript storage is off, When Gaia replies to a typed message, Then the reply is spoken and no transcript is stored.
2. Given a client asks to speak arbitrary text, When received, Then the backend only speaks a reply it produced for that guest.
3. Given the restaurant's AI is disabled, When live voice is requested, Then it is refused.
4. Given earlier typed turns in this visit, When the guest switches to voice, Then the voice session has that context.

**Technical References:**
`functions/guestExperience.js`; `apps/guest-web/src/useGuestChatVoice.ts`

**Testing Requirements:**
Add cases to `functions/guestExperience.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-17 – Let Gaia report the real status of sent orders

**Type:** Feature (Implementation)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R13, R24

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** The local integration run passed 66 IMP-17 cases including F4, F10, E5 and the two shared IMP-16/17 flows. Guest-web and agent policy tests passed. Live model evaluation remains in QA-06.

**Implementation notes:**
- A read-only `get_submitted_order_status` tool with no arguments is available on guest-phone typed turns and on the server-locked guest live-voice session. Recognized status questions are answered by the server before the cart-review shortcut. A plain order review uses it when the cart is empty and dishes were sent. When the model calls the tool, `enforceAgentGroundingPolicies` replaces the answer with the verified summary.
- Data sources are `orders` and `preparationTasks`. Each dish's status comes from its own primary preparation task. `PENDING` and `IN_PROGRESS` are Sent; `HELD` with `approvalPending` on the dish or an option is Waiting for approval; `HELD` course-timed drinks are Sent with a note naming the course; `READY` is Ready; `SERVED` is Served. Rejected and cancelled dishes are listed separately. A missing, duplicate or unknown task is reported as unverifiable.
- Access comes from the authenticated guest scope. The lookup rechecks the open visit, the seated guest and the restaurant, branch and table. Personal orders belong to `beneficiaryParticipantId` or else `participantAuthUid`. Shared dishes appear only when `sharesFor` includes this guest. Queries are limited to this visit's orders for the guest and the visit's shared orders, and tasks are fetched in batches for those orders.
- Each order line and each remake is a separate entry. Quantity comes from the preparation task, so paid or partially paid units appear once. Remakes show their own status and billing state, and the extra remake billing line is not listed twice.
- A failed or timed-out lookup returns `verified: false` and Gaia says it cannot verify the status. An empty successful lookup says nothing has been sent yet. Replies cover Hebrew, English, Russian, Arabic, Spanish and French.
- Modified files: `functions/guestOrderStatus.js` (new), `functions/agent/orderStatus.js` (new), `functions/agent/tools.js`, `functions/agent/provider.js`, `functions/agent/safety.js`, `functions/providers/agent/gemini.js`, `functions/providers/realtime/gemini.js`, `functions/guestExperience.js`, `functions/guestLiveCart.js`.
- Assumptions and risks: Live voice and unrecognized typed phrasings depend on the model calling the tool. A question about one dish returns the whole list. A plain order review while the cart has items still shows the cart. An option prepared at another station does not hold back the dish's Ready or Served status. Legacy tasks without `primaryComponent` show as unverifiable. Option names use the stored kitchen language. Orders and tasks are read separately. More than 100 orders or 80 dishes makes the lookup unverifiable.

**Historical focused QA:**
- Result: FOCUSED_QA_FAILED on the retest of commit `7e1ebea` because the `IMP-17 F4` defect was open. Both developer fixes passed.
- Tests: 53 (51 emulator tests in `functions/guestExperience.test.js`, 1 in `apps/guest-web/src/firebaseGuest.voiceTurn.test.ts`, 1 in `apps/guest-web/src/GuestExperience.voiceTurn.test.tsx`), plus 2 shared IMP-16/17 emulator tests. The retest added `IMP-17 D4`–`D7`, `E5`, `F9` and `F10`.
- Tests passed: 51 acceptance tests and both shared tests. `IMP-17 F4` and `IMP-17 F10` recorded the defect as observed behavior in that round. The earlier round also passed 12 related existing `guestExperience.test.js` tests.
- Acceptance criteria: AC2 passed. AC1 and AC3 passed for recognized phrases and for a model call that cites the status evidence, but fail on the F4 paths below. All 18 status mappings, remakes, payment cases and the 100-order, 80-dish and 800-task limits behaved as specified.
- Defect found (`IMP-17 F4`, `F10`): on unrecognized typed phrasing, an unsupported model status claim reached the guest as `GROUNDED` and is signed for speech. This happens when the model calls no tool and cites no evidence, when it cites only `get_order_draft`, or when it calls `get_submitted_order_status` and then cites `get_order_draft` instead, including after a failed or timed-out lookup. Ready and Served claims, contradictions of a verified result and invented dishes all got through. `SERVER_BACKFILLED_EVIDENCE` in `functions/agent/evidenceRecovery.js` and the condition in `functions/agent/safety.js` `enforceAgentGroundingPolicies` let the claim through.
- Fixed defect: an order or task change between the first reads and the recheck now returns `verified: false`.
- Remaining snapshot window: a change after a document's final read and before the result is returned still yields `verified: true`. The result is the consistent state at the time of the last task batch, so it can be briefly stale but was not internally mixed. The visit, participant, table and roster reads are not rechecked.
- Read cost: a 70-dish lookup rose from 146 to 277 document reads (10 to 15 operations, +89.7%). A one-order, four-dish lookup rose from 10 to 13 (+30%). 800 tasks over 60 orders rose from 865 to 1337 (+54.6%).
- Known limitations: live voice and unrecognized typed phrasing depend on the model calling the tool; several review patterns in `functions/agent/orderStatus.js` are unreachable because `isOrderReviewRequest` rejects them, such as "What have I ordered?", "What did we order?", "מה הזמנו?" and "our order"; natural Spanish, French and Arabic "what did I order" questions are unrecognized; the 100-order limit counts shared visit orders the guest does not take part in; the participants read has no query limit; plus the assumptions listed above.
- Environment: Firestore emulator, scripted Gemini responses, jsdom. No browser or live model check.

**Developer fix (verified by focused QA):**
- After the task reads, `loadGuestOrderStatus` repeats the three order queries and every earlier task batch and compares document ids and Firestore `updateTime` values. Any difference, or a missing version, makes the lookup return `verified: false`.
- Task batches are read in order against one 800-task budget. Each query is limited to the remaining budget plus one, and exceeding 800 in total returns `verified: false`. Modified file: `functions/guestOrderStatus.js`.
- In `functions/guestExperience.test.js`, `IMP-17 D1` and `D2` now assert an unverifiable result, `D3` covers an added order and task changes between batches, `E2` reflects the new reads, and `E3` and `E4` cover the global task limit. A 70-dish lookup now uses 277 document reads in 15 operations.
- Developer check: `IMP-17 D1`–`D3` and `E1`–`E4` passed on the Firestore emulator. Focused QA confirmed both fixes. The `IMP-17 F4` defect remained open after that round.

**Developer fix for F4 (pending focused QA):**
- `functions/agent/orderStatusPolicy.js` holds the shared status policy. `enforceAgentGroundingPolicies` applies it to every guest-visit typed turn on the Gemini and OpenAI paths before checking cited evidence. When this turn ran `get_submitted_order_status`, the reply is that tool's own summary, or the localized cannot-verify reply if the lookup was not verified. When the tool did not run and the reply claims a preparation or submission status, the reply is the cannot-verify reply with `NEEDS_CLARIFICATION`.
- `recoverFromGroundingError` applies the same policy before backfilling evidence. An authorized cart change keeps its action and has only an unsupported status reply replaced.
- The signed speech turn is built from the enforced reply. Claim detection uses targeted patterns for the six status languages and leaves cart, menu and submission wording alone.
- Live voice: `GeminiLiveVoiceProvider` drops Live's own reply for a recognized or possibly status-related guest question, a Live `get_submitted_order_status` call, or a Live reply that claims a status. It asks `askGuestMenuAssistant` once with a recognized status question, which the server answers from the status lookup without a model call, and plays only the signed reply from `speakGuestMenuReply`. This routing runs in the browser because Gemini Live streams there directly. A late transcript or an unrecognized paraphrase can still let part of a Live reply through.
- Modified files: `functions/agent/orderStatusPolicy.js` (new), `functions/agent/liveOrderStatus.js` (new), `functions/agent/liveOrderStatus.d.ts` (new), `functions/agent/safety.js`, `functions/agent/evidenceRecovery.js`, `functions/guestExperience.js`, `functions/providers/realtime/gemini.js`, `packages/ai-providers/src/geminiLive.ts`, `apps/guest-web/src/firebaseGuest.ts`. Tests: `IMP-17 F4`, `F7` and `F10` now assert the fixed behavior; `F11`–`F16` and `F28` were added to `functions/guestExperience.test.js`, `F17`–`F20` to `functions/agent/orderStatusPolicy.test.js` and `F21`–`F27` to `apps/guest-web/src/liveOrderStatus.test.ts`.

**User Story:**

As a guest,
I want to ask Gaia where my order is,
So that I know whether it is sent, ready or served.

**Current State:**
`functions/guestExperience.js:686` and `functions/guestLiveCart.js:291` expose only the unsent cart to the agent.

**Gap:**
Gaia cannot see submitted order status.

**Acceptance Criteria:**

1. Given a guest has sent items, When they ask about their order, Then Gaia reports each item's backend status as sent, waiting for approval, ready or served.
2. Given another guest's items, When this guest asks, Then only this guest's items and shared items are reported.
3. Given status cannot be loaded, When asked, Then Gaia says it cannot verify the status.

**Technical References:**
`functions/guestExperience.js`; `functions/agent/tools.js`; `functions/guestLiveCart.js`; collections `orders`, `preparationTasks`

**Testing Requirements:**
Add integration cases to `functions/guestExperience.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-05 – Verify push-to-talk and mute on supported mobile devices

**Type:** QA (QA-only)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R11

**Priority:** P1

**Status:** Open

**User Story:**

As a QA engineer,
I want real-device evidence for voice,
So that voice ordering is proven outside simulation.

**Current State:**
Existing tests simulate voice tools (`e2e/tests/resilience.spec.ts:134,160`).

**Gap:**
Mute, release behavior and real speech on phones are unverified.

**Acceptance Criteria:**

1. Given iOS Safari and Android Chrome, When the guest holds the mic and speaks an order, Then the transcript appears and the item is added to the unsent cart.
2. Given mute is on, When Gaia replies, Then no audio plays; unmuting restores speech.
3. Given the restaurant disables voice, When the guest opens chat, Then the mic is unavailable.

**Technical References:**
`apps/guest-web/src/useGuestChatVoice.ts`; `packages/ai-providers/src/geminiLive.ts`

**Testing Requirements:**
- Implementation under test: `apps/guest-web/src/useGuestChatVoice.ts`; `packages/ai-providers/src/geminiLive.ts`
- Uncovered scenarios: Mute, release behavior and real speech on phones are unverified.
- Required testing: Add a mute-toggle component test; manual device testing on iOS and Android in Hebrew and English.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later; a manual test record listing device, OS, browser version, date and result per case.

**Dependencies:**
IMP-15, IMP-16

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### QA-06 – Run a live-model evaluation of Gaia ordering and grounding

**Type:** QA (QA-only)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R13, R14

**Priority:** P1

**Status:** Open

**User Story:**

As a QA engineer,
I want evidence from the real model,
So that grounding and ordering behavior are validated beyond offline tests.

**Current State:**
`functions/agent/conversationEvalMatrix.test.js` runs offline. E2E 43 mocks the assistant and the e2e venues disable AI.

**Gap:**
No recorded live-model evaluation on the current build.

**Acceptance Criteria:**

1. Given a fixed menu fixture, When the live model receives ordering, recommendation, allergy and out-of-menu prompts in each language, Then every named dish exists and prices match the backend.
2. Given an ambiguous request, When processed, Then Gaia asks for clarification and does not mutate the cart.

**Technical References:**
`functions/agent/`; `scripts/test-gemini-live-smoke.mjs`; `.cursor/skills/ai-waiter/SKILL.md`

**Testing Requirements:**
- Implementation under test: `functions/agent/`; `scripts/test-gemini-live-smoke.mjs`; `.cursor/skills/ai-waiter/SKILL.md`
- Uncovered scenarios: No recorded live-model evaluation on the current build.
- Required testing: Live-model evaluation against a staging or local stack with AI enabled. Evidence: recorded prompts, replies and pass/fail per case.
- Expected results: every acceptance criterion above holds.
- Evidence: a report of each prompt, the reply and the pass/fail result, with the model and commit.

**Dependencies:**
IMP-18, IMP-17

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-18 – Make Gaia identify as AI and give a reason for recommendations

**Type:** Feature (Implementation)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R13

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** conversationEvalMatrix checks text identity, Gemini Live instructions and verified menu reasons with no invented reason for a dish lacking evidence. Live audio was not exercised.

**User Story:**

As a guest,
I want Gaia to be clearly an AI and explain its recommendations,
So that I understand what I am talking to and why a dish is suggested.

**Original audit finding:**
`functions/agent/provider.js:130` asks for 2-3 items without a reason. `functions/agent/safety.js:101` lists only name and price. `functions/providers/realtime/gemini.js:262,271` casts live voice as "their table waiter".

**Original gap:**
No instruction prevents claiming to be human and recommendations carry no reason.

**Acceptance Criteria:**

1. Given a guest asks whether Gaia is human, When answered in text or voice, Then Gaia says it is an AI assistant.
2. Given a recommendation, When delivered, Then each dish has a short reason grounded in menu data.
3. Given no grounded reason is available, When recommending, Then Gaia does not invent one.

**Technical References:**
`functions/agent/provider.js`; `functions/agent/safety.js`; `functions/providers/realtime/gemini.js`

**Testing Requirements:**
Add cases to `functions/agent/conversationEvalMatrix.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-19 – Answer restaurant-information questions reliably in all languages

**Type:** Bug (Implementation)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R14

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** restaurantInfo tests cover 30 topic and language combinations with NOOP actions, scoped FAQ fallback, combined questions, missing information and Hebrew-to-English translation with a stub provider and number preservation checks.

**User Story:**

As a guest,
I want to ask about Wi-Fi, toilets, hours, kosher and parking in my language,
So that I get the restaurant's answer without calling staff.

**Original audit finding:**
`functions/agent/restaurantInfo.js` uses ASCII word boundaries that miss "baño" and "cachère", matches kosher narrowly, returns unavailable for empty or combined topics, and returns raw owner text. `functions/agent/tools.js:566` omits these fields.

**Original gap:**
Recognition, FAQ fallback and response language are incomplete.

**Acceptance Criteria:**

1. Given each of the five topics in each of the six languages, When asked, Then the configured answer is returned and no service request is created.
2. Given a topic field is empty and an FAQ entry covers it, When asked, Then the FAQ answer is used.
3. Given the owner's text is in Hebrew and the guest uses English, When answered, Then the answer is in English without changing facts.
4. Given no information exists, When asked, Then Gaia says it does not have that information.

**Technical References:**
`functions/agent/restaurantInfo.js`; `functions/agent/tools.js`; `functions/guestExperience.js:909,1403`

**Testing Requirements:**
Add a six-language unit matrix for `restaurantInfoAnswer`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### BLK-02 – Verify scheduled transcript cleanup in a deployed environment

**Type:** Integration (Blocked)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R12

**Priority:** P2

**Status:** Blocked

**User Story:**

As a restaurant owner,
I want expired transcripts to be deleted automatically,
So that retention settings are enforced in production.

**Current State:**
`functions/index.js` `cleanupVoiceTranscriptPrivacy` (1125) runs every 15 minutes. `docs/VOICE_TRANSCRIPT_PRIVACY.md` notes it needs Cloud Scheduler on the Blaze plan.

**Gap:**
Blocker: requires a deployed staging project with Cloud Scheduler enabled.

**Acceptance Criteria:**

1. Given the job is deployed, When a transcript passes its retention window, Then the next runs delete it.
2. Given a closed visit, When the sweep runs, Then its drafts and pending allergy disclosures are removed.

**Technical References:**
`functions/index.js`; `functions/guestChatRetention.js`

**Testing Requirements:**
Staging verification with recorded job logs.

**Dependencies:**
External: staging project with Cloud Scheduler.

**Definition of Done:**
The external dependency is available, the acceptance criteria pass in that environment, and the execution evidence is recorded.

### CLR-01 – Clarify staff access to guest chat and retention of approved allergy text

**Type:** Product Clarification

**Epic:** AI Waiter and Voice

**Requirement Reference:** R12, R25

**Priority:** P2

**Status:** Open

**User Story:**

As a product owner,
I want to decide who may read guest chat and how long approved allergy text is kept,
So that privacy behavior is explicit.

**Current State:**
`functions/guestExperience.js` `staffGuestMenuThreads` (464) lets operating staff read retained chat. `functions/phoneFloor.js:585` copies approved free-text allergies onto `preparationTasks`, which `functions/guestChatRetention.js` never sweeps.

**Gap:**
The specification calls chat private and forbids storing allergies in Guest Memory, but does not define staff chat access or operational retention of allergy text.

**Acceptance Criteria:**

1. Given this item, When the product owner decides, Then the decision states which roles may read guest chat and when approved allergy text is deleted.
2. Given the decision, When recorded, Then any resulting implementation work is filed as a separate story.

**Technical References:**
`functions/guestExperience.js`; `functions/phoneFloor.js`; `functions/guestChatRetention.js`; collections `guestMenuThreads`, `preparationTasks`

**Testing Requirements:**
None until decided.

**Dependencies:**
None

**Definition of Done:**
The product owner's decision is recorded in the product documentation and any follow-up stories are created.

### IMP-20 – Make the chat privacy notice match the retention default

**Type:** Bug (Implementation)

**Epic:** AI Waiter and Voice

**Requirement Reference:** R12

**Priority:** P3

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** Guest menu projection uses the effective transcript policy, defaulting to storage for 30 days. GuestExperience checks disabled and enabled notices with a custom 17-day window in all six languages.

**User Story:**

As a guest,
I want an accurate privacy notice,
So that I know whether my chat is kept.

**Original audit finding:**
`apps/guest-web/src/GuestChatScreen.tsx:17` says transcripts are kept only when retention is enabled, while `functions/agent/transcriptPrivacy.js:23` stores them unless disabled.

**Original gap:**
The notice implies opt-in retention.

**Acceptance Criteria:**

1. Given any guest language, When chat opens, Then the notice accurately describes whether transcripts are stored for this restaurant.

**Technical References:**
`apps/guest-web/src/GuestChatScreen.tsx`; `functions/agent/transcriptPrivacy.js`

**Testing Requirements:**
Add a component assertion for both retention states.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

## Epic: Menu and Ordering

### IMP-21 – Decrement every limited-stock count and record stock-out times

**Type:** Bug (Implementation)

**Epic:** Menu and Ordering

**Requirement Reference:** R18, R65

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Orders decrement every applicable item and branch limit in one transaction. The lower limit governs availability. Depletion writes a timestamp and one branch audit event. Manual stock-out events use the source update time. Both last-unit races admitted one order.

**User Story:**

As a shift manager,
I want every Only N left count to go down as orders arrive,
So that dishes are never oversold.

**Original audit finding:**
`functions/branchStock.js:62-63` decrements only branch settings. `apps/manager-console/src/RestaurantOperations.tsx:1635,1745` can set item-level limited stock. Manual stock-outs in `packages/firebase-data/src/management.ts:713-735` record no time.

**Original gap:**
Item-level limited stock never decrements and stock-out events are not recorded.

**Acceptance Criteria:**

1. Given an owner sets Only 2 left, When two units are ordered, Then the dish becomes Out of stock.
2. Given one unit remains, When two guests order it concurrently, Then exactly one succeeds.
3. Given a dish becomes Out of stock manually or by reaching zero, When it happens, Then a stock-out event with time, item, restaurant and branch is recorded.
4. Given the owner and shift manager view the same dish, When either changes stock, Then both see the same state.

**Technical References:**
`functions/branchStock.js`; `packages/firebase-data/src/management.ts`; `apps/manager-console/src/RestaurantOperations.tsx`; `apps/manager-console/src/ManagerQueue.tsx`; collections `menuItems`, `menuItemBranchSettings`; `firestore.rules:509-521`

**Testing Requirements:**
Add cases to `functions/phoneOrdering.test.js` and `packages/firebase-data/src/management.stock.test.ts`; update rules tests if access changes.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-22 – Keep accepting orders when the kitchen is marked Busy

**Type:** Bug (Implementation)

**Epic:** Menu and Ordering

**Requirement Reference:** R24

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Guest, staff and Gaia paths accept BUSY and block PAUSED, CLOSED and disabled ordering. Staff entry and the live voice cart use the same availability check as submission.

**User Story:**

As a shift manager,
I want marking the kitchen Busy to leave ordering available,
So that a busy period does not silently stop orders.

**Original audit finding:**
`functions/phoneOrdering.js:543` and `functions/guestExperience.js:583` require `kitchenStatus === "OPEN"`, while `functions/guestExperience.js:926,1123` and `functions/agent/actions.js:31` block only PAUSED and CLOSED. `apps/manager-console/src/ManagerQueue.tsx:420` offers Busy.

**Original gap:**
Gaia accepts items during Busy but submission fails.

**Acceptance Criteria:**

1. Given kitchen status is Busy, When a guest or staff member submits an order, Then it is accepted.
2. Given status is Paused or Closed, or ordering is disabled, When submitting, Then it is rejected.
3. Given any status, When checked by Gaia, staff entry and submission, Then all three agree.

**Technical References:**
`functions/phoneOrdering.js`; `functions/guestExperience.js`; `functions/agent/actions.js`; `functions/index.js:935`; `apps/manager-console/src/ManagerQueue.tsx`

**Testing Requirements:**
Add status cases to `functions/phoneOrdering.test.js` and `functions/guestExperience.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-23 – Search the whole menu and show only the unsent cart in the cart bar

**Type:** Bug (Implementation)

**Epic:** Menu and Ordering

**Requirement Reference:** R15

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** guestMenuBrowse and GuestExperience tests cover cross-category search, restoring the selected category, an empty bar after submission and totals for unsent quantities including extras.

**User Story:**

As a guest,
I want menu search to cover every category and the cart bar to show my unsent items,
So that I find dishes and see what I am about to order.

**Original audit finding:**
`apps/guest-web/src/guestMenuBrowse.ts:219` limits search to the selected category, which `apps/guest-web/src/GuestExperience.tsx:1305` always sets. Lines 1291-1298 fall back to earlier or table-wide totals.

**Original gap:**
Search misses dishes in other categories and the cart bar can show already-sent totals.

**Acceptance Criteria:**

1. Given Starters is selected, When the guest searches for a dessert, Then that dessert is listed.
2. Given the search is cleared, When the menu renders, Then the selected category is shown again.
3. Given the guest has sent items and no unsent items, When viewing the menu, Then the cart bar shows an empty cart.
4. Given unsent items, When shown, Then count and total include only those items and their options.

**Technical References:**
`apps/guest-web/src/guestMenuBrowse.ts` `visibleMenuItems`; `apps/guest-web/src/GuestExperience.tsx`

**Testing Requirements:**
Update `apps/guest-web/src/guestMenuBrowse.test.ts` and `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-24 – Push stock and bill changes to open guest screens

**Type:** Feature (Implementation)

**Epic:** Menu and Ordering

**Requirement Reference:** R15, R38, R41

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on fe30210 plus changes:** Six guest component checks, two Firestore emulator checks and a two-browser guest journey passed. Session-scoped Firestore signals refresh stock, payment methods and bills. Reconnect blocks payment until a fresh bill loads. Live voice uses order-change callbacks. Deployment requires the new Firestore triggers and rules.

**User Story:**

As a guest,
I want stock and bill changes to appear immediately,
So that I act on current information.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.tsx:599` and `apps/guest-web/src/useGuestBill.ts:86` poll every 5 seconds. Refresh errors are silent at `apps/guest-web/src/GuestExperience.tsx:596`.

**Original gap:**
Menu stock, bill and payment-method changes can lag by up to 5 seconds.

**Acceptance Criteria:**

1. Given a guest menu is open, When a manager marks a dish out of stock, Then the dish is greyed out without waiting for the next poll.
2. Given two guests view Bill, When one pays, Then the other's bill updates immediately.
3. Given the owner disables a payment method, When a guest has Pay open, Then that method disappears.
4. Given the live connection drops, When it reconnects, Then current state is reloaded and payment stays disabled until resynced.
5. Given a participant is on Chat, Menu or Table, When any payment at that table is recorded, Then that participant receives the payment notice naming the payer and covered diners.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`; `apps/guest-web/src/useGuestBill.ts`; `apps/guest-web/src/useGuestTableView.ts`; `functions/guestExperience.js`; `functions/phoneOrdering.js` `getGuestTableBill`

**Testing Requirements:**
Add component tests for pushed updates in `apps/guest-web/src/GuestExperience.test.tsx`; add rules tests for any new readable document.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-25 – Complete the Hide my allergens picker and keep allergen filters in voice

**Type:** Feature (Implementation)

**Epic:** Menu and Ordering

**Requirement Reference:** R17

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on fe30210 plus changes:** Eleven guest component and menu checks, one provider test, one Firestore emulator test and one English and Hebrew Edge journey passed. Verified the 17 localized allergens, visit-only free text, unverified warnings and allergen and dietary filtering on both live search tools. Guest web type check passed.

**User Story:**

As a guest with allergies,
I want to pick from the full allergen list and add a free-text allergy in the filter,
So that my concerns are captured wherever I declare them.

**Original audit finding:**
`apps/guest-web/src/guestMenuBrowse.ts` `allergenPickerOptions` (191) lists only allergens present on the menu. `functions/guestExperience.js` `liveToolArgs` (1310) drops allergen and dietary filters.

**Original gap:**
The picker is incomplete, has no free-text entry, and voice ignores allergen filters.

**Acceptance Criteria:**

1. Given the picker opens, When shown, Then the full predefined allergen list is available in the guest's language.
2. Given the guest adds a free-text allergy in the picker, When saved, Then it is kept for the session and no dish is marked safe because of it.
3. Given a live-voice request to exclude an allergen, When the tool runs, Then the filter is applied.
4. Given a new visit, When the menu opens, Then the filter is empty.

**Technical References:**
`apps/guest-web/src/guestMenuBrowse.ts`; `apps/guest-web/src/GuestExperience.tsx`; `functions/guestAllergens.js`; `functions/guestExperience.js`

**Testing Requirements:**
Extend `apps/guest-web/src/guestMenuBrowse.test.ts` and `functions/guestExperience.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-26 – Provide a distinct My order view with sent and unsent markers

**Type:** Feature (Implementation)

**Epic:** Menu and Ordering

**Requirement Reference:** R19

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** GuestExperience checks separate Review and Bill views, personal locked lines, rejection of a draft edit, and the transition to the bill after submission. Updated affected Playwright navigation without running E2E.

**User Story:**

As a guest,
I want a My order screen that marks each item sent or not sent,
So that I know what I can still change.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.tsx:1671-2098` combines the unsent cart and the table bill in `#guest-order`. Sent lines appear only inside collapsed bill cards.

**Original gap:**
There is no separate My order view and sent items have no per-item locked marker.

**Acceptance Criteria:**

1. Given unsent and sent items, When the guest taps Review or Edit, Then My order lists both with not-sent and sent (locked) markers.
2. Given a sent item, When shown in My order, Then it has no edit controls and indicates changes go through the manager.
3. Given the guest opens the Bill tab, When shown, Then the shared bill is displayed.
4. Given an edit is rejected, When the error appears, Then the previous draft is retained.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`; `apps/guest-web/src/GuestDinerBill.tsx`; `functions/phoneOrdering.js` `saveGuestDraftCart`

**Testing Requirements:**
Update `apps/guest-web/src/GuestExperience.test.tsx` and affected e2e navigation in `e2e/tests/`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-27 – Explain why an order could not be sent

**Type:** Bug (Implementation)

**Epic:** Menu and Ordering

**Requirement Reference:** R20, R24

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** GuestExperience checks named stock failures, menu refresh, paused stations, unavailable ordering, generic failures, retained drafts, retry keys and stale drink timing. phoneOrdering checks item and branch stock error details.

**User Story:**

As a guest,
I want to know why sending failed,
So that I can fix the cart and retry.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.tsx:1275-1277` maps every failure to `labels.submitFailed`.

**Original gap:**
Stock, station, timing and closed-visit failures are indistinguishable.

**Acceptance Criteria:**

1. Given an item went out of stock, When sending fails, Then the message names that item and the menu refreshes.
2. Given a station is paused or ordering is unavailable, When sending fails, Then a matching localized message is shown.
3. Given any failure, When shown, Then the cart is retained and retry reuses the same idempotency key for the same cart.
4. Given a stale drink timing, When sending fails, Then the existing drink-timing message from IMP-83 is kept.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx` `submitCart`; `functions/phoneOrdering.js` `submitOrder`

**Testing Requirements:**
Add failure-reason cases to `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-07 – Verify menu, stock and order submission through the guest UI

**Type:** QA (QA-only)

**Epic:** Menu and Ordering

**Requirement Reference:** R15, R18, R19, R20

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want browser coverage of stock changes and failed submissions,
So that the ordering flow is proven as guests see it.

**Current State:**
Most ordering e2e tests in `e2e/tests/ordering.spec.ts` call backend functions directly.

**Gap:**
Rendered stock updates, failed submission and recovery, and My order with mixed sent and unsent lines are not covered.

**Acceptance Criteria:**

1. Given a guest menu is open, When the shift manager sets a dish Out of stock in the Menu tab, Then the guest sees it greyed and cannot add it.
2. Given a submission fails, When the guest retries after recovery, Then exactly one order exists.
3. Given sent and unsent items, When My order opens, Then both states are visible.

**Technical References:**
`e2e/tests/ordering.spec.ts`; `e2e/tests/menu-stations.spec.ts`

**Testing Requirements:**
- Implementation under test: `e2e/tests/ordering.spec.ts`; `e2e/tests/menu-stations.spec.ts`
- Uncovered scenarios: Rendered stock updates, failed submission and recovery, and My order with mixed sent and unsent lines are not covered.
- Required testing: New UI e2e tests. Expected: visible state matches backend state.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-24, IMP-21, IMP-26, IMP-27

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

## Epic: Drink Timing

### IMP-28 – Fix linking, release and cancellation of course-timed drinks

**Type:** Bug (Implementation)

**Epic:** Drink Timing

**Requirement Reference:** R23, R63

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Personal and shared lines in one submission can link to the same course. A mixed card releases its linked drink regardless of task order. Voiding the only main cancels its unstarted drink and updates the bill. Another guest’s course leaves the drink held.

**User Story:**

As a bartender,
I want course-timed drinks to arrive exactly when their course is ready,
So that drinks are neither lost nor stuck.

**Original audit finding:**
`functions/phoneFloor.js:305` releases using only the first task per order. `functions/floorCorrections.js:241-247` voids without reconciling linked drinks. `functions/phoneOrdering.js:699` links only within one submit group.

**Original gap:**
Drinks can stay held after their course is ready or voided, and shared and personal lines cannot link.

**Acceptance Criteria:**

1. Given a mains card containing an item without a course and a main from the same order, When the card is marked Ready, Then the drink linked to the main is released regardless of task order.
2. Given the only main of a course is voided, When the void commits, Then its unstarted linked drink is reconciled the same way as a rejection.
3. Given a shared drink and a personal main in one submission, When With Mains is chosen, Then the drink links to that main.
4. Given another guest's course becomes ready, When that happens, Then this guest's drink stays held.
5. Given shared and personal lines can link, When timing options are computed, Then `functions/drinkTiming.js` `drinkTimingOptions` and `apps/guest-web/src/guestDrinkTiming.ts` `availableDrinkTimings` offer the same newly linkable courses.

**Technical References:**
`functions/courseLinks.js`; `functions/phoneFloor.js` `advanceCard`; `functions/floorCorrections.js`; `functions/phoneOrdering.js`; `functions/sharedDrafts.js`

**Testing Requirements:**
Add integration cases to `functions/phoneFloor.test.js` and `functions/phoneOrdering.test.js`; replace `functions/drinkCourseLink.test.js` with tests of `functions/courseLinks.js`.

**Dependencies:**
IMP-83

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-83 – Offer only drink timing options backed by an existing course

**Type:** Bug (Implementation)

**Epic:** Drink Timing

**Requirement Reference:** R21

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** Drink timing helper, order, guest and staff tests passed locally. The earlier browser run passed ordering scenarios 70 and 71. QA-08 passed locally on the later eeed675 working tree.

**User Story:**

As a guest,
I want to see only drink timing choices that match a real course,
So that my order is never rejected for a choice I was offered.

**Current State:**
`functions/drinkTiming.js` `drinkTimingOptions` (28), `apps/guest-web/src/GuestExperience.tsx:1132` and `apps/manager-console/src/StaffOrderEntry.tsx:124` offer all three choices whenever a cart has a drink and any non-drink. `functions/courseLinks.js` `linkDrink` (20-37) needs that course in the same submitted order or in an active earlier order of the same diner. `functions/guestExperience.js:422` exposes `isDrink` but not the item's course. `apps/guest-web/src/GuestExperience.tsx:1275-1277` shows a generic failure.

**Gap:**
Mixed orders offer timing choices that submission rejects, and a stale choice fails without a clear reason.

**Acceptance Criteria:**

1. Given a main and a drink with no earlier active starter, When timing is offered, Then only Now and With Mains are available.
2. Given a starter and a drink with no earlier active main, When timing is offered, Then only Now and With Starters are available.
3. Given a starter, a main and a drink, When timing is offered, Then Now, With Starters and With Mains are available.
4. Given an earlier active starter or main of the same diner, When a later cart contains a drink, Then the matching course option is available.
5. Given a course that exists only in a served, cancelled or another diner's order, When timing is offered, Then that course option is not available.
6. Given a dessert or another unsupported course type with a drink and no earlier active course, When the cart is reviewed, Then the drink goes Now without a timing question.
7. Given the guest cart, chat, voice and Staff order entry, When timing is offered, Then each uses the same availability rule as submission.
8. Given a selected course is no longer available at submission, When the order is sent, Then the backend rejects it with a clear timing validation result, the cart is kept, the guest is asked to choose again, and the drink is not assigned to another course.
9. Given an invalid timing value or an invalid `serviceOrderId`, When submitted, Then the backend rejects it and creates no order.
10. Given a valid Now, With Starters or With Mains choice, When submitted, Then the existing linking and release behavior is unchanged.

**Technical References:**
`functions/drinkTiming.js`; `functions/courseLinks.js`; `functions/phoneOrdering.js` `submitOrder`; `functions/guestExperience.js` `projectGuestBranchMenu`; `functions/guestLiveCart.js`; `apps/guest-web/src/GuestExperience.tsx`; `apps/guest-web/src/guestDrinkTiming.ts`; `apps/guest-web/src/entryFlow.ts`; `apps/guest-web/src/guestFlowLabels.ts`; `apps/manager-console/src/StaffOrderEntry.tsx`

**Testing Requirements:**
Update and extend `functions/drinkTiming.test.js`, `functions/phoneOrdering.test.js`, `functions/guestExperience.test.js`, `apps/guest-web/src/GuestExperience.test.tsx` and `apps/manager-console/src/StaffOrderEntry.test.tsx`. Browser coverage added as E2E 70 and 71 in `e2e/tests/ordering.spec.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-29 – Accept natural typed timing answers and clarify ambiguous ones

**Type:** Bug (Implementation)

**Epic:** Drink Timing

**Requirement Reference:** R22

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** A natural typed answer can set one drink’s timing. A bare choice with multiple unresolved drinks prompts for the drink. Negated and uncertain answers leave the timing unchanged.

**User Story:**

As a guest,
I want to answer the timing question in my own words,
So that typing works as well as the buttons.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.tsx` `matchingTiming` (1150) requires the exact label. `applyChannelTiming` (1178) silently discards a bare choice when several drinks are unresolved.

**Original gap:**
Typed answers are narrower than voice and ambiguity is ignored.

**Acceptance Criteria:**

1. Given one unresolved drink, When the guest types "with the starters please", Then that drink gets With Starters.
2. Given two unresolved drinks, When the guest types a bare timing, Then Gaia asks which drink and changes nothing.
3. Given a negated or uncertain phrase, When typed, Then no timing is set.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`; `apps/guest-web/src/guestDrinkTiming.ts`; `functions/drinkTiming.js` `spokenDrinkTiming`

**Testing Requirements:**
Add cases to `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-08 – Verify drink timing from guest choice to the Bar board

**Type:** QA (QA-only)

**Epic:** Drink Timing

**Requirement Reference:** R21, R22, R23

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Edge verified guest timing through the Bar in Hebrew and English, available choices, the stale-course message and cart retention. Screenshots use Playwright test output. Four cases passed in the initial run and the Bar case passed after correcting its language assertion.

**User Story:**

As a QA engineer,
I want a browser journey covering timing through to Bar,
So that timing stays consistent across screens.

**Original audit finding:**
`e2e/tests/timing-rejection.spec.ts` covers guest choices and writes captures into `docs/qa/captures/timing-rejection`.

**Original gap:**
No rendered Bar verification of timed drinks; no browser check that unavailable courses are hidden; the existing spec writes into the docs tree.

**Acceptance Criteria:**

1. Given a guest chooses With Mains, When the kitchen marks the mains Ready, Then the Bar board shows the drink under With Mains.
2. Given the timing spec runs, When it captures screenshots, Then they are written to the test output directory.
3. Given a guest adds a main and a drink with no earlier active starter, When the cart opens, Then only Now and With Mains are shown.
4. Given an earlier active course is served while the guest's cart still holds that timing, When the guest sends, Then a clear timing message is shown and the cart is kept.

**Technical References:**
`e2e/tests/timing-rejection.spec.ts`; `apps/manager-console/src/KitchenBoard.tsx`

**Testing Requirements:**
- Implementation under test: `e2e/tests/timing-rejection.spec.ts`; `apps/manager-console/src/KitchenBoard.tsx`
- Original coverage gaps: No rendered Bar verification of timed drinks; no browser check that unavailable courses are hidden; the existing spec writes into the docs tree.
- Required testing: Extend the UI e2e spec and move capture output.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-28, IMP-55, IMP-83

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

## Epic: Approvals

### IMP-30 – Hide held tasks from station devices at the data layer

**Type:** Security (Implementation)

**Epic:** Approvals

**Requirement Reference:** R25

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** Station reads allow PENDING, IN_PROGRESS, READY and SERVED. Managers retain HELD access. Firestore tests verify rejection of held reads and visibility after release.

**User Story:**

As a shift manager,
I want held items to be unreadable by station tablets,
So that unapproved allergy items never reach preparation.

**Baseline before implementation:**
`firestore.rules` `canReadStationTask` (1488) lets station devices read held tasks; only `stationTickets.ts:82` hides them.

**Original gap:**
Held-task visibility is enforced only in the UI.

**Acceptance Criteria:**

1. Given a held task, When a station device queries tasks, Then the held task is not returned.
2. Given the task is approved, When the station feed updates, Then the task appears with its allergy warning.
3. Given a manager, When viewing approvals, Then held tasks remain readable.

**Technical References:**
`firestore.rules`; `apps/manager-console/src/usePreparationFeed.ts`; collection `preparationTasks`; `firestore.indexes.json`

**Testing Requirements:**
Add rules tests to `tests/firebase/firestore.rules.test.ts` and update `preparationTasks.test.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-31 – Ground rejection alternatives and remove the legacy fourth hold

**Type:** Bug (Implementation)

**Epic:** Approvals

**Requirement Reference:** R28

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** The bill resolves menu IDs from the task or the original order line and includes the viewer’s own visit-wide allergy context. Alternatives exclude declared allergens and unknown disclosures. Legacy requiresManagerApproval alone no longer holds orders.

**User Story:**

As a guest,
I want a safe alternative based on all my declared allergies,
So that I am not offered an unsafe dish.

**Baseline before implementation:**
`functions/phoneOrdering.js:281` reads `menuItemId`, which tasks do not store. `apps/guest-web/src/guestRejection.ts:14-23` considers only the rejected item's allergens. `functions/phoneOrdering.js:641` adds a `requiresManagerApproval` hold.

**Original gap:**
Alternatives rely on name matching and partial allergy context, and a fourth approval type exists.

**Acceptance Criteria:**

1. Given a rejected item, When the bill is built, Then its `menuItemId` is returned.
2. Given the guest declared peanuts on another item in this visit, When an alternative is suggested, Then dishes containing peanuts are excluded.
3. Given a legacy `requiresManagerApproval` item without allergy, alcohol or quantity conditions, When ordered, Then it is not held.

**Technical References:**
`functions/phoneOrdering.js`; `apps/guest-web/src/guestRejection.ts`; `apps/manager-console/src/approvalQueue.ts`

**Testing Requirements:**
Extend `apps/guest-web/src/guestRejection.test.ts` and update `functions/phoneOrdering.test.js:417`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-32 – Use the configured approval reminder interval everywhere

**Type:** Bug (Implementation)

**Epic:** Approvals

**Requirement Reference:** R29

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification:** The console uses server reminder ordinals for the configured interval. The manager and guest notices refresh at each new interval and clear after a decision.

**User Story:**

As a shift manager,
I want to be re-alerted at the configured interval,
So that pending approvals are not forgotten.

**Baseline before implementation:**
`apps/manager-console/src/ApprovalsBoard.tsx:350` uses a fixed 180 seconds. `apps/manager-console/src/ManagerQueue.tsx:239` shows a static banner.

**Original gap:**
The console does not consistently follow or repeat the configured reminder.

**Acceptance Criteria:**

1. Given a 5-minute reminder, When an approval is 4 minutes old, Then no reminder is shown; at 5 minutes it is.
2. Given the approval remains pending for another interval, When it elapses, Then the console re-alerts.
3. Given the approval is resolved, When the next interval passes, Then no reminder appears.

**Technical References:**
`apps/manager-console/src/ApprovalsBoard.tsx`; `apps/manager-console/src/ManagerQueue.tsx`; `functions/branchIncidents.js`

**Testing Requirements:**
Add timer-based cases to `apps/manager-console/src/ApprovalsBoard.test.tsx` and `apps/manager-console/src/ManagerQueue.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-09 – Verify approval edge cases across guest, manager and station screens

**Type:** QA (QA-only)

**Epic:** Approvals

**Requirement Reference:** R25, R26, R27, R28, R29

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification:** Five Edge Playwright cases passed against local Auth, Firestore and Functions and both apps. They cover Kitchen allergy identities, repeat alcohol rejection and visit reset, mixed quantities, safe Chat alternatives and reminders at 4, 5 and 10 minutes followed by resolution.

**User Story:**

As a QA engineer,
I want coverage of remaining approval scenarios,
So that approval gates hold in every path.

**Baseline before implementation:**
E2E 11-13 and 31 are callable-level; E2E 60 covers rejection in the UI.

**Original gap:**
Kitchen allergy display, alcohol rejection and reset, mixed shared quantities, rendered alternatives and custom reminders are uncovered.

**Acceptance Criteria:**

1. Given an approved allergy item, When Kitchen renders it, Then the guest and approving manager are shown.
2. Given the first alcohol is rejected, When another alcohol is ordered, Then it is held again; a new visit also requires approval.
3. Given two personal and two shared units of one item, When submitted, Then quantity approval applies.
4. Given a safe alternative exists, When an item is rejected, Then Chat shows that alternative.
5. Given a custom reminder interval, When it elapses, Then manager and guest both see the reminder.

**Technical References:**
`e2e/tests/floor.spec.ts`; `e2e/tests/p0-r17-r28-r31.spec.ts`; `functions/phoneOrdering.test.js`

**Testing Requirements:**
- Implementation under test: `e2e/tests/floor.spec.ts`; `e2e/tests/p0-r17-r28-r31.spec.ts`; `functions/phoneOrdering.test.js`
- Uncovered scenarios: Kitchen allergy display, alcohol rejection and reset, mixed shared quantities, rendered alternatives and custom reminders are uncovered.
- Required testing: UI e2e and integration tests.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-30, IMP-31, IMP-32

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-33 – Honor the owner's explicit alcohol setting

**Type:** Bug (Implementation)

**Epic:** Approvals

**Requirement Reference:** R26

**Priority:** P3

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** alcohol tests verify explicit false wins over category, course and portion markers, explicit true is honored and legacy category detection still applies.

**User Story:**

As a restaurant owner,
I want my alcohol yes/no choice to be final,
So that non-alcoholic drinks are not held for approval.

**Original audit finding:**
`functions/alcohol.js` `menuItemIsAlcohol` (52) ignores `isAlcohol: false` when course, portion or category names match.

**Original gap:**
An explicit non-alcoholic setting can be overridden.

**Acceptance Criteria:**

1. Given a dish with `isAlcohol: false` in a cocktail category, When ordered, Then it is not held as alcohol.
2. Given a legacy dish without the flag, When ordered, Then the existing fallback detection still applies.

**Technical References:**
`functions/alcohol.js`; `apps/manager-console/src/RestaurantOperations.tsx:1652`

**Testing Requirements:**
Add cases to `functions/alcohol.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-34 – Let Gaia double-check large quantities in chat and voice

**Type:** Feature (Implementation)

**Epic:** Approvals

**Requirement Reference:** R27

**Priority:** P3

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** GuestExperience checks typed and final voice transcript yes/no, partial transcript blocking, separate submission, aggregate quantities, and renewed confirmation after edits even when reverted. Voice callbacks were simulated.

**User Story:**

As a guest,
I want to confirm a large quantity by replying to Gaia,
So that the check works in conversation.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.tsx:1227-1232` uses a checkbox; lines 1062-1063 do not accept a typed confirmation.

**Original gap:**
Typed or spoken confirmation cannot satisfy the double-check.

**Acceptance Criteria:**

1. Given four of one item, When Gaia asks to confirm and the guest replies yes in text or voice, Then the quantity is confirmed and the order can be sent.
2. Given the guest replies no, When processed, Then the cart stays editable and nothing is sent.
3. Given the cart changes after confirmation, When sending, Then confirmation is required again.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`; `functions/guestLiveCart.js:419`; `functions/phoneOrdering.js:681`

**Testing Requirements:**
Add cases to `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### CLR-03 – Clarify whether a rejection reason is mandatory

**Type:** Product Clarification

**Epic:** Approvals

**Requirement Reference:** R28

**Priority:** P3

**Status:** Open

**User Story:**

As a product owner,
I want to decide if managers must enter a rejection reason,
So that approval behavior matches intent.

**Current State:**
`functions/phoneFloor.js:516` requires a reason and E2E 60 asserts it.

**Gap:**
Specification pages 4 and 46 say the manager may add a short reason.

**Acceptance Criteria:**

1. Given this item, When decided, Then the decision states whether the reason is optional or required, per approval type if needed.

**Technical References:**
`functions/phoneFloor.js` `approvalDecision`; `apps/manager-console/src/ApprovalsBoard.tsx`; `e2e/tests/p0-r17-r28-r31.spec.ts:72`

**Testing Requirements:**
None until decided.

**Dependencies:**
None

**Definition of Done:**
The product owner's decision is recorded in the product documentation and any follow-up stories are created.

## Epic: Table View and Staff Order Entry

### IMP-35 – Correct table-view statuses and limit the nudge

**Type:** Bug (Implementation)

**Epic:** Table View and Staff Order Entry

**Requirement Reference:** R30

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** guestTableView and GuestTableView checks cover shared sender status and confirmation counts, pending approval badges, course-timed drinks and one chat nudge per diner and visit across reloads in the same browser tab.

**User Story:**

As a guest,
I want the table view to show each diner's real status,
So that the table is not misled.

**Original audit finding:**
`functions/guestTableView.js` `participantStatus` (69) ignores shared orders and lines 257-277 omit shared approval badges. `apps/guest-web/src/GuestTableView.tsx:68` labels held timed drinks Sent. `apps/guest-web/src/GuestExperience.tsx:396` repeats the nudge after reload.

**Original gap:**
Shared-only diners appear Choosing and some badges are wrong.

**Acceptance Criteria:**

1. Given a diner sent only a shared item, When the table view renders, Then that diner is not shown as Choosing and is not nudged.
2. Given a shared item awaits approval, When shown, Then it carries an approval badge.
3. Given a drink is waiting for its course, When shown, Then it is labeled as waiting for timing.
4. Given a diner was nudged, When they reload, Then the nudge is not repeated.

**Technical References:**
`functions/guestTableView.js`; `apps/guest-web/src/GuestTableView.tsx`; `apps/guest-web/src/GuestExperience.tsx`

**Testing Requirements:**
Add cases to `functions/guestTableView.test.js` and `apps/guest-web/src/GuestTableView.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-36 – Provide a dedicated Staff order entry screen

**Type:** Feature (Implementation)

**Epic:** Table View and Staff Order Entry

**Requirement Reference:** R32

**Priority:** P2

**Status:** Open

**User Story:**

As an authorized staff member,
I want a dedicated screen to pick a table session and diner,
So that I can take orders for guests without phones.

**Current State:**
`apps/manager-console/src/FloorPanel.tsx:320` embeds `StaffOrderEntry` inside the floor panel.

**Gap:**
There is no dedicated screen with session selection.

**Acceptance Criteria:**

1. Given an authorized staff member opens Staff order entry, When shown, Then active sessions of their branch can be selected.
2. Given a session is selected, When a diner is chosen or added, Then the order is entered for that diner.
3. Given the session closes during entry, When submitting, Then submission is rejected and the draft remains visible.

**Technical References:**
`apps/manager-console/src/StaffOrderEntry.tsx`; `apps/manager-console/src/FloorPanel.tsx`; `apps/manager-console/src/ManagerQueue.tsx`; `functions/guestExperience.js` `loadStaffOrderEntry`

**Testing Requirements:**
Update `apps/manager-console/src/StaffOrderEntry.test.tsx`.

**Dependencies:**
CLR-04

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-37 – Support For the table items in Staff order entry

**Type:** Feature (Implementation)

**Epic:** Table View and Staff Order Entry

**Requirement Reference:** R33

**Priority:** P2

**Status:** Open

**User Story:**

As an authorized staff member,
I want to add shared items for a no-phone diner,
So that their order has the same options as a phone order.

**Current State:**
`apps/manager-console/src/StaffOrderEntry.tsx` `submit` (205) sends only personal lines.

**Gap:**
Shared items cannot be entered by staff.

**Acceptance Criteria:**

1. Given staff entry, When an item is marked For the table with a split, Then it is submitted as a shared item with deterministic shares.
2. Given no split is chosen, When submitting, Then submission is blocked until a split is selected.
3. Given a shared dish and a drink in Staff order entry, When timing is offered, Then only courses linkable under the submission rule are available.

**Technical References:**
`apps/manager-console/src/StaffOrderEntry.tsx`; `functions/phoneOrdering.js` `submitStaffOrder`; `functions/sharedDrafts.js`

**Testing Requirements:**
Add cases to `apps/manager-console/src/StaffOrderEntry.test.tsx` and `functions/phoneOrdering.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### CLR-04 – Clarify who is authorized for Staff order entry

**Type:** Product Clarification

**Epic:** Table View and Staff Order Entry

**Requirement Reference:** R32, R03

**Priority:** P2

**Status:** Open

**User Story:**

As a product owner,
I want to define Staff order entry access,
So that authorization is implemented as intended.

**Current State:**
`functions/phoneOrdering.js` `assertStaffOrderRole` (454) allows every Owner and branch Shift Manager.

**Gap:**
Specification page 10 lists "Staff order entry access where authorized" on staff users without defining the rule.

**Acceptance Criteria:**

1. Given this item, When decided, Then the decision states whether access is role-based or a per-user flag and who sets it.

**Technical References:**
`functions/phoneOrdering.js`; `functions/staffAccounts.js`; collection `users`

**Testing Requirements:**
None until decided.

**Dependencies:**
None

**Definition of Done:**
The product owner's decision is recorded in the product documentation and any follow-up stories are created.

### QA-10 – Verify shared ordering and splits across multiple guest devices

**Type:** QA (QA-only)

**Epic:** Table View and Staff Order Entry

**Requirement Reference:** R30, R31

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want multi-device evidence for the table view and shared splits,
So that shared ordering is consistent for every diner.

**Current State:**
E2E 61 computes 1334/1333/1333 locally; E2E 50 is callable-level.

**Gap:**
Server-computed shares in the UI, split editing from Bill, the nudge and staff-entered diners are unverified.

**Acceptance Criteria:**

1. Given three guests and a ₪40 shared dish, When the bill renders, Then the server shares shown sum to 4000 agorot.
2. Given a guest changes the split from Bill, When saved, Then every guest sees the new split.
3. Given one share is paid, When another guest tries to edit the split, Then editing is locked.
4. Given one diner is still choosing after others confirmed, When chat opens, Then that diner alone is nudged.
5. Given a staff-entered diner, When the table view renders, Then they appear as a separate diner.

**Technical References:**
`e2e/tests/p0-r17-r28-r31.spec.ts`; `functions/payments/allocations.js`; `apps/guest-web/src/GuestTableView.tsx`

**Testing Requirements:**
- Implementation under test: `e2e/tests/p0-r17-r28-r31.spec.ts`; `functions/payments/allocations.js`; `apps/guest-web/src/GuestTableView.tsx`
- Uncovered scenarios: Server-computed shares in the UI, split editing from Bill, the nudge and staff-entered diners are unverified.
- Required testing: UI e2e with multiple browser contexts.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-35

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### QA-11 – Verify Staff order entry end to end in the browser

**Type:** QA (QA-only)

**Epic:** Table View and Staff Order Entry

**Requirement Reference:** R32, R33

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want a rendered staff-entry journey,
So that no-phone ordering is proven.

**Current State:**
E2E 14 is callable-level; `StaffOrderEntry.test.tsx` mocks the backend.

**Gap:**
Rendered submission with options and allergies is uncovered.

**Acceptance Criteria:**

1. Given a shift manager, When they enter an order with a required option and an allergy, Then the item is held for approval and appears for that diner in Table and Bill.
2. Given a retry after a network error, When resubmitted, Then one order and one diner exist.

**Technical References:**
`apps/manager-console/src/StaffOrderEntry.tsx`; `e2e/tests/`

**Testing Requirements:**
- Implementation under test: `apps/manager-console/src/StaffOrderEntry.tsx`; `e2e/tests/`
- Uncovered scenarios: Rendered submission with options and allergies is uncovered.
- Required testing: New UI e2e test.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-36, IMP-37

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

## Epic: Service Requests, Complaints and Remakes

### IMP-38 – Preserve allergy details and render remakes as their own cards

**Type:** Bug (Implementation)

**Epic:** Service Requests, Complaints and Remakes

**Requirement Reference:** R36, R53, R56

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Focused QA:**
- Implementation status: implemented.
- Tests added: 19 (3 emulator tests in `functions/phoneFloor.test.js`, 5 in `runnerJobs.test.ts`, 8 in `stationTickets.test.ts`, 2 in `KitchenBoard.test.tsx`, 1 in `RunnersBoard.test.tsx`).
- Tests passed: 19 new and 41 related existing tests (10 remake and card emulator tests, 31 station and runner frontend tests).
- Tests failed: 0. One new test first failed because its fixture reused an unkeyed complaint; the fixture was corrected.
- Acceptance criteria not covered: none of the four listed criteria.
- Environment limitations: Firestore emulator only, and the boards were exercised in jsdom with mocked Firebase.
- Full-system regression: not run. The Definition of Done suites and the Hebrew and English browser check remain open.

**Implementation notes:**
- `remakeTasks` copies the approved `allergyText`, `approvedByName`, `hasAllergyDisclosure` and `allergenReview` from the original tasks. Options fall back to the dish's allergy context, guest and approver. Cancelled option tasks are no longer copied. The stored `:remake:` component IDs are unchanged.
- `remakeKey` in `runnerJobs.ts` and `functions/preparationCard.js` gives each remake its own Kitchen, Bar and Runner card, and the backend validates that same grouping. Batches formed before this change stay whole.
- `preparationItems` strips the remake suffix before reading options and places the dish above its nested options. `StationRemakeBadge` shows the 🔁 icon once per card with the reason.
- Existing priority is kept: remakes lead on Kitchen and Bar, and on Runners they lead within each urgency level.
- Duplicate creation was already prevented by the complaint idempotency receipt and the transactional `createRemake` lookup. No change was needed.
- Modified files: `functions/floorCorrections.js`, `functions/preparationCard.js`, `apps/manager-console/src/runnerJobs.ts`, `stationTickets.ts`, `StationLine.tsx`, `usePreparationFeed.ts`, `KitchenBoard.tsx`, `RunnersBoard.tsx`, `styles.css`.
- Assumptions and risks: remakes created before this change do not gain the missing allergy context. Functions and the console should be released together, because a mismatched pair rejects remake card actions.

**User Story:**

As a cook,
I want a remake to carry the original allergy warning and appear as its own pinned card,
So that the replacement is prepared safely.

**Current State:**
`functions/floorCorrections.js` `remakeTasks` (271) drops `allergyText` and `approvedByName` and uses `:remake:` component IDs. `apps/manager-console/src/runnerJobs.ts:96-109` treats those as options. `apps/manager-console/src/stationTickets.ts:131` merges remakes into the course card.

**Gap:**
Remakes lose free-text allergy context and render incorrectly.

**Acceptance Criteria:**

1. Given an approved free-text allergy dish, When remade, Then the remake shows the same allergy text, guest and approving manager.
2. Given a remake with options, When rendered on Kitchen, Bar or Runners, Then the dish is the main line and its options are nested under it.
3. Given other items of the same course are pending, When a remake arrives, Then it appears as a separate top-priority card with an icon and reason.
4. Given a remake request is retried, When processed, Then only one remake exists.

**Technical References:**
`functions/floorCorrections.js`; `apps/manager-console/src/runnerJobs.ts` `preparationItems`; `apps/manager-console/src/stationTickets.ts`; `apps/manager-console/src/StationLine.tsx`; `functions/preparationCard.js`

**Testing Requirements:**
Add cases using real remake component IDs to `functions/phoneFloor.test.js`, `apps/manager-console/src/runnerJobs.test.ts` and `apps/manager-console/src/stationTickets.test.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-39 – Fix twice-charged remake lines

**Type:** Bug (Implementation)

**Epic:** Service Requests, Complaints and Remakes

**Requirement Reference:** R37, R40

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Focused QA:**
- Implementation status: implemented.
- Tests added: 10 emulator tests in `functions/phoneFloor.test.js`, prefixed `IMP-39`.
- Tests passed: 10 new and 44 related existing tests (35 remake, correction and payment tests in `functions/phoneFloor.test.js`, 9 in `functions/payments/allocations.test.js`).
- Tests failed: 0. One new test first exposed that an option cancelled before a full void was billed again; `remakeLine` was corrected.
- Acceptance criteria not covered: none of the three listed criteria.
- Environment limitations: Firestore emulator and demo card checkout only.
- Full-system regression: not run. The Definition of Done suites remain open.

**Implementation notes:**
- `priceRemake` now builds a twice-charged line with `remakeLine`. The dish and each option are copied separately with `quantityPaid`, `quantityReserved` and `quantityCancelled` set to 0. `comped`, `shares`, `unpaidSeatMinor` and `rejectedReason` are removed and `writeOffMinor` is 0. Identity, price and other metadata are kept.
- The line keeps the units still on the bill. An option removed on its own is left out, and every remaining option carries the dish quantity so `claimSelection` can claim them together. A fully removed or comped dish keeps the existing one-unit fallback, now including its options. An option whose task was cancelled before the dish task stays out.
- `chargeMinor` for a new line is that line's own amount.
- Only a new line is initialized. A repeated pricing call returns `alreadyPriced`, and an existing remake line is left as it is. The original line is not modified.
- Modified files: `functions/floorCorrections.js`.
- Assumptions and risks: remake lines created before this change are not repaired. Orders create each option with the dish quantity, and corrections reduce them together, so the dish quantity is used for every remaining option. The remake bill follows the original dish at pricing time, while remake kitchen tasks keep the quantities from the request. A full void also cancels the remake tasks, and `priceRemake` still accepts that remake; if the whole order is cancelled, the new line is not billed.

**User Story:**

As a guest,
I want a charged remake to be payable for exactly its price,
So that my bill is correct.

**Current State:**
`functions/floorCorrections.js:497-508` copies the original line, including modifier paid, reserved and cancelled counters and the `comped` flag.

**Gap:**
The new remake line inherits stale payment state on its modifiers.

**Acceptance Criteria:**

1. Given an original dish with a paid extra, When the remake is charged twice, Then the new line and its extras have zero paid, reserved and cancelled quantities.
2. Given that new line, When the guest pays it, Then payment succeeds for the full price including extras.
3. Given the same pricing call is repeated, When processed, Then only one remake line exists.

**Technical References:**
`functions/floorCorrections.js` `priceRemake`; `functions/phoneFloor.js` `claimSelection`

**Testing Requirements:**
Add a modifier case to `functions/phoneFloor.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-40 – Recognize natural service, complaint and cash requests in chat and voice

**Type:** Feature (Implementation)

**Epic:** Service Requests, Complaints and Remakes

**Requirement Reference:** R34, R35, R42

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Chat and finalized voice transcripts recognize tested service, complaint and cash phrases across six languages. Cash opens review of the guest share. Retries reuse the event key. Long complaint notes retain the beginning and end within 240 characters.

**User Story:**

As a guest,
I want to ask Gaia for help, report a problem or request cash in my own words,
So that my request reaches staff.

**Original audit finding:**
`apps/guest-web/src/chatServiceIntent.ts` and `apps/guest-web/src/cashPaymentIntent.ts` match fixed phrases. `functions/agent/provider.js:134` tells Gaia to point guests to the buttons. `functions/agent/tools.js` has no service, complaint or cash handling.

**Original gap:**
Free-form requests, including noise or AC complaints and messages over 240 characters, are not routed.

**Acceptance Criteria:**

1. Given a guest writes or says "it's really noisy here" in any guest language, When processed, Then Gaia apologizes and a complaint reaches Runners and the shift manager.
2. Given a natural request for napkins, When processed, Then one service request is created.
3. Given a natural request to pay in cash, When processed, Then Gaia offers the cash request for the guest's share.
4. Given a menu question that mentions water, When processed, Then no service request is created.
5. Given the same turn is retried, When processed, Then no duplicate request is created.
6. Given a service type is disabled by the owner, When requested in chat, Then Gaia says it is unavailable.

**Technical References:**
`apps/guest-web/src/chatServiceIntent.ts`; `apps/guest-web/src/cashPaymentIntent.ts`; `apps/guest-web/src/GuestExperience.tsx` `processServiceIntent`, `sendQuestion`; `functions/guestExperience.js`; `functions/agent/provider.js`; `functions/floorCorrections.js` `requestGuestComplaint`

**Testing Requirements:**
Add a six-language phrase matrix and integration cases for text and voice.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-41 – Show the remake price and keep undecided remakes resolvable

**Type:** Bug (Implementation)

**Epic:** Service Requests, Complaints and Remakes

**Requirement Reference:** R37

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Approvals and Floor show the remake price including applicable options. Paid or reserved dishes cannot be waived. A closed seat cannot be charged twice. The visit stays open until pricing is decided.

**User Story:**

As a shift manager,
I want to see the remake price and always be able to decide it,
So that remake charges are settled deliberately.

**Original audit finding:**
`apps/manager-console/src/ApprovalsBoard.tsx:380` and `apps/manager-console/src/FloorPanel.tsx:490` omit the price. `functions/phoneFloor.js` `finishSettledVisit` (190) can close a visit with an unpriced remake, after which `functions/floorCorrections.js:476` rejects pricing.

**Original gap:**
Price is missing and undecided remakes can be stranded.

**Acceptance Criteria:**

1. Given an undecided remake, When shown to the manager, Then guest name, dish, reason and price are displayed.
2. Given an undecided remake, When the table is otherwise settled, Then the visit stays open until the remake is priced.
3. Given the original dish is already paid, When pricing options are shown, Then unavailable choices are disabled with an explanation.

**Technical References:**
`apps/manager-console/src/ApprovalsBoard.tsx`; `apps/manager-console/src/FloorPanel.tsx`; `functions/phoneFloor.js`; `functions/floorCorrections.js`

**Testing Requirements:**
Update `apps/manager-console/src/ApprovalsBoard.test.tsx` and `functions/phoneFloor.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-42 – Align the service sheet and complaint routing

**Type:** Bug (Implementation)

**Epic:** Service Requests, Complaints and Remakes

**Requirement Reference:** R34, R35

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** The sheet offers enabled services and Something else. Complaints follow configured station routing and remain in Approvals after closure until acknowledged. Deployment requires the serviceRequests collection-group index in firestore.indexes.json.

**User Story:**

As a restaurant owner,
I want guests to see only configured service buttons and complaints to follow my routing,
So that service requests behave as configured.

**Original audit finding:**
`apps/guest-web/src/GuestServiceScreen.tsx:220-232` adds an always-on Bill button and complaint forms. `functions/floorCorrections.js:409` ignores `resolveServiceRoute`. `apps/manager-console/src/ApprovalsBoard.tsx:183` and `functions/branchIncidents.js:47` drop complaints when a visit closes.

**Original gap:**
Extra unconfigured actions, ignored complaint routes, and complaints lost at closure.

**Acceptance Criteria:**

1. Given the service sheet, When opened, Then only the owner-enabled buttons and Something else are shown.
2. Given a complaint type is routed to a custom station, When a complaint is filed, Then it goes to that station and the shift manager is still notified.
3. Given an unacknowledged complaint, When the visit closes, Then it remains in the manager's queue until acknowledged.

**Technical References:**
`apps/guest-web/src/GuestServiceScreen.tsx`; `functions/floorCorrections.js`; `functions/serviceRouting.js`; `apps/manager-console/src/ApprovalsBoard.tsx`; `functions/branchIncidents.js`

**Testing Requirements:**
Update `apps/guest-web/src/GuestServiceScreen.test.tsx`, `functions/phoneFloor.test.js` and `functions/branchIncidents.test.js`.

**Dependencies:**
IMP-40

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-12 – Verify service requests and complaints through the rendered screens

**Type:** QA (QA-only)

**Epic:** Service Requests, Complaints and Remakes

**Requirement Reference:** R34, R35, R36, R37

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Both Edge journeys passed locally. The guest saw Done after runner completion. A cold-dish complaint reached Runners, Approvals and Kitchen, and charging twice updated the guest bill to 64 ILS.

**User Story:**

As a QA engineer,
I want browser journeys for service and complaints,
So that requests reach the right staff.

**Original audit finding:**
E2E 15, 16 and 51-53 are callable-level.

**Original gap:**
Rendered service entry, live Done updates and the complaint-to-remake journey are uncovered.

**Acceptance Criteria:**

1. Given a guest opens service requests from Menu and requests water, When a runner taps Done, Then the guest sees Done.
2. Given a guest reports a cold dish and accepts a remake, When processed, Then Runners, the manager queue and Kitchen each show the corresponding item.
3. Given the manager prices the remake in Approvals, When saved, Then the guest bill reflects the choice.

**Technical References:**
`e2e/tests/floor.spec.ts`; `e2e/tests/corrections.spec.ts`

**Testing Requirements:**
- Implementation under test: `e2e/tests/floor.spec.ts`; `e2e/tests/corrections.spec.ts`
- Original coverage gaps: Rendered service entry, live Done updates and the complaint-to-remake journey are uncovered.
- Required testing: New UI e2e tests.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-40, IMP-42, IMP-38, IMP-39, IMP-41

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

## Epic: Bills and Payments

### IMP-43 – Allocate manual cash payments to items and make retries idempotent

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R40, R74

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Focused QA:**
- Implementation status: implemented. Focused QA fixed `settleSelection` so a partial selection above the remaining balance is rejected, aligned `FloorCashForm`, and restored the held-item rejection for option selections.
- Tests added: 13 (7 emulator tests in `functions/phoneFloor.test.js`, 6 component tests in `apps/manager-console/src/FloorPaymentIntegrity.test.tsx`). Two existing tests now seed historical unallocated payments with a fixture.
- Tests passed: 13 new and 14 related existing tests.
- Tests failed: 0 after the fix. The historical unallocated payment test failed before the fix.
- Acceptance criteria not covered: none of the four listed criteria.
- Environment limitations: Firestore emulator only, with backend functions called directly. The console was exercised in jsdom with mocked callables.
- Remaining risk: guest item accounts, guest cash requests and demo checkout still cap a selection at the remaining balance, which is existing tested behavior outside manual cash.
- Full-system regression: not run. The Definition of Done suites and the Hebrew and English browser check remain open.

**Implementation notes:**
- `recordStaffPayment` accepts `participantIds` or `selections` for manual cash and marks exactly those units or shares paid through `claimSelection`. The submitted amount must equal the server-computed amount.
- Without a selection, `settleRemainder` accepts only the full remaining balance. A partial amount is rejected.
- The idempotency record stores a fingerprint of the manual payment, so reusing a key for a different payment is rejected. The console keeps an unresolved attempt and its key in session storage and offers only a retry of that same payment until the server answers definitively.
- `getTableFloor` returns the payable `cashItems`. The cash form offers Full remainder, Guests and Items. Historical payments without coverage are still read and shown.
- Modified files: `functions/phoneFloor.js`, `apps/manager-console/src/FloorPanel.tsx`, `apps/manager-console/src/FloorCashForm.tsx`, `apps/manager-console/src/floorRetry.ts`.
- Assumptions and risks: a partial selection is charged at its item price and is rejected when that price exceeds the remaining balance. Selecting every remaining charge collects the whole remaining balance, including any service charge. The unresolved attempt survives a reload in the same tab only.

**User Story:**

As a shift manager,
I want cash I record to settle specific items exactly once,
So that the bill stays consistent.

**Current State:**
`functions/phoneFloor.js` `settleRemainder` (138) returns no allocation for partial amounts. `apps/manager-console/src/FloorPanel.tsx:466-477` accepts a free amount and creates a new idempotency key on each attempt.

**Gap:**
Partial manual cash leaves items payable and a retry can record cash twice.

**Acceptance Criteria:**

1. Given a manager records cash, When choosing what to settle, Then they select guests, items or the full remainder and those items are marked paid.
2. Given a partial amount without a selection, When submitted, Then the backend rejects it.
3. Given a submission times out, When the manager retries, Then the same idempotency key is used and one payment exists.
4. Given historical unallocated payments, When viewed, Then they remain readable.

**Technical References:**
`functions/phoneFloor.js` `recordStaffPayment`, `settleRemainder`; `apps/manager-console/src/FloorPanel.tsx`; collections `payments`, `orders`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js` and `apps/manager-console/src/FloorPanel.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-44 – Allow payment of a partially voided shared dish

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R40, R63

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Focused QA:**
- Implementation status: implemented. No production change was needed.
- Tests added: 10 (8 unit tests in `functions/payments/allocations.test.js`, 2 emulator tests in `functions/phoneFloor.test.js`).
- Tests passed: 10 new and 3 related existing tests.
- Tests failed: 0.
- Acceptance criteria not covered: none of the three listed criteria.
- Environment limitations: Firestore emulator only, with backend functions called directly. The guest UI was not exercised.
- Full-system regression: not run. The Definition of Done suites remain open.

**Implementation notes:**
- `claimShares` accepts a shared line while at least one unit remains. A whole-line claim must match the remaining quantity, which `openRemainderSelections` already sends.
- `sharesFor` splits the remaining amount of the dish and its modifiers and recomputes a split whose shares are all open. `claimShares` rejects a split that does not sum to the remaining amount.
- `cancelUnpaid` drops an all-open split. The existing `lockedMoney` guard still rejects voids of reserved or paid shares. `projectSession` already bills the remaining quantity and was not changed.
- Modified files: `functions/payments/allocations.js`, `functions/floorCorrections.js`.
- Assumptions and risks: a client that sends the original quantity for a whole partially voided shared line is now told to refresh.

**User Story:**

As a guest,
I want to pay my share of a shared dish after part of it was voided,
So that the table can settle.

**Current State:**
`functions/payments/allocations.js` `claimShares` (60) rejects any shared line with `quantityCancelled`, while `functions/floorCorrections.js:244` allows partial voids.

**Gap:**
A partially voided shared line can never be paid.

**Acceptance Criteria:**

1. Given two shared units and one is voided before any payment, When shares are computed, Then they cover only the remaining unit and sum exactly.
2. Given a guest pays their share of that line, When processed, Then payment succeeds.
3. Given a share is already reserved or paid, When a void is attempted, Then it remains rejected.

**Technical References:**
`functions/payments/allocations.js`; `functions/floorCorrections.js`; `functions/phoneOrdering.js` `projectSession`

**Testing Requirements:**
Add integration cases to `functions/phoneFloor.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-45 – Remove the unrecoverable whole-table closure with a balance

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R47, R64

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Focused QA:**
- Implementation status: implemented. Recovery authorization was then restricted to the branch Shift Manager under the approved product decision.
- Tests added: 6 (3 emulator tests in `functions/phoneFloor.test.js`, 3 component tests in `apps/manager-console/src/FloorPaymentIntegrity.test.tsx`). The earlier Platform Admin test was replaced by a rejection test covering Platform Admins, Shift Managers of another restaurant or branch, inactive Shift Managers and Owners, both before recovery and on replay. Existing tests in `functions/phoneFloor.test.js`, `functions/seating.test.js` and `functions/guestExperience.test.js` were updated for the rejected `EXCEPTIONAL` mode.
- Tests passed: 6 new and 5 related existing tests after the authorization change. The earlier run passed 5 new and 6 related existing tests.
- Tests failed: 0.
- Acceptance criteria not covered: none of the three listed criteria.
- Environment limitations: stuck tables were created with a fixture that mirrors the earlier closure. Firestore emulator only, and the console was exercised in jsdom with mocked callables.
- Full-system regression: not run. The Definition of Done suites and the Hebrew and English browser check remain open.

**Implementation notes:**
- The console no longer offers closure with a balance and points to Close unpaid seat. `closeTableSession` rejects `EXCEPTIONAL` and keeps the `NORMAL` path.
- `getBranchFloor` lists tables stuck by an earlier exceptional closure. A Shift Manager resolves one with a reason through `closeTableSession` mode `RECOVER_EXCEPTIONAL`, handled by `recoverExceptionalClosure`.
- Recovery reuses the IMP-65 seat write-off for each guest, records any unassigned items and the remaining adjustment, and closes open tasks while storing their previous status. The original closure type, reason and balance at closure are kept, and `exceptionalRecovery` records the prior totals.
- `performClearTable` accepts a recovered exceptional closure. The end-of-day report does not count recovery seat write-offs again after the original exceptional closure.
- Approved decision: exceptional recovery is for the `Shift Manager` only. `Platform Admin` is not authorized for exceptional recovery, and Owners remain denied. `canRecoverExceptionalClosure` requires an active Shift Manager membership for the restaurant and branch that own the session. It is checked inside the transaction before an idempotent replay, and a rejection returns `permission-denied`. `getBranchFloor` and `staffCanRecoverExceptionalClosure` in the console offer recovery only to that Shift Manager. `firestore.rules` needed no change because clients cannot write `tableSessions`.
- Modified files: `functions/phoneFloor.js`, `functions/floorCorrections.js`, `functions/seating.js`, `functions/endOfDayExceptions.js`, `apps/manager-console/src/FloorPanel.tsx`, `apps/manager-console/src/approvalQueue.ts`, `apps/manager-console/src/AuditHistory.tsx`.
- Assumptions and risks: open tasks are cancelled explicitly by recovery itself and the console says so before resolving. This is separate from the financial-only IMP-65 seat closure. The recovered session's gross total is set to the amount paid, with the difference stored as `exceptionalRecovery.adjustmentMinor`.

**User Story:**

As a shift manager,
I want closing a table never to leave it permanently blocked,
So that every table can be turned over.

**Current State:**
`functions/phoneFloor.js` `closeTableSession` (2139) in EXCEPTIONAL mode stores an outstanding balance on the table, and `functions/seating.js:227` then refuses to clear it. `apps/manager-console/src/FloorPanel.tsx:538` exposes this action.

**Gap:**
A table closed this way can never be cleared, and active tasks are left behind.

**Acceptance Criteria:**

1. Given the manager console, When viewing a visit, Then whole-table closure with a balance is not offered and unpaid guests are handled by Close unpaid seat.
2. Given a client calls EXCEPTIONAL closure, When received, Then it is rejected.
3. Given a table already stuck from an earlier exceptional closure, When a shift manager resolves it with a reason, Then the table can be cleared and the history is preserved.

**Technical References:**
`functions/phoneFloor.js`; `functions/seating.js` `performClearTable`; `apps/manager-console/src/FloorPanel.tsx`; collections `tables`, `tableSessions`

**Testing Requirements:**
Update `functions/phoneFloor.test.js`, `functions/seating.test.js` and `apps/manager-console/src/FloorPanel.test.tsx`.

**Dependencies:**
IMP-65

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-46 – Show accurate payment state on the shared bill

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R38

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** 93 focused guest tests and 11 related emulator tests passed. Edge checks in English and Hebrew used a local GuestExperience fixture with simulated bills. Verified notices for two payments, per-line attribution, staff cash, written-off shares, split amount and count, and expansion and collapse. QA-24 passed locally with four browser contexts.

**Implementation notes:**
- `WRITTEN_OFF` shares get their own `written_off` state. They are labelled "Written off", cannot be selected and are excluded from the diner card's total and outstanding amounts. The table view's shared-dish breakdown uses the same label.
- Each bill line shows the payer and method of the payments whose coverage matches that line's `orderId` and `lineId`, and for a share that share's participant. The collapsed card shows a payer or method only when all of that diner's covering payments agree.
- Shared dishes show their total amount and split count on the bill's shared-dish row, with a read-only row when the allocation editor is unavailable. Each share line also shows the split count.
- The expandable diner cards keep their existing `<details>` interaction.
- Every payment newly seen in a refresh gets its own notice. Seen payment IDs are kept per session and viewer, so later refreshes do not repeat them.
- Cash without a guest payer and with `STAFF_RECORDED` or no `recordingSource` is presented as recorded by staff in the notice, the payment list, the line and the receipt. Covered diners are named only when coverage identifies them.
- `getGuestTableBill` exposes paid quantities and falls back to stored payment coverage if account lines are empty. Allocation rules are unchanged.
- Modified files: `apps/guest-web/src/guestBillSummary.ts`, `apps/guest-web/src/guestBillCards.ts`, `apps/guest-web/src/GuestDinerBill.tsx`, `apps/guest-web/src/GuestExperience.tsx`, `apps/guest-web/src/guestFlowLabels.ts`, `apps/guest-web/src/entryFlow.ts`, `apps/guest-web/src/GuestTableView.tsx`.
- New notices are retained per viewer and visit while the payment is recorded. Reversed payments disappear. A paid line lacking matching coverage displays an unavailable-details label, and a known payer without coverage is named only at payment level. Partial payments reduce the outstanding quantity. Shared totals include written-off shares to preserve the original split.

**User Story:**

As a guest,
I want each bill line to show its real payment state,
So that I know what is still owed.

**Baseline before implementation:**
`apps/guest-web/src/guestBillSummary.ts:29` treats `WRITTEN_OFF` shares as open. `apps/guest-web/src/guestBillCards.ts:59` and `apps/guest-web/src/GuestDinerBill.tsx:101` apply one payer and method to every line. `apps/guest-web/src/GuestExperience.tsx:1910` shows only the shared dish name. The table-wide payment notice at `apps/guest-web/src/GuestExperience.tsx:370-392,1403-1409` keeps only the first new payment found in a refresh.

**Original gap:**
Written-off shares look payable, mixed payments are misattributed, split details are missing, and a second payment in the same refresh gets no notice.

**Acceptance Criteria:**

1. Given a written-off share, When the bill renders, Then it is not shown as open or selectable.
2. Given one guest's items were paid by two payers with different methods, When expanded, Then each line shows its own payer and method.
3. Given a shared dish, When shown on Bill, Then its amount and split count are displayed.
4. Given the bill renders, When a diner card is tapped, Then it expands to show that diner's itemized lines and collapses again.
5. Given two payments are recorded between refreshes, When the bill refreshes, Then each payment's payer and covered diners are shown in the payment notice.
6. Given staff recorded cash without a guest payer, When the notice appears, Then it identifies the payment as recorded by staff and names the covered diners when coverage exists.

**Technical References:**
`apps/guest-web/src/guestBillSummary.ts`; `apps/guest-web/src/guestBillCards.ts`; `apps/guest-web/src/GuestDinerBill.tsx`; `functions/phoneOrdering.js` `getGuestTableBill`; `apps/guest-web/src/GuestExperience.tsx` payment notice

**Testing Requirements:**
Add cases to `apps/guest-web/src/guestBillSummary.test.ts` and `apps/guest-web/src/GuestExperience.test.tsx`. Keep the existing expandable-card and table-wide notice tests passing.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-47 – Retire the legacy separate-bill reservation

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R40, R80

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Selected items go directly to payment. The guest reservation action and public creation callable were removed. Existing holds can still be cancelled. Hosted payment reservations remain internal.

**User Story:**

As a guest,
I want selecting items to lead directly to payment,
So that I do not lock items I cannot pay.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.tsx:1961-1980` offers Save this separate bill. The resulting hold can only be paid by Demo Card (2001).

**Original gap:**
The hold has no cash path, and no PayPlus path when PayPlus is enabled.

**Acceptance Criteria:**

1. Given selected items, When shown, Then only the pay action is offered.
2. Given an existing legacy reservation, When viewed, Then the guest can cancel it.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`; `apps/guest-web/src/firebaseGuest.ts` `reserveItems`; `functions/phoneFloor.js` `createItemPaymentAccount`

**Testing Requirements:**
Update `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-48 – Move a table to Needs clearing when a correction settles it

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R47, R63, R64

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** A paid visit moves to Needs clearing when a correction settles the balance and preparation has finished. An entirely comped visit with no payment remains eligible for manual closure.

**User Story:**

As a hostess,
I want tables settled by a correction to move to Needs clearing,
So that tables turn over without manual steps.

**Original audit finding:**
`functions/floorCorrections.js` `writeProjection` (149) never calls `finishSettledVisit`.

**Original gap:**
A void, comp, free remake or closed seat that zeroes the balance leaves the visit open.

**Acceptance Criteria:**

1. Given a served table with a partial payment, When a correction reduces the balance to zero, Then the visit closes and the table becomes Needs clearing.
2. Given preparation is still active, When the balance reaches zero, Then the visit stays open until it finishes.
3. Given nothing was ever paid and the whole bill was comped, When served, Then staff can close the visit normally.

**Technical References:**
`functions/floorCorrections.js`; `functions/phoneFloor.js` `finishSettledVisit`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js`.

**Dependencies:**
IMP-41

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-82 – Default the PayPlus feature toggle to OFF and enforce it on the backend

**Type:** Feature (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R41, R81

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** Missing and null flags default to OFF. Server, profile and settings tests passed. Existing explicit opt-ins are preserved. Deployment without provider secrets and existing stored opt-ins still need checking.

**User Story:**

As a platform operator,
I want PayPlus to stay off unless it is explicitly enabled,
So that V1 can run on cash without depending on a payment provider.

**Baseline before implementation:**
Two gates exist. `functions/payments/payplus.js` `payplusEnabled` (40) requires server configuration (`PAYPLUS_MODE`, `PAYPLUS_RESTAURANT_ID`, `PAYPLUS_PAGE_UID`). `payplusRestaurantEnabled` (46) also reads `restaurants.payplusPaymentsEnabled` and treats a missing value as ON. The same default is in `packages/firebase-data/src/management.ts:134` and `apps/manager-console/src/AdminSettings.tsx:288`. New checkouts are gated in `functions/phoneOrdering.js:315` and `functions/phoneFloor.js:1040,1685`. `functions/index.js:1895-1920` binds the `PAYPLUS_API_KEY` and `PAYPLUS_SECRET_KEY` secrets to the PayPlus functions.

**Original gap:**
Before the fix, the toggle defaulted to ON wherever server PayPlus configuration existed, and deploying the functions may require the bound PayPlus secrets even when PayPlus is unused.

**Acceptance Criteria:**

1. Given a restaurant with no stored `payplusPaymentsEnabled`, When the bill is loaded or a new PayPlus checkout is requested, Then PayPlus is not offered and the backend rejects the checkout before reserving items.
2. Given the toggle is OFF, When a stale client calls `payplusCheckout` for a new payment, Then the backend rejects it and no reservation is created.
3. Given the toggle is OFF and no PayPlus credentials exist, When a guest orders, views the bill and pays cash, Then every step succeeds.
4. Given server PayPlus configuration is present and the toggle is explicitly ON, When a guest pays, Then the existing PayPlus checkout behaves as currently implemented.
5. Given the toggle is ON but server configuration is absent, When the bill is loaded, Then PayPlus remains unavailable.
6. Given the owner opens Settings where PayPlus is available and no value is stored, When the form renders, Then the PayPlus toggle is unchecked.
7. Given the toggle is switched ON or OFF, When saved, Then `cashPaymentsEnabled`, Demo Card availability and existing payments are unchanged.
8. Given a PayPlus link was already issued before the toggle was turned OFF, When the webhook or reconciliation receives verified success, Then that payment still settles once; an unstarted reservation is released as today.
9. Given a guest or shift manager, When they try to write `payplusPaymentsEnabled`, Then the write is denied.
10. Given a Firebase project without PayPlus secrets, When Cloud Functions are deployed with PayPlus OFF, Then deployment does not require PayPlus credentials and the PayPlus code remains available for later activation.

**Technical References:**
`functions/payments/payplus.js` `payplusEnabled`, `payplusRestaurantEnabled`; `functions/phoneOrdering.js` `getGuestTableBill`; `functions/phoneFloor.js` `createItemPaymentAccount`, `hostedCheckout`, `reconcilePayplus`; `functions/payments/webhook.js`; `functions/index.js` `getPaymentCapabilities`, `payplusCheckout`, `payplusWebhook`, `reconcilePayplusSandbox`; `packages/firebase-data/src/management.ts`; `packages/firebase-data/src/types.ts`; `apps/manager-console/src/AdminSettings.tsx`; `apps/guest-web/src/GuestExperience.tsx:364,1712,2007`; `firestore.rules:208,340`; collection `restaurants`

**Testing Requirements:**
Update the default-value expectations in `functions/payments/payplus.test.js`, `functions/phoneFloor.test.js:613`, `packages/firebase-data/src/management.paymentProvider.test.ts:109` and `apps/manager-console/src/AdminSettings.test.tsx:86`. Keep every existing PayPlus test by setting the toggle ON in its fixture. Requires verification: whether deploying Cloud Functions without PayPlus secrets succeeds, and whether any existing restaurant already stores `payplusPaymentsEnabled: true` from an earlier save of the default-checked form.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-13 – Verify the shared bill, cash and clearing flows in the browser

**Type:** QA (QA-only)

**Epic:** Bills and Payments

**Requirement Reference:** R38, R39, R40, R41, R42, R43, R45, R46, R47

**Priority:** P1

**Status:** Open

**User Story:**

As a QA engineer,
I want rendered multi-device payment journeys,
So that payment behavior is proven as guests and staff see it.

**Current State:**
Most payment e2e tests in `e2e/tests/payment.spec.ts` are callable-level; only E2E 19-22 drive the UI.

**Gap:**
Remaining balance, runner cash collection and undo, method switching, reordering and clearing are not rendered.

**Acceptance Criteria:**

1. Given two guests, When one pays for the other, Then both see the same totals and the expanded diner card shows who paid.
2. Given a guest requests cash, When a runner taps the card, Then the bill, manager console and report show the cash.
3. Given the runner undoes that cash from Done, When processed, Then the balance and request return.
4. Given a guest cancels a cash request, When they choose another method, Then payment succeeds once.
5. Given a decline, When the guest switches to cash, Then the manager incident appears and later clears.
6. Given the table is fully paid and served, When a runner clears it, Then Hostess shows Free.
7. Given no payment method is enabled, When Pay opens, Then the no-methods message is shown.
8. Given the PayPlus toggle is OFF, When these journeys run, Then cash payment, undo and clearing complete without PayPlus.

**Technical References:**
`e2e/tests/payment.spec.ts`; `e2e/tests/corrections.spec.ts`

**Testing Requirements:**
- Implementation under test: `e2e/tests/payment.spec.ts`; `e2e/tests/corrections.spec.ts`
- Uncovered scenarios: Remaining balance, runner cash collection and undo, method switching, reordering and clearing are not rendered.
- Required testing: New UI e2e tests with multiple browser contexts.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-46, IMP-50, IMP-43, IMP-44, IMP-53, IMP-48

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### QA-23 – Verify the PayPlus toggle and independent cash payments

**Type:** QA (QA-only)

**Epic:** Bills and Payments

**Requirement Reference:** R41, R42, R81

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** Edge Playwright passed against local Auth, Firestore and Functions on fe30210 plus local changes. All three journeys in `e2e/tests/qa-23.spec.ts` passed. Cash settled with no configuration. The owner Settings form saved PayPlus ON and OFF. The guest saw the sandbox card only when enabled, cash remained available, and the backend rejected direct checkout when disabled. Focused Firestore rules covered the full Settings payload, malformed values and unauthorized writes. Synthetic PayPlus integration checks passed. See [QA-23 defect](../qa/QA-23-owner-settings-defect.md). Commit verification remains pending.

**User Story:**

As a QA engineer,
I want evidence that cash works with PayPlus off and that enabling PayPlus restores the existing checkout,
So that the optional capability cannot disrupt V1 payments.

**Original audit finding:**
`functions/phoneFloor.test.js:613` covers the owner flag at the backend level. `apps/guest-web/src/GuestExperience.test.tsx:2064` covers an existing reservation after checkout is hidden.

**Original gap:**
No rendered journey covers the default-OFF toggle, a cash-only flow without PayPlus configuration, or switching the toggle ON.

**Acceptance Criteria:**

1. Given a default restaurant and no PayPlus configuration, When a guest opens Pay, Then only the enabled methods are shown and a cash payment completes.
2. Given synthetic PayPlus configuration and an unset toggle, When a guest opens Pay, Then PayPlus is absent.
3. Given the owner enables the toggle with synthetic PayPlus configuration, When the guest reloads Pay, Then the PayPlus action appears and cash remains available.
4. Given the owner disables the toggle, When the guest reloads Pay, Then PayPlus disappears and cash still completes.
5. Given the toggle is OFF, When a direct `payplusCheckout` call is made, Then it is rejected.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`; `apps/manager-console/src/AdminSettings.tsx`; `functions/payments/payplus.js`; `functions/phoneFloor.js`

**Testing Requirements:**
- Implementation under test: `apps/guest-web/src/GuestExperience.tsx`; `apps/manager-console/src/AdminSettings.tsx`; `functions/payments/payplus.js`; `functions/phoneFloor.js`
- Original coverage gap: No rendered journey covers the default-OFF toggle, a cash-only flow without PayPlus configuration, or switching the toggle ON.
- Required testing: UI e2e and integration tests using synthetic PayPlus responses. No provider credentials are required.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-82

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### QA-24 – Verify table-wide payment notifications across guest devices

**Type:** QA (QA-only)

**Epic:** Bills and Payments

**Requirement Reference:** R38

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** Edge Playwright passed against local Auth, Firestore and Functions on fe30210 plus local changes. Four isolated browser contexts in `e2e/tests/qa-24.spec.ts` verified one cash payment from Dana covering Ben. Dana, Ben after reconnect and Cara on Menu each received one notice. A separate table received none. Refresh produced no duplicate. Hebrew and Arabic notices were localized and right-to-left. Six related guest component checks passed. Commit verification remains pending.

**User Story:**

As a QA engineer,
I want proof that every participant at a table is notified of each payment,
So that the approved payment notification decision is verified independently of the bill cards.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.test.tsx:3063` checks one uninvolved participant with mocked data, and line 3123 checks that another table is not notified.

**Original gap:**
No multi-device journey checks that the payer, the covered diner and an uninvolved participant each receive the notice, on screens other than Bill, or after reconnecting.

**Acceptance Criteria:**

1. Given three guests at one table, When guest A pays cash for guest B, Then A, B and C each see a notice naming A as payer and B as covered.
2. Given guest C is on Chat or Menu, When the payment is recorded, Then C still sees the notice.
3. Given a guest at another table, When that payment is recorded, Then that guest sees no notice.
4. Given the bill refreshes again without a new payment, When rendered, Then no duplicate notice appears.
5. Given a guest was offline during a payment, When they reconnect, Then the notice for that payment appears.
6. Given Hebrew and Arabic, When the notice renders, Then it is localized and right-to-left.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx:370-392,1403-1409`; `apps/guest-web/src/guestBillCards.ts` `paymentCoveredNames`; `apps/guest-web/src/useGuestBill.ts`; `functions/phoneOrdering.js:348`

**Testing Requirements:**
- Implementation under test: `apps/guest-web/src/GuestExperience.tsx:370-392,1403-1409`; `apps/guest-web/src/guestBillCards.ts` `paymentCoveredNames`; `apps/guest-web/src/useGuestBill.ts`; `functions/phoneOrdering.js:348`
- Original coverage gap: No multi-device journey checks that the payer, the covered diner and an uninvolved participant each receive the notice, on screens other than Bill, or after reconnecting.
- Required testing: UI e2e with three guest browser contexts and one context at another table.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-46

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-50 – Complete the payment selection actions

**Type:** Feature (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R39

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Pay for others selects all available units and shares for a diner. Cash-only bills open the Pay step from Pay remaining balance. A paid share offers View receipt when payment details are available. A new payable order restores Pay my share.

**User Story:**

As a guest,
I want to select whole guests when paying for others and see consistent actions,
So that paying is straightforward.

**Original audit finding:**
`apps/guest-web/src/GuestDinerBill.tsx:84` offers only per-item checkboxes. `apps/guest-web/src/GuestExperience.tsx:2060` labels the cash-only remainder as Call runner for Cash. Line 2064 hides Pay my share after payment.

**Original gap:**
No guest-level selection and inconsistent action labels.

**Acceptance Criteria:**

1. Given Pay for others, When the guest selects another diner, Then all of that diner's payable items are selected.
2. Given cash is the only method, When Bill renders, Then the action reads Pay remaining balance and opens the Pay step.
3. Given the guest has paid their share, When Bill renders, Then View receipt replaces Pay my share.
4. Given that guest orders again, When the order is sent, Then Pay my share returns.

**Technical References:**
`apps/guest-web/src/GuestDinerBill.tsx`; `apps/guest-web/src/GuestExperience.tsx`

**Testing Requirements:**
Update `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-51 – Allow collection of open cash requests after cash is disabled

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R41

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** Firestore emulator coverage in phoneFloor verifies collection and replay of a pre-existing cash request after cash is disabled, while new guest requests and manual cash payments are rejected.

**User Story:**

As a runner,
I want to finish a cash request that was already open,
So that disabling cash does not strand a table.

**Original audit finding:**
`functions/phoneFloor.js:1328` rejects collection once cash is disabled.

**Original gap:**
Already-open requests cannot be collected.

**Acceptance Criteria:**

1. Given an open cash request, When the owner disables cash, Then the runner can still collect that request.
2. Given cash is disabled, When a guest tries to create a new cash request, Then it is rejected.

**Technical References:**
`functions/phoneFloor.js` `recordStaffPayment`; `apps/manager-console/src/RunnersBoard.tsx`

**Testing Requirements:**
Add a case to `functions/phoneFloor.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-52 – Provide an audited correction for earlier cash payments

**Type:** Feature (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R43

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** Firestore emulator and floor/runner tests cover audited manager reversal of earlier cash, manual cash, replay, latest eligible collection, account closure protection and closed-seat safeguards.

**User Story:**

As a shift manager,
I want to correct an earlier mistaken cash payment,
So that cash records stay accurate.

**Original audit finding:**
`functions/phoneFloor.js:1464` allows undoing only the latest payment and line 1487 clears `lastPaymentId`. `closeItemPaymentAccount` (2115) also blocks undo.

**Original gap:**
Earlier cash payments have no correction path.

**Acceptance Criteria:**

1. Given two cash payments on an open visit, When the manager reverses the earlier one with a reason, Then it is marked reversed and the balance is restored.
2. Given a runner, When viewing Done, Then only the latest eligible cash payment can be undone by one tap.
3. Given the same reversal is repeated, When processed, Then it has one effect.
4. Given a paid cash account, When the manager views it, Then no action silently removes the ability to undo it.

**Technical References:**
`functions/phoneFloor.js` `reverseRunnerCashPayment`, `closeItemPaymentAccount`; `apps/manager-console/src/FloorPanel.tsx`; `apps/manager-console/src/RunnersBoard.tsx`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-53 – Clear payment-failure incidents once the items are paid

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R45

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** Firestore emulator checks cover failed item quantities, individual shares, different payers and methods, unrelated payments and reservation release. The incident resolves when the affected units are paid even with an outstanding table balance.

**User Story:**

As a shift manager,
I want resolved payment problems to disappear,
So that I focus on open issues.

**Original audit finding:**
`functions/phoneFloor.js:1408` leaves an incident open when another guest pays the affected items in cash and the table still owes money.

**Original gap:**
Resolved incidents can persist.

**Acceptance Criteria:**

1. Given a declined payment for specific items, When those items are paid by any guest and method, Then the incident is resolved.
2. Given the affected items remain unpaid, When another payment occurs, Then the incident stays open.

**Technical References:**
`functions/phoneFloor.js`; `functions/paymentFailureAlerts.js`; collection `paymentFailureIncidents`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### CLR-05 – Clarify reordering after the final payment and the Remember me control

**Type:** Product Clarification

**Epic:** Bills and Payments

**Requirement Reference:** R46, R47

**Priority:** P2

**Status:** Open

**User Story:**

As a product owner,
I want to resolve two conflicts on the receipt screen,
So that receipt behavior is unambiguous.

**Current State:**
`functions/phoneFloor.js` `finishSettledVisit` (190) closes the visit as soon as it is paid and served. No Remember me control exists.

**Gap:**
Page 36 says paid guests can still order dessert or coffee and that a fully paid table moves to needs clearing. It also lists Remember me, while page 6 places Guest Memory outside V1.

**Acceptance Criteria:**

1. Given this item, When decided, Then the decision states whether a fully paid table stays open for further orders and for how long.
2. Given this item, When decided, Then the decision confirms whether Remember me is excluded from V1.

**Technical References:**
`functions/phoneFloor.js`; `apps/guest-web/src/GuestExperience.tsx:1683`

**Testing Requirements:**
None until decided.

**Dependencies:**
None

**Definition of Done:**
The product owner's decision is recorded in the product documentation and any follow-up stories are created.

### IMP-54 – Send Gaia's goodbye for every settled payment

**Type:** Bug (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R46

**Priority:** P3

**Status:** FOCUSED_QA_PASSED

**Local verification on 136027f plus changes:** GuestExperience checks one goodbye per settled payment for the payer and covered guests across repeated refreshes, using PayPlus, Demo Card and cash fixtures. The immediate checkout result and refreshed bill share the same payment ID.

**User Story:**

As a guest,
I want to receive a goodbye after my share is paid,
So that the visit closes politely.

**Original audit finding:**
`apps/guest-web/src/GuestExperience.tsx:383` handles cash and line 539 handles only the Demo Card payer.

**Original gap:**
PayPlus payments and guests covered by another guest's card payment get no goodbye.

**Acceptance Criteria:**

1. Given any settled payment covering this guest, When it appears, Then one goodbye is added to their chat.
2. Given the same payment is seen again after refresh, When rendered, Then the goodbye is not duplicated.

**Technical References:**
`apps/guest-web/src/GuestExperience.tsx`

**Testing Requirements:**
Add cases to `apps/guest-web/src/GuestExperience.test.tsx`. Cover PayPlus with a fixture payment; provider access is not required.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### BLK-03 – Validate PayPlus in sandbox and release unpaid reservations safely

**Type:** Integration (Blocked)

**Epic:** Bills and Payments

**Requirement Reference:** R81, R45

**Priority:** P0 at PayPlus activation; excluded from V1 counts

**Status:** Deferred (OPTIONAL_DEFERRED, R81)

**User Story:**

As a guest,
I want a failed or cancelled card payment to free my items,
So that I can retry or pay another way.

**Current State:**
`functions/phoneFloor.js` `hostedCheckout` (1645) keeps a reservation locked once link generation starts. `cancelItemPaymentAccount` (1986) refuses PayPlus and `apps/manager-console/src/FloorPanel.tsx:441` only shows a waiting label. `functions/payments/payplus.js` recognizes only success.

**Gap:**
Deferred until PayPlus activation. Activation requires PayPlus sandbox credentials and confirmed provider responses for decline, cancellation and expiry. Release must rely on authoritative evidence that no charge occurred. This is not a V1 blocker.

**Acceptance Criteria:**

1. Given sandbox access, When approval, decline, cancellation and timeout are exercised, Then redacted responses are recorded as fixtures.
2. Given provider evidence that a link expired or was cancelled without charge, When reconciled, Then the reservation is released once.
3. Given the outcome is ambiguous, When reconciled, Then the reservation stays locked and the manager is alerted.
4. Given a decline, When the guest returns, Then they see the failure and can retry or choose another method once released.
5. Given a late success after release, When received, Then it is recorded for manager review and never silently double-charged.
6. Given this story is incomplete, When V1 is released with the PayPlus toggle OFF, Then V1 completion does not depend on it.

**Technical References:**
`functions/payments/payplus.js`; `functions/payments/webhook.js`; `functions/phoneFloor.js`; `functions/index.js` `payplusWebhook`, `reconcilePayplusSandbox`, `payplusCheckout`; collections `itemPaymentAccounts`, `payplusPages`, `payplusReceipts`

**Testing Requirements:**
Fixture-based integration tests and a working `e2e/staging/payplus.spec.ts`.

**Dependencies:**
IMP-82; External: PayPlus sandbox merchant credentials and a staging project.

**Definition of Done:**
The external dependency is available, the acceptance criteria pass in that environment, and the execution evidence is recorded.

### IMP-49 – Return guests from PayPlus to their bill and receipt

**Type:** Integration (Implementation)

**Epic:** Bills and Payments

**Requirement Reference:** R81, R45, R46

**Priority:** P1 at PayPlus activation; excluded from V1 counts

**Status:** Deferred (OPTIONAL_DEFERRED, R81)

**User Story:**

As a guest,
I want to land back on my bill after card payment,
So that I see whether I paid.

**Current State:**
`functions/payments/payplus.js` `returnUrls` (19) uses one URL for every outcome and sends none when `PAYPLUS_RETURN_ORIGIN` is unset. `apps/guest-web/src/App.tsx` opens Join on return.

**Gap:**
Guests return to Join, and a payment that closed the table shows a closed table instead of a receipt. This work is deferred until PayPlus activation.

**Acceptance Criteria:**

1. Given a successful PayPlus payment, When the guest returns, Then their receipt is shown.
2. Given that payment closed the visit, When the guest returns, Then the receipt is still shown to that guest only.
3. Given a failed or cancelled payment, When the guest returns, Then the outcome is shown on Bill.
4. Given PayPlus is enabled without a return origin, When checkout starts, Then it fails clearly before reserving items.

**Technical References:**
`functions/payments/payplus.js`; `apps/guest-web/src/App.tsx`; `apps/guest-web/src/GuestExperience.tsx` `payplus`; `functions/tableSession.js:264`

**Testing Requirements:**
Add cases to `functions/payments/payplus.test.js` and `apps/guest-web/src/GuestExperience.test.tsx`.

**Dependencies:**
IMP-82

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

## Epic: Station Screens

### IMP-55 – Show every item on the station it is routed to

**Type:** Bug (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R53, R54, R67, R24

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Local verification:** Custom Kitchen and Bar drink routing and Ready passed in phoneFloor.test.js. StationPairing and usePreparationFeed tests cover type selection and displayed routing. Tablet acceptance remains in QA-15.

**Implementation notes:**
- `upsertPreparationStation` stores `stationType` (`KITCHEN` or `BAR`) on every create and edit and rejects other values. Callers that omit it get `KITCHEN` on create and keep the current board type on edit. Both station lists return the stored type.
- `StationPairing` adds a Station type selector and an Edit station form. A typed station can be paired only with its own display type, which `createStationInvite` enforces.
- A station tablet shows every actionable item routed to its `preparationStationId`. The manager Kitchen and Bar boards show items from stations of that type. Item type no longer hides a routed item. Held, cancelled, approval-pending, rejected and course-gated items stay off the board.
- Ready and undo group cards by the station's board type, and a tablet can act only on its own station. Course-linked drinks are released or re-held for each food course on a mixed card. Runner grouping and remake cards are unchanged.
- Legacy untyped stations keep their previous board: the tablet's paired mode on a tablet, and Bar when the name contains the word "bar" or "בר" on the manager boards.
- Each station has one board type, and the feed and ticket builders drop repeated task IDs, so the combined manager view shows each item once.
- Modified files: `functions/stationType.js` (new), `functions/phoneOrdering.js`, `functions/preparationCard.js`, `functions/phoneFloor.js`, `functions/stationDevices.js`, `packages/firebase-data/src/phoneWaiter.ts`, `apps/manager-console/src/stationTickets.ts`, `apps/manager-console/src/usePreparationFeed.ts`, `apps/manager-console/src/KitchenBoard.tsx`, `apps/manager-console/src/StationConsole.tsx`, `apps/manager-console/src/StationPairing.tsx`.
- Assumptions and risks: tasks without a `preparationStationId` keep the old item-type split. An open board keeps the old station type until reload. Seed scripts still create untyped stations. `functions/branchIncidents.js` still classifies late work by item type. Mixed items use the board's own headings. The updated StationPairing test covers the explicit station type and selection.

**User Story:**

As a station worker,
I want to see all items routed to my station,
So that no order is silently dropped.

**Baseline before implementation:**
`apps/manager-console/src/stationTickets.ts` `onThisScreen` (100) hides items whose type does not match the board and hides everything on a Bar device whose station name lacks "bar" or "בר" (`apps/manager-console/src/runnerJobs.ts:210`). `functions/preparationCard.js` `resolveCard` (32) applies a similar check.

**Original gap:**
Visibility depends on station names and item types instead of the configured station.

**Acceptance Criteria:**

1. Given a custom station of type Bar named "Coffee", When a drink is routed to it, Then its tablet shows the drink and can mark it Ready.
2. Given a drink routed to a Kitchen-type station, When submitted, Then it appears on that station.
3. Given each preparation station, When created or edited, Then it has an explicit Kitchen or Bar type.
4. Given an existing station without a stored type, When loaded, Then it keeps the board type it uses today and shows every item routed to it.
5. Given a manager's combined view, When opened, Then each item appears exactly once.

**Technical References:**
`apps/manager-console/src/stationTickets.ts`; `apps/manager-console/src/runnerJobs.ts`; `apps/manager-console/src/KitchenBoard.tsx`; `apps/manager-console/src/StationPairing.tsx`; `functions/preparationCard.js`; `functions/phoneOrdering.js` `upsertPreparationStation`; collection `preparationStations`

**Testing Requirements:**
Add cases to `apps/manager-console/src/stationTickets.test.ts`, `functions/phoneFloor.test.js` and `e2e/tests/menu-stations.spec.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-56 – Bound preparation-task subscriptions to live work

**Type:** Performance (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R53, R61

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** All three previous handoff failures now pass as ordinary assertions. The feed retains the newest version for up to one second, expires cancellations and suppresses stale history. The allergy disclosure subscription and deployed indexes still need verification.

**Historical focused QA before the handoff fix:**
- Automated: 23 new tests passed and 3 failed; 44 related existing tests passed. Browser: 1 new Playwright test on a Runner tablet passed.
- Passed: bounded live, served-history, approval and remake queries; listener counts; 15-minute window and replacement handoff; cleanup; isolation; IMP-55 routing; settled Serve and Undo Serve.
- Defect: `usePreparationFeed.ts` `merged` and `watch` drop a task between listeners when the removing listener delivers first, on Serve and on Undo Serve.
- Defect: the same merge keeps no version watermark, so an older served version reappears after the newer live version has left and before history catches up.
- Open performance gap: the `allergyDisclosures` subscription in `ApprovalsBoard.tsx` is bounded only by restaurant and branch.
- Untested: production composite index enforcement, and Kitchen, Bar and Approvals in a browser.

**Implementation notes:**
- Each station feed subscribes, without a limit, to `preparationTasks` in `HELD`, `PENDING`, `IN_PROGRESS` and `READY`, scoped by `restaurantId`, `branchId` and `preparationStationId`. `READY` stays in this set because Runners still have to serve it.
- The Runner board adds one `SERVED` subscription per station for tasks with `servedAt` in the last 15 minutes, matching the Runner Done window. The window moves forward every 5 minutes, and the replacement listener takes over only after the server confirms it. Kitchen and Bar boards do not load served history.
- Overlapping results are merged by task ID, keeping the higher `preparationVersion`. IMP-55 station routing and `stationType` handling are unchanged.
- Approvals subscribes per station to `approvalPending == true`, `primaryComponent == true` and a live status. Remakes subscribe to `remake == true`, `primaryComponent == true`, `remakeCharge == null` and any status except `CANCELLED`.
- Indexes: four `preparationTasks` composite indexes were added to `firestore.indexes.json` for the live feed, served history, pending approvals and undecided remakes. `firestore.rules` is unchanged.
- Modified files: `apps/manager-console/src/usePreparationFeed.ts`, `apps/manager-console/src/KitchenBoard.tsx`, `apps/manager-console/src/ApprovalsBoard.tsx`, `apps/manager-console/src/preparationTasks.ts`, `firestore.indexes.json`.
- Assumptions and risks: indexes must be deployed before the console. A handoff taking longer than one second can still briefly hide a task. The served window uses the device clock. Remakes without a stored `remakeCharge` field would not appear. The `allergyDisclosures` subscription remains unbounded. The local Runner and feed tests now cover both listeners.

**User Story:**

As a station worker,
I want my board to stay responsive after weeks of service,
So that old tickets do not slow the shift.

**Baseline before implementation:**
`apps/manager-console/src/usePreparationFeed.ts` and `apps/manager-console/src/ApprovalsBoard.tsx:163` subscribe to all historical `preparationTasks`.

**Original gap:**
Reads grow without limit over time.

**Acceptance Criteria:**

1. Given thousands of completed tasks, When a station opens, Then only active tasks and the recent Ready or Done history are loaded.
2. Given the Approvals board, When opened, Then only pending approvals and undecided remakes are loaded.
3. Given a task changes state, When updated, Then the board reflects it.

**Technical References:**
`apps/manager-console/src/usePreparationFeed.ts`; `apps/manager-console/src/ApprovalsBoard.tsx`; `firestore.indexes.json`; `firestore.rules`

**Testing Requirements:**
Add query-scope tests to `apps/manager-console/src/preparationTasks.test.ts` and `apps/manager-console/src/ApprovalsBoard.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-57 – Keep moved guests connected and badge all moved runner jobs

**Type:** Bug (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R60, R56, R08

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Focused QA:**
- Automated: 16 new tests and 37 related existing tests passed. Browser: 1 new Playwright test passed in English and Hebrew.
- Passed: idempotent resume of the moved visit, direct backend denial for another phone, restaurant and branch isolation, ended visits, repeated moves, and Moved badges on open service and cash jobs including after cash undo.
- Privacy: only the caller's own seated visit is returned.
- Performance risk: `findMovedVisit` reads every open visit in the branch on each preview and each resume.
- Separate backlog gaps: jobs created after the move, the service and cash Done strips, and `getStationServiceQueue` have no Moved badge.

**Implementation notes:**
- `performMoveTable` records every earlier table in `tableSessions.previousTableIds`.
- When the caller is not seated at the table in the URL, `getGuestTablePreview` looks for an open visit in the same restaurant and branch that moved away from that table and already has the caller as a participant. It then reports the new table and `movedVisit: true`.
- `JoinTableScreen` resumes that visit through `joinOrCreateTableSession` with `resumeMovedVisit: true`. This read-only path returns the existing session and participant and never creates either. A phone without an existing seat cannot reach the moved visit.
- `getBranchFloor` adds `movedFromTableId` and `movedFromTableLabel` from the visit's recorded move to open service and cash jobs that existed when the visit moved. Cash jobs on a moved visit use the visit's current table label. `buildRunnerJobs` carries these fields, and the existing localized `StationMoveBadge` renders them.
- No index or rules changes. The lookup reuses the existing `tableSessions` restaurant, branch and status index.
- Modified files: `functions/seating.js`, `functions/tableSession.js`, `functions/phoneFloor.js`, `apps/guest-web/src/entryFlow.ts`, `apps/guest-web/src/firebaseGuest.ts`, `apps/guest-web/src/JoinTableScreen.tsx`, `apps/manager-console/src/runnerJobs.ts`.
- Assumptions and risks: each preview from an unseated phone reads the branch's open visits. Auto-resume does not prime audio playback. Disabling the old table's token blocks reload through that URL. An already open guest page may keep the old table label until reload. Jobs created after the move, the service and cash Done strip and `getStationServiceQueue` carry no badge. The initial implementation preceded the focused QA run.

**User Story:**

As a guest,
I want to stay in my visit after my table is moved,
So that reloading my phone does not lose my order.

**Current State:**
`functions/seating.js` `performMoveTable` (414) moves the visit, but reloading the original URL fails (E2E 54). `functions/phoneFloor.js:740-767` omits move data for service and cash jobs.

**Gap:**
Moved guests lose access on reload and some runner jobs lack the Moved badge.

**Acceptance Criteria:**

1. Given a guest whose table was moved, When they reload their page, Then they return to the same visit at the new table.
2. Given a different phone scans the old table, When opened, Then it cannot join the moved visit.
3. Given open service and cash jobs, When the table moves, Then they show the new table and a Moved badge.

**Technical References:**
`functions/seating.js`; `functions/tableSession.js`; `functions/phoneFloor.js` `getBranchFloor`; `apps/manager-console/src/runnerJobs.ts`; `apps/guest-web/src/App.tsx`

**Testing Requirements:**
Update E2E 54 in `e2e/tests/corrections.spec.ts` and add cases to `functions/seating.test.js` and `apps/manager-console/src/runnerJobs.test.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-14 – Verify kiosk behavior, outages and timers on station tablets

**Type:** QA (QA-only)

**Epic:** Station Screens

**Requirement Reference:** R49, R51, R52

**Priority:** P1

**Status:** Open

**User Story:**

As a QA engineer,
I want evidence that station tablets stay awake, alert staff and recover,
So that stations can run a full shift.

**Current State:**
`apps/manager-console/src/StationConsole.tsx` and `apps/manager-console/src/useStationChime.ts` implement kiosk behavior without direct tests. E2E 29 covers one tablet's reconnect.

**Gap:**
Wake Lock, fullscreen, chimes, multi-tablet outages and live timer changes are unverified.

**Acceptance Criteria:**

1. Given an Android tablet in Chrome, When the station opens, Then fullscreen and Wake Lock keep the screen on through a shift-length session.
2. Given a new ticket or a red timer, When it occurs, Then one chime plays; reconnecting does not chime for old tickets.
3. Given Wake Lock or sound is unavailable, When the station loads, Then work remains usable and recovery is indicated.
4. Given two runner tablets, When one disconnects, Then the station stays online; when both disconnect for 60 seconds, the manager console alerts.
5. Given the owner saves a new timer threshold, When the tablet refreshes, Then the new threshold applies.

**Technical References:**
`apps/manager-console/src/StationConsole.tsx`; `apps/manager-console/src/useStationChime.ts`; `apps/manager-console/src/StationRecoveryAlerts.tsx`; `functions/stationDevices.js`

**Testing Requirements:**
- Implementation under test: `apps/manager-console/src/StationConsole.tsx`; `apps/manager-console/src/useStationChime.ts`; `apps/manager-console/src/StationRecoveryAlerts.tsx`; `functions/stationDevices.js`
- Uncovered scenarios: Wake Lock, fullscreen, chimes, multi-tablet outages and live timer changes are unverified.
- Required testing: Component tests for kiosk controls; UI e2e for outage and timers; manual Android tablet verification.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later; a manual test record listing device, OS, browser version, date and result per case.

**Dependencies:**
None

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-58 – Align guest-note translation and preserve station state on language change

**Type:** Bug (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R50

**Priority:** P2

**Status:** Open

**User Story:**

As a station worker,
I want guest notes in my screen language,
So that I understand every instruction.

**Current State:**
`packages/firebase-data/src/aiKnowledge.ts:123` shows `autoTranslateForStaff` as on when unset, but `functions/stationNoteTranslations.js:13` requires true. `apps/manager-console/src/SeatingBoard.tsx:264,308` clears the selected table on language change.

**Gap:**
Notes may go untranslated and Hostess selection resets.

**Acceptance Criteria:**

1. Given the translation setting is unset, When a guest note is submitted, Then it is translated into the station languages.
2. Given translation fails, When shown, Then the original note is displayed and identified as untranslated.
3. Given a selected table on Hostess, When the language changes, Then the selection is kept.

**Technical References:**
`functions/stationNoteTranslations.js`; `packages/firebase-data/src/aiKnowledge.ts`; `apps/manager-console/src/SeatingBoard.tsx`; `apps/manager-console/src/StationLine.tsx`

**Testing Requirements:**
Update `functions/stationNoteTranslations.test.js` and `apps/manager-console/src/SeatingBoard.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-59 – Allow Ready undo when a linked drink is already claimed

**Type:** Bug (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R55

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on fe30210 plus changes:** Seven emulator checks, six drink linkage tests and fourteen runner job tests passed. Ready undo returns pending drinks to held, preserves paid, reserved and in-preparation drinks, and restores a recalled batch on reload without duplicating it. Manager console type check passed.

**User Story:**

As a cook,
I want to undo a mistaken Ready tap,
So that the card returns to preparation.

**Original audit finding:**
`functions/courseLinks.js:77-79` aborts the undo if a linked drink was paid or prepared. `apps/manager-console/src/usePreparationFeed.ts` `readTask` (15) drops `lastCardAction`.

**Original gap:**
Undo can be blocked by an unrelated drink state.

**Acceptance Criteria:**

1. Given a Ready card whose linked drink is already paid or in preparation, When undone, Then the card returns to preparation and that drink is left unchanged.
2. Given the linked drink is still pending, When undone, Then the drink returns to held.
3. Given a recalled pickup, When the runner tablet reloads, Then the recalled state is preserved.

**Technical References:**
`functions/courseLinks.js` `reconcileLinkedDrinks`; `functions/phoneFloor.js` `advanceCard`; `apps/manager-console/src/usePreparationFeed.ts`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js` and `apps/manager-console/src/runnerJobs.test.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-60 – Stop sending payment-failure incidents to runner devices

**Type:** Security (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R56

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on fe30210 plus changes:** Five focused Firestore emulator tests passed. Runner devices skip payment failure reads and receive an empty incident list. Managers still see the alert and the runner still receives cash requests.

**User Story:**

As a restaurant owner,
I want runner tablets to receive only runner work,
So that manager-only payment issues stay with managers.

**Original audit finding:**
`functions/phoneFloor.js:776` returns `paymentFailures` to station devices.

**Original gap:**
Runner devices receive manager-only incident data.

**Acceptance Criteria:**

1. Given a runner device, When it loads the floor, Then no payment-failure incidents are returned.
2. Given a shift manager, When loading the floor, Then incidents are still returned.

**Technical References:**
`functions/phoneFloor.js` `getBranchFloor`

**Testing Requirements:**
Add a case to `functions/phoneFloor.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-61 – Allow undo of the pickup that closed a visit

**Type:** Bug (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R57

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification on fe30210 plus changes:** Thirteen emulator checks and twenty-six runner board and job checks passed. The pickup that auto-closed the paid visit can reopen it only before clearing. Concurrent undo requests have one audited effect. Cleared or replaced visits and closures triggered by later payment reject pickup undo. Clearing Undo and manager correction checks passed. The runner refreshes the clearing list immediately. Manager console type check passed.

**User Story:**

As a runner,
I want to undo an accidental Done on the last pickup,
So that I can correct mistakes on any job.

**Original audit finding:**
`functions/phoneFloor.js:312` may auto-close the visit after the last pickup, and `functions/preparationCard.js:50` then rejects undo.

**Original gap:**
The final pickup cannot be undone. This story concerns pickup undo only and leaves the approved table-clearing Undo boundary unchanged.

**Acceptance Criteria:**

1. Given the last pickup auto-closed a paid visit and the table is still Needs clearing for that same visit, When the pickup is undone, Then that visit reopens and the pickup returns.
2. Given the table was cleared, When pickup undo is attempted, Then it is rejected.
3. Given a new session has been opened at that table, When pickup undo is attempted, Then it is rejected and the new session is unchanged.
4. Given a repeated undo, When processed, Then it has one effect and is audited.
5. Given this change, When the existing clearing undo and manager correction tests run, Then their behavior is unchanged.

**Technical References:**
`functions/phoneFloor.js`; `functions/preparationCard.js`; `apps/manager-console/src/RunnersBoard.tsx`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js`; keep `functions/seating.test.js:314,350` passing.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-62 – Seat a waitlist party from a free table

**Type:** Feature (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R59

**Priority:** P2

**Status:** Open

**User Story:**

As a hostess,
I want to tap a free table and then a waitlist name,
So that seating follows the specified flow.

**Current State:**
`apps/manager-console/src/SeatingBoard.tsx:412-424,772` starts seating from the waitlist entry.

**Gap:**
Free-table details have no Seat from waitlist action.

**Acceptance Criteria:**

1. Given a free table, When the hostess taps Seat from waitlist and then a party, Then the visit opens and the entry leaves the list.
2. Given two hostesses seat the same party concurrently, When processed, Then only one succeeds.
3. Given the table became occupied, When seating is attempted, Then it fails and the entry remains.

**Technical References:**
`apps/manager-console/src/SeatingBoard.tsx`; `functions/seating.js`

**Testing Requirements:**
Add cases to `apps/manager-console/src/SeatingBoard.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-15 – Verify station workflows through the rendered tablets

**Type:** QA (QA-only)

**Epic:** Station Screens

**Requirement Reference:** R48, R50, R53, R54, R55, R56, R57, R58, R59, R60

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want browser journeys for each station,
So that station behavior is proven end to end.

**Current State:**
E2E 17, 29, 30 and 69 drive station UI; many runner and seating checks are callable-level.

**Gap:**
Bar board, shared runner list, Done-strip undo, Hostess flows, RTL order and link replacement are not rendered.

**Acceptance Criteria:**

1. Given a Bar tablet, When a drink is readied and undone, Then the runner pickup appears and disappears.
2. Given two runner tablets, When one completes a pickup or service job, Then it leaves both lists; undo restores it. Clearing undo follows QA-25.
3. Given Hebrew and Arabic, When cards render, Then the oldest is on the right; in English it is on the left.
4. Given a Hostess tablet, When a party is added, seated and moved, Then the map and station badges update.
5. Given a persistent link is replaced, When the old tablet reloads, Then access ends and the new link shows pending work.

**Technical References:**
`e2e/tests/floor.spec.ts`; `e2e/tests/menu-stations.spec.ts`; `e2e/fixtures.ts`

**Testing Requirements:**
- Implementation under test: `e2e/tests/floor.spec.ts`; `e2e/tests/menu-stations.spec.ts`; `e2e/fixtures.ts`
- Uncovered scenarios: Bar board, shared runner list, Done-strip undo, Hostess flows, RTL order and link replacement are not rendered.
- Required testing: New UI e2e tests.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-55, IMP-59, IMP-61, IMP-62, IMP-57

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### QA-25 – Verify the bounded table-clearing Undo in the browser

**Type:** QA (QA-only)

**Epic:** Station Screens

**Requirement Reference:** R57

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want rendered evidence of when a table clearing can be undone,
So that the approved Undo boundary holds for runners and managers.

**Current State:**
`functions/seating.test.js:314,350` covers the server rules. `apps/manager-console/src/RunnersBoard.test.tsx:89` covers clearing only.

**Gap:**
No component or browser test covers clearing undo before a new seating, rejection after a new seating, or the manager correction.

**Acceptance Criteria:**

1. Given a runner cleared a table and no new session was opened, When the runner undoes the clearing from Done, Then the table returns to Needs clearing for the same closed visit and the visit stays closed.
2. Given a new session was opened at that table, When the runner views Done, Then the old clearing is no longer offered; a stale undo call is rejected by the server.
3. Given that new session, When the branch Shift Manager records a clearing correction with a reason, Then the correction is audited, the old visit stays closed, and the new session's guests, orders and balances are unchanged.
4. Given a runner or owner, When they attempt the manager correction, Then it is denied.
5. Given the same undo or correction is repeated, When processed, Then it has one effect.

**Technical References:**
`functions/seating.js` `performClearTable`; `apps/manager-console/src/RunnersBoard.tsx`; `apps/manager-console/src/SeatingBoard.tsx:838`; collections `tables`, `tableSessions`, `auditLogs`

**Testing Requirements:**
- Implementation under test: `functions/seating.js` `performClearTable`; `apps/manager-console/src/RunnersBoard.tsx`; `apps/manager-console/src/SeatingBoard.tsx:838`; collections `tables`, `tableSessions`, `auditLogs`
- Uncovered scenarios: No component or browser test covers clearing undo before a new seating, rejection after a new seating, or the manager correction.
- Required testing: UI e2e with runner and manager browser contexts, plus a direct stale callable check.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
None

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-63 – Retire one-time station pairing

**Type:** Bug (Implementation)

**Epic:** Station Screens

**Requirement Reference:** R48

**Priority:** P3

**Status:** Open

**User Story:**

As a restaurant owner,
I want one consistent secret link per station,
So that station access matches the specification.

**Current State:**
`apps/manager-console/src/StationPairing.tsx:224` and `functions/stationDevices.js:88,124` still offer one-time pairing. `e2e/fixtures.ts:83` uses it.

**Gap:**
A second pairing mode remains.

**Acceptance Criteria:**

1. Given the station admin screen, When opened, Then only the persistent secret link is offered.
2. Given an already paired device, When this change ships, Then it keeps working until its link is replaced.

**Technical References:**
`apps/manager-console/src/StationPairing.tsx`; `functions/stationDevices.js`; `e2e/fixtures.ts`

**Testing Requirements:**
Update `apps/manager-console/src/StationPairing.test.tsx`, `functions/stationDevices.test.js` and `e2e/fixtures.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### CLR-06 – Clarify what makes a table Need attention on Hostess

**Type:** Product Clarification

**Epic:** Station Screens

**Requirement Reference:** R58

**Priority:** P3

**Status:** Open

**User Story:**

As a product owner,
I want to define the Hostess Needs attention state,
So that the floor map signals the right tables.

**Current State:**
`functions/seating.js` `visitNeedsAttention` (90) uses only pending approvals and pending complaints.

**Gap:**
The specification names the state without defining its triggers.

**Acceptance Criteria:**

1. Given this item, When decided, Then the decision lists the conditions that mark a table Needs attention.

**Technical References:**
`functions/seating.js`; `apps/manager-console/src/SeatingBoard.tsx`

**Testing Requirements:**
None until decided.

**Dependencies:**
None

**Definition of Done:**
The product owner's decision is recorded in the product documentation and any follow-up stories are created.

## Epic: Shift Manager Console

### IMP-64 – Fix quantity handling in edit and void

**Type:** Bug (Implementation)

**Epic:** Shift Manager Console

**Requirement Reference:** R63

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Focused QA:**
- Implementation status: implemented. No production change was needed.
- Tests added: 6 (4 emulator tests in `functions/phoneFloor.test.js`, 2 component tests in `apps/manager-console/src/FloorPaymentIntegrity.test.tsx`). Four existing tests now pass a correction key or a cancellation reason.
- Tests passed: 6 new and 4 related existing tests.
- Tests failed: 0.
- Acceptance criteria not covered: none of the five listed criteria.
- Environment limitations: Firestore emulator only, and the console was exercised in jsdom with mocked callables.
- Remaining risk: a full void still moves served tasks to `CANCELLED`, as before. No finished task is reopened or recreated.
- Full-system regression: not run. The Definition of Done suites and the Hebrew and English browser check remain open.

**Implementation notes:**
- `EDIT` now takes the quantity that stays on the bill. The console prefills that quantity and omits it when only the note changes.
- Edits and partial voids set the dish task and every option task to the remaining quantity. A void larger than the remaining quantity is rejected.
- `adjustSubmittedOrderLine` requires an idempotency key and replays a repeated request. The console keeps an unresolved correction and retries it with the same key.
- The legacy `advancePreparationTask` cancellation requires a reason and stores it in the audit. Correction audits keep their existing fields and add `quantityBefore` and `quantityAfter`.
- Modified files: `functions/floorCorrections.js`, `functions/phoneFloor.js`, `apps/manager-console/src/FloorPanel.tsx`. The console reuses `apps/manager-console/src/floorRetry.ts` from IMP-43.
- Assumptions and risks: an edit cannot reduce a line to zero, which remains the job of Void. Comp still leaves station tasks unchanged.

**User Story:**

As a shift manager,
I want edits and voids to change the bill and the station by the same amount,
So that kitchen and billing agree.

**Current State:**
`functions/floorCorrections.js:222-229` subtracts an edit twice on the station task and leaves modifier tasks unchanged. Lines 241-247 leave station quantities unchanged on partial voids. `apps/manager-console/src/FloorPanel.tsx:351` prefills the original quantity.

**Gap:**
Station quantities diverge from the bill and repeated edits reduce again.

**Acceptance Criteria:**

1. Given a line of 3, When edited to 2, Then the bill, the dish task and its option tasks all show 2.
2. Given that line is edited again only to change the note, When saved, Then the quantity stays 2.
3. Given a line of 3, When 1 is voided, Then the station tasks show 2.
4. Given the same correction is retried, When processed, Then it is applied once.
5. Given the legacy cancellation path, When used, Then a reason is required or the path is removed.

**Technical References:**
`functions/floorCorrections.js` `adjustSubmittedOrderLine`; `apps/manager-console/src/FloorPanel.tsx`; `functions/phoneFloor.js:388-435`; collections `orders`, `preparationTasks`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js` and `apps/manager-console/src/FloorPanel.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-65 – Close the unpaid remainder of a guest who paid earlier

**Type:** Bug (Implementation)

**Epic:** Shift Manager Console

**Requirement Reference:** R64

**Priority:** P0

**Status:** FOCUSED_QA_PASSED

**Focused QA:**
- Implementation status: implemented. The existing code already met the approved preparation-task decision, so only code comments were added.
- Tests added: 10 (1 unit test in `functions/payments/allocations.test.js`, 8 emulator tests in `functions/phoneFloor.test.js`, 1 component test in `apps/manager-console/src/FloorPaymentIntegrity.test.tsx`).
- Tests passed: 10 new and 5 related existing tests after the decision. The earlier run passed 8 new and 3 related existing tests.
- Tests failed: 0.
- Acceptance criteria not covered: none of the four listed criteria.
- Environment limitations: Firestore emulator only. The concurrent order and closure race was run once per test execution. The console was exercised in jsdom with mocked callables.
- Full-system regression: not run. The Definition of Done suites and the Hebrew and English browser check remain open.

**Implementation notes:**
- `closeUnpaidSeat` writes off only the guest's unpaid units and open shares. Paid units, paid shares and payment records are kept. Reserved or held items of that guest still block closure.
- The closure records `unpaidMinor`, `unpaidClosedBy` and the written-off lines in the `UNPAID_SEAT_CLOSED` audit. A retry returns the recorded closure. The caller's profile is re-read inside the transaction, and Owners remain denied.
- `submitOrder` rejects new orders from a closed seat. New shared orders exclude closed seats through `excludedParticipantIds` or reject a subset that names one. Changing a shared split, a twice-charged remake and a cash reversal cannot reopen a closed seat's debt.
- The console lists closed seats and their written-off amounts.
- Approved decision: unpaid-seat closure is financial only. Preparation tasks, including Kitchen and Bar tasks in any status, remain unchanged and are not created, deleted or cancelled. Stopping preparation is the separate explicit Void workflow, whose authorization, reason, audit and idempotency are unchanged.
- Modified files: `functions/floorCorrections.js`, `functions/phoneOrdering.js`, `functions/payments/allocations.js`, `functions/guestTableView.js`, `functions/phoneFloor.js`, `apps/manager-console/src/FloorPanel.tsx`.
- Assumptions and risks: the written-off amount is the item price. A branch service charge is recomputed on the remaining bill, and a visit with an earlier unallocated payment can still be refused if the write-off would drop the bill below money taken. Platform Admins keep their existing access to Close unpaid seat. Void cannot be applied to a line after it has been written off, so staff who want to stop preparation through the console must void before closing the seat. After closure, the backend task cancellation in `advancePreparationTask` still works for an unpaid personal line, but no console control exposes it. Unfinished tasks of written-off items stay on station boards until staff finish them.

**User Story:**

As a shift manager,
I want to close an unpaid guest who paid an earlier round,
So that I can resolve their remaining debt.

**Current State:**
`functions/floorCorrections.js:605` fails on any paid line. `functions/phoneOrdering.js:509` lets a closed guest keep ordering.

**Gap:**
Closure fails after an earlier payment and closed guests can add new debt.

**Acceptance Criteria:**

1. Given a guest paid one round and owes another, When closed, Then only the unpaid amount is written off and recorded.
2. Given a closed guest, When they try to order, Then the order is rejected.
3. Given other guests at the table, When one seat is closed, Then their balances are unchanged.
4. Given an owner calls this action, When received, Then it is denied.

**Technical References:**
`functions/floorCorrections.js` `closeUnpaidSeat`; `functions/phoneOrdering.js` `submitOrder`; `apps/manager-console/src/FloorPanel.tsx`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-66 – Fix manager Mark served for batched cards

**Type:** Bug (Implementation)

**Epic:** Shift Manager Console

**Requirement Reference:** R61

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** The manager serves the selected versioned ready batch. A retry leaves one audit record and no duplicate runner work. QA-16 passed locally. Full-system regression remains open.

**User Story:**

As a shift manager,
I want Mark served to work on every ready item,
So that I can close out stuck work.

**Baseline before implementation:**
`apps/manager-console/src/FloorPanel.tsx:422` calls `advancePreparationTask`, which `functions/phoneFloor.js:357` rejects for batched tasks.

**Original gap:**
Items readied from a station card cannot be marked served by the manager.

**Acceptance Criteria:**

1. Given an item readied as part of a card, When the manager marks it served, Then it becomes served and the runner list updates.
2. Given the item was already served, When tapped again, Then no duplicate effect occurs.

**Technical References:**
`apps/manager-console/src/FloorPanel.tsx`; `functions/phoneFloor.js` `advancePreparationTask`, `advanceCard`

**Testing Requirements:**
Add cases to `functions/phoneFloor.test.js` and `apps/manager-console/src/FloorPanel.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### BLK-04 – Enable and verify Shift Manager Web Push on a real phone

**Type:** Integration (Blocked)

**Epic:** Shift Manager Console

**Requirement Reference:** R62

**Priority:** P1

**Status:** Blocked

**User Story:**

As a shift manager,
I want to receive urgent alerts on my phone,
So that I respond while away from the console.

**Current State:**
`functions/managerPush.js`, `functions/index.js:1172-1195` and `apps/manager-console/src/managerPushClient.ts` implement push. `docs/MANAGER_PUSH.md` records that it is off by default and no real push has been sent.

**Gap:**
Blocker: requires `VITE_FIREBASE_WEB_PUSH_VAPID_KEY`, `GAIA_MANAGER_PUSH_ENABLED=true` and an HTTPS staging deployment.

**Acceptance Criteria:**

1. Given push is configured and a manager opts in, When an approval, complaint, payment failure, late job or station outage occurs, Then the phone receives a notification that opens the relevant context.
2. Given permission is denied, When an incident occurs, Then it remains visible in the console.
3. Given the manager is deactivated, When new incidents occur, Then no notification is sent.
4. Given the same event is retried, When delivered, Then one notification is shown.

**Technical References:**
`functions/managerPush.js`; `apps/manager-console/src/ManagerPushSettings.tsx`; `apps/manager-console/public/manager-push-sw.js`; collection `managerPushSubscriptions`

**Testing Requirements:**
Component test for `ManagerPushSettings`; manual verification on Android and iOS installed PWAs.

**Dependencies:**
External: VAPID key and HTTPS staging deployment.

**Definition of Done:**
The external dependency is available, the acceptance criteria pass in that environment, and the execution evidence is recorded.

### QA-16 – Verify the Shift Manager console and corrections in the browser

**Type:** QA (QA-only)

**Epic:** Shift Manager Console

**Requirement Reference:** R61, R63, R64

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**User Story:**

As a QA engineer,
I want rendered coverage of the manager console,
So that shift operations are proven.

**Current State:**
All six Playwright cases in e2e/tests/qa-16.spec.ts passed in Edge against the local Auth, Firestore and Functions emulators and both Vite apps on e1b303ce with the working-tree changes. The cases cover two areas, guest stock, edit, void, comp and the closed seat report. The run took 1.3 minutes.

**Acceptance Criteria:**

1. Given incidents in two areas, When the console loads, Then area and Approvals counts match.
2. Given the Menu tab, When stock is changed, Then the guest menu reflects it.
3. Given an edit, void or comp, When confirmed with a reason, Then bill, station and audit log agree.
4. Given an unpaid seat is closed, When the report opens, Then the closed seat is listed.

**Technical References:**
`e2e/tests/`; `apps/manager-console/src/ManagerQueue.tsx`; `apps/manager-console/src/FloorPanel.tsx`

**Testing Requirements:**
- Implementation under test: `e2e/tests/`; `apps/manager-console/src/ManagerQueue.tsx`; `apps/manager-console/src/FloorPanel.tsx`
- Uncovered scenarios: Area counts, stock changes, corrections and seat closure are not exercised in a browser.
- Required testing: New UI e2e tests.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-65, IMP-66, IMP-67, IMP-64, IMP-68

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-67 – Complete the Shift Manager map, table details and station list

**Type:** Feature (Implementation)

**Epic:** Shift Manager Console

**Requirement Reference:** R61

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification:** The map shows alert types, guest dishes and preparation states. The station list shows connectivity and opens individual boards. Menu stock uses Hide. QA-16 passed locally. Full-system regression remains open.

**User Story:**

As a shift manager,
I want to see alerts, guest items and every station in the console,
So that I can run the shift from one screen.

**Baseline before implementation:**
`apps/manager-console/src/SeatingBoard.tsx:623` shows only a count badge. Guest items are in `apps/manager-console/src/FloorPanel.tsx` below the map. `apps/manager-console/src/ManagerQueue.tsx:540` shows raw `kitchenLate`/`barLate`, line 500 labels Hide as Archived, and `ShiftStations` (704) omits Hostess.

**Original gap:**
Badges, table details, labels and station coverage are incomplete.

**Acceptance Criteria:**

1. Given a table with several alerts, When the map renders, Then each alert type is identifiable on the table.
2. Given a table is tapped, When details open, Then each guest's dishes and status are shown with a link to the full bill.
3. Given a late kitchen or bar, When listed, Then a localized label is shown.
4. Given the Stations tab, When opened, Then Kitchen, Bar, Runners, Hostess and custom stations show their online status and can be opened.
5. Given the Menu tab, When stock options render, Then the hidden state is labeled Hide.

**Technical References:**
`apps/manager-console/src/ManagerQueue.tsx`; `apps/manager-console/src/SeatingBoard.tsx`; `apps/manager-console/src/FloorPanel.tsx`; `apps/manager-console/src/StationPairing.tsx`

**Testing Requirements:**
Update `apps/manager-console/src/shiftManagerQueue.test.tsx` and `apps/manager-console/src/SeatingBoard.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-68 – Use a per-item reason modal for corrections and seat closure

**Type:** Feature (Implementation)

**Epic:** Shift Manager Console

**Requirement Reference:** R63, R64

**Priority:** P2

**Status:** FOCUSED_QA_PASSED

**Local verification:** Each correction requires its own reason. Seat closure shows the guest and unpaid balance, and the server rejects a changed balance. Cancellation sends no mutation. QA-16 passed locally. Full-system regression remains open.

**User Story:**

As a shift manager,
I want each correction to open its own reason dialog,
So that I know which item I am changing.

**Baseline before implementation:**
`apps/manager-console/src/FloorPanel.tsx:333-370` renders unlabeled correction buttons and line 511 shares one reason field.

**Original gap:**
Corrections are not tied visibly to their item and share a reason.

**Acceptance Criteria:**

1. Given an item, When the manager chooses edit, void or comp, Then a modal names the item and requires a reason.
2. Given Close seat, When chosen, Then a modal names the guest and amount and requires a reason.
3. Given the modal is cancelled, When closed, Then nothing changes.

**Technical References:**
`apps/manager-console/src/FloorPanel.tsx`

**Testing Requirements:**
Update `apps/manager-console/src/FloorPanel.test.tsx`.

**Dependencies:**
IMP-64

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

## Epic: Owner Administration

### IMP-69 – Allow editing every field of an existing dish

**Type:** Feature (Implementation)

**Epic:** Owner Administration

**Requirement Reference:** R65

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Owners can edit dish details and modifier options. Category changes stay within the same restaurant and menu. Existing option IDs are preserved. The guest menu and new orders use the updated values, while submitted orders retain their original prices. See the QA coverage report for test results.

**User Story:**

As a restaurant owner,
I want to change a dish's price, allergens, course and options after creating it,
So that I can maintain my menu.

**Original audit finding:**
`apps/manager-console/src/RestaurantOperations.tsx:1641-1738` edits only name, description, photo, alcohol, station and verification. `ModifierForm` (2108) is create-only. `firestore.rules:467` makes `categoryId` immutable.

**Original gap:**
Price, allergens, dietary tags, course, category and option groups cannot be edited.

**Acceptance Criteria:**

1. Given an existing dish, When the owner changes price, allergens, dietary tags, course or category and saves, Then the guest menu shows the new values.
2. Given an existing option group, When the owner edits or removes an option, Then new orders use the updated group.
3. Given orders already sent, When the dish price changes, Then those orders keep their original price.
4. Given a shift manager, When attempting these edits, Then they are denied.

**Technical References:**
`apps/manager-console/src/RestaurantOperations.tsx`; `packages/firebase-data/src/menuOrders.ts`; `firestore.rules`; collections `menuItems`, `modifierGroups`

**Testing Requirements:**
Add cases to `apps/manager-console/src/RestaurantOperations.test.tsx` and `tests/firebase/menuCatalog.rules.test.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-70 – Replace free-text menu attributes with structured controls

**Type:** Feature (Implementation)

**Epic:** Owner Administration

**Requirement Reference:** R65, R17

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification on eeed675 plus changes:** Creation and editing use predefined allergen choices, dietary toggles and a fixed course list. Legacy values are visible and retained until explicitly corrected. See the QA coverage report for test results.

**User Story:**

As a restaurant owner,
I want to pick allergens, dietary tags and course from fixed choices,
So that guest filters and routing read them correctly.

**Original audit finding:**
`apps/manager-console/src/RestaurantOperations.tsx:2076,2080,2098` uses free text for allergens, dietary tags and course. `apps/guest-web/src/guestMenuBrowse.ts:146` and `functions/drinkTiming.js:11` need exact values.

**Original gap:**
Free-text values can silently break filters, allergen matching and drink detection.

**Acceptance Criteria:**

1. Given the dish form, When opened, Then allergens are a multi-select of the predefined list including fish, soy, peanuts and shellfish.
2. Given vegetarian and vegan, When set, Then they are toggles stored as canonical tags.
3. Given course, When set, Then it is chosen from a fixed list.
4. Given a legacy dish with a non-canonical value, When opened, Then that value is shown for correction and not silently dropped.

**Technical References:**
`apps/manager-console/src/RestaurantOperations.tsx` `MenuItemForm`; `functions/guestAllergens.js`; `functions/drinkTiming.js`; `apps/guest-web/src/guestMenuBrowse.ts`

**Testing Requirements:**
Add cases to `apps/manager-console/src/RestaurantOperations.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-71 – Fix option-group creation, dish-creation retries and category reordering

**Type:** Bug (Implementation)

**Epic:** Owner Administration

**Requirement Reference:** R65

**Priority:** P2

**Status:** Open

**User Story:**

As a restaurant owner,
I want menu creation to work without surprises,
So that I can build the menu efficiently.

**Current State:**
`apps/manager-console/src/RestaurantOperations.tsx:2155` allows Required with minimum 0, which `packages/firebase-data/src/menuOrders.ts:345` rejects. Lines 1405-1409 and 2051 can duplicate a dish on retry. Categories reorder with Up/Down (1519-1552).

**Gap:**
Required groups fail by default, retries duplicate dishes, and drag reordering is absent.

**Acceptance Criteria:**

1. Given the owner marks a group Required, When saved with defaults, Then a required single-select group is created.
2. Given dish creation partially fails, When retried, Then only one dish exists.
3. Given the category list, When a category is dragged, Then the new order is saved and used on the guest menu; a keyboard alternative remains.

**Technical References:**
`apps/manager-console/src/RestaurantOperations.tsx`; `packages/firebase-data/src/menuOrders.ts`

**Testing Requirements:**
Add cases to `apps/manager-console/src/RestaurantOperations.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-72 – Run menu translation on the backend and serve it on join

**Type:** Bug (Implementation)

**Epic:** Owner Administration

**Requirement Reference:** R66, R09

**Priority:** P2

**Status:** Open

**User Story:**

As a restaurant owner,
I want menu translations to be produced reliably on every save,
So that guests always see their language.

**Current State:**
`apps/manager-console/src/RestaurantOperations.tsx:449` triggers translation from the browser and keeps retry state in memory. `functions/index.js:1251` returns the join menu without cached translations. `apps/manager-console/src/RestaurantOperations.tsx:1695` offers manual guest names.

**Gap:**
Translation depends on the browser, failures are hidden after reload, and the first menu load is partly Hebrew.

**Acceptance Criteria:**

1. Given a category, dish or option is saved, When the write commits, Then the backend caches translations for the five other languages.
2. Given translation fails, When the owner reloads, Then the failure is shown with a retry action.
3. Given a guest joins in French, When the menu first renders, Then names, descriptions and options are in French.
4. Given the owner form, When shown, Then menu text is entered in Hebrew only.

**Technical References:**
`functions/menuTranslations.js`; `functions/index.js`; `apps/manager-console/src/RestaurantOperations.tsx`

**Testing Requirements:**
Add cases to `functions/menuTranslations.test.js` and `apps/manager-console/src/RestaurantOperations.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-73 – Build the Stations and routing screen

**Type:** Feature (Implementation)

**Epic:** Owner Administration

**Requirement Reference:** R67

**Priority:** P2

**Status:** Open

**User Story:**

As a restaurant owner,
I want one screen listing every station and the routing table,
So that I can manage stations in one place.

**Current State:**
`apps/manager-console/src/ControlDashboard.tsx:462` places a collapsed `apps/manager-console/src/StationPairing.tsx` under Branches. Routing lives in `apps/manager-console/src/AdminSettings.tsx:357`. `apps/manager-console/src/StationConsole.tsx:306` refuses the Open link in a signed-in browser.

**Gap:**
No dedicated screen, and Open does not work for a signed-in owner.

**Acceptance Criteria:**

1. Given the owner opens Stations and routing, When shown, Then Kitchen, Bar, Runners, Hostess and custom stations each have a row with status, last seen, Copy link, Show QR, New link and Open.
2. Given a signed-in owner taps Open, When the station loads, Then that station's board is shown.
3. Given New link, When confirmed, Then the old link stops working immediately.
4. Given a new branch, When created, Then the standard stations exist.

**Technical References:**
`apps/manager-console/src/ControlDashboard.tsx`; `apps/manager-console/src/StationPairing.tsx`; `apps/manager-console/src/StationConsole.tsx`; `apps/manager-console/src/BranchServiceRouting.tsx`; `packages/firebase-data/src/management.ts:468`

**Testing Requirements:**
Update `apps/manager-console/src/StationPairing.test.tsx` and `apps/manager-console/src/navigationGuard.test.tsx`.

**Dependencies:**
IMP-55

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-74 – Add clearing and move table to the routing table

**Type:** Feature (Implementation)

**Epic:** Owner Administration

**Requirement Reference:** R67, R47, R60

**Priority:** P2

**Status:** Open

**User Story:**

As a restaurant owner,
I want to route clearing and move-table requests,
So that the routing table covers every specified request type.

**Current State:**
`functions/serviceRouting.js:4` lists 12 kinds without clearing or move table.

**Gap:**
Clearing and move table cannot be routed.

**Acceptance Criteria:**

1. Given the routing table, When opened, Then clearing defaults to Runners and Hostess and move table defaults to Hostess.
2. Given the owner changes the clearing target, When a table needs clearing, Then the job appears on that target.
3. Given a target station is paused, When a request is routed, Then it falls back to the default.

**Technical References:**
`functions/serviceRouting.js`; `functions/seating.js`; `apps/manager-console/src/BranchServiceRouting.tsx`; `apps/manager-console/src/serviceLabels.ts`

**Testing Requirements:**
Add cases to `functions/seating.test.js` and `apps/manager-console/src/BranchServiceRouting.test.tsx`.

**Dependencies:**
IMP-73

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-75 – Generate a QR code when a table is created

**Type:** Feature (Implementation)

**Epic:** Owner Administration

**Requirement Reference:** R69

**Priority:** P2

**Status:** Open

**User Story:**

As a restaurant owner,
I want each new table to have its QR code immediately,
So that tables are ready for guests.

**Current State:**
`functions/tableManagement.js:53-56` creates tables without a token; `apps/manager-console/src/TableEntryCard.tsx:259` requires manual issuing.

**Gap:**
QR codes are not auto-generated.

**Acceptance Criteria:**

1. Given the owner creates a table, When saved, Then a unique QR token is generated in the same operation.
2. Given token generation fails, When saving, Then no table without a QR is reported as successful.

**Technical References:**
`functions/tableManagement.js` `manageTable`; `functions/tableSession.js` `generateTableEntryToken`; `apps/manager-console/src/TableEntryCard.tsx`

**Testing Requirements:**
Add cases to `functions/tableManagement.test.js` and `apps/manager-console/src/TableEntryCard.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-76 – Apply Staff screen language and gather settings on one screen

**Type:** Bug (Implementation)

**Epic:** Owner Administration

**Requirement Reference:** R70

**Priority:** P2

**Status:** Open

**User Story:**

As a restaurant owner,
I want the staff language setting to change staff screens,
So that settings behave as labeled.

**Current State:**
`apps/manager-console/src/AdminSettings.tsx:234,294` writes `defaultLanguage`, which no staff screen consumes. FAQ is in `apps/manager-console/src/KnowledgePanel.tsx` and theme in `apps/manager-console/src/ThemeSettings.tsx`.

**Gap:**
The setting has no effect on staff screens and related settings are scattered.

**Acceptance Criteria:**

1. Given the owner sets Staff screen language to English, When a manager signs in without a personal choice, Then the console is in English.
2. Given a user picks another language personally, When they return, Then their choice is kept.
3. Given Settings, When opened, Then FAQ and theme are reachable from it.

**Technical References:**
`apps/manager-console/src/AdminSettings.tsx`; `apps/manager-console/src/App.tsx`; `apps/manager-console/src/ControlDashboard.tsx`; `packages/firebase-data/src/gaiaSettings.ts`

**Testing Requirements:**
Add cases to `apps/manager-console/src/AdminSettings.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-17 – Verify owner administration end to end

**Type:** QA (QA-only)

**Epic:** Owner Administration

**Requirement Reference:** R65, R66, R67, R68, R69, R70

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want browser journeys for owner setup,
So that configuration changes reach guests and staff.

**Current State:**
E2E 67-69 cover archiving, options and custom stations. Most admin coverage is component-level.

**Gap:**
Dish editing, translation, table layout, QR replacement and settings effects are not exercised in a browser.

**Acceptance Criteria:**

1. Given the owner edits a dish price, When saved, Then a guest sees the new price.
2. Given a Hebrew dish is saved, When an English guest joins, Then the translated dish is shown.
3. Given a table is created in a custom area and placed, When saved, Then Hostess shows the same layout and the table has a QR.
4. Given a QR is replaced, When the old link is opened, Then it fails.
5. Given settings are saved, When guests and stations load, Then each changed value takes effect.

**Technical References:**
`e2e/tests/menu-stations.spec.ts`; `e2e/tests/entry-regressions.spec.ts`

**Testing Requirements:**
- Implementation under test: `e2e/tests/menu-stations.spec.ts`; `e2e/tests/entry-regressions.spec.ts`
- Uncovered scenarios: Dish editing, translation, table layout, QR replacement and settings effects are not exercised in a browser.
- Required testing: New UI e2e tests; stub the translation provider for deterministic output.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-69, IMP-70, IMP-72, IMP-73, IMP-75, IMP-76

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

## Epic: Reporting

### IMP-77 – Report out-of-stock times and correct exception rows

**Type:** Bug (Implementation)

**Epic:** Reporting

**Requirement Reference:** R78, R18

**Priority:** P1

**Status:** FOCUSED_QA_PASSED

**Local verification:** Order depletion writes a stock event atomically. Manual changes use the menu triggers with retry-safe IDs. Report and CSV tests cover stock times, remake charge decisions and note-only edits. Deployed triggers and report acceptance remain in QA-18.

**User Story:**

As a restaurant owner,
I want the report to show when dishes ran out and accurate exceptions,
So that I can review the day.

**Baseline before implementation:**
`functions/endOfDayExceptions.js:64` reads `STOCK_CHANGED` events that nothing writes. Unpriced remakes show the guest as manager (`functions/floorCorrections.js:337`), note-only edits appear as ₪0 voids, and remake rows omit the charge choice.

**Original gap:**
Out-of-stock times are always empty and some rows are misleading.

**Acceptance Criteria:**

1. Given a dish went out of stock during the shift, When the report loads, Then the dish and time are listed and exported.
2. Given an unpriced remake, When listed, Then it is marked undecided without naming the guest as manager.
3. Given a priced remake, When listed, Then the chosen charge is shown.
4. Given a note-only edit, When the report loads, Then it is not listed as a void.

**Technical References:**
`functions/endOfDayExceptions.js`; `functions/floorCorrections.js`; `apps/manager-console/src/EndOfDayReport.tsx`; `apps/manager-console/src/endOfDayCsv.ts`

**Testing Requirements:**
Add cases to `functions/endOfDayReport.test.js` and `apps/manager-console/src/endOfDayCsv.test.ts`.

**Dependencies:**
IMP-21

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-78 – Refresh the end-of-day report live and expose it to the owner

**Type:** Feature (Implementation)

**Epic:** Reporting

**Requirement Reference:** R75

**Priority:** P2

**Status:** Open

**User Story:**

As a shift manager,
I want the report to update during the shift,
So that I see current totals.

**Current State:**
`apps/manager-console/src/EndOfDayReport.tsx:198` loads once per filter change. Owners reach it only through the branch console. `functions/endOfDayReport.js:58` falls back to UTC when no timezone is set.

**Gap:**
The report is not live and is hard for owners to reach.

**Acceptance Criteria:**

1. Given the report is open, When a new payment is recorded, Then totals update without reloading.
2. Given a cash count is being typed, When totals refresh, Then the typed input is kept.
3. Given the owner navigation, When opened, Then the report is directly reachable.
4. Given no timezone is configured, When the report loads, Then this is stated explicitly.

**Technical References:**
`apps/manager-console/src/EndOfDayReport.tsx`; `functions/endOfDayReport.js`; `apps/manager-console/src/ControlDashboard.tsx`

**Testing Requirements:**
Add cases to `apps/manager-console/src/EndOfDayReport.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-18 – Verify the end-of-day report in the browser

**Type:** QA (QA-only)

**Epic:** Reporting

**Requirement Reference:** R75, R76, R77, R78

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want rendered coverage of report filters, export and cash counts,
So that reporting is proven for owners and managers.

**Current State:**
E2E 38 is callable-level; `EndOfDayReport.test.tsx` mocks data.

**Gap:**
Filter changes, download, count history, repeat seatings and recorded settlement inclusion are unverified in the UI.

**Acceptance Criteria:**

1. Given payments in morning and dinner, When the shift filter changes, Then only that shift's totals appear.
2. Given Download is tapped, When the file is produced, Then it matches the displayed report.
3. Given a cash count was saved and a later reversal occurs, When the report reloads, Then the saved count and its history remain attributable.
4. Given a fixture of a live PayPlus settlement, When reported, Then it is included in sales; sandbox settlements are excluded. No provider access is required.
5. Given two visits at one table in a day, When reported, Then that physical table is counted once and the guests of both visits are counted.

**Technical References:**
`apps/manager-console/src/EndOfDayReport.tsx`; `functions/endOfDayReport.js`; `functions/endOfDaySettlements.js`

**Testing Requirements:**
- Implementation under test: `apps/manager-console/src/EndOfDayReport.tsx`; `functions/endOfDayReport.js`; `functions/endOfDaySettlements.js`
- Uncovered scenarios: Filter changes, download, count history, repeat seatings and recorded settlement inclusion are unverified in the UI.
- Required testing: UI e2e and integration tests.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
IMP-78, IMP-77

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

## Epic: Cross-cutting Quality and Test Infrastructure

### BLK-05 – Execute the staging acceptance journeys

**Type:** QA (Blocked)

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R01, R74

**Priority:** P1

**Status:** Blocked

**User Story:**

As a release manager,
I want acceptance journeys on a deployed staging project,
So that the product is verified outside emulators.

**Current State:**
`e2e/staging/journeys.spec.ts` is a placeholder. `docs/product/STAGING_QA_REPORT.md` records that remote writes are blocked.

**Gap:**
Blocker: requires `DEMO_RESTAURANT_ID`, `DEMO_BRANCH_ID`, dedicated staging accounts and tables, and approval to set `STAGING_ALLOW_REMOTE_WRITES`.

**Acceptance Criteria:**

1. Given staging is configured with the PayPlus toggle OFF, When the journeys run, Then join, order, station, cash payment and clearing complete on deployed Firebase.
2. Given a journey fails, When reported, Then the failing step and environment are recorded.
3. Given PayPlus sandbox access is absent, When the staging journeys run, Then they are not blocked by it.

**Technical References:**
`e2e/staging/journeys.spec.ts`; `e2e/staging-preflight.mjs`; `e2e/playwright.staging.config.ts`

**Testing Requirements:**
Implement and run the staging journeys.

**Dependencies:**
External: staging project configuration and approval for remote writes.

**Definition of Done:**
The external dependency is available, the acceptance criteria pass in that environment, and the execution evidence is recorded.

### QA-19 – Run the full test suite in CI

**Type:** QA (QA-only)

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R01, R45, R74

**Priority:** P1

**Status:** Open

**User Story:**

As a developer,
I want CI to run every existing test suite,
So that regressions are caught before merge.

**Current State:**
`.github/workflows/ci.yml` omits `test:integration`, `test:standalone` and e2e. `functions/package.json` `test` omits `demoCheckout.test.js`, `drinkCourseLink.test.js` and `paymentFailureAlerts.test.js`. `scripts/menuImageOverrides.test.mjs` is not wired.

**Gap:**
Emulator-backed backend tests and several unit files are skipped by CI.

**Acceptance Criteria:**

1. Given a pull request, When CI runs, Then integration, standalone and e2e suites execute.
2. Given `npm run test:functions`, When run, Then every `functions/**/*.test.js` file is included.
3. Given a new test file is added, When CI runs, Then an unwired test file is detected.

**Technical References:**
`.github/workflows/ci.yml`; `package.json`; `functions/package.json`

**Testing Requirements:**
- Implementation under test: `.github/workflows/ci.yml`; `package.json`; `functions/package.json`
- Uncovered scenarios: Emulator-backed backend tests and several unit files are skipped by CI.
- Required testing: CI configuration change verified by one green pipeline run.
- Expected results: every acceptance criterion above holds.
- Evidence: a green CI run that executes every listed suite.

**Dependencies:**
None

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### IMP-79 – Fix accessibility defects in admin and bill screens

**Type:** Accessibility (Implementation)

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R73

**Priority:** P2

**Status:** Open

**User Story:**

As a user of assistive technology,
I want dialogs, fields and notices to be accessible,
So that I can operate every screen.

**Current State:**
`apps/manager-console/src/ControlDashboard.tsx:582` has an unnamed modal without focus handling. `apps/manager-console/src/AdminSettings.tsx:310-333` pairs two inputs under one label. Notices at `apps/manager-console/src/ControlDashboard.tsx:342` and `apps/manager-console/src/RestaurantOperations.tsx:159` are not announced. `apps/guest-web/src/GuestDinerBill.tsx` overrides the summary with an aria-label. `apps/manager-console/src/SeatingBoard.tsx:544` is pointer-only.

**Gap:**
Several controls lack names, focus handling or announcements.

**Acceptance Criteria:**

1. Given an admin modal opens, When shown, Then it has an accessible name, traps focus, closes on Escape and returns focus.
2. Given timer and shift fields, When focused, Then each input has its own label.
3. Given a notice appears, When rendered, Then it is announced to screen readers.
4. Given a bill card, When read by a screen reader, Then the amount and status are included.
5. Given the floor plan editor, When using only a keyboard, Then tables can be repositioned.

**Technical References:**
`apps/manager-console/src/ControlDashboard.tsx`; `apps/manager-console/src/AdminSettings.tsx`; `apps/manager-console/src/RestaurantOperations.tsx`; `apps/manager-console/src/KnowledgePanel.tsx`; `apps/manager-console/src/SeatingBoard.tsx`; `apps/guest-web/src/GuestDinerBill.tsx`

**Testing Requirements:**
Add component tests for each fixed control.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-80 – Add recovery states to the admin dashboard and report

**Type:** Bug (Implementation)

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R74

**Priority:** P2

**Status:** Open

**User Story:**

As a restaurant owner,
I want to see when data failed to load and retry,
So that I am not left on a blank or stale screen.

**Current State:**
`apps/manager-console/src/ControlDashboard.tsx:96-125` has no loading, offline or retry state; line 208 shows modal errors behind the backdrop; lines 136 and 171 can apply stale staff lists. `apps/manager-console/src/EndOfDayReport.tsx:210,279` has no retry.

**Gap:**
Dashboard and report failures are not recoverable in place.

**Acceptance Criteria:**

1. Given the dashboard fails to load or goes offline, When shown, Then a clear state and retry are offered.
2. Given a modal save fails, When the error appears, Then it is visible inside the modal and input is kept.
3. Given the owner switches restaurants during loading, When the earlier response arrives, Then it is ignored.
4. Given the report fails to load, When shown, Then a retry action is available.

**Technical References:**
`apps/manager-console/src/ControlDashboard.tsx`; `apps/manager-console/src/EndOfDayReport.tsx`; `apps/manager-console/src/KnowledgePanel.tsx`

**Testing Requirements:**
Add cases to `apps/manager-console/src/navigationGuard.test.tsx` and `apps/manager-console/src/EndOfDayReport.test.tsx`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### IMP-81 – Remove remaining legacy operational paths

**Type:** Bug (Implementation)

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R80

**Priority:** P2

**Status:** Open

**User Story:**

As a platform operator,
I want only V1 behavior to be reachable,
So that legacy settings cannot change bills or confuse staff.

**Current State:**
`functions/phoneOrdering.js` `serviceChargeMinor` (33) still applies a branch service charge writable via `firestore.rules:351-357`. `functions/index.js:1295,1481` exports rejecting start-mains callables. `apps/manager-console/src/ConversationsPanel.tsx` and legacy conversation rules remain.

**Gap:**
Legacy service charge, start-mains and conversation paths are still present.

**Acceptance Criteria:**

1. Given a branch with a stale service charge, When a new order is submitted, Then no service charge is added.
2. Given historical orders with a service charge, When viewed, Then their recorded totals are unchanged.
3. Given the deployed functions, When listed, Then the start-mains callables are removed.
4. Given the manager console, When navigated, Then legacy conversation workflows are not offered.
5. Given the cleanup is applied, When payments are inspected, Then the PayPlus integration, its tests and the payment-provider abstractions remain in place behind the PayPlus toggle.

**Technical References:**
`functions/phoneOrdering.js`; `functions/index.js`; `firestore.rules`; `apps/manager-console/src/ConversationsPanel.tsx`; `functions/guestExperience.js:589`

**Testing Requirements:**
Add cases to `functions/phoneOrdering.test.js` and update `tests/firebase/firestore.rules.test.ts`.

**Dependencies:**
None

**Definition of Done:**
All acceptance criteria pass; the listed tests are added or updated and pass; `npm run typecheck`, `npm run test:unit` and `npm run test:integration` pass; UI changes are checked in a browser in Hebrew and English; any access change updates `firestore.rules` and its security tests.

### QA-20 – Verify responsive layouts across all screens

**Type:** QA (QA-only)

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R72

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want layout coverage for every screen on its target devices,
So that controls remain reachable.

**Current State:**
`e2e/tests/visual.spec.ts` checks only guest Join, Chat and Menu and the manager floor at 768 px and above. `docs/qa/DEFECT_LOG.md` notes clipped timing chips at 390x844.

**Gap:**
Bill, Pay, Table, stations and owner screens lack layout coverage.

**Acceptance Criteria:**

1. Given each guest screen at 320-430 px, When rendered, Then no content overflows or is covered.
2. Given station screens in tablet portrait and landscape, When filled with a peak queue, Then every card is reachable.
3. Given owner screens on a phone, When used, Then forms and dialogs are fully operable.
4. Given a rotation or zoom during entry, When applied, Then the draft is preserved.

**Technical References:**
`e2e/tests/visual.spec.ts`; `e2e/viewports.ts`; `apps/guest-web/src/styles.css`; `apps/manager-console/src/styles.css`

**Testing Requirements:**
- Implementation under test: `e2e/tests/visual.spec.ts`; `e2e/viewports.ts`; `apps/guest-web/src/styles.css`; `apps/manager-console/src/styles.css`
- Uncovered scenarios: Bill, Pay, Table, stations and owner screens lack layout coverage.
- Required testing: Extend visual e2e checks; manual review on one phone and one tablet.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later; a manual test record listing device, OS, browser version, date and result per case.

**Dependencies:**
None

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### QA-21 – Extend accessibility verification to all screens

**Type:** QA (QA-only)

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R73

**Priority:** P2

**Status:** Open

**User Story:**

As a QA engineer,
I want accessibility checks on manager, station and remaining guest screens,
So that barriers are found before release.

**Current State:**
`e2e/tests/accessibility.spec.ts` covers only guest Join, Chat and Menu.

**Gap:**
Other screens have no automated or manual accessibility checks.

**Acceptance Criteria:**

1. Given each screen, When navigated by keyboard, Then every control is reachable with visible focus.
2. Given each preset theme, When rendered, Then text meets contrast requirements.
3. Given an allergy warning on a station tablet, When viewed from two metres, Then it is readable.

**Technical References:**
`e2e/tests/accessibility.spec.ts`

**Testing Requirements:**
- Implementation under test: `e2e/tests/accessibility.spec.ts`
- Uncovered scenarios: Other screens have no automated or manual accessibility checks.
- Required testing: Extend automated accessibility e2e; manual keyboard and screen-reader pass.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later; a manual test record listing device, OS, browser version, date and result per case.

**Dependencies:**
IMP-79

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.

### CLR-07 – Confirm the intent of the "For V2" comments in the specification

**Type:** Product Clarification

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R80

**Priority:** P3

**Status:** Open

**User Story:**

As a product owner,
I want to confirm what the two PDF comments refer to,
So that scope is unambiguous.

**Current State:**
`docs/blueprint/GAIA_Simple_Spec_v1.2.pdf` has comments reading "For V2" beside the guest screen list on page 1 and beside the chat and table view step on page 2.

**Gap:**
The comments do not identify their target. This audit treats the listed screens and flows as V1.

**Acceptance Criteria:**

1. Given this item, When decided, Then the product owner confirms the target of each comment or removes them.

**Technical References:**
`docs/blueprint/GAIA_Simple_Spec_v1.2.pdf` pages 1-2

**Testing Requirements:**
None.

**Dependencies:**
None

**Definition of Done:**
The product owner's decision is recorded in the product documentation and any follow-up stories are created.

### QA-22 – Verify theme selection and restaurant switching

**Type:** QA (QA-only)

**Epic:** Cross-cutting Quality and Test Infrastructure

**Requirement Reference:** R71

**Priority:** P3

**Status:** Open

**User Story:**

As a QA engineer,
I want evidence that themes apply consistently,
So that one restaurant's palette never leaks into another.

**Current State:**
E2E 32 sets the palette through the backend. `packages/i18n/src/ThemeProvider.tsx:70` caches the last palette.

**Gap:**
Saving from the owner UI and switching restaurants are unverified.

**Acceptance Criteria:**

1. Given the owner saves a theme, When guest and station screens are open, Then they adopt it.
2. Given an owner switches restaurants, When the second loads, Then only its palette is used.
3. Given a save fails, When the error appears, Then the previous theme is restored.

**Technical References:**
`apps/manager-console/src/ThemeSettings.tsx`; `apps/manager-console/src/useRestaurantTheme.ts`; `packages/i18n/src/ThemeProvider.tsx`

**Testing Requirements:**
- Implementation under test: `apps/manager-console/src/ThemeSettings.tsx`; `apps/manager-console/src/useRestaurantTheme.ts`; `packages/i18n/src/ThemeProvider.tsx`
- Uncovered scenarios: Saving from the owner UI and switching restaurants are unverified.
- Required testing: UI e2e and component tests.
- Expected results: every acceptance criterion above holds.
- Evidence: committed tests and a passing run on the audited commit or later.

**Dependencies:**
None

**Definition of Done:**
The listed tests exist and pass on the current build, or the manual results are recorded with device, browser and date. Any failure is filed as a defect linked to this story.
