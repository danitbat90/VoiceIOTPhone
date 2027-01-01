# GAIA V1.2 Requirement Traceability

Original audit date: 29 December 2026. Original audited commit: `10af1f0` (27 December 2026), clean working tree.
Specification: `docs/blueprint/GAIA_Simple_Spec_v1.2.pdf` (61 pages, 14 December 2026).
Revision: updated 29 December 2026 for the approved multi-restaurant architecture, the R21 drink timing decision and optional PayPlus.
Working baseline: GitHub commit `fe3021020c71ccab5ab5487baf29e9fc8e75727a` plus local changes through IMP-61. Earlier package verification and audit evidence retain their historical scope.

V1 status: 67 of 82 implementation stories passed focused checks (81.7%); 15 remain open. Six of 25 QA-only stories passed locally; 19 remain open. IMP-49 and BLK-03 are deferred until PayPlus activation and excluded from V1 totals.

Earlier package verification through IMP-54: 67 focused tests passed (41 guest UI, 2 manager and runner UI, 18 standalone server and 6 Firestore emulator). Guest-web and manager-console TypeScript checks passed. Full regression, browser acceptance, physical-device checks and deployment remain pending.

## How to read this matrix

- The overview and requirement classifications retain the original audit criteria. The 136027f updates identify focused evidence for changed requirements. Historical sources and test references may use earlier line numbers.

- Requirement IDs R01-R80 and their titles are taken from `docs/product/V1_2_REQUIREMENTS_MATRIX.md` so they match the existing e2e test names. Expected behavior was checked against the V1.2 PDF.
- Capacity-enforcement wording added by the earlier matrix for R07 and R59 was removed because the V1.2 PDF does not require it.
- R79 lists excluded capabilities and is not counted. R81 tracks PayPlus, which was approved after the PDF was issued and is now OPTIONAL_DEFERRED for V1. OPTIONAL_DEFERRED requirements stay in the matrix and are excluded from the mandatory V1 count.
- Later approved decisions applied: single-branch pilot; every dish is shareable; service requests default to Runners with owner-configurable routing; cash is the mandatory V1 payment method and PayPlus is optional behind a feature toggle that defaults to OFF; cross-branch station selection and Order for a friend are V2 (`docs/product/DEVELOPMENT_CHECKPOINT.md`, `docs/product/V1_2_REMAINING_STORIES.md`).
- Out of scope and not reported as gaps: Order for a friend, Tabit, Guest Memory, tips, invoices and tax receipts, wallets, Bit, refunds, SMS/WhatsApp fallback, custom colors, printer backup.
- The PDF refers to a v0.2 detailed reference that is not present in `docs/`. Only the V1.2 PDF was used.
- Bare file names under guest behavior are in `apps/guest-web/src/`, manager behavior in `apps/manager-console/src/`, and data helpers in `packages/firebase-data/src/`. "E2E nn" refers to the numbered tests in `e2e/tests/`. "(callable)" means the test calls backend functions without driving the UI.
- Manual evidence: `docs/qa/MANUAL_QA_CHECKLIST.md` has no completed items. Unless noted, no manual evidence is documented.
- Test execution results are in `GAIA_V1.2_QA_COVERAGE.md`.

## Overview

| ID | Requirement | Classification | Stories |
|---|---|---|---|
| R01 | All roles — platform boundaries | PARTIALLY_IMPLEMENTED | IMP-01 (FOCUSED_QA_PASSED), QA-01, IMP-04 (FOCUSED_QA_PASSED), BLK-05, QA-19 |
| R02 | Owner and Shift Manager — sign-in and permissions | PARTIALLY_IMPLEMENTED | IMP-02 (FOCUSED_QA_PASSED), IMP-03 (FOCUSED_QA_PASSED), IMP-05 (FOCUSED_QA_PASSED), QA-02 |
| R03 | Owner — Staff accounts | PARTIALLY_IMPLEMENTED | IMP-01 (FOCUSED_QA_PASSED), IMP-03 (FOCUSED_QA_PASSED), BLK-01, QA-02, CLR-04 |
| R04 | Owner and Shift Manager — audit history | PARTIALLY_IMPLEMENTED | IMP-06 (FOCUSED_QA_PASSED) |
| R05 | Authorized staff — open table | IMPLEMENTED_AND_VERIFIED | - |
| R06 | Guest — QR/NFC entry | PARTIALLY_IMPLEMENTED | QA-04, IMP-14 (FOCUSED_QA_PASSED) |
| R07 | Guest — Join table | PARTIALLY_IMPLEMENTED | IMP-07 (FOCUSED_QA_PASSED), QA-04 |
| R08 | Guest — rejoin and identity | PARTIALLY_IMPLEMENTED | IMP-08 (FOCUSED_QA_PASSED), IMP-09 (FOCUSED_QA_PASSED), IMP-57 (FOCUSED_QA_PASSED) |
| R09 | Guest — all screens and Gaia | PARTIALLY_IMPLEMENTED | IMP-08 (FOCUSED_QA_PASSED), IMP-10 (FOCUSED_QA_PASSED), IMP-11 (FOCUSED_QA_PASSED), QA-03, IMP-72 |
| R10 | Guest — Chat | PARTIALLY_IMPLEMENTED | IMP-12 (FOCUSED_QA_PASSED), IMP-13 (FOCUSED_QA_PASSED) |
| R11 | Guest — voice and mute | PARTIALLY_IMPLEMENTED | IMP-15 (FOCUSED_QA_PASSED), IMP-16 (FOCUSED_QA_PASSED), QA-05 |
| R12 | Guest and Owner — privacy and retention | PARTIALLY_IMPLEMENTED | IMP-16 (FOCUSED_QA_PASSED), BLK-02, CLR-01, IMP-20 (FOCUSED_QA_PASSED) |
| R13 | Guest — Gaia ordering and recommendations | PARTIALLY_IMPLEMENTED | IMP-11 (FOCUSED_QA_PASSED), IMP-17 (FOCUSED_QA_PASSED), QA-06, IMP-18 (FOCUSED_QA_PASSED) |
| R14 | Owner and Guest — restaurant information | PARTIALLY_IMPLEMENTED | QA-06, IMP-19 (FOCUSED_QA_PASSED) |
| R15 | Guest — Menu | PARTIALLY_IMPLEMENTED | IMP-23 (FOCUSED_QA_PASSED), IMP-24 (FOCUSED_QA_PASSED), QA-07 |
| R16 | Guest — Dish details and modifiers | IMPLEMENTED_AND_VERIFIED | - |
| R17 | Guest — allergen selection and safety | PARTIALLY_IMPLEMENTED | IMP-25 (FOCUSED_QA_PASSED), IMP-70 (FOCUSED_QA_PASSED) |
| R18 | Owner and Shift Manager — availability | PARTIALLY_IMPLEMENTED | IMP-21 (FOCUSED_QA_PASSED), QA-07, IMP-77 (FOCUSED_QA_PASSED) |
| R19 | Guest — My order | PARTIALLY_IMPLEMENTED | IMP-26 (FOCUSED_QA_PASSED), QA-07 |
| R20 | Guest and authorized staff — Confirm and send | PARTIALLY_IMPLEMENTED | IMP-27 (FOCUSED_QA_PASSED), QA-07 |
| R21 | Guest and staff — drink timing choices | IMPLEMENTED_TESTS_INCOMPLETE | IMP-83 (FOCUSED_QA_PASSED), QA-08 (FOCUSED_QA_PASSED) |
| R22 | Guest and staff — synchronized drink timing | PARTIALLY_IMPLEMENTED | IMP-29 (FOCUSED_QA_PASSED), QA-08 (FOCUSED_QA_PASSED) |
| R23 | Backend and Bar — scheduled release | PARTIALLY_IMPLEMENTED | IMP-28 (FOCUSED_QA_PASSED), QA-08 (FOCUSED_QA_PASSED) |
| R24 | Guest, staff and Kitchen — food routing | PARTIALLY_IMPLEMENTED | IMP-17 (FOCUSED_QA_PASSED), IMP-22 (FOCUSED_QA_PASSED), IMP-27 (FOCUSED_QA_PASSED), IMP-55 (FOCUSED_QA_PASSED) |
| R25 | Shift Manager — allergy approval | PARTIALLY_IMPLEMENTED | CLR-01, IMP-30 (FOCUSED_QA_PASSED), QA-09 (FOCUSED_QA_PASSED) |
| R26 | Shift Manager — first alcohol | PARTIALLY_IMPLEMENTED | QA-09 (FOCUSED_QA_PASSED), IMP-33 (FOCUSED_QA_PASSED) |
| R27 | Guest, staff and Shift Manager — quantity approval | PARTIALLY_IMPLEMENTED | QA-09 (FOCUSED_QA_PASSED), IMP-34 (FOCUSED_QA_PASSED) |
| R28 | Shift Manager — approval decisions | PARTIALLY_IMPLEMENTED | IMP-31 (FOCUSED_QA_PASSED), QA-09 (FOCUSED_QA_PASSED), CLR-03 |
| R29 | Owner, Shift Manager and Guest — approval reminders | PARTIALLY_IMPLEMENTED | IMP-32 (FOCUSED_QA_PASSED), QA-09 (FOCUSED_QA_PASSED) |
| R30 | Guest — Table view | PARTIALLY_IMPLEMENTED | IMP-35 (FOCUSED_QA_PASSED), QA-10 |
| R31 | Guest — For the table and split allocation | IMPLEMENTED_TESTS_INCOMPLETE | QA-10 |
| R32 | Authorized staff — Staff order entry | PARTIALLY_IMPLEMENTED | IMP-36, CLR-04, QA-11 |
| R33 | Authorized staff — menu, cart and submit | PARTIALLY_IMPLEMENTED | IMP-37, QA-11 |
| R34 | Guest and Runners — Service requests | PARTIALLY_IMPLEMENTED | IMP-40 (FOCUSED_QA_PASSED), IMP-42 (FOCUSED_QA_PASSED), QA-12 (FOCUSED_QA_PASSED) |
| R35 | Guest, Runners and Shift Manager — complaints | PARTIALLY_IMPLEMENTED | IMP-40 (FOCUSED_QA_PASSED), IMP-42 (FOCUSED_QA_PASSED), QA-12 (FOCUSED_QA_PASSED) |
| R36 | Guest, Kitchen and Bar — remake preparation | PARTIALLY_IMPLEMENTED | IMP-38 (FOCUSED_QA_PASSED), QA-12 (FOCUSED_QA_PASSED) |
| R37 | Shift Manager — remake pricing | PARTIALLY_IMPLEMENTED | IMP-39 (FOCUSED_QA_PASSED), IMP-41 (FOCUSED_QA_PASSED), QA-12 (FOCUSED_QA_PASSED) |
| R38 | Guest — shared Bill | PARTIALLY_IMPLEMENTED | IMP-24 (FOCUSED_QA_PASSED), IMP-46 (FOCUSED_QA_PASSED), QA-13, QA-24 (FOCUSED_QA_PASSED) |
| R39 | Guest — payment selection and Pay | PARTIALLY_IMPLEMENTED | QA-13, IMP-50 (FOCUSED_QA_PASSED) |
| R40 | Guest and backend — payment locks | PARTIALLY_IMPLEMENTED | IMP-39 (FOCUSED_QA_PASSED), IMP-43 (FOCUSED_QA_PASSED), IMP-44 (FOCUSED_QA_PASSED), IMP-47 (FOCUSED_QA_PASSED), QA-13 |
| R41 | Owner and Guest — payment configuration | PARTIALLY_IMPLEMENTED | IMP-24 (FOCUSED_QA_PASSED), IMP-82 (FOCUSED_QA_PASSED), QA-13, QA-23 (FOCUSED_QA_PASSED), IMP-51 (FOCUSED_QA_PASSED) |
| R42 | Guest and Runners — cash collection | PARTIALLY_IMPLEMENTED | IMP-40 (FOCUSED_QA_PASSED), QA-13, QA-23 (FOCUSED_QA_PASSED) |
| R43 | Runners — cash correction | PARTIALLY_IMPLEMENTED | QA-13, IMP-52 (FOCUSED_QA_PASSED) |
| R44 | Guest — Demo Card checkout | IMPLEMENTED_AND_VERIFIED | - |
| R45 | Guest and Shift Manager — payment recovery | PARTIALLY_IMPLEMENTED | QA-13, IMP-53 (FOCUSED_QA_PASSED), BLK-03 (deferred), IMP-49 (deferred), QA-19 |
| R46 | Guest — Receipt and goodbye | PARTIALLY_IMPLEMENTED | QA-13, CLR-05, IMP-54 (FOCUSED_QA_PASSED), IMP-49 (deferred) |
| R47 | Hostess, Runners and Guest — paid-to-clear lifecycle | PARTIALLY_IMPLEMENTED | IMP-09 (FOCUSED_QA_PASSED), IMP-45 (FOCUSED_QA_PASSED), IMP-48 (FOCUSED_QA_PASSED), QA-13, CLR-05, IMP-74 |
| R48 | Station workers and managers — station access | PARTIALLY_IMPLEMENTED | IMP-03 (FOCUSED_QA_PASSED), QA-15, IMP-63 |
| R49 | Station workers — kiosk operation | IMPLEMENTED_TESTS_MISSING | QA-14 |
| R50 | Station workers — station language | PARTIALLY_IMPLEMENTED | IMP-58, QA-15 |
| R51 | Stations and Shift Manager — connectivity | IMPLEMENTED_TESTS_INCOMPLETE | QA-14 |
| R52 | Owner, stations and Shift Manager — timers | IMPLEMENTED_TESTS_INCOMPLETE | QA-14 |
| R53 | Kitchen — preparation board | PARTIALLY_IMPLEMENTED | IMP-38 (FOCUSED_QA_PASSED), IMP-55 (FOCUSED_QA_PASSED), IMP-56 (FOCUSED_QA_PASSED), QA-15 |
| R54 | Bar — preparation board | PARTIALLY_IMPLEMENTED | IMP-55 (FOCUSED_QA_PASSED), QA-15 |
| R55 | Kitchen, Bar and Runners — Ready and recall | PARTIALLY_IMPLEMENTED | IMP-59 (FOCUSED_QA_PASSED), QA-15 |
| R56 | Runners — shared job list | PARTIALLY_IMPLEMENTED | IMP-38 (FOCUSED_QA_PASSED), IMP-57 (FOCUSED_QA_PASSED), IMP-60 (FOCUSED_QA_PASSED), QA-15 |
| R57 | Runners — Done and undo | PARTIALLY_IMPLEMENTED | IMP-61 (FOCUSED_QA_PASSED), QA-15, QA-25 |
| R58 | Hostess — floor map | IMPLEMENTED_TESTS_INCOMPLETE | QA-15, CLR-06 |
| R59 | Hostess — waitlist and seating | PARTIALLY_IMPLEMENTED | IMP-62, QA-15 |
| R60 | Hostess — Move table | PARTIALLY_IMPLEMENTED | IMP-57 (FOCUSED_QA_PASSED), QA-15, IMP-74 |
| R61 | Shift Manager and Owner — live console | PARTIALLY_IMPLEMENTED | IMP-02 (FOCUSED_QA_PASSED), IMP-56 (FOCUSED_QA_PASSED), IMP-66 (FOCUSED_QA_PASSED), QA-16 (FOCUSED_QA_PASSED), IMP-67 (FOCUSED_QA_PASSED) |
| R62 | Shift Manager — phone notifications | BLOCKED | BLK-04 |
| R63 | Shift Manager and Owner — Edit, void and comp | PARTIALLY_IMPLEMENTED | IMP-28 (FOCUSED_QA_PASSED), IMP-44 (FOCUSED_QA_PASSED), IMP-48 (FOCUSED_QA_PASSED), IMP-64 (FOCUSED_QA_PASSED), QA-16 (FOCUSED_QA_PASSED), IMP-68 (FOCUSED_QA_PASSED) |
| R64 | Shift Manager — Close unpaid seat | PARTIALLY_IMPLEMENTED | IMP-45 (FOCUSED_QA_PASSED), IMP-48 (FOCUSED_QA_PASSED), IMP-65 (FOCUSED_QA_PASSED), QA-16 (FOCUSED_QA_PASSED), IMP-68 (FOCUSED_QA_PASSED) |
| R65 | Owner — Menu and items | PARTIALLY_IMPLEMENTED | IMP-21 (FOCUSED_QA_PASSED), IMP-69 (FOCUSED_QA_PASSED), IMP-70 (FOCUSED_QA_PASSED), IMP-71, QA-17 |
| R66 | Owner and Guest — menu translation | PARTIALLY_IMPLEMENTED | IMP-72, QA-17 |
| R67 | Owner — Stations and routing | PARTIALLY_IMPLEMENTED | IMP-02 (FOCUSED_QA_PASSED), IMP-55 (FOCUSED_QA_PASSED), IMP-73, IMP-74, QA-17 |
| R68 | Owner — Tables and floor layout | IMPLEMENTED_TESTS_INCOMPLETE | QA-17 |
| R69 | Owner — table QR administration | PARTIALLY_IMPLEMENTED | IMP-75, QA-17 |
| R70 | Owner — Settings | PARTIALLY_IMPLEMENTED | IMP-76, QA-17 |
| R71 | All roles — preset themes | IMPLEMENTED_TESTS_INCOMPLETE | QA-22 |
| R72 | All roles — responsive screen layouts | IMPLEMENTED_TESTS_INCOMPLETE | QA-03, QA-20 |
| R73 | All roles — accessibility and interaction | PARTIALLY_IMPLEMENTED | IMP-79, QA-21 |
| R74 | All roles — recovery and live consistency | PARTIALLY_IMPLEMENTED | IMP-05 (FOCUSED_QA_PASSED), IMP-43 (FOCUSED_QA_PASSED), BLK-05, QA-19, IMP-80 |
| R75 | Owner and Shift Manager — End-of-day report | PARTIALLY_IMPLEMENTED | IMP-78, QA-18 |
| R76 | Owner and Shift Manager — sales and VAT | IMPLEMENTED_TESTS_INCOMPLETE | QA-18 |
| R77 | Shift Manager — cash reconciliation | IMPLEMENTED_TESTS_INCOMPLETE | QA-18 |
| R78 | Owner and Shift Manager — report exceptions | PARTIALLY_IMPLEMENTED | IMP-77 (FOCUSED_QA_PASSED), QA-18 |
| R80 | All roles — active-scope cleanup | PARTIALLY_IMPLEMENTED | IMP-47 (FOCUSED_QA_PASSED), IMP-81, CLR-07 |
| R81 | Guest and Owner — PayPlus card payments | OPTIONAL_DEFERRED | IMP-04 (FOCUSED_QA_PASSED), IMP-82 (FOCUSED_QA_PASSED), QA-23 (FOCUSED_QA_PASSED), BLK-03 (deferred), IMP-49 (deferred) |

## Requirements

### R01 – All roles — platform boundaries

- **Specification section:** 1-3, 6-7; approved multi-restaurant architecture decision of 29 December 2026 (pages 1–3, 6, 9–11)
- **Expected behavior:** Guest Web works independently of physical devices; Firebase enforces restaurant, branch, session and participant boundaries; Platform Admin retains authorized platform administration; owners access only their restaurants and shift managers only their branch. One Firebase project supports multiple independent restaurants; the single-restaurant pilot does not reduce this requirement. Restaurant-level isolation is enforced in Firestore Security Rules, Cloud Functions, callables and queries, and only an approved platform-level role may act across restaurants. Reject unauthorized or mismatched requests without disclosing data or changing state.
- **Actual implementation:** The data model and Firestore rules are multi-tenant within one Firebase project. Rules scope access by restaurant and branch and deny unmatched paths. Callables enforce App Check outside the emulator. Two server-written collections omit tenant fields. IMP-01 (FOCUSED_QA_PASSED) adds per-restaurant staff memberships that rules and Cloud Functions resolve for the target restaurant.
- **Source:** `firestore.rules` `ownsRestaurant`, `managesBranch`, `canOperate` (37-70), catch-all deny (1527); `functions/index.js` `enforceAppCheck` (126); `functions/appCheck.js`; `functions/phoneFloor.js:1690`; `functions/tableManagement.js:51`
- **Existing automated tests:** `tests/firebase/firestore.rules.test.ts:151,157,1151`; `functions/appCheck.test.js:10`; E2E 39, 40 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify tenant isolation in QA-01; extend security tests to untested collections and App Check coverage; add cross-restaurant negative tests across rules, callables and queries. Stories: IMP-01 (FOCUSED_QA_PASSED), QA-01, IMP-04 (FOCUSED_QA_PASSED), BLK-05, QA-19.
- **Classification:** PARTIALLY_IMPLEMENTED

### R02 – Owner and Shift Manager — sign-in and permissions

- **Specification section:** 2, 4 (Stations and staff roles), Admin: Staff accounts (pages 2, 6, 11–12, 45, 54–55)
- **Expected behavior:** Personal email/password accounts for Owner and Shift Manager only at restaurant level; Owner accesses six Admin screens, manager operations and stations; Shift Manager accesses branch operations, stations and shift reporting but cannot edit setup; station workers require no personal accounts. Disabled or unauthorized users cannot continue protected operations or obtain elevated permissions.
- **Actual implementation:** Email/password sign-in routes Owner to the dashboard and Shift Manager to the branch queue. Owners can open a verified branch in the five-tab shift console, with the floor map as home and no unpaid seat closure. IMP-03 (FOCUSED_QA_PASSED) removes `weeklyHours` from Shift Manager branch writes, limits Shift Manager branch menu settings to stock fields and blocks direct Owner writes to `users`. IMP-05 (FOCUSED_QA_PASSED) waits for server confirmation before showing the staff console, watches the profile during a session and re-routes or signs out when access changes.
- **Source:** `apps/manager-console/src/App.tsx` `PersonalApp` (44), profile load (79); `profileRouting.ts` `routeForProfile`; `ManagerQueue.tsx:100`; `firestore.rules:300-312,363,512-521`; `functions/stationDevices.js` `assertManager` (22)
- **Existing automated tests:** `profileRouting.test.ts:14,31`; `shiftManagerQueue.test.tsx:123`; `firestore.rules.test.ts:436`; `e2e/tests/entry-regressions.spec.ts:3` (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify the staff lifecycle in QA-02 and branch console in QA-16. Stories: IMP-02 (FOCUSED_QA_PASSED), IMP-03 (FOCUSED_QA_PASSED), IMP-05 (FOCUSED_QA_PASSED), QA-02.
- **Classification:** PARTIALLY_IMPLEMENTED

### R03 – Owner — Staff accounts

- **Specification section:** 4, 7, Admin: Staff accounts (pages 6, 10–12, 54–55)
- **Expected behavior:** List name, email, role and active status; invite Owner or Shift Manager by email; show pending invites with role, resend and cancel; change permitted roles and deactivate access; protect sole active Owner; distinguish Staff order entry authorization. Invalid, duplicate, expired or cancelled invitations cannot grant access; preserve historical attribution when an account is disabled.
- **Actual implementation:** Invite lifecycle, resend, cancel, role change and deactivation exist. Invites are copyable links only. IMP-01 (FOCUSED_QA_PASSED) limits role and access changes, last-owner checks and the staff list to the requested restaurant, with authorization checked inside the write transaction. IMP-03 (FOCUSED_QA_PASSED) limits direct `users` writes to Platform Admin, so Owners use the staff-account callables.
- **Source:** `functions/staffAccounts.js` `createStaffInvite` (97), `resendStaffInvite` (190), `cancelStaffInvite` (236), `redeemStaffInvite` (282), `changeStaffRole` (367), `setStaffActive` (424); `ControlDashboard.tsx` `handleUser` (257), team list (515-547); `InviteAccept.tsx`
- **Existing automated tests:** `functions/staffAccounts.test.js:66,109,144`; `navigationGuard.test.tsx:496`
- **Manual evidence:** None documented.
- **Remaining work:** Verify the staff lifecycle in QA-02; send invite email; clarify per-user Staff order entry access. Stories: IMP-01 (FOCUSED_QA_PASSED), IMP-03 (FOCUSED_QA_PASSED), BLK-01, QA-02, CLR-04.
- **Classification:** PARTIALLY_IMPLEMENTED

### R04 – Owner and Shift Manager — audit history

- **Specification section:** 4, 7, Shift manager, Admin: Staff accounts (pages 5–6, 9–10, 45–47, 55, 61)
- **Expected behavior:** Persist actor identity and name, role, timestamp, affected records, action, applicable reason and before/after values; make authorized history viewable; preserve historical records after staff deactivation; status and history changes commit together. Reject unauthorized or incomplete changes; retries must not duplicate activity or leave state without history.
- **Actual implementation:** Audit entries are written atomically by the main operational callables and owners can view the latest 50. Several entries lack actor names and before/after values, and some actions render as unknown.
- **Source:** `packages/firebase-data/src/management.ts` `getAuditHistory` (636); `auditHistory.ts` `mapAuditHistoryEntry` (40); `AuditHistory.tsx`; `functions/floorCorrections.js:257-263`; `firestore.rules:1516-1525`
- **Existing automated tests:** `AuditHistory.test.tsx:34,54`; `auditHistory.test.ts:5`; `firestore.rules.test.ts:1064,1093`; `shiftManagerQueue.test.tsx:134`
- **Manual evidence:** None documented.
- **Remaining work:** Review the deployed audit callable and rules during release verification. Stories: IMP-06 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R05 – Authorized staff — open table

- **Specification section:** 3, 4 (Opening tables and joining) (pages 1–3, 9, 14–15, 25, 44, 57)
- **Expected behavior:** Only authorized staff create a Table Session and set or repair `activeTableSessionId`; concurrent opens produce one active visit; a cleared table requires a new staff opening; no guest or scan setting can open it. Reject unauthorized opens and conflicting visits; preserve existing session and financial history; refuse opening while clearing is outstanding.
- **Actual implementation:** Only authorized staff and Hostess devices open a visit. Concurrent opens yield one session, and a table awaiting clearing cannot be opened.
- **Source:** `functions/tableSession.js` `staffMaySeat` (108), `openTableSessionWithinTransaction` (404), `performOpenTableSession` (508); `tableEntry.ts` `openTableSession` (131); `SeatingBoard.tsx:126`; `TableEntryCard.tsx:72`
- **Existing automated tests:** `functions/tableSession.test.js:658,725,794`; E2E 03, 36 (callable); `walking-skeleton.spec.ts:3` (UI)
- **Manual evidence:** None documented.
- **Remaining work:** None.
- **Classification:** IMPLEMENTED_AND_VERIFIED

### R06 – Guest — QR/NFC entry

- **Specification section:** 3, 4, Guest: Join table (pages 2–3, 9, 14–15, 56–57)
- **Expected behavior:** One unguessable, replaceable public link per table works for QR and NFC; scanning, previewing, joining and retrying never create a session or change `activeTableSessionId`; closed table displays “Please ask staff to open the table” until authorized opening. Invalid, revoked, inactive, conflicting or closed destinations cannot create a visit; retain recognizable table context when safe and allow retry.
- **Original audit finding:** QR and NFC share one unguessable `/g/{token}` link. Scanning never creates a session. The closed-table state updates only after a manual recheck.
- **Update on 136027f:** Closed tables refresh their preview every five seconds and recover after a failed request without joining automatically.
- **Source:** `functions/tableSession.js` `guestTableEntryPath` (25), `readGuestTable` (220), `performGuestTablePreview` (277); `entryFlow.ts` `publicTokenFromPath` (390); `JoinTableScreen.tsx:243`
- **Focused tests on 136027f:** IMP-14 in JoinTableScreen.test.tsx.
- **Existing automated tests:** `functions/tableSession.test.js:121,166,264`; `JoinTableScreen.test.tsx:92`; E2E 02 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify QR and NFC on physical devices. Stories: QA-04, IMP-14 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R07 – Guest — Join table

- **Specification section:** 3, Guest: Join table (pages 1–2, 11, 14–16)
- **Expected behavior:** Mobile browser requires no installation; show restaurant logo, table number and joined guest names; require display name; default to supported phone language with six choices; explicit Join unlocks mobile audio including iOS Safari and opens private Chat. Reject blank names; explain closed or failed join; preserve input for retry without duplicate registration.
- **Actual implementation:** Join shows logo, table, joined names, required name and six languages, and primes audio on submit. Capacity overflow is reported as a network error and a failed join can drop the typed name.
- **Source:** `JoinTableScreen.tsx` `join` (186); `firebaseGuest.ts` `preparePlayback` (165), `join` (189); `functions/tableSession.js` `normalizeGuestName` (205), `joinOrCreateTableSessionForGuest` (307); `entryFlow.ts:462`
- **Existing automated tests:** `JoinTableScreen.test.tsx:48,76`; E2E 04 (callable); `entry-regressions.spec.ts:14` (UI); E2E 33-35 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Handle join failures precisely and preserve input; verify audio unlock on iOS Safari. Stories: IMP-07, QA-04.
- **Classification:** PARTIALLY_IMPLEMENTED

### R08 – Guest — rejoin and identity

- **Specification section:** 4 (Opening tables and joining), Guest: Join table (pages 1–3, 9, 14–17, 21–22, 44)
- **Expected behavior:** One participant per phone identity per visit; another phone joins the same session as a separate participant; rescanning restores own name, language, private chat and order context; new visits cannot inherit the previous party's information. Concurrent retries do not duplicate participants; stale sessions cannot accept new turns or mutations; return to safe entry when the visit ends.
- **Original audit finding:** Each anonymous phone is one participant and rejoining restores that participant's cart and retained chat. Rescanning still lands on the Join form, and a closed visit is not reflected on the open guest page. IMP-57 (FOCUSED_QA_PASSED) returns a moved guest who reloads the original URL to the same visit.
- **Update on 136027f:** An open guest page shows a localized closure notice and keeps a read-only summary of the guest’s payments. The server rejects stale cart writes.
- **Source:** `apps/guest-web/src/App.tsx`; `entryFlow.ts` `ensureAnonymousGuest` (418); `functions/tableSession.js:322-354`; `functions/guestExperience.js` `resolveGuestTableScope` (238); `GuestExperience.tsx:1249`; `useGuestBill.ts`
- **Focused tests on 136027f:** IMP-09 in GuestExperience.test.tsx, functions/phoneOrdering.test.js.
- **Existing automated tests:** `functions/tableSession.test.js:368,614`; E2E 28 (UI); E2E 37 (callable); `firestore.rules.test.ts:1412`
- **Manual evidence:** None documented.
- **Remaining work:** Verify rejoining, closure and playback on devices. Stories: IMP-08 (FOCUSED_QA_PASSED), IMP-09 (FOCUSED_QA_PASSED), IMP-57 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R09 – Guest — all screens and Gaia

- **Specification section:** 4 (Languages) (pages 2–4, 9, 14–24, 28–36, 50)
- **Expected behavior:** Support Hebrew, English, Russian, Arabic, Spanish and French across guest navigation, menu, options, chat, speech, orders, alerts, payments and recovery; save choice per guest; use gender-neutral wording and correct HE/AR RTL and EN/RU/ES/FR LTR. Switching language preserves session, cart and payment state; unavailable translations must not present invented facts or silently misrepresent safety information.
- **Original audit finding:** Six guest dictionaries and RTL handling exist. Some content stays untranslated, raw backend errors reach guests, and a header language switch is persisted only on the next typed turn.
- **Update on 136027f:** Guest errors and menu labels use localized copy and cached translations. Mixed-script requests use sentence cues and the preferred language to resolve ambiguity.
- **Source:** `packages/i18n/src/locales.ts` `preferredGuestLocale` (27), `applyDocumentLocale` (53); `functions/menuTranslations.js`; `functions/guestExperience.js:842`; `functions/agent/menuNames.js` `languageFromGuestText` (43); `functions/agent/evidenceRecovery.js:145-191`
- **Focused tests on 136027f:** IMP-10 in GuestExperience.test.tsx, functions/agent/evidenceRecovery.test.js; IMP-11 in functions/agent/menuNames.test.js.
- **Existing automated tests:** `packages/i18n/tests/guestMessages.test.mjs:29,43`; `GuestExperience.test.tsx:117`; `functions/menuTranslations.test.js:92`; E2E 33-35 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify full language journeys, complaint labels and split failures, and complete IMP-72. Stories: IMP-08 (FOCUSED_QA_PASSED), IMP-10 (FOCUSED_QA_PASSED), IMP-11 (FOCUSED_QA_PASSED), QA-03, IMP-72.
- **Classification:** PARTIALLY_IMPLEMENTED

### R10 – Guest — Chat

- **Specification section:** Guest: Chat (pages 1–2, 11, 16–17, 23–24, 28–29)
- **Expected behavior:** Default conversation screen identifies table, guest and Gaia as AI; Chat, Menu, Table and Bill navigation; language/settings and mute; text Send, quick replies, editable unsent item cards, approval/sent status, Water, Napkins, Staff and More shortcuts. Show thinking, failed-send and retry states; retain draft and distinguish unsent, waiting, rejected and sent items; never display false submission success.
- **Original audit finding:** Chat has the specified header, tabs, AI badge, unsent card, status line and service shortcuts. Quick replies are limited to regex-matched Yes/No, and two status cases are wrong.
- **Update on 136027f:** The chat offers localized confirmations and available required options. Unsent cards show selected modifiers. Cancelled drinks and shared-order status reflect the guest’s visit.
- **Source:** `GuestExperience.tsx` `VisitHeader` (85), `chatDraftLines` (197), chat wiring (2136); `GuestChatScreen.tsx` `heldLabel` (58), quick replies (152-155); `functions/phoneOrdering.js:271-293`
- **Focused tests on 136027f:** IMP-12 in GuestExperience.test.tsx, functions/guestExperience.test.js; IMP-13 in GuestExperience.test.tsx.
- **Existing automated tests:** `GuestExperience.test.tsx:143,310,1013,2538`; E2E 43 (UI, mocked assistant)
- **Manual evidence:** None documented.
- **Remaining work:** Verify real chat interactions and open questions in a browser. Stories: IMP-12 (FOCUSED_QA_PASSED), IMP-13 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R11 – Guest — voice and mute

- **Specification section:** 1, 2, Guest: Chat (pages 1–3, 14, 16–17, 58–59)
- **Expected behavior:** Hold microphone for push-to-talk; display recognized speech as text; speak Gaia replies by default when restaurant voice is enabled; support immediate mute/unmute and restaurant-wide off; preserve common conversation and explicit order confirmation across input modes. Permission denial, unavailable audio, interruption or provider failure leaves text usable; no accidental order, repeated submission or unwanted playback.
- **Actual implementation:** Push-to-talk, default-on speech, mute and restaurant-wide off exist. Microphone denial leaves voice stuck, the first hold plays a greeting, and signed text replies can be spoken with transcript storage off. IMP-16 (FOCUSED_QA_PASSED) speaks backend-signed replies without stored transcripts, refuses live voice and every live-voice tool call when restaurant AI is off and passes this guest's earlier typed turns to live voice. Changed files: `functions/guestVoiceTurn.js`, `functions/guestExperience.js`, `functions/providers/realtime/gemini.js`, `firebaseGuest.ts`, `useGuestChatVoice.ts`.
- **Source:** `useGuestChatVoice.ts` `startVoice` (50), `toggleMute` (127); `packages/ai-providers/src/geminiLive.ts` `start` (458), `startMicrophone` (695); `functions/guestExperience.js` `speakGuestMenuReply` (1013), `createGuestLiveVoiceSecret` (1341)
- **Existing automated tests:** `GuestExperience.test.tsx:1490,1539,2999`; `geminiLive.test.ts:99`; E2E 44, 45 (callable); `IMP-16` tests in `functions/guestExperience.test.js`, `firebaseGuest.voiceTurn.test.ts`, `GuestExperience.voiceTurn.test.tsx`
- **Manual evidence:** `docs/qa/DEFECT_LOG.md` QA-02 notes voice evidence is tool simulation only.
- **Remaining work:** Fix voice startup and failure handling, and verify on real phones. Focused QA passed 26 IMP-16 acceptance tests and E2E 44 and 45, including the AI enablement check in `executeGuestLiveVoiceTool`. Stories: IMP-15, IMP-16 (FOCUSED_QA_PASSED), QA-05.
- **Classification:** PARTIALLY_IMPLEMENTED

### R12 – Guest and Owner — privacy and retention

- **Specification section:** 4 (Ordering and recommendations), Guest: Chat (pages 3–4, 6, 9–10, 16–17, 36)
- **Expected behavior:** Raw voice audio is ephemeral and never persisted; configurable retention covers chat transcripts and their copies; protect private guest messages and allergy disclosures; session-only allergy filtering; no cross-visit profiles or allergy memory. Expired or disabled retention triggers safe cleanup with retries; preserve required financial, audit and deduplication records without retaining unnecessary conversation content.
- **Original audit finding:** Raw audio is not stored. Chat transcripts follow a configurable retention window and a 15-minute cleanup job. Approved free-text allergies remain on preparation tasks, and the privacy notice misstates the default. IMP-16 (FOCUSED_QA_PASSED) keeps speech and live-voice context within the retention policy: with storage off, only HMAC-signed turns held in page memory and bound to the same guest and visit are used, and no new transcript is stored.
- **Update on 136027f:** The guest menu carries the effective transcript policy. Chat shows disabled storage or the configured retention period, which defaults to 30 days.
- **Source:** `functions/agent/transcriptPrivacy.js` `resolveRestaurantTranscriptPrivacy` (23); `functions/guestExperience.js` `rememberTurn` (818), `staffGuestMenuThreads` (464); `functions/guestChatRetention.js` `cleanGuestChatThreads` (11); `functions/index.js` `cleanupVoiceTranscriptPrivacy` (1125); `functions/phoneFloor.js:585`
- **Focused tests on 136027f:** IMP-20 in GuestExperience.test.tsx, functions/guestExperience.test.js.
- **Existing automated tests:** `functions/guestExperience.test.js:1482,1658,1700`; `functions/guestChatRows.test.js:12`; `firestore.rules.test.ts:679`; `IMP-16` tests in `functions/guestExperience.test.js` and `firebaseGuest.voiceTurn.test.ts`
- **Manual evidence:** None documented.
- **Remaining work:** Verify scheduled cleanup and clarify staff access and approved allergy text retention. Stories: IMP-16 (FOCUSED_QA_PASSED), BLK-02, CLR-01, IMP-20 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R13 – Guest — Gaia ordering and recommendations

- **Specification section:** 2, 3, 4 (Ordering and recommendations) (pages 1–4, 9, 16–19, 24)
- **Expected behavior:** Gaia identifies as AI; responds warmly and honestly in guest language; offers available menu items and valid options only with a short reason; backend determines cart mutations, stock, prices, modifiers and statuses; never invent a dish, answer, charge or order state. Clarify ambiguous requests, flag missing evidence and offer staff help when needed; unavailable provider or menu data must not generate fabricated facts or mutate an unconfirmed order.
- **Original audit finding:** Cart changes are validated against canonical menu data. Gaia has no explicit rule against claiming to be human, recommendations need no reason, and the status tool reports submitted dishes. IMP-17 (FOCUSED_QA_PASSED) adds `get_submitted_order_status`, which reports this guest's own and shared submitted dishes from `orders` and `preparationTasks` and says when status cannot be verified. Verified developer fixes make the lookup unverifiable when orders or earlier task batches change during it or when more than 800 tasks are found across all batches. Changed files: `functions/guestOrderStatus.js` (new), `functions/agent/orderStatus.js` (new), `functions/agent/tools.js`, `functions/agent/provider.js`, `functions/agent/safety.js`, `functions/providers/agent/gemini.js`, `functions/providers/realtime/gemini.js`, `functions/guestExperience.js`, `functions/guestLiveCart.js`. The F4 developer fix adds `functions/agent/orderStatusPolicy.js`, used by `functions/agent/safety.js`, `functions/agent/evidenceRecovery.js` and `functions/guestExperience.js`: a typed turn that ran the status tool answers with that tool's summary, and a status claim without it gets the localized cannot-verify reply. In live voice, `functions/agent/liveOrderStatus.js`, `packages/ai-providers/src/geminiLive.ts` and `firebaseGuest.ts` route status questions to that typed-chat flow and play only its signed reply.
- **Update on 136027f:** Gaia identifies as an AI assistant. Recommendations use menu facts, and the live instructions require the same behavior.
- **Source:** `functions/guestExperience.js` `answerGuestTurn` (897), `applyGuestChatOrderActions` (761), `canonicalGuestLine` (1204); `functions/agent/provider.js` `providerInstructions` (113); `functions/providers/realtime/gemini.js` `geminiLockedLiveSetup` (244); `functions/agent/safety.js:101`; `functions/guestLiveCart.js`
- **Focused tests on 136027f:** IMP-11 in functions/agent/menuNames.test.js; IMP-18 in functions/agent/conversationEvalMatrix.test.js.
- **Existing automated tests:** `functions/agent/conversationEvalMatrix.test.js:161,392`; `functions/guestExperience.test.js:952,1737`; E2E 43 (UI, mocked); `IMP-17` tests in `functions/guestExperience.test.js`, `functions/agent/orderStatusPolicy.test.js`, `firebaseGuest.voiceTurn.test.ts`, `liveOrderStatus.test.ts`, `GuestExperience.voiceTurn.test.tsx`
- **Manual evidence:** None documented.
- **Remaining work:** Evaluate the live model and verify voice routing in a browser. Stories: IMP-11 (FOCUSED_QA_PASSED), IMP-17 (FOCUSED_QA_PASSED), QA-06, IMP-18 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R14 – Owner and Guest — restaurant information

- **Specification section:** 4, 5, Admin: Settings (pages 2–4, 7, 9, 29, 58–59)
- **Expected behavior:** Owner saves Wi-Fi, toilets, opening hours, kosher status, parking and FAQ; Gaia answers from current restaurant information without creating runner jobs; changes become available to subsequent questions. Missing or unverified information is acknowledged; offer appropriate human assistance without guessing or borrowing another restaurant's facts.
- **Original audit finding:** Owner-entered Wi-Fi, toilets, hours, kosher and parking are returned for matching questions. Matching misses several languages, empty fields skip FAQ, and answers are untranslated.
- **Update on 136027f:** The five restaurant topics support six languages, combined questions and a scoped FAQ fallback. Hebrew owner text can be translated through the configured provider.
- **Source:** `functions/agent/restaurantInfo.js` `restaurantInfoAnswer` (19); `gaiaSettings.ts` `RestaurantInfoSettings` (26); `AdminSettings.tsx:340`; `KnowledgePanel.tsx`; `functions/guestExperience.js:909,1403`; `functions/agent/tools.js:566`
- **Focused tests on 136027f:** IMP-19 in functions/agent/restaurantInfo.test.js.
- **Existing automated tests:** `functions/guestExperience.test.js:915`; `functions/agent/knowledgeSearch.test.js:11`
- **Manual evidence:** None documented.
- **Remaining work:** Validate the translation provider and restaurant information in live conversations. Stories: QA-06, IMP-19 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R15 – Guest — Menu

- **Specification section:** Guest: Menu (pages 2–4, 9, 18–20)
- **Expected behavior:** Search localized names and descriptions; browse owner-ordered categories; filter vegetarian and vegan; display photo, name, description, VAT-inclusive price, high-contrast allergen tags and four stock states; quantity steppers and bottom count, total and Review. Meaningful loading, empty and retry states; hidden items omitted, sold-out items greyed and non-addable; live changes update the open menu.
- **Original audit finding:** Menu browsing, filters, stock badges and the cart bar exist. Search is confined to the selected category, stock refresh relies on 5-second polling, and the cart bar can show earlier or table-wide totals.
- **Update on 136027f:** Search spans categories and clearing it restores the selected category. Cart counts and totals cover only unsent items and their extras.
- **Source:** `GuestExperience.tsx` refresh (582-599), cart bar (1291, 2220); `GuestDishCard.tsx`; `guestMenuBrowse.ts` `visibleMenuItems` (211); `functions/guestExperience.js` `projectGuestBranchMenu` (376)
- **Focused tests on 136027f:** IMP-23 in guestMenuBrowse.test.ts, GuestExperience.test.tsx.
- **Existing automated tests:** `GuestExperience.test.tsx:704,2464,3021`; `guestMenuBrowse.test.ts:111`; E2E 67 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify menu journeys in QA-07. Stories: IMP-23 (FOCUSED_QA_PASSED), IMP-24 (FOCUSED_QA_PASSED), QA-07.
- **Classification:** PARTIALLY_IMPLEMENTED

### R16 – Guest — Dish details and modifiers

- **Specification section:** 4, Guest: Menu (pages 3–4, 9, 18–20, 23–24, 49–50)
- **Expected behavior:** Tap opens details; direct Add skips optional choices but opens required choices; enforce single-select requirements, optional paid extras, free removals, note, explicit allergy flag and For the table toggle on every dish; show calculated total; Ask Gaia opens dish context; added items appear in chat. Block unavailable options and invalid combinations; cancelling preserves cart; editing retains quantity, valid selections and allergy details.
- **Actual implementation:** Dish details enforce required and optional options, notes, allergy and For the table. Direct Add and Ask Gaia behave as specified. Universal sharing follows the later approved decision.
- **Source:** `GuestDishDetailsSheet.tsx`; `guestDishDetails.ts` `groupRule` (37), `draftIssue` (130); `GuestExperience.tsx` `quickAdd` (697), `commitDish` (732), Ask Gaia (2120); `functions/phoneOrdering.js` `selectedModifiers` (428)
- **Existing automated tests:** `GuestExperience.test.tsx:670,2506,2655,2684,2769,2841,2893,2959`; `functions/phoneOrdering.test.js:858,1086`; `functions/agent/canonicalOrder.test.js:23`; E2E 68 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** None.
- **Classification:** IMPLEMENTED_AND_VERIFIED

### R17 – Guest — allergen selection and safety

- **Specification section:** 4 (Allergies), Guest: Menu (pages 3–4, 9, 19–20, 24, 38, 50)
- **Expected behavior:** Provide predefined allergens and free text; Hide my allergens is session-only; distinguish guest concerns from verified dish data; missing or unverified data is flagged for staff review; free text is never automatically verified or treated as proof of safety; declarations trigger item holds. Unknown or unavailable data must not produce a safe claim; preserve valid disclosures through edits, submission and review; do not expose private free text to unrelated diners.
- **Actual implementation:** Predefined and free-text allergies are captured and held. Owners use a predefined allergen list on dish forms. The Hide my allergens picker only lists allergens found on the menu and has no free-text entry; live voice drops allergen filters.
- **Source:** `GuestDishDetailsSheet.tsx:192-242`; `functions/guestAllergens.js` `guestAllergenSelection` (29); `guestMenuBrowse.ts` `matchesAllergenFilter` (156), `allergenPickerOptions` (191); `functions/agent/safety.js` `allergyDisclosureResult` (591); `functions/guestExperience.js` `liveToolArgs` (1310)
- **Existing automated tests:** `functions/guestAllergens.test.js:41`; `GuestExperience.test.tsx:2443`; `functions/agent/safety.test.js:123`; E2E 59 (UI); E2E 12 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify the guest allergen journey in QA-06. Stories: IMP-25 (FOCUSED_QA_PASSED), IMP-70 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R18 – Owner and Shift Manager — availability

- **Specification section:** 4, Shift manager, Admin: Menu and items (pages 2–4, 8–9, 19, 46–47, 49–50, 61)
- **Expected behavior:** Only authorized Owner or Shift Manager changes Available, Only N left, Out of stock or Hide; order acceptance decrements finite stock without overselling; zero becomes Out; synchronize Admin, manager, open guest menu, cart, Gaia and Staff order entry; record stock-out time. Concurrent last-unit orders cannot both succeed; reject stale selections, refresh stock and preserve unaffected cart lines; Kitchen and Bar have no stock-changing action.
- **Actual implementation:** Orders decrement every applicable item and branch limit in one transaction. The lower limit governs availability. Depletion writes a timestamp and one branch audit event. Manual stock-out events use the source update time. Both last-unit races admitted one order.
- **Source:** `functions/branchStock.js` `assertBranchStock` (40), `planLimitedStock` (52), `applyLimitedStock` (70); `management.ts` `setMenuItemStock` (727), `setMenuItemBranchStock` (735); `ManagerQueue.tsx:452`; `RestaurantOperations.tsx:1635,1745`
- **Existing automated tests:** `functions/phoneOrdering.test.js:936,1008`; `functions/guestExperience.test.js:1611`; `management.stock.test.ts:5`; `firestore.rules.test.ts:473`
- **Manual evidence:** None documented.
- **Remaining work:** Verify stock and ordering across rendered screens in QA-07. Stories: IMP-21 (FOCUSED_QA_PASSED), QA-07, IMP-77 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R19 – Guest — My order

- **Specification section:** Guest: My order (pages 1–3, 9, 17, 19, 23–24)
- **Expected behavior:** Show sent versus unsent lines, quantities, modifiers, notes, allergy flags, selected drink timing and unsent total including extras; explain allergy review; allow quantity, edit and remove before sending; lock submitted lines against guest editing. Rejected edits retain previous valid draft; recover unsent cart after reload; changes to submitted items go through management.
- **Original audit finding:** Unsent lines can be edited and removed. My order shares the Bill screen, and sent lines lack a per-item sent/locked marker.
- **Update on 136027f:** Review and Edit show editable drafts and locked personal submissions. The Bill tab displays the shared balance. Rejected edits retain the draft.
- **Source:** `GuestExperience.tsx` `changeCartLine` (914), order section (1730-1842); `GuestDinerBill.tsx`; `functions/phoneOrdering.js` `saveGuestDraftCart` (110)
- **Focused tests on 136027f:** IMP-26 in GuestExperience.test.tsx.
- **Existing automated tests:** `GuestExperience.test.tsx:763,1281,2769`; E2E 10 (callable); E2E 28 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Run the revised Review and Bill browser journeys. Stories: IMP-26 (FOCUSED_QA_PASSED), QA-07.
- **Classification:** PARTIALLY_IMPLEMENTED

### R20 – Guest and authorized staff — Confirm and send

- **Specification section:** 3, 4 (Order submission and drink timing) (pages 2–3, 6–7, 17, 22, 24–25, 38, 40)
- **Expected behavior:** Explicit confirmation submits exactly that diner's unsent items once; eligible lines route independently of other diners, confirmation counts and late arrivals; hold only lines requiring approval or selected drink timing; support additional rounds. Failed submission preserves the draft; repeated confirmation cannot duplicate orders, charges or tickets; show accurate per-line outcomes.
- **Original audit finding:** Confirmation submits one diner's cart immediately and idempotently. Every failure shows the same generic message.
- **Update on 136027f:** The guest sees localized stock, station and ordering errors. Stock failures refresh the menu. The same draft keeps its retry key.
- **Source:** `GuestExperience.tsx` `submitCart` (1261); `functions/phoneOrdering.js` `submitGuestOrder` (449), `submitOrder` (474); `functions/guestLiveCart.js` `submitGuestLiveCart` (389)
- **Focused tests on 136027f:** IMP-27 in GuestExperience.test.tsx, functions/phoneOrdering.test.js.
- **Existing automated tests:** `GuestExperience.test.tsx:824`; E2E 09, 41 (callable); E2E 42 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify stock and submission failures in the browser. Stories: IMP-27 (FOCUSED_QA_PASSED), QA-07.
- **Classification:** PARTIALLY_IMPLEMENTED

### R21 – Guest and staff — drink timing choices

- **Specification section:** 4 (Order submission and drink timing); approved mixed-order drink timing decision of 29 December 2026 (pages 2–3, 9, 17, 24–25, 39–40)
- **Expected behavior:** Now is always available. With Starters is available only when a starter course exists in the current order or in an earlier active order of that diner. With Mains is available only when a main course exists in the current order or in an earlier active order of that diner. Options that cannot be assigned to an existing relevant course are not displayed. When Now is the only option, drinks go Now without a question. Food-only carts never prompt. Dessert and other course types do not create timing options. Reject stale or invalid timing choices with a clear validation result and re-present valid choices; never silently assign the drink to a different course; never use another diner's course or an already completed course.
- **Actual implementation:** IMP-83 (FOCUSED_QA_PASSED) is implemented in the working tree. Guest cart, chat, voice, Staff order entry and submission offer Now plus only the starter or main courses that exist in the same submitted order or in an earlier active order of that diner. Dessert and other course types add no option. A stale choice is rejected with a clear timing message and the cart is kept. Personal and shared lines in one submission can link to the same course. A mixed card releases its linked drink regardless of task order. Voiding the only main cancels its unstarted drink and updates the bill. Another guest’s course leaves the drink held.
- **Source:** `functions/drinkTiming.js` `drinkTimingOptions`, `foodCourse`, `guestCourseTasks`; `functions/courseLinks.js` `linkDrink`; `functions/phoneOrdering.js` `submitOrder`; `functions/guestExperience.js` `projectGuestBranchMenu`; `functions/guestLiveCart.js` `submitGuestLiveCart`; `guestDrinkTiming.ts` `availableDrinkTimings`; `GuestExperience.tsx`; `guestFlowLabels.ts`; `StaffOrderEntry.tsx`
- **Existing automated tests:** `functions/drinkTiming.test.js`; `functions/phoneOrdering.test.js` (mixed-order drink timing); `functions/guestExperience.test.js`; `GuestExperience.test.tsx`; `StaffOrderEntry.test.tsx`; E2E 05 (callable); E2E 70, 71 (UI); E2E 56 (UI, passed locally)
- **Local browser evidence:** QA-08 (FOCUSED_QA_PASSED) passed in Edge. **Manual evidence:** None documented.
- **Remaining work:** Run full regression across guest and staff entry. Stories: IMP-83 (FOCUSED_QA_PASSED), QA-08 (FOCUSED_QA_PASSED).
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R22 – Guest and staff — synchronized drink timing

- **Specification section:** 4, Guest: Chat (pages 3, 9, 16–17, 23–25, 39–40)
- **Expected behavior:** Quick reply, typed answer, voice, cart and Staff order entry use the same eligible choices; show the selected value before confirmation; persist it per drink item and order association; retain it through channel changes and retries; later rounds do not overwrite earlier selections. When alternatives exist and timing is unresolved, request clarification before sending; never silently substitute another timing.
- **Actual implementation:** Timing is stored per drink across channels. A natural typed answer can set one drink’s timing. A bare choice with multiple unresolved drinks prompts for the drink. Negated and uncertain answers leave the timing unchanged.
- **Source:** `GuestExperience.tsx` `matchingTiming` (1150), `chooseTiming` (1156), `applyChannelTiming` (1178); `guestDrinkTiming.ts` `matchNamedDrinkTiming`; `functions/drinkTiming.js` `applyExplicitDrinkTiming` (83); `functions/guestLiveCart.js` `setGuestLiveDrinkTiming` (369)
- **Existing automated tests:** `GuestExperience.test.tsx:373,932,1104`; `functions/guestExperience.test.js:1566`; E2E 57 (UI, passed locally)
- **Local browser evidence:** QA-08 (FOCUSED_QA_PASSED) passed in Edge. **Manual evidence:** `docs/qa/DEFECT_LOG.md` records QA-07 closed on 2026-12-19 and notes clipped timing chips at 390x844.
- **Remaining work:** Run full regression across channels. Stories: IMP-29 (FOCUSED_QA_PASSED), QA-08 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R23 – Backend and Bar — scheduled release

- **Specification section:** 4, Bar (pages 2–3, 6–9, 24–25, 39–40)
- **Expected behavior:** Store original timing on every drink; associate course-timed drinks with the correct guest and food order/course, including later rounds; release only when that course reaches the selected state and all approvals clear; Bar displays recorded timing regardless of release sequence. A different guest, another round or repeated approval must not prematurely release or duplicate a drink; stale course references cannot silently become Now.
- **Actual implementation:** Course-timed drinks release when their linked course is ready. Personal and shared lines in one submission can link to the same course. A mixed card releases its linked drink regardless of task order. Voiding the only main cancels its unstarted drink and updates the bill. Another guest’s course leaves the drink held.
- **Source:** `functions/courseLinks.js` `linkDrink`, `releaseReadyDrinks`, `reconcileLinkedDrinks`; `functions/phoneFloor.js` `advanceCard`; `functions/phoneOrdering.js` `submitOrder`; `functions/floorCorrections.js` `adjustSubmittedOrderLine`
- **Existing automated tests:** `functions/phoneFloor.test.js:873`; `functions/phoneOrdering.test.js:360`; E2E 06-08 (callable). `functions/drinkCourseLink.test.js` exercises courseLinks.js.
- **Local browser evidence:** QA-08 (FOCUSED_QA_PASSED) passed in Edge. **Manual evidence:** None documented.
- **Remaining work:** Run full regression across stations and later rounds. Stories: IMP-28 (FOCUSED_QA_PASSED), QA-08 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R24 – Guest, staff and Kitchen — food routing

- **Specification section:** 3, 5 (Routing) (pages 2–3, 6–9, 22, 24–25, 37–40)
- **Expected behavior:** Every eligible food item routes to its configured preparation station on that guest's confirmation; no table consensus or separate start-mains action is required; Gaia reports only actual sent, ready and served statuses. A paused or invalid destination cannot yield false sent status; preserve recoverable order state and surface the problem.
- **Original audit finding:** Eligible food routes to its configured station on confirmation. Guest, staff and Gaia paths accept BUSY and block PAUSED, CLOSED and disabled ordering. Staff entry and the live voice cart use the same availability check as submission. IMP-55 (FOCUSED_QA_PASSED) shows each routed item on the station it is assigned to. IMP-17 (FOCUSED_QA_PASSED) lets Gaia report each submitted dish from its own preparation task: `PENDING` and `IN_PROGRESS` are Sent; `HELD` with `approvalPending` on the dish or an option is Waiting for approval; `HELD` course-timed drinks are Sent with a note naming the course; `READY` is Ready; `SERVED` is Served. Rejected and cancelled dishes are listed separately. A missing, duplicate or unknown task is reported as unverifiable. The whole lookup is unverifiable when orders or earlier task batches change during it or when it finds more than 800 tasks in total.
- **Update on 136027f:** Submission preserves the stale drink timing warning and distinguishes paused stations from unavailable ordering.
- **Source:** `functions/orderingAvailability.js`, `functions/phoneOrdering.js`, `functions/guestExperience.js`, `functions/agent/actions.js`, `ManagerQueue.tsx`
- **Focused tests on 136027f:** IMP-27 in GuestExperience.test.tsx, functions/phoneOrdering.test.js.
- **Existing automated tests:** `functions/phoneOrdering.test.js:60`; `functions/guestTableView.test.js:527`; E2E 09 (callable); `walking-skeleton.spec.ts:3` (UI); `IMP-17` tests in `functions/guestExperience.test.js`
- **Manual evidence:** None documented.
- **Remaining work:** Verify live voice routing and actual station behavior. Stories: IMP-17 (FOCUSED_QA_PASSED), IMP-22 (FOCUSED_QA_PASSED), IMP-27 (FOCUSED_QA_PASSED), IMP-55 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R25 – Shift Manager — allergy approval

- **Specification section:** 4 (Allergies, Staff approvals), Kitchen (pages 3–4, 7–9, 17, 19, 24, 38, 40, 46–47)
- **Expected behavior:** Named, unspecified and free-text allergy flags hold the item and related components until explicit manager approval; show guest, dish and disclosure; approved items carry warning, guest identity and approving manager to preparation; retain warnings through timing release and pickup. Missing disclosure cannot be approved as safe; rejection excludes the item from preparation and billing; held items remain invisible to preparation stations.
- **Actual implementation:** Allergy items are held and shown in red after approval with guest and approver. Station devices can still read held tasks directly from Firestore.
- **Source:** `functions/phoneOrdering.js:685,734-823`; `functions/phoneFloor.js` `approveGuestOrderLine` (522); `ApprovalsBoard.tsx:354-363`; `StationLine.tsx:95-100`; `firestore.rules` `canReadStationTask` (1488)
- **Existing automated tests:** `functions/phoneOrdering.test.js:435`; `FloorPanel.test.tsx:176`; E2E 11, 12 (callable); E2E 60 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Station access passed local checks. Resolve CLR-01 and verify the deployed rules. Stories: CLR-01, IMP-30 (FOCUSED_QA_PASSED), QA-09 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R26 – Shift Manager — first alcohol

- **Specification section:** 4 (Staff approvals) (pages 2–4, 9–10, 17, 40, 46–47)
- **Expected behavior:** Detect alcohol from canonical menu data; hold first alcohol until authorized manager approval; persist approval for this session only; subsequent alcohol bypasses only this hold; simultaneous first orders cannot bypass the gate. Rejecting a first alcohol item does not authorize later alcohol; new visit resets approval; station workers cannot authorize alcohol.
- **Original audit finding:** First alcohol is held once per visit. An explicit owner setting of non-alcoholic is overridden by name and category matching.
- **Update on 136027f:** An explicit isAlcohol value takes precedence over course, portion and category detection. Legacy dishes retain the fallback.
- **Source:** `functions/alcohol.js` `menuItemIsAlcohol` (52); `functions/phoneOrdering.js:637,732`; `functions/phoneFloor.js:590-605`; `RestaurantOperations.tsx:1652`
- **Focused tests on 136027f:** IMP-33 in functions/alcohol.test.js.
- **Existing automated tests:** `functions/phoneOrdering.test.js:706`; `functions/alcohol.test.js:5,22`; E2E 31 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Retest approval routing in guest, manager and station browsers. Stories: QA-09 (FOCUSED_QA_PASSED), IMP-33 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R27 – Guest, staff and Shift Manager — quantity approval

- **Specification section:** 4 (Staff approvals) (pages 2–4, 9–10, 17, 40, 46–47)
- **Expected behavior:** Fixed threshold is more than three of one item per guest in one order, including drinks and shared items; aggregate repeated lines; exactly three does not trigger; Gaia double-checks quantity with diner before manager approval. Declined double-check returns to editable cart; manager rejection cancels affected quantities; never bypass other approval holds.
- **Original audit finding:** Quantities above three per item require confirmation and manager approval. The double-check is only a checkbox.
- **Update on 136027f:** Typed and final voice yes/no answers control quantity confirmation. Cart changes invalidate confirmation, and sending requires a separate action.
- **Source:** `functions/phoneOrdering.js:679-686,744`; `GuestExperience.tsx:1141-1148,1227-1232`; `StaffOrderEntry.tsx:132,210`; `functions/guestLiveCart.js:419`
- **Focused tests on 136027f:** IMP-34 in GuestExperience.test.tsx.
- **Existing automated tests:** `functions/phoneOrdering.test.js:593`; `GuestExperience.test.tsx:329,373`; `StaffOrderEntry.test.tsx:106`; E2E 31 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify quantity confirmation with a physical microphone. Stories: QA-09 (FOCUSED_QA_PASSED), IMP-34 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R28 – Shift Manager — approval decisions

- **Specification section:** 4 (Staff approvals), Shift manager (pages 3–4, 9–10, 17, 22, 24, 45–47, 55)
- **Expected behavior:** Exactly three approval types: first alcohol, quantity and allergy; unified per-item review supports approve/reject with short rejection reason; record manager and outcome; rejection cancels line and extras, removes unpaid charge, informs guest accurately and suggests a grounded safe alternative when appropriate. Repeated same decision has no duplicate effect; conflicting decisions are rejected; unresolved holds block release; prevent payment of unresolved items or reconcile safely without erasing history.
- **Actual implementation:** Approve and reject work and rejection removes the charge. Rejection reason is mandatory, a legacy fourth hold exists, and alternatives are matched by dish name.
- **Source:** `functions/phoneFloor.js` `approvalDecision` (509), `approveGuestOrderLine` (522); `ApprovalsBoard.tsx:296`; `guestRejection.ts` `groundedSafeAlternative` (26); `functions/phoneOrdering.js:281,641`
- **Existing automated tests:** `functions/phoneOrdering.test.js:644`; `ApprovalsBoard.test.tsx:123`; `guestRejection.test.ts:25`; E2E 60 (UI); E2E 58 (UI, not run in this audit)
- **Manual evidence:** `docs/qa/DEFECT_LOG.md` records QA-06 closed on 2026-12-19.
- **Remaining work:** Clarify whether a rejection reason is mandatory. The legacy hold and alternative fixes passed local tests. Stories: IMP-31 (FOCUSED_QA_PASSED), QA-09 (FOCUSED_QA_PASSED), CLR-03.
- **Classification:** PARTIALLY_IMPLEMENTED

### R29 – Owner, Shift Manager and Guest — approval reminders

- **Specification section:** 4 (Staff approvals), Admin: Settings (pages 4, 8–9, 17, 46–47, 58–59)
- **Expected behavior:** Owner configures reminder interval, default three minutes; unresolved approvals re-alert manager at configured time and Gaia tells affected guest it is still waiting; retain correct pending count. Resolved requests stop reminders; reconnects and retries must not create duplicate or stale alerts.
- **Actual implementation:** Reminders default to 3 minutes and reach manager, push and guest. The Approvals board uses a fixed 180 seconds and the console banner does not re-alert.
- **Source:** `functions/branchIncidents.js` `approvalReminderOrdinal` (9); `AdminSettings.tsx:323`; `ManagerQueue.tsx:239-263`; `ApprovalsBoard.tsx:350`; `functions/managerPush.js:96-102`; `GuestChatScreen.tsx:193`
- **Existing automated tests:** `functions/branchIncidents.test.js:24,101`; `functions/managerPush.test.js:19,43`; `GuestExperience.test.tsx:1031`
- **Manual evidence:** None documented.
- **Remaining work:** Configured reminders passed locally. Verify in the deployed environment. Stories: IMP-32 (FOCUSED_QA_PASSED), QA-09 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R30 – Guest — Table view

- **Specification section:** 3, Guest: Table view (pages 2–3, 9, 11, 21–22, 25)
- **Expected behavior:** Live shared view lists each diner, including staff-entered diners, dishes, neutral Choosing/Confirmed/Sent states, held badges and shared items; counts are informational only; privately nudge still-choosing diners after others confirm. Loading or stale data must not announce false readiness; no private chat leakage; no nudges after diner confirmation or session close.
- **Original audit finding:** The live table view shows diners, dishes and approval badges. Shared-only diners stay Choosing, shared items lack approval badges, and the nudge repeats after reload.
- **Update on 136027f:** Shared submissions count for their sender. Approval and timing badges are visible. Nudges are limited to a diner and visit in the same browser tab.
- **Source:** `functions/guestTableView.js` `participantStatus` (69), `buildGuestTableView` (221); `GuestTableView.tsx` `personStatus` (41), `dishBadge` (58); `useGuestTableView.ts`; `GuestExperience.tsx:394-402`
- **Focused tests on 136027f:** IMP-35 in GuestTableView.test.tsx, functions/guestTableView.test.js.
- **Existing automated tests:** `GuestTableView.test.tsx:133,496,842`; `functions/guestTableView.test.js:127`; E2E 58 (UI, not run in this audit)
- **Manual evidence:** None documented.
- **Remaining work:** Verify shared submissions and splits across multiple devices. Stories: IMP-35 (FOCUSED_QA_PASSED), QA-10.
- **Classification:** PARTIALLY_IMPLEMENTED

### R31 – Guest — For the table and split allocation

- **Specification section:** 4 (Payment and splitting), Guest: Table view, Guest: Bill (pages 4–5, 9, 19, 21–22, 30–31)
- **Expected behavior:** Any dish as a shared item can be added from Menu or Table; Gaia asks who shares; allow all or selected participants from Table and Bill; allocate integer agorot deterministically so shares sum exactly; lock allocation after any share is paid. Reject empty, invalid or stale participant selections and concurrent edits after payment; preserve existing split and paid allocations.
- **Actual implementation:** Shared items split deterministically in agorot among all or selected diners and lock once a share is reserved or paid.
- **Source:** `functions/sharedDrafts.js` `parseAllocation` (11), `applySubmitAllocations` (44); `functions/payments/allocations.js` `sharesFor` (26); `functions/guestTableView.js` `setSharedDishAllocation` (354); `GuestTableView.tsx` `GuestTableAllocationEditor` (281)
- **Existing automated tests:** `functions/phoneOrdering.test.js:919`; `functions/guestTableView.test.js:567`; E2E 61 (UI; computes shares locally); E2E 50 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify server-computed shares and split editing from Bill. Stories: QA-10.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R32 – Authorized staff — Staff order entry

- **Specification section:** 2, 4 (Guest without a phone), Staff Order Entry V1 (pages 1–2, 5–6, 10–11, 22, 25)
- **Expected behavior:** Dedicated authorized screen selects an existing active branch session and an existing staff-entered diner or creates a named diner; identity is separate from staff and other guests; no guest delegation or implicit table opening. Reject unauthorized, wrong-branch, closed or stale sessions; retry preserves created diner and does not duplicate participants.
- **Actual implementation:** Owner and Shift Manager can select or add a staff-entered diner. Entry is a collapsible section inside the floor panel.
- **Source:** `functions/phoneOrdering.js` `assertStaffOrderRole` (454), `submitStaffOrder` (461); `functions/guestExperience.js` `loadStaffOrderEntry` (547); `FloorPanel.tsx:320`; `StaffOrderEntry.tsx`
- **Existing automated tests:** `StaffOrderEntry.test.tsx:50,75`; `functions/phoneOrdering.test.js:304`; E2E 14 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Provide the dedicated Staff order entry screen; clarify per-user access. Stories: IMP-36, CLR-04, QA-11.
- **Classification:** PARTIALLY_IMPLEMENTED

### R33 – Authorized staff — menu, cart and submit

- **Specification section:** 4 (Guest without a phone), Staff Order Entry V1 (pages 2, 5, 9–11, 22, 24–25, 30–31)
- **Expected behavior:** Same menu, options, prices, stock, editable cart, allergy declarations, validation, drink timing, quantity checks, approvals, routing and billing as phone orders; support later rounds; show diner in Table and Bill; audit staff attribution. Preserve draft on errors; repeated submit uses same request identity; never assign items to another diner or create a second visit.
- **Actual implementation:** Staff entry reuses the shared submit path with options, notes, allergies and timing. Shared items cannot be entered.
- **Source:** `StaffOrderEntry.tsx` `SessionOrder` (62), `addLine` (155), `submit` (205); `functions/phoneOrdering.js:461,788-801`
- **Existing automated tests:** `StaffOrderEntry.test.tsx:106,166,190`; E2E 14 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Support For the table items in staff entry and verify the rendered flow. Stories: IMP-37, QA-11.
- **Classification:** PARTIALLY_IMPLEMENTED

### R34 – Guest and Runners — Service requests

- **Specification section:** 3, 4 (Service requests), Guest: Service requests (pages 1–4, 6–7, 9, 17, 28–29, 42, 59)
- **Expected behavior:** Chat, Menu category and request sheet expose enabled Water, Napkins, Cutlery, High chair, Takeaway box and Call staff actions; Something else opens Chat; one tap sends to Runners or the owner-configured station; My requests shows type, time and live Sent/Done; allow pending cancellation and clear Back/Close. Rejected sends are not listed as sent; duplicate retries do not create jobs; completed requests cannot be cancelled; simple information creates no job.
- **Actual implementation:** Service buttons, My requests and cancellation work. The sheet offers enabled services and Something else. Complaints follow configured station routing and remain in Approvals after closure until acknowledged. Deployment requires the serviceRequests collection-group index in firestore.indexes.json.
- **Source:** `GuestServiceScreen.tsx`; `chatServiceIntent.ts` `chatServiceIntent` (6); `functions/guestExperience.js` `sendGuestServiceRequest` (169), `cancelGuestServiceRequest` (217); `AdminSettings.tsx:348`
- **Existing automated tests:** `e2e/tests/floor.spec.ts` (QA-12), `GuestServiceScreen.test.tsx`; `functions/guestExperience.test.js:867`; `tests/standalone/chatServiceIntent.test.mjs`; E2E 15, 16 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify deployed routing and multilingual browser behavior. Stories: IMP-40 (FOCUSED_QA_PASSED), IMP-42 (FOCUSED_QA_PASSED), QA-12 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R35 – Guest, Runners and Shift Manager — complaints

- **Specification section:** 4 (Returned dishes and complaints), Guest: Service requests (pages 3, 5–7, 29, 45–47)
- **Expected behavior:** Cold, wrong, missing or returned dishes and other complaints enter Chat; Gaia apologizes and offers remake where applicable; create runner assistance and notify manager for every issue, including declined remakes and non-food concerns. If remake is declined or unavailable, retain the complaint and escalation; do not silently turn it into an ordinary note or duplicate the request.
- **Actual implementation:** Recognized complaints get an apology, a remake offer and manager escalation. Chat and finalized voice transcripts recognize tested service, complaint and cash phrases across six languages. Cash opens review of the guest share. Retries reuse the event key. Long complaint notes retain the beginning and end within 240 characters.
- **Source:** `chatServiceIntent.ts:9-15`; `GuestExperience.tsx` `processServiceIntent` (941), `chooseComplaintRemake` (982), `declineComplaintRemake` (1003); `functions/floorCorrections.js` `requestGuestComplaint` (348), `acknowledgeGuestComplaint` (441); `ApprovalsBoard.tsx:183`
- **Existing automated tests:** `e2e/tests/corrections.spec.ts` (QA-12), `GuestExperience.voiceTurn.test.tsx`; `tests/standalone/chatServiceIntent.test.mjs:16`; `functions/phoneFloor.test.js:2215`; E2E 51 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify the deployed index and run full regression. Stories: IMP-40 (FOCUSED_QA_PASSED), IMP-42 (FOCUSED_QA_PASSED), QA-12 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R36 – Guest, Kitchen and Bar — remake preparation

- **Specification section:** 4 (Returned dishes and complaints), Kitchen (pages 5–7, 9, 29, 38, 40, 46–47)
- **Expected behavior:** Accepted remake creates a linked replacement immediately at the appropriate station, marked REMAKE, pinned above ordinary work with reason, identity, options and allergy safety; manager pricing remains separate; no advance payment. Prevent duplicate remakes on retry; retain original order and issue history; unavailable preparation route remains visible for intervention.
- **Actual implementation:** Remakes go straight to the original station and are pinned. IMP-38 (FOCUSED_QA_PASSED) carries the approved allergy text, guest and approver onto the remake and shows it as its own card with the dish above its nested options.
- **Source:** `functions/floorCorrections.js` `remakeTasks` (271), `createRemake` (317); `stationTickets.ts:131-155`; `runnerJobs.ts` `preparationItems` (91); `StationLine.tsx` `StationRemakeBadge` (62)
- **Existing automated tests:** `functions/phoneFloor.test.js:1728`; `stationTickets.test.ts:126`; `KitchenBoard.test.tsx:45`; E2E 51 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Run full-system regression and browser verification for IMP-38. Stories: IMP-38 (FOCUSED_QA_PASSED), QA-12 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R37 – Shift Manager — remake pricing

- **Specification section:** 4 (Returned dishes and complaints), Shift manager (pages 5–6, 9, 45–47, 60–61)
- **Expected behavior:** Show guest name, original dish, reason and price; explicitly choose one charge with remake free, two charges including replacement, or no charge for the entire dish; update bill, audit and report exactly once. Keep undecided pricing visible; reject conflicting repeats and prevent invalid financial adjustments to previously settled amounts.
- **Actual implementation:** Once, twice and no-charge pricing exist. Approvals and Floor show the remake price including applicable options. Paid or reserved dishes cannot be waived. A closed seat cannot be charged twice. The visit stays open until pricing is decided. IMP-39 (FOCUSED_QA_PASSED) gives a twice-charged remake line and its options their own unpaid state.
- **Source:** `functions/floorCorrections.js` `priceRemake`, `remakePricing`, `finishSettledVisit`; `ApprovalsBoard.tsx`, `FloorPanel.tsx`, `RemakeChargeOptions.tsx`
- **Existing automated tests:** `ApprovalsBoard.test.tsx:191`; `functions/phoneFloor.test.js:1728`; E2E 51-53 (callable); IMP-39 tests in `functions/phoneFloor.test.js`
- **Manual evidence:** None documented.
- **Remaining work:** Run full regression for IMP-39 and IMP-41 (FOCUSED_QA_PASSED) and complete QA-12 (FOCUSED_QA_PASSED). Stories: IMP-39 (FOCUSED_QA_PASSED), IMP-41 (FOCUSED_QA_PASSED), QA-12 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R38 – Guest — shared Bill

- **Specification section:** 4 (Payment and splitting), Guest: Bill; approved decision in docs/product/V1_2_IMPLEMENTATION_SEQUENCE.md (pages 1–2, 4–5, 9–11, 30–31)
- **Expected behavior:** Same live Bill for every participant; total, paid, remaining and progress; one expandable card per diner showing identity, amount and state when collapsed and itemized VAT-inclusive lines, method and Open/Waiting for runner/Paid when expanded; identify who paid and who was covered; show shared allocations. Separately, every participant at the table receives a payment notification naming the payer and the covered diners, including participants who neither paid nor were covered. Failed refresh disables payment until successful resync; never show stale amounts as payable or another table's bill.
- **Actual implementation:** The shared bill shows totals and expandable per-guest cards. A separate table-wide payment notice is shown on any guest screen when a new recorded payment appears. Refresh is by polling. IMP-46 (FOCUSED_QA_PASSED) marks written-off shares as non-payable, shows each line's own payer and method, shows shared-dish amounts and split counts, keeps a notice for every new payment in a refresh and identifies staff-recorded cash. Known payers without coverage are named in the payment notice without inferring a beneficiary. Paid lines lacking allocation details show an explicit fallback. Reversals remove notices. Changed files: `guestBillSummary.ts`, `guestBillCards.ts`, `GuestDinerBill.tsx`, `GuestExperience.tsx`, `guestFlowLabels.ts`, `entryFlow.ts`, `GuestTableView.tsx`.
- **Source:** `functions/phoneOrdering.js` `getGuestTableBill` (238), `bill.payments` (348); `useGuestBill.ts`; `GuestDinerBill.tsx`; `guestBillCards.ts` `dinerBillCards` (63), `paymentCoveredNames` (114); `guestBillSummary.ts:29`; `GuestExperience.tsx:370-392,1403-1409,1905`
- **Existing automated tests:** `GuestExperience.test.tsx:1793,3147; guestBillSummary.test.ts; guestBillCards.test.ts`; `functions/phoneFloor.test.js:221`; E2E 50 (callable)
- **Browser evidence:** Local Edge fixture in English and Hebrew with simulated bills. Multi-device verification is pending.
- **Remaining work:** Verify shared bill, cash and clearing flows in QA-13. Table-wide payment notifications passed local browser checks. Stories: IMP-24 (FOCUSED_QA_PASSED), IMP-46 (FOCUSED_QA_PASSED), QA-13, QA-24 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R39 – Guest — payment selection and Pay

- **Specification section:** 4 (Payment and splitting), Guest: Bill, Guest: Pay (pages 3–5, 30–34)
- **Expected behavior:** Own share includes applicable allocated shared amounts; multi-guest and item selection supports eligible unpaid quantities; remaining balance excludes settled and locked amounts; Pay displays precise VAT-inclusive coverage, amount and Back; replace paid own-share action with View receipt. Reject empty or excessive selection; refresh and explain changed balances; Back or cancel cannot charge or lose existing payments.
- **Actual implementation:** Own share, selection and remaining balance open a Pay step with coverage and no tips. Pay for others selects all available units and shares for a diner. Cash-only bills open the Pay step from Pay remaining balance. A paid share offers View receipt when payment details are available. A new payable order restores Pay my share.
- **Source:** `GuestExperience.tsx` `reviewRemainder` (1346), `reviewMyPayment` (1360), Pay step (1706), actions (2057-2083); `GuestDinerBill.tsx:84`; `useGuestBill.ts` `currentTarget` (13)
- **Existing automated tests:** `GuestExperience.test.tsx` (IMP-50 (FOCUSED_QA_PASSED)), `e2e/tests/corrections.spec.ts` (IMP-50 (FOCUSED_QA_PASSED)); `guestBillSummary.test.ts:58`; E2E 19 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Complete QA-13 and full regression. Stories: QA-13, IMP-50 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R40 – Guest and backend — payment locks

- **Specification section:** 4 (Payment and splitting) (pages 4–5, 9–10, 30–34)
- **Expected behavior:** Server-owned allocations and idempotency protect each payable quantity/share and remaining balance; pending cash is locked against competing checkout; simultaneous guests cannot overpay; new orders do not change existing reservations. Cancel explicitly releases only the caller's pending reservation; failure creates no payment; concurrent losers refresh; collection and cancellation cannot both succeed.
- **Actual implementation:** Server-side claims and idempotency prevent double payment. IMP-43 (FOCUSED_QA_PASSED) allocates manual cash to selected guests, items or the full remainder and rejects unallocated partial amounts. IMP-44 (FOCUSED_QA_PASSED) lets guests pay shares of the remaining quantity of a partially voided shared line. Selected items go directly to payment. The guest reservation action and public creation callable were removed. Existing holds can still be cancelled. Hosted payment reservations remain internal.
- **Source:** `functions/phoneFloor.js` `claimSelection` (1546), `createItemPaymentAccount` (1015), `cancelItemPaymentAccount` (1986), `settleRemainder` (138); `functions/payments/allocations.js` `claimShares` (60); `FloorPanel.tsx:466`; `GuestExperience.tsx:1961`
- **Existing automated tests:** `GuestExperience.test.tsx` (IMP-47 (FOCUSED_QA_PASSED)), `functions/phoneFloor.test.js` (reserved account cancellation); E2E 24, 26, 27 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Run full-system regression for IMP-39, IMP-43 and IMP-44 and IMP-47 (FOCUSED_QA_PASSED). Stories: IMP-39 (FOCUSED_QA_PASSED), IMP-43 (FOCUSED_QA_PASSED), IMP-44 (FOCUSED_QA_PASSED), IMP-47 (FOCUSED_QA_PASSED), QA-13.
- **Classification:** PARTIALLY_IMPLEMENTED

### R41 – Owner and Guest — payment configuration

- **Specification section:** 2, 4, Guest: Pay, Admin: Settings (pages 2, 4–5, 8–10, 32–34, 58–59)
- **Expected behavior:** Cash is the mandatory V1 payment method. PayPlus is optional behind a feature toggle that defaults to OFF and is enforced by the backend; toggling it leaves cash and other payment behavior unchanged. Demo Card is available only when expressly enabled in demo/test environments; disabled methods disappear immediately and remain rejected by backend; no unsupported method, tips or card-data collection. When no method is enabled, explain available staff assistance; stale clients cannot invoke a disabled method or create a fake settlement.
- **Original audit finding:** Owner toggles Cash, Demo Card and PayPlus, and the backend rejects disabled methods. Cash does not depend on PayPlus. PayPlus requires both server configuration and an explicit true flag. Disabling cash also blocks collection of already-open cash requests.
- **Update on 136027f:** Disabling cash blocks new requests and manual payments. Existing requests can still be collected.
- **Source:** `AdminSettings.tsx:187-230,287-289`; `functions/index.js` `getPaymentCapabilities` (1533); `functions/payments/providers.js`; `functions/phoneOrdering.js:315-318`; `functions/phoneFloor.js:1328`; `functions/payments/payplus.js` `payplusRestaurantEnabled` (46); `management.ts:134`
- **Focused tests on 136027f:** IMP-51 in functions/phoneFloor.test.js.
- **Existing automated tests:** `functions/phoneFloor.test.js:1538`; `AdminSettings.test.tsx:16`; `GuestExperience.test.tsx:2191`; `firestore.rules.test.ts:696`; E2E 23 (callable); `functions/phoneFloor.test.js:613`; `AdminSettings.test.tsx:86`
- **Manual evidence:** None documented.
- **Remaining work:** Verify the cash and remaining payment configuration in QA-13. QA-23 passed local owner-toggle checks. Stories: IMP-24 (FOCUSED_QA_PASSED), IMP-82 (FOCUSED_QA_PASSED), QA-13, QA-23 (FOCUSED_QA_PASSED), IMP-51 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R42 – Guest and Runners — cash collection

- **Specification section:** 4 (Cash), Guest: Pay, Runners (pages 4–5, 7–8, 10, 31–34, 41–42, 46, 61)
- **Expected behavior:** Cash action states exact amount; create runner card with table, diner, payer and amount; Bill shows Waiting for runner; one tap anywhere records collected cash without a dialog; update Bill, manager and cash reporting; guest may cancel before collection and switch enabled method. Cash works independently of PayPlus and remains fully available while the PayPlus toggle is OFF. Resolve cancellation versus collection atomically; failed collection leaves job recoverable; repeated taps cannot record additional cash.
- **Actual implementation:** Cash requests lock the share and runners collect with one tap. Natural cash requests open review of the guest share.
- **Source:** `functions/phoneFloor.js` `createGuestPaymentRequest` (1106), `recordStaffPayment` (1285), `cancelGuestPaymentRequest` (2052); `functions/runnerFloorIdentity.js`; `RunnersBoard.tsx` `complete` (161); `cashPaymentIntent.ts`
- **Existing automated tests:** `functions/phoneFloor.test.js:993,1045`; `GuestExperience.test.tsx:1755`; `RunnersBoard.test.tsx:33`; E2E 25 (callable); E2E 61 (UI request only)
- **Manual evidence:** None documented.
- **Remaining work:** Verify the rendered runner collection. QA-23 passed local cash independence checks with the PayPlus toggle. Stories: IMP-40 (FOCUSED_QA_PASSED), QA-13, QA-23 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R43 – Runners — cash correction

- **Specification section:** 4 (Cash), Runners (pages 5, 8, 11, 41–42, 61)
- **Expected behavior:** Done strip supports one-tap reversal of an incorrect cash completion; restore appropriate pending balance and runner job, update shared Bill, manager and report, retain original payment and attributable correction. Prevent duplicate reversal and conflicting later settlements; unsafe correction requires manager intervention without silently altering financial history.
- **Original audit finding:** Undo reverses the latest cash payment and restores the runner job. Earlier cash payments cannot be corrected.
- **Update on 136027f:** Managers may reverse earlier cash payments with a reason. The runner can undo the latest collection. Replays do not restore the balance twice.
- **Source:** `functions/phoneFloor.js` `reverseRunnerCashPayment` (1430), `doneCashRequests` (631), `closeItemPaymentAccount` (2115); `RunnersBoard.tsx` `recallCash` (144)
- **Focused tests on 136027f:** IMP-52 in functions/phoneFloor.test.js, FloorPanel.test.tsx, RunnersBoard.test.tsx.
- **Existing automated tests:** `functions/phoneFloor.test.js:1571`; `RunnersBoard.test.tsx:33,62`; E2E 49 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify cash corrections in the runner and manager browser flows. Stories: QA-13, IMP-52 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R44 – Guest — Demo Card checkout

- **Specification section:** 2, Guest: Pay (pages 2, 5, 10, 32–36, 59, 61)
- **Expected behavior:** Clearly label simulation; gated demo/test checkout supports success, cancel, simulated failure and retry; no card-number, expiry, CVV or other card-data fields; no real charge; success settles selected demo allocation exactly once and returns updated Bill and summary; exclude simulation from real reporting. Cancel and failure preserve unpaid balance and release applicable locks; offer retry or enabled alternative; deny production invocation even with stale configuration.
- **Actual implementation:** Demo Card is limited to emulator and enabled demo/test environments, collects no card data, supports success, cancel and decline, and is excluded from reports.
- **Source:** `functions/demoCheckout.js`; `functions/payments/providers.js`; `functions/phoneFloor.js` `completeGuestCheckout` (1780); `DemoCardForm.tsx`; `functions/endOfDaySettlements.js:10`
- **Existing automated tests:** `functions/demoCheckout.test.js:6` (integration only); `functions/phoneFloor.test.js:693,740`; E2E 19-22 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** None.
- **Classification:** IMPLEMENTED_AND_VERIFIED

### R45 – Guest and Shift Manager — payment recovery

- **Specification section:** 4 (Payment and splitting), Guest: Pay (pages 5, 7–8, 31–34, 46–47)
- **Expected behavior:** Show clear unsuccessful outcome and current balance; offer retry or another enabled method; alert Shift Manager to payment problems and show affected table and guest; resolved incidents clear accurately. No payment or duplicate lock on failure; ambiguous outcome requires authoritative refresh before retry; avoid repeated alerts for the same incident.
- **Original audit finding:** Demo declines offer retry and alert the manager. Incidents can remain after the items are paid another way. PayPlus declines leave the guest locked out; that recovery is deferred with R81.
- **Update on 136027f:** Incidents track failed quantities and shares. Payment by another guest or method resolves the incident when the affected items are paid.
- **Source:** `functions/paymentFailureAlerts.js`; `functions/phoneFloor.js:1408,1612,1840,1963`; `functions/payments/webhook.js:54`; `ManagerQueue.tsx:254`; `GuestExperience.tsx:2007`
- **Focused tests on 136027f:** IMP-53 in functions/phoneFloor.test.js.
- **Existing automated tests:** `functions/phoneFloor.test.js:436,1843`; `functions/branchIncidents.test.js:15`; `functions/paymentFailureAlerts.test.js` (integration only); E2E 21, 22 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify the payment recovery journey. PayPlus recovery remains deferred until activation. Stories: QA-13, IMP-53 (FOCUSED_QA_PASSED), BLK-03 (deferred), IMP-49 (deferred), QA-19.
- **Classification:** PARTIALLY_IMPLEMENTED

### R46 – Guest — Receipt and goodbye

- **Specification section:** Guest: Receipt and goodbye (pages 3, 5, 11, 31, 35–36)
- **Expected behavior:** Thank-you card with accessible in-app payment summary showing amount, coverage and method; cash summary and clearly simulated Demo Card summary; Gaia says goodbye in chat; link back to Bill while others owe; paid guests may order again in the same open visit, creating a new unpaid balance. Failed summary retrieval must not repeat payment; new orders preserve prior settlement allocation and restore appropriate payment actions.
- **Original audit finding:** A thank-you summary shows amount, coverage and method. Goodbye is missing for guests covered by another guest's Demo Card payment and for PayPlus payments.
- **Update on 136027f:** The payer and covered diners receive one chat goodbye per payment ID, including PayPlus and Demo Card.
- **Source:** `GuestExperience.tsx:381-387,539,1683-1699,1940`; `guestFlowLabels.ts`
- **Focused tests on 136027f:** IMP-54 in GuestExperience.test.tsx.
- **Existing automated tests:** `GuestExperience.test.tsx:412,1685,1936`; E2E 19 (UI); E2E 38 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Clarify Remember me and reordering after final payment. Verify receipt journeys. PayPlus return navigation remains deferred. Stories: QA-13, CLR-05, IMP-54 (FOCUSED_QA_PASSED), IMP-49 (deferred).
- **Classification:** PARTIALLY_IMPLEMENTED

### R47 – Hostess, Runners and Guest — paid-to-clear lifecycle

- **Specification section:** 3, 5, Hostess (pages 1–3, 5, 7–9, 31, 36, 42, 44, 57)
- **Expected behavior:** Fully settled table automatically becomes Needs clearing on Hostess and Runners; no new party joins the completed visit; only authorized staff clearing returns it to Free; preserve old bill/history; next party requires a new staff open. Prevent clearing with unpaid balances or unresolved payment locks; stale clearing actions cannot clear a new visit; show unpaid warning and manager escalation.
- **Original audit finding:** A fully paid and served visit becomes Needs clearing. A paid visit moves to Needs clearing when a correction settles the balance and preparation has finished. An entirely comped visit with no payment remains eligible for manual closure. IMP-45 (FOCUSED_QA_PASSED) removes exceptional closure and lets a Shift Manager resolve a table stuck by an earlier one so it can be cleared. Under the approved decision, recovery is for the active `Shift Manager` of that restaurant and branch only; `Platform Admin` is not authorized for exceptional recovery.
- **Update on 136027f:** The guest sees the closure state and a read-only payment summary after settlement.
- **Source:** `functions/floorCorrections.js` `finishSettledVisit`; `functions/phoneFloor.js` `closeTableSession`; `functions/seating.js` `performClearTable` (150); `functions/floorCorrections.js` `writeProjection` (149); `SeatingBoard.tsx:941`
- **Focused tests on 136027f:** IMP-09 in GuestExperience.test.tsx, functions/phoneOrdering.test.js.
- **Existing automated tests:** `functions/phoneFloor.test.js:225`; `functions/seating.test.js:350`; `RunnersBoard.test.tsx:89`; E2E 01, 46 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Run settlement and closure regression, including QA-13 and IMP-74. Stories: IMP-09 (FOCUSED_QA_PASSED), IMP-45 (FOCUSED_QA_PASSED), IMP-48 (FOCUSED_QA_PASSED), QA-13, CLR-05, IMP-74.
- **Classification:** PARTIALLY_IMPLEMENTED

### R48 – Station workers and managers — station access

- **Specification section:** 2, 4, Admin: Stations and routing (pages 2, 6–8, 11, 37–45, 51–55)
- **Expected behavior:** Kitchen, Bar, Runners and Hostess have dedicated browser screens; authorized managers can open any station from another browser; station access is scoped to its restaurant, branch and permitted actions; no station PIN or personal worker account; revocation ends access. Expired, invalid or revoked access cannot load protected work; replacement access restores the board without losing tickets; never expose station access values in public UI or logs.
- **Actual implementation:** Stations open through revocable secret links. One-time pairing is still offered. IMP-03 (FOCUSED_QA_PASSED) restricts link replacement to the restaurant's Owner and hides that control from Shift Managers. Shift Managers can still disconnect a tablet.
- **Source:** `functions/stationDevices.js` `createStationInvite` (30), `redeemStationInvite` (95); `StationPairing.tsx`; `StationConsole.tsx` `pair` (301); `ManagerQueue.tsx:385`
- **Existing automated tests:** `functions/stationDevices.test.js:78,107`; `StationPairing.test.tsx:98`; `StationConsole.test.tsx:65`; E2E 30 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify station access and retire one-time pairing. Stories: IMP-03 (FOCUSED_QA_PASSED), QA-15, IMP-63.
- **Classification:** PARTIALLY_IMPLEMENTED

### R49 – Station workers — kiosk operation

- **Specification section:** 2, Kitchen, Bar (pages 2, 7–8, 11, 37–44, 52–53)
- **Expected behavior:** Android browser supports fullscreen kiosk and Wake Lock; audible chime for new tickets and urgent/red events; visible station identity, clock and connection status; tablets remain usable during peak activity; no printer dependency. If fullscreen, sound or Wake Lock is unavailable, keep operations accessible and indicate recovery; reconnect must not repeatedly chime for old jobs.
- **Actual implementation:** Wake Lock, fullscreen, sound enablement, chimes, clock and connection status are implemented.
- **Source:** `StationConsole.tsx` `chime` (98), kiosk controls (260-299, 352-380); `useStationChime.ts`; `KitchenBoard.tsx:62,105`; `RunnersBoard.tsx:134,256`
- **Existing automated tests:** No direct kiosk tests. `KitchenBoard.test.tsx:134` covers only the connection label.
- **Manual evidence:** None documented.
- **Remaining work:** Add kiosk tests and verify on Android tablets. Stories: QA-14.
- **Classification:** IMPLEMENTED_TESTS_MISSING

### R50 – Station workers — station language

- **Specification section:** 4 (Languages), Kitchen (pages 4, 7–9, 37–44, 52, 58–59)
- **Expected behavior:** Hebrew default; each station switches independently to Hebrew, English or Arabic; translate screen labels and guest notes while dish names remain canonical Hebrew; HE/AR oldest and most urgent on right, EN on left; preserve timing and allergy meaning. Missing note translation retains original clearly identified text; language changes cannot reset jobs or accidentally change order data.
- **Actual implementation:** Stations default to Hebrew and switch to English or Arabic. Note translation is skipped when the setting is unset even though the UI shows it on.
- **Source:** `StationConsole.tsx:27-50,233,325`; `functions/stationNoteTranslations.js` `translateStationNote` (10); `aiKnowledge.ts:123`; `StationLine.tsx` `StationNote` (73); `SeatingBoard.tsx:264,308`
- **Existing automated tests:** `StationConsole.test.tsx:132,165`; `KitchenBoard.test.tsx:80`; `StationLine.test.tsx:45`; `functions/stationNoteTranslations.test.js:7`
- **Manual evidence:** None documented.
- **Remaining work:** Align the note-translation default and preserve Hostess selection across language changes. Stories: IMP-58, QA-15.
- **Classification:** PARTIALLY_IMPLEMENTED

### R51 – Stations and Shift Manager — connectivity

- **Specification section:** 2, 5, Admin: Stations and routing (pages 2, 7–9, 38, 40, 42, 44, 46–47, 51–53)
- **Expected behavior:** Heartbeat threshold 60 seconds; station offline only when all its devices are offline; show last seen and offline banner, notify manager, permit opening replacement browser, auto-resync authoritative jobs on reconnect. Block stale station actions while disconnected; revocation must not become reconnection; reconnect restores pending, completed, recalled and held states without double actions.
- **Actual implementation:** Tablets heartbeat every 15 seconds, stations go offline after 60 seconds without any device, and reconnecting reloads the board.
- **Source:** `functions/stationDevices.js` `getStationAppearance` (162); `StationConsole.tsx:209-258,381-389`; `StationPairing.tsx` `offlineStationGroups` (36); `StationRecoveryAlerts.tsx`; `functions/managerPush.js:108-124`
- **Existing automated tests:** `StationConsole.test.tsx:105,157`; `StationRecoveryAlerts.test.tsx:12`; `functions/managerPush.test.js:32`; E2E 29 (UI)
- **Manual evidence:** `docs/qa/DEFECT_LOG.md` QA-04 reconnect defect closed on 2026-12-19.
- **Remaining work:** Verify a multi-tablet outage reaching the manager console. Stories: QA-14.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R52 – Owner, stations and Shift Manager — timers

- **Specification section:** 4, 6, Admin: Settings (pages 2, 4, 7–9, 38, 40, 42, 46, 58–59)
- **Expected behavior:** Configurable orange/red thresholds in minutes: Kitchen 10/15, Bar 4/7, Runners 2/5; calculate waiting time from actual work eligibility; synchronize saved values; show urgency and chime at red; overdue unfinished runner jobs alert manager. Reject invalid or reversed thresholds; avoid repeated alerts for one threshold crossing; recovered jobs retain correct age and clear escalation on completion.
- **Actual implementation:** Configurable per-station timers use the specified defaults and escalate overdue work.
- **Source:** `gaiaSettings.ts:34,142`; `stationTickets.ts:135-147`; `runnerJobs.ts:219,278`; `functions/branchIncidents.js:29-31,60-107`; `AdminSettings.tsx:241`
- **Existing automated tests:** `gaiaSettings.test.ts:5`; `stationTickets.test.ts:45,79`; `functions/branchIncidents.test.js:43,85`
- **Manual evidence:** None documented.
- **Remaining work:** Verify that a saved threshold takes effect on a live tablet. Stories: QA-14.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R53 – Kitchen — preparation board

- **Specification section:** 6, Kitchen (pages 2–4, 7–9, 11, 37–38)
- **Expected behavior:** Food-only multi-row board grouped by table and course; show guest, quantities, dishes, selected options, notes, elapsed time and urgency; immediate eligible food, pinned remakes and approved high-contrast red allergy warnings with guest and approving manager readable at two metres. Held, cancelled and misrouted lines never appear as actionable; unavailable details are surfaced safely; preserve urgency after refresh.
- **Actual implementation:** Kitchen groups food by table and course. IMP-55 (FOCUSED_QA_PASSED) shows every item routed to a station regardless of item type and aligns Ready with the station's board type. Changed files: `functions/stationType.js`, `functions/phoneOrdering.js`, `functions/preparationCard.js`, `functions/phoneFloor.js`, `functions/stationDevices.js`, `packages/firebase-data/src/phoneWaiter.ts`, `stationTickets.ts`, `usePreparationFeed.ts`, `KitchenBoard.tsx`, `StationConsole.tsx`, `StationPairing.tsx`. IMP-56 (FOCUSED_QA_PASSED) limits the feed to unfinished tasks plus 15 minutes of served history on the Runner board, with four new `preparationTasks` indexes and no rules changes. Changed files: `usePreparationFeed.ts`, `KitchenBoard.tsx`, `ApprovalsBoard.tsx`, `preparationTasks.ts`, `firestore.indexes.json`.
- **Source:** `KitchenBoard.tsx`; `stationTickets.ts` `onThisScreen` (100), `buildStationTickets` (115); `usePreparationFeed.ts`; `functions/preparationCard.js` `resolveCard` (32)
- **Existing automated tests:** `KitchenBoard.test.tsx:45,117`; `stationTickets.test.ts:20,108`; E2E 69 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify rendered boards and deployed indexes. Actions during listener handoff retain the newest version for up to one second. Stories: IMP-38 (FOCUSED_QA_PASSED), IMP-55 (FOCUSED_QA_PASSED), IMP-56 (FOCUSED_QA_PASSED), QA-15.
- **Classification:** PARTIALLY_IMPLEMENTED

### R54 – Bar — preparation board

- **Specification section:** 6, Bar (pages 2–4, 7–9, 11, 39–40)
- **Expected behavior:** Drinks only; group by table and recorded Now, With Starters or With Mains; display guest, quantities, options, notes, bar-specific timer, approval safety, allergy highlights and pinned remakes; course-timed work actionable only at associated course. Never release drinks awaiting approval or unrelated course events; preserve original timing when released and after reconnect.
- **Actual implementation:** Bar groups drinks by recorded timing. IMP-55 (FOCUSED_QA_PASSED) uses the stored `stationType`, so a custom-named Bar station shows and readies its routed items. Legacy untyped stations keep their previous board type.
- **Source:** `KitchenBoard.tsx` (bar mode); `stationTickets.ts:55-127`; `runnerJobs.ts` `isDrinkPickup` (210); `functions/courseLinks.js` `releaseReadyDrinks` (39)
- **Existing automated tests:** `KitchenBoard.test.tsx:80`; `stationTickets.test.ts:45,146`
- **Manual evidence:** None documented.
- **Remaining work:** Verify a rendered Bar board. Stories: IMP-55 (FOCUSED_QA_PASSED), QA-15.
- **Classification:** PARTIALLY_IMPLEMENTED

### R55 – Kitchen, Bar and Runners — Ready and recall

- **Specification section:** 5, Kitchen, Bar, Runners (pages 4, 7–8, 11, 37–42)
- **Expected behavior:** One tap anywhere marks the entire eligible card Ready, moves it to bottom Ready history and creates corresponding runner pickup; no Start button, per-dish action or confirmation popup; undo restores prior preparation and cancels or visibly recalls matching pickup. Repeated taps are idempotent; reject stale or invalid undo; concurrent Runner actions must not leave a phantom pickup or unexplained served state.
- **Actual implementation:** One tap readies a card and undo recalls the pickup. Undo fails when a linked drink was already paid or prepared.
- **Source:** `KitchenBoard.tsx:75,88,150-168`; `functions/phoneFloor.js` `advanceCard` (275); `functions/preparationCard.js`; `runnerJobs.ts` `nextRecalledPickups` (387); `usePreparationFeed.ts` `readTask` (15)
- **Existing automated tests:** `RunnersBoard.test.tsx:106`; `functions/phoneFloor.test.js:793,873`; `runnerJobs.test.ts:117`; E2E 17 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify the linked drink and pickup recall workflow on tablets. Stories: IMP-59 (FOCUSED_QA_PASSED), QA-15.
- **Classification:** PARTIALLY_IMPLEMENTED

### R56 – Runners — shared job list

- **Specification section:** 6, Runners (pages 1, 3–8, 11, 41–42)
- **Expected behavior:** Shared multi-device list includes itemized Kitchen and Bar pickups, guest names, allergy tags, table and notes, guest service, cash payer and amount, and clearing; runner-specific waiting times; red jobs stay at top. Recalled pickups disappear or clearly show Recalled; stale and offline work cannot be acted on as current.
- **Actual implementation:** Runners share one urgency-sorted list. Runner devices also receive payment-failure incidents. IMP-57 (FOCUSED_QA_PASSED) adds the Moved badge to open service and cash jobs.
- **Source:** `RunnersBoard.tsx` `RunnerQueue` (23); `runnerJobs.ts` `buildRunnerJobs` (269); `functions/phoneFloor.js` `getBranchFloor` (692)
- **Existing automated tests:** `runnerJobs.test.ts:7,36,82,101`; E2E 17 (UI); E2E 18 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify manager-only payment incidents on the rendered screens. Moved badges and remake rendering are covered under R60 and R36. Stories: IMP-38 (FOCUSED_QA_PASSED), IMP-57 (FOCUSED_QA_PASSED), IMP-60 (FOCUSED_QA_PASSED), QA-15.
- **Classification:** PARTIALLY_IMPLEMENTED

### R57 – Runners — Done and undo

- **Specification section:** 4, Runners; approved bounded clearing Undo in docs/product/V1_2_IMPLEMENTATION_SEQUENCE.md (pages 4–5, 7–8, 11, 41–42)
- **Expected behavior:** One tap anywhere completes pickup, service, cash or permitted clearing without an On it step or popup; Done strip supports safe correction; pickup becomes served, request becomes done and live guest status updates. A Runner may undo a mistaken table clearing only while no new party or session has been opened at that table; afterwards Runner undo is rejected and only a Manager may perform a controlled, audited recovery that does not move old guests, orders, balances or debt into the new session. Concurrent tablets cannot serve or collect twice; failed completion stays actionable; undo restores appropriate guest and staff status without invalidating newer work.
- **Actual implementation:** One tap completes each job type and Done supports undo. The bounded clearing Undo is implemented on the server: Runner undo returns a still-free table to Needs clearing for the same closed visit; after a new session opens, only the branch Shift Manager can record a historical correction. Undoing the pickup that auto-closed a visit fails.
- **Source:** `RunnersBoard.tsx` `complete` (161), Done strip (318-358); `functions/seating.js` `performClearTable` (150), manager correction (161-184), Runner undo (185-207), `cleared` list (530-535); `functions/tableSession.js:474`; `SeatingBoard.tsx:838`; `functions/phoneFloor.js:312,799,828`; `functions/preparationCard.js:50`
- **Existing automated tests:** `functions/seating.test.js:314,350`; `RunnersBoard.test.tsx:33,89,106`; E2E 15, 49 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify pickup undo and the separate clearing Undo boundary in the browser. Stories: IMP-61 (FOCUSED_QA_PASSED), QA-15, QA-25.
- **Classification:** PARTIALLY_IMPLEMENTED
- **Clearing Undo boundary:**
  - Before a new session: the latest clearing of a table can be undone while the table is still Free, has no active session, and the cleared visit is closed with no outstanding balance. Undo returns the table to Needs clearing for that same closed visit. It does not reopen the visit.
  - After a new session opens: Runner undo is rejected by the server.
  - Manager recovery: while the next visit is open, only the branch Shift Manager can record a correction with a reason. It marks the previous clearing as mistaken, is audited, leaves the old visit closed, and changes no guests, orders, balances or debt. It does not reopen a clearing task during the active visit.
  - Both actions are transactional, idempotent and audited.
  - Pickup undo (IMP-61) is a separate action. It may reopen an auto-closed visit only while that visit's table is still Needs clearing and no new session has opened.

### R58 – Hostess — floor map

- **Specification section:** 6, Hostess (pages 6–9, 11, 43–44, 56–57)
- **Expected behavior:** Default full floor map uses owner layout and area tabs including Inside, Patio and custom areas; distinguish Free, Seated with guests/seats, Paying, Needs clearing and Needs attention; tap shows full guest names, status, seated duration, unpaid indicator and permitted actions. Retain last known floor with visible stale warning on refresh failure; missing positions have usable fallback; never permit unpaid clearing.
- **Actual implementation:** The Hostess map shows areas, five statuses and table details.
- **Source:** `SeatingBoard.tsx` `SeatingBoard` (183), `renderTable` (601); `functions/seating.js` `visualStatus` (77), `performGetSeatingBoard` (516)
- **Existing automated tests:** `SeatingBoard.test.tsx:98,312,527`; `functions/seating.test.js:94`; `walking-skeleton.spec.ts:67` (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify the Hostess tablet flow and clarify what Needs attention covers. Stories: QA-15, CLR-06.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R59 – Hostess — waitlist and seating

- **Specification section:** 6, Hostess (pages 7–10, 43–44)
- **Expected behavior:** Hostess-only waitlist panel shows name, party size, wait time, optional phone and notes; add or remove entries; select free table and party, atomically open visit and remove seated entry. Concurrent Hostesses cannot seat a party twice; failed, occupied or cross-branch seating preserves waitlist entry and does not split sessions.
- **Actual implementation:** Waitlist add, remove and seating work. Seating starts from the waitlist entry instead of from a free table.
- **Source:** `SeatingBoard.tsx:412-424,738-783,869-879`, `WaitRow` (996); `functions/seating.js:269,309,343`
- **Existing automated tests:** `SeatingBoard.test.tsx:106,164,181,296`; `functions/seating.test.js:292,562,736`
- **Manual evidence:** None documented.
- **Remaining work:** Add Seat from waitlist to free-table details. Stories: IMP-62, QA-15.
- **Classification:** PARTIALLY_IMPLEMENTED

### R60 – Hostess — Move table

- **Specification section:** 5, Hostess (pages 7–9, 43–44)
- **Expected behavior:** Move to eligible free destination while preserving the same session, diners, chats, bill, payment locks, orders and service work; record source table; update all open Kitchen, Bar and Runner tickets with destination and Moved badge; update both floor maps. Reject occupied, invalid or cross-branch targets atomically; concurrent moves cannot lose the party or leave two active table pointers.
- **Actual implementation:** Moving a table preserves the visit. IMP-57 (FOCUSED_QA_PASSED) lets a seated guest resume the moved visit from the original URL and badges open service and cash runner jobs. Changed files: `functions/seating.js`, `functions/tableSession.js`, `functions/phoneFloor.js`, `entryFlow.ts`, `firebaseGuest.ts`, `JoinTableScreen.tsx`, `runnerJobs.ts`.
- **Source:** `functions/seating.js` `performMoveTable` (414); `SeatingBoard.tsx:340,901-929`; `StationLine.tsx` `StationMoveBadge` (53); `functions/phoneFloor.js:740-767`
- **Existing automated tests:** `functions/seating.test.js:397,447`; `SeatingBoard.test.tsx:251`; E2E 54, 55 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** IMP-57 passed focused QA and a browser check. The branch-wide moved-visit lookup remains a performance risk. Stories: IMP-57 (FOCUSED_QA_PASSED), QA-15, IMP-74.
- **Classification:** PARTIALLY_IMPLEMENTED

### R61 – Shift Manager and Owner — live console

- **Specification section:** 6, Shift manager (pages 6–8, 11, 45–48)
- **Expected behavior:** Home is full area map; five tabs Tables, Menu, Approvals, Stations, Report; area and tab counts match actionable incidents; multi-alert badges for alcohol, allergy, quantity, remake, complaint, failed payment and lateness; table details show guest items/status and full Bill; unified queue supports all areas. Resolve incidents without losing unrelated badges; disconnected or stale views clearly identify unavailable actions and resync accurately.
- **Actual implementation:** The five-tab console is available to Shift Managers and authorized Owners. Map badges show only a count, some alerts show raw codes, Hostess is absent from Stations, and Mark served fails on batched cards. IMP-56 (FOCUSED_QA_PASSED) limits Approvals subscriptions to pending approvals and undecided remakes. The `allergyDisclosures` subscription is still bounded only by restaurant and branch.
- **Source:** `ManagerQueue.tsx` `BranchQueue` (75), `queueAlertLabel` (525), `ShiftStations` (704); `SeatingBoard.tsx:622,680,834`; `FloorPanel.tsx:422`; `ApprovalsBoard.tsx`; `functions/branchIncidents.js` `collectBranchIncidents` (28)
- **Existing automated tests:** `shiftManagerQueue.test.tsx:152`; `approvalQueue.test.ts:52`; `functions/branchIncidents.test.js:24`; `walking-skeleton.spec.ts:3` (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Run full-system regression for the updated map, details, station list and batch service. QA-16 passed locally. Stories: IMP-02 (FOCUSED_QA_PASSED), IMP-56 (FOCUSED_QA_PASSED), IMP-66 (FOCUSED_QA_PASSED), QA-16, IMP-67 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R62 – Shift Manager — phone notifications

- **Specification section:** 2, Shift manager (pages 2, 4, 7–8, 38, 40, 42, 44–47, 52–53)
- **Expected behavior:** PWA Web Push reaches authorized manager for actionable approvals, reminders, complaints, remakes, payment problems, overdue requests and station outages; identify affected table or station and open relevant context; optional external messaging integrations excluded. Permission denial or failed delivery preserves in-app incidents; deduplicate repeated events and stop notifications after resolution or access removal.
- **Actual implementation:** Web Push subscription, triggers and scheduled delivery are implemented but disabled by default and never exercised on a device.
- **Source:** `functions/managerPush.js`; `functions/index.js:1172-1195`; `managerPushClient.ts`; `ManagerPushSettings.tsx`; `apps/manager-console/public/manager-push-sw.js`
- **Existing automated tests:** `functions/managerPush.test.js:7,19,32,56`; `tests/standalone/managerPushWorker.test.mjs:41`
- **Manual evidence:** None documented.
- **Remaining work:** Requires a VAPID key, enabled push on a staging project and a real phone. Stories: BLK-04.
- **Classification:** BLOCKED

### R63 – Shift Manager and Owner — Edit, void and comp

- **Specification section:** 4 (Edits, voids, comps and refunds), Shift manager (pages 5–6, 8–10, 45–47, 55, 61)
- **Expected behavior:** Only authorized management edits submitted items, voids quantities or comps an item to zero; require reason; update affected modifiers, totals, preparation, pickup and financial impact; preserve original item history and audit. Reject empty reason, invalid quantity, unauthorized changes and adjustments conflicting with settled or reserved money; prevent duplicate adjustment.
- **Actual implementation:** Edit, void and comp require a reason and are audited. Voiding the last main reconciles its linked drinks. IMP-64 (FOCUSED_QA_PASSED) keeps bill, dish and option task quantities aligned, applies a retried correction once and requires a reason for legacy cancellation. IMP-44 (FOCUSED_QA_PASSED) keeps the remaining shares of a partially voided shared dish payable.
- **Source:** `functions/floorCorrections.js` `adjustSubmittedOrderLine` (195), `cancelOpenTasks` (174); `FloorPanel.tsx:333-370,511`; `functions/phoneFloor.js:388-435`
- **Existing automated tests:** `functions/phoneFloor.test.js:1682,1712`; `FloorPanel.test.tsx:139`; `functions/endOfDayMath.test.js:196`
- **Manual evidence:** None documented.
- **Remaining work:** Run full-system regression for IMP-44 and IMP-64; complete before/after audit. QA-16 passed locally. Stories: IMP-28 (FOCUSED_QA_PASSED), IMP-44 (FOCUSED_QA_PASSED), IMP-48 (FOCUSED_QA_PASSED), IMP-64 (FOCUSED_QA_PASSED), QA-16, IMP-68 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R64 – Shift Manager — Close unpaid seat

- **Specification section:** 4 (Payment and splitting), Shift manager (pages 5–6, 8–10, 45–47, 55, 61)
- **Expected behavior:** Only Shift Manager may close an unpaid guest with a mandatory reason; preserve individual unpaid amount and audit attribution; distinguish exceptional closure from collected sales; other guests and their obligations remain intact; report closed seats. Reject unauthorized or reasonless closure and unresolved locks; do not substitute whole-table closure or invent payment; prevent accidental clearing of unrelated debt.
- **Actual implementation:** A branch Shift Manager or an active Platform Admin can close an unpaid seat. Owners are denied. IMP-65 (FOCUSED_QA_PASSED) writes off and records only the guest's unpaid remainder and stops a closed seat from taking on new debt. Under the approved decision, unpaid-seat closure is financial only, preparation tasks remain unchanged and explicit Void is separate. A settled paid visit closes once service is complete. IMP-45 (FOCUSED_QA_PASSED) removes whole-table closure with a balance, and its exceptional recovery is for the `Shift Manager` only; `Platform Admin` is not authorized for exceptional recovery.
- **Source:** `functions/floorCorrections.js` `canCloseSeat` (47), `closeUnpaidSeat` (560); `FloorPanel.tsx:514-530`; `functions/phoneOrdering.js:509`
- **Existing automated tests:** `functions/phoneFloor.test.js:1712,1814`; `FloorPanel.test.tsx:139`
- **Manual evidence:** None documented.
- **Remaining work:** Run full-system regression for IMP-65 and IMP-45; decide Platform Admin access to Close unpaid seat itself. Void is unavailable on a line after it is written off. Stories: IMP-45 (FOCUSED_QA_PASSED), IMP-48 (FOCUSED_QA_PASSED), IMP-65 (FOCUSED_QA_PASSED), QA-16, IMP-68 (FOCUSED_QA_PASSED).
- **Classification:** PARTIALLY_IMPLEMENTED

### R65 – Owner — Menu and items

- **Specification section:** 2, 7, Admin: Menu and items (pages 2–4, 6, 9, 11–12, 49–50)
- **Expected behavior:** Owner creates and reorders categories; creates, edits and archives/deletes dishes; Hebrew source name and description, VAT-inclusive price, upload/replace photo, allergen list and verification, vegetarian/vegan, alcohol, universal sharing, course, dynamic station including custom stations, availability and required/paid/free option groups. Validate required data and option pricing; reject unauthorized changes; archive removes new ordering eligibility without destroying historical orders.
- **Actual implementation:** Owners can create categories and dishes. Item-level stock decrements on submission. Owners can edit dish details and modifier options. Category changes stay within the same restaurant and menu. Existing option IDs are preserved. The guest menu and new orders use the updated values, while submitted orders retain their original prices. Creation and editing use predefined allergen choices, dietary toggles and a fixed course list. Legacy values are visible and retained until explicitly corrected.
- **Source:** `RestaurantOperations.tsx` `DishFields`, `MenuItemForm`, `ModifierForm`; `menuOrders.ts` `updateMenuItemDetails`, `updateModifierGroup`; `firestore.rules`; `ImageUploadFields.tsx`
- **Existing automated tests:** `RestaurantOperations.test.tsx:102,255`; E2E 67, 68 (UI); `menu-stations.spec.ts` (IMP-69 (FOCUSED_QA_PASSED) and IMP-70 (FOCUSED_QA_PASSED)); `menuCatalog.rules.test.ts`; `phoneOrdering.test.js` (IMP-69 (FOCUSED_QA_PASSED))
- **Manual evidence:** None documented.
- **Remaining work:** Complete IMP-71 and owner acceptance in QA-17. Stories: IMP-21 (FOCUSED_QA_PASSED), IMP-69 (FOCUSED_QA_PASSED), IMP-70 (FOCUSED_QA_PASSED), IMP-71, QA-17.
- **Classification:** PARTIALLY_IMPLEMENTED

### R66 – Owner and Guest — menu translation

- **Specification section:** 2, 4 (Languages), Admin: Menu and items (pages 2, 4, 9, 49–50)
- **Expected behavior:** On each relevant save, automatically pre-translate and cache item names, descriptions and options into English, Russian, Arabic, Spanish and French; serve cached content without guest-time translation; preserve Hebrew preparation names and canonical prices. Translation failures are visible and retryable; never overwrite canonical Hebrew, publish incorrect safety facts or serve stale translations as current.
- **Actual implementation:** Saving menu content triggers client-initiated translation caching. Failures are not persisted in the UI and the join response omits cached translations.
- **Source:** `RestaurantOperations.tsx` `completeMenuTranslations` (435), `cacheCatalogTranslations` (449); `functions/menuTranslations.js` `cacheMenuCatalogTranslations` (114), `serveCachedGuestMenu` (310); `functions/index.js:708-737,1251`
- **Existing automated tests:** `functions/menuTranslations.test.js:78,92,112,137`; `tests/firebase/menuCatalog.rules.test.ts:61`
- **Manual evidence:** None documented.
- **Remaining work:** Run translation on the backend, surface failures, and serve cached translations on join. Stories: IMP-72, QA-17.
- **Classification:** PARTIALLY_IMPLEMENTED

### R67 – Owner — Stations and routing

- **Specification section:** 5, Admin: Stations and routing (pages 2, 6–9, 11–12, 49–53)
- **Expected behavior:** Kitchen, Bar, Runners and Hostess are standard; add custom preparation stations; show address, online status and last seen; allow Open, Copy link, Show QR and confirmed replacement invalidating old access; assign dishes dynamically; configure service routes by type with RUNNERS as default, preserving manager escalation. Reject orphaned or unauthorized assignments; replacement immediately ends old access without losing pending work; invalid routing must not silently drop orders.
- **Actual implementation:** Owners can open the branch Stations tab, add stations and manage links and service routes. Stations are not presented one row per station, and clearing and move table are not routable. IMP-55 (FOCUSED_QA_PASSED) stores an explicit Kitchen or Bar type when a station is created or edited.
- **Source:** `StationPairing.tsx`; `ControlDashboard.tsx:462`; `functions/phoneOrdering.js` `upsertPreparationStation` (854); `functions/serviceRouting.js`; `BranchServiceRouting.tsx`; `StationConsole.tsx:306`
- **Existing automated tests:** `StationPairing.test.tsx:52,71,98`; `functions/stationDevices.test.js:78`; E2E 69 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Build the Stations and routing screen and complete the routing table. Verify station administration in QA-17. Stories: IMP-02 (FOCUSED_QA_PASSED), IMP-55 (FOCUSED_QA_PASSED), IMP-73, IMP-74, QA-17.
- **Classification:** PARTIALLY_IMPLEMENTED

### R68 – Owner — Tables and floor layout

- **Specification section:** 7, Admin: Tables and QR codes (pages 6, 8–9, 11–12, 43–46, 56–57)
- **Expected behavior:** Create, edit and delete eligible tables; configure unique number, seats, area, shape, size and draggable position; manage Inside, Patio and custom areas; saved layout appears consistently on Hostess and manager maps. Reject invalid coordinates, conflicting identity and unsafe deletion of occupied tables; cancel restores layout; map edits cannot alter active visits, tokens or balances.
- **Actual implementation:** Owners create, edit, delete and drag tables across areas, and the saved layout is shared.
- **Source:** `functions/tableManagement.js` `manageTable` (25); `TableSettingsFields.tsx`; `ControlDashboard.tsx` `TableForm` (679); `SeatingBoard.tsx` `beginDrag` (544); `functions/seating.js` `performSaveFloorPlan` (716)
- **Existing automated tests:** `SeatingBoard.test.tsx:141,425`; `functions/tableManagement.test.js:13`; `functions/seating.test.js:798`; `firestore.rules.test.ts:1603`
- **Manual evidence:** None documented.
- **Remaining work:** Verify table creation and layout saving end to end. Stories: QA-17.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R69 – Owner — table QR administration

- **Specification section:** 4, Admin: Tables and QR codes (pages 3, 6, 9, 11–12, 56–57)
- **Expected behavior:** Owner-only restaurant QR administration; generate table-specific code; print individual or all codes; download PDF/SVG; replace damaged or copied code and revoke old access immediately; link also usable for NFC; preserve active session during rotation. Warn before invalidation; unauthorized shift managers and station workers cannot replace codes; failed generation cannot produce false success or split visits.
- **Actual implementation:** Owners issue, replace, print and export QR codes. New tables do not get a QR automatically.
- **Source:** `TableEntryCard.tsx`; `ControlDashboard.tsx` `BranchQrPrint` (721); `qrPdf.ts`; `tableEntry.ts` `mayManageTableEntry` (42); `functions/tableSession.js` `performIssueTableEntryToken` (519); `functions/tableManagement.js:53`
- **Existing automated tests:** `TableEntryCard.test.tsx:145,231,254`; `navigationGuard.test.tsx:333`; `functions/tableSession.test.js:808`; `tests/standalone/qrExport.test.mjs`
- **Manual evidence:** None documented.
- **Remaining work:** Generate a QR when a table is created. Stories: IMP-75, QA-17.
- **Classification:** PARTIALLY_IMPLEMENTED

### R70 – Owner — Settings

- **Specification section:** 7, Admin: Settings (pages 2–4, 8–9, 11–12, 58–59)
- **Expected behavior:** Save name, uploaded logo, approved methods, voice default on with restaurant-wide off, staff language default Hebrew with EN/AR, station timers, approval reminder, timezone, shift hours, day cutoff, restaurant information/FAQ, preset theme and six service button switches; settings affect actual consumers. The PayPlus method setting defaults to OFF. Validate hours, timezone, cutoff and thresholds; failed save leaves prior values; disabled actions disappear and are rejected by backend; no auto-open or guest-memory setting.
- **Actual implementation:** Most settings are saved and consumed. The Staff screen language field writes `defaultLanguage`, which does not set the staff console language.
- **Source:** `AdminSettings.tsx` `save` (207); `gaiaSettings.ts`; `management.ts` `updateRestaurantProfile` (395); `KnowledgePanel.tsx`; `ThemeSettings.tsx`
- **Existing automated tests:** `AdminSettings.test.tsx:16,55,118`; `gaiaSettings.test.ts:5`; E2E 16 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Apply Staff screen language to staff screens and bring FAQ and theme into Settings. The PayPlus setting default is handled by IMP-82. Stories: IMP-76, QA-17.
- **Classification:** PARTIALLY_IMPLEMENTED

### R71 – All roles — preset themes

- **Specification section:** Admin: Settings (pages 4, 19, 38, 40, 50, 58–59)
- **Expected behavior:** Owner selects an existing preset; all guest, station, manager and admin components use shared theme tokens including overlays, statuses, alerts and controls; live changes and restaurant switching preserve semantic contrast; no custom color editor. Unknown theme falls back safely; save failure or cancellation restores previous theme; never leak one restaurant's palette into another.
- **Actual implementation:** Preset themes drive shared tokens across guest, manager and station screens.
- **Source:** `ThemeSettings.tsx`; `useRestaurantTheme.ts`; `packages/i18n/src/palettes.ts` `paletteCssVariables` (614); `packages/i18n/src/ThemeProvider.tsx`; `restaurantTheme.ts`
- **Existing automated tests:** `ThemeSettings.test.tsx:61`; `palettes.test.ts:53`; `firestore.rules.test.ts:750`; E2E 32 (UI)
- **Manual evidence:** None documented.
- **Remaining work:** Verify theme saving from the owner UI and restaurant switching. Stories: QA-22.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R72 – All roles — responsive screen layouts

- **Specification section:** 2, Screens (pages 1–2, 11–61)
- **Expected behavior:** Guest screens work on narrow mobile browsers; stations support mounted and handheld Android tablets, landscape and portrait; manager works in browser and phone; Owner setup/report work on phone and laptop; controls, sheets, keyboards, maps and dense peak queues remain reachable without clipped content or unintended horizontal overflow. Rotation, resizing, zoom and virtual keyboard must not lose draft, session, selection or active task; provide usable overflow and return navigation.
- **Actual implementation:** Responsive breakpoints exist for guest and manager layouts. Coverage is limited to a few screens.
- **Source:** `apps/guest-web/src/styles.css`; `apps/manager-console/src/styles.css`; `SeatingBoard.tsx:328-335`; `e2e/viewports.ts`
- **Existing automated tests:** `e2e/tests/visual.spec.ts:7`; `SeatingBoard.test.tsx:572`
- **Manual evidence:** `docs/design/VISUAL_ACCEPTANCE_REPORT.md` accepted a 12-viewport guest recapture on an older build.
- **Remaining work:** Verify remaining screens across viewports and recheck the previously reported timing-chip clipping. Stories: QA-03, QA-20.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R73 – All roles — accessibility and interaction

- **Specification section:** 4, Kitchen, Screens (pages 4, 7–8, 11, 14–24, 28–47, 49–61)
- **Expected behavior:** Correct language and direction, accessible names, logical keyboard focus, visible focus, usable touch targets, keyboard-operable forms and dialogs, readable contrast, text or icons alongside colors, announced status/error changes and unmistakable allergy warnings readable at two metres; text alternatives to voice and audible alerts. Focus returns after closing sheets; zoom and long translations retain access; no essential information depends solely on sound, color or gesture.
- **Actual implementation:** Guest dialogs handle focus. The admin modal lacks a name and focus handling, paired settings inputs are unlabeled, and notices are not announced.
- **Source:** `GuestDishDetailsSheet.tsx:94`; `ControlDashboard.tsx:342,582`; `AdminSettings.tsx:310-333`; `RestaurantOperations.tsx` `Notice` (158); `GuestDinerBill.tsx`; `SeatingBoard.tsx:544-583`
- **Existing automated tests:** `e2e/tests/accessibility.spec.ts:7`; `GuestExperience.test.tsx:175,190`; `SeatingBoard.test.tsx:296`
- **Manual evidence:** None documented.
- **Remaining work:** Fix the identified accessibility defects and extend coverage to all screens. Stories: IMP-79, QA-21.
- **Classification:** PARTIALLY_IMPLEMENTED

### R74 – All roles — recovery and live consistency

- **Specification section:** 2, 5, Screens (pages 2–5, 7, 14–17, 19, 24–25, 29–36, 38–47, 52–53)
- **Expected behavior:** Every data-dependent screen distinguishes loading, empty, failed, offline, pending and completed states; reconnect or retry retrieves authoritative state; preserve valid user input; retain guest/session scope; cross-screen changes synchronize without duplicate orders, payment, service, station or history events. Disable financially or operationally unsafe stale actions; reconcile uncertain submission before retry; explain unavailable services; cleanly exit closed, disabled and revoked contexts.
- **Actual implementation:** Most operational screens handle offline and retry. The dashboard shell lacks recovery states. IMP-43 (FOCUSED_QA_PASSED) reuses the same idempotency key and payload when an unresolved manual cash payment is retried. IMP-05 (FOCUSED_QA_PASSED) exits revoked staff contexts and adds a recoverable error for the profile listener.
- **Source:** `ControlDashboard.tsx:96-125,200`; `RestaurantOperations.tsx:210-254`; `ManagerQueue.tsx:146-197`; `EndOfDayReport.tsx:210,279`; `retryKey.ts`; `FloorPanel.tsx:471`
- **Existing automated tests:** `RestaurantOperations.test.tsx:83`; `GuestExperience.test.tsx:824`; E2E 29, 42 (UI); E2E 37 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify recovery in staging and run full-system regression for IMP-43; add dashboard and report recovery states. Stories: IMP-05 (FOCUSED_QA_PASSED), IMP-43 (FOCUSED_QA_PASSED), BLK-05, QA-19, IMP-80.
- **Classification:** PARTIALLY_IMPLEMENTED

### R75 – Owner and Shift Manager — End-of-day report

- **Specification section:** 4 (End-of-day report), Admin: End-of-day report (pages 2, 5–6, 8–10, 12, 45–46, 58–61)
- **Expected behavior:** Owner and authorized branch Shift Manager access live report; date picker and All day, Morning and Dinner filters use saved timezone, shift hours and cutoff including overnight and daylight-saving boundaries; unavailable shifts are explicit; provide spreadsheet download matching selected scope. Invalid or missing settings cannot invent shift hours; empty report is valid; boundary transactions appear in exactly the applicable reporting window; cross-branch access denied.
- **Actual implementation:** Date and shift filters and CSV download exist. The report does not refresh while open.
- **Source:** `EndOfDayReport.tsx` `BranchReport` (187); `functions/endOfDayReport.js` `loadScope` (41); `functions/endOfDayMath.js` `zonedDayWindow` (11), `shiftBounds` (28); `endOfDayCsv.ts`
- **Existing automated tests:** `functions/endOfDayMath.test.js:15,79,103`; `EndOfDayReport.test.tsx:72`; `endOfDayCsv.test.ts:78`; E2E 38 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Refresh the report live and expose it from the Owner navigation. Stories: IMP-78, QA-18.
- **Classification:** PARTIALLY_IMPLEMENTED

### R76 – Owner and Shift Manager — sales and VAT

- **Specification section:** 4 (End-of-day report), Admin: End-of-day report (pages 2, 5–6, 9–10, 19, 31–33, 60–61)
- **Expected behavior:** VAT-inclusive pricing throughout; extract included VAT at 18% rather than adding a surcharge; count recorded real sales by approved method, cash, tables, guests, average spend and top dishes; exclude Demo Card activity from real reporting, exports and derived financial metrics. Pending, failed, cancelled, reversed and simulated activity cannot inflate sales; handle zero guests and mixed real/demo records without incorrect totals or double counting.
- **Actual implementation:** Sales include real settlements only and extract 18% VAT.
- **Source:** `functions/endOfDaySettlements.js` `realReceipt` (2), `settledMetrics` (35); `functions/endOfDayMath.js` `includedVatMinor` (5), `summarizeEndOfDay` (42); `EndOfDayReport.tsx:283-310`
- **Existing automated tests:** `functions/endOfDayMath.test.js:9,112,137,160`; E2E 38 (callable)
- **Manual evidence:** `docs/qa/DEFECT_LOG.md` QA-01 closed on 2026-12-19.
- **Remaining work:** Verify repeat seatings and that recorded settlements are included or excluded correctly, using fixtures. Stories: QA-18.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R77 – Shift Manager — cash reconciliation

- **Specification section:** 4 (Cash), Admin: End-of-day report (pages 5–6, 8, 10, 46, 60–61)
- **Expected behavior:** Display expected recorded cash for selected shift; enter actual count and note; calculate signed variance; save manager identity and timestamp; authorized Owner can review; updates and corrections remain attributable. Reject invalid or unauthorized counts; distinguish unchecked from zero; failed save retains inputs; repeated save cannot duplicate cash income.
- **Actual implementation:** Cash counts store variance, note, manager and timestamp with revision history.
- **Source:** `functions/endOfDayReport.js` `recordEndOfDayCashCount` (180), `countView` (125); `EndOfDayReport.tsx:227,318-341`
- **Existing automated tests:** `functions/endOfDayReport.test.js:66`; `EndOfDayReport.test.tsx:72`; E2E 38 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Verify rendered count history and behavior after a later cash reversal. Stories: QA-18.
- **Classification:** IMPLEMENTED_TESTS_INCOMPLETE

### R78 – Owner and Shift Manager — report exceptions

- **Specification section:** 4 (End-of-day report), Admin: End-of-day report (pages 5–6, 9–10, 45–47, 55, 60–61)
- **Expected behavior:** Expandable lists show voids, comps, remake pricing and unpaid closed seats with manager name, reason and exact financial impact; show top dishes and out-of-stock times; spreadsheet reflects selected report and adjustments; no active provider-dependent sections. Distinguish none recorded from unavailable data; never substitute fabricated zeros or hide an unresolved exception; preserve historical records.
- **Actual implementation:** Voids, comps, remakes and closed seats are listed. Stock events, remake charge decisions and undecided remakes are reported. Note-only edits are excluded from voids.
- **Source:** `functions/endOfDayExceptions.js` `reportExceptions` (31); `functions/branchStock.js:78`; `functions/floorCorrections.js:256,337`; `EndOfDayReport.tsx:293-317`
- **Existing automated tests:** `functions/endOfDayMath.test.js:196,214`; `functions/endOfDayReport.test.js:251`; `endOfDayCsv.test.ts:58`
- **Manual evidence:** None documented.
- **Remaining work:** Verify deployed stock events, report and CSV in QA-18. Stories: IMP-77 (FOCUSED_QA_PASSED), QA-18.
- **Classification:** PARTIALLY_IMPLEMENTED

### R80 – All roles — active-scope cleanup

- **Specification section:** 2, 4, 8 (pages 2–6, 9–14, 22–27, 31–36, 44, 49–61)
- **Expected behavior:** Remove active UI, navigation, settings, assistant prompts, suggestions, methods, report placeholders and operational instructions for excluded capabilities, auto-open, obsolete waiter-dependent actions and table-wide confirmation gates; preserve historical documentation, stored transactions, audit history and necessary backward-compatible read paths; retain Cash, simulated Demo Card, staff entry and paid-for-others functionality; the optional PayPlus capability and its payment-provider abstractions are preserved behind the PayPlus toggle. Legacy records remain readable without offering prohibited new actions; stale settings or clients cannot reactivate excluded flows; remove misleading controls rather than presenting them as future options.
- **Actual implementation:** Most excluded flows are removed. New separate-bill reservations are retired. Service charge, legacy start-mains exports and legacy conversation paths remain.
- **Source:** `functions/phoneOrdering.js` `serviceChargeMinor` (33); `firestore.rules:351-357,1014,1192`; `functions/index.js:1295,1481`; `ConversationsPanel.tsx`
- **Existing automated tests:** `AdminSettings.test.tsx:16`; `firestore.rules.test.ts:136,830`; `functions/phoneFloor.test.js:225,845`; E2E 23 (callable)
- **Manual evidence:** None documented.
- **Remaining work:** Remove remaining legacy operational paths. Stories: IMP-47 (FOCUSED_QA_PASSED), IMP-81, CLR-07.
- **Classification:** PARTIALLY_IMPLEMENTED

### R81 – Guest and Owner — PayPlus card payments

- **Specification section:** 2 (Payments), 8 (Still open); earlier decision in docs/product/DEVELOPMENT_CHECKPOINT.md, superseded for V1 by the 29 December 2026 decision making PayPlus optional (pages 2, 4, 10, 33, 59)
- **Expected behavior:** PayPlus is an optional card capability behind a feature toggle that defaults to OFF. When OFF, guests cannot start a PayPlus payment and ordering, billing and cash payment work normally. When ON, the preserved PayPlus hosted checkout settles the selected items exactly once from verified provider evidence, returns the guest to their bill, and reports only live settlements. Activation requires that a reservation is released only after authoritative evidence that no charge occurred; ambiguous outcomes stay locked and alert the manager.
- **Actual implementation:** Preserved implementation (status: PARTIALLY_IMPLEMENTED, not verified with the provider): hosted checkout, signed webhook, scheduled reconciliation, owner setting and report handling exist. Once a link is generated, an unpaid reservation cannot be released, and return navigation lands on Join. The owner flag defaults to OFF when missing.
- **Source:** `functions/payments/webhook.js` `receivePayplus` (16); `functions/phoneFloor.js` `hostedCheckout` (1645), `reconcilePayplus` (1760); `functions/index.js:1895-1920`; `GuestExperience.tsx` `payplus` (466); `functions/payments/payplus.js` `payplusEnabled` (40), `payplusRestaurantEnabled` (46); `functions/index.js` `getPaymentCapabilities` (1533); `AdminSettings.tsx:187-230,288`; `management.ts:134`; `firestore.rules:208,340`
- **Existing automated tests:** `functions/phoneFloor.test.js:436,576,613`; `functions/payments/payplus.test.js:15,48`; `GuestExperience.test.tsx:1936,2064`; `AdminSettings.test.tsx:86`; `management.paymentProvider.test.ts:109`. `e2e/staging/payplus.spec.ts` is a placeholder.
- **Manual evidence:** None documented.
- **Remaining work:** QA-23 passed local default-OFF toggle checks. Deferred until activation: sandbox validation, safe release of unpaid reservations and return navigation. Missing PayPlus credentials or sandbox access do not block V1. Stories: IMP-04 (FOCUSED_QA_PASSED), IMP-82 (FOCUSED_QA_PASSED), QA-23 (FOCUSED_QA_PASSED), BLK-03 (deferred), IMP-49 (deferred).
- **Classification:** OPTIONAL_DEFERRED
- **Preserved implementation status:** PARTIALLY_IMPLEMENTED. The existing code, configuration and tests are retained. Provider verification has not been done.
- **V1 scope:** Excluded from mandatory V1 readiness. IMP-82 and QA-23 are mandatory V1 work for the toggle. IMP-04 (FOCUSED_QA_PASSED) is mandatory tenant-field work that uses fixtures. BLK-03 and IMP-49 are deferred until activation.

## Multi-restaurant architecture

One Firebase project supports multiple independent restaurants. The initial pilot starts with one restaurant, which does not change this architecture. Restaurant-level isolation and authorization are mandatory V1 requirements across Firestore Security Rules, Cloud Functions, callables and queries. Owner and Shift Manager permissions are scoped to their authorized restaurant, and only an approved platform-level role may act across restaurants. IMP-01 (P0, FOCUSED_QA_PASSED) fixes cross-restaurant staff changes, and QA-01 adds cross-restaurant negative tests with at least two restaurants in the same project.

## Payment scope for V1

1. **Core V1 payment requirements (mandatory):** R38 shared bill and table-wide payment notifications, R39 payment selection, R40 payment locks, R41 payment configuration, R42 cash collection, R43 cash correction, R44 Demo Card in demo/test environments, R45 payment recovery, R46 receipt and goodbye, and R47 paid-to-clear lifecycle. Cash is the mandatory real payment method and works without PayPlus. The default-OFF PayPlus toggle (IMP-82) and its verification (QA-23) are also mandatory V1 work.
2. **Preserved PayPlus implementation:** the existing hosted checkout, signed webhook, reconciliation, owner setting, report handling, payment-provider abstractions, configuration and tests stay in place. The preserved implementation is PARTIALLY_IMPLEMENTED and has not been verified with the provider.
3. **Deferred PayPlus activation (OPTIONAL_DEFERRED):** R81 provider integration, sandbox validation and safe release of unpaid reservations (BLK-03), and return navigation (IMP-49). Missing PayPlus credentials or sandbox access do not block V1.

**Feature toggle (required behavior, IMP-82):** the existing `restaurants.payplusPaymentsEnabled` flag, which must default to OFF. The backend enforces it through `payplusRestaurantEnabled` together with the server configuration gate `payplusEnabled`. `getGuestTableBill` hides PayPlus when it is OFF, and `createItemPaymentAccount` and `hostedCheckout` reject new PayPlus checkouts. The owner setting in `AdminSettings.tsx` and the default in `management.ts` follow the same OFF default. Payments already issued before the toggle was turned OFF can still be settled by the webhook and reconciliation. Cash uses its own `cashPaymentsEnabled` setting.

## Excluded

### R79 – All roles — excluded capabilities

Not audited as a requirement. It records capabilities outside V1. PayPlus is tracked separately as the optional R81 capability and is preserved behind its feature toggle.

## Focused QA: payment integrity stories

FOCUSED_QA_PASSED means the focused tests for the story pass. No story is fully verified, and the requirement classifications above are unchanged.

| Story | Requirements | Implementation status | Tests added | Tests passed | Tests failed | Acceptance criteria not covered | Environment limitations |
|---|---|---|---|---|---|---|---|
| IMP-43 | R40, R74 | Implemented; over-balance selection fixed during QA | 13 | 13 new, 14 existing | 0 (1 before the fix) | None | Firestore emulator; jsdom with mocked callables |
| IMP-44 | R40, R63 | Implemented | 10 | 10 new, 3 existing | 0 | None | Firestore emulator; guest UI not exercised |
| IMP-65 | R64 | Implemented; financial only, preparation tasks unchanged, explicit Void separate | 10 | 10 new, 5 existing | 0 | None of the listed criteria | Firestore emulator; one race per run; jsdom |
| IMP-45 | R47, R64 | Implemented; recovery for Shift Manager only, Platform Admin not authorized | 6 | 6 new, 5 existing | 0 | None of the listed criteria | Fixture-created stuck tables; Firestore emulator; jsdom |
| IMP-64 | R63 | Implemented | 6 | 6 new, 4 existing | 0 | None | Firestore emulator; jsdom with mocked callables |

The five cross-story integration scenarios in `functions/phoneFloor.test.js` (`Integration A` to `Integration E`) passed. After the IMP-45 and IMP-65 decisions, `Integration B` and `Integration C` were rerun and passed, and they are included in the related existing counts for those stories.

**Full-system regression testing:** not run. The full unit, integration, security and e2e suites and the Hebrew and English browser check remain open.

## Focused QA: IMP-38 remakes

| Story | Requirements | Implementation status | Tests added | Tests passed | Tests failed | Acceptance criteria not covered | Environment limitations |
|---|---|---|---|---|---|---|---|
| IMP-38 | R36, R53, R56 | Implemented; FOCUSED_QA_PASSED | 19 | 19 new, 41 existing | 0 | None | Firestore emulator; jsdom with mocked Firebase |

Full-system regression was not run. The requirement classifications are unchanged.

## Focused QA: IMP-39 twice-charged remakes

| Story | Requirements | Implementation status | Tests added | Tests passed | Tests failed | Acceptance criteria not covered | Environment limitations |
|---|---|---|---|---|---|---|---|
| IMP-39 | R37, R40 | Implemented; FOCUSED_QA_PASSED | 10 | 10 new, 44 existing | 0 | None | Firestore emulator; demo card checkout |

Full-system regression was not run. The requirement classifications are unchanged.

## Data model mapping (specification section 7)

| Specification | Implementation |
|---|---|
| restaurants / settings | `restaurants`, `branches`, `restaurantKnowledge` |
| stations / routing_rules | `preparationStations`, `stationDevices`, `stationInvites`, `stationLinkKeys`, `branchServiceRoutes` |
| menu_items | `menus`, `menuCategories`, `menuItems`, `modifierGroups`, `menuItemBranchSettings` |
| tables | `tables` |
| table_sessions | `tableSessions` |
| guests | `tableSessions/{id}/participants` |
| messages | `tableSessions/{id}/guestMenuThreads` |
| order_items | `orders.lines`, `draftCarts`, `preparationTasks` |
| service_requests | `tableSessions/{id}/serviceRequests` |
| approvals | approval fields on `preparationTasks`, `auditLogs` |
| payments | `payments`, `paymentIntents`, `itemPaymentAccounts` |
| staff_users / audit_log | `users`, `staffInvites`, `auditLogs` |
| waitlist_entries | `waitlistEntries` |
| daily_reports | computed by `functions/endOfDayReport.js`; cash counts in `cashCounts` |
| guest_profiles | none (post-pilot) |
