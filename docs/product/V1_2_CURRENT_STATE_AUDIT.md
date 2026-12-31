# GAIA V1.2 current-state audit — 2026-12-21

> **30 December 2026** — The [audit summary](../audit/GAIA_V1.2_AUDIT_SUMMARY.md) and [story backlog](../audit/GAIA_V1.2_AUDIT_BACKLOG.md) track the package based on `136027f` with local changes through IMP-54. Focused checks passed for 60 of 82 V1 implementation stories, with 22 open. The baseline and counts below describe the earlier checkpoint.

**Repository reported by audit:** `C:\Users\danic\Documents\Projects\VoiceIOTWaiter`  
**Branch:** `main` tracking `origin/main`  
**HEAD:** `dec9935c79588be19e8e1925a3666174f119a6aa`  
**Working tree:** committed application source still matches `dec9935`. Untracked `docs/product/GAIA_V1_2_Cursor_Execution_Plan.md` was already present. Phase 1 updated living docs. Phase 2 implemented R38 on the uncommitted working tree.
**Spec:** `docs/blueprint/GAIA_Simple_Spec_v1.2.pdf` (14 Dec 2026)

## Package checkpoint on 136027f

Package baseline: GitHub commit `136027f4dde750f546681485c2cb45777ecbc06d` plus local changes through IMP-54. The original audit and earlier test runs below retain their historical scope.

V1 status: 60 of 82 implementation stories passed focused checks (73.2%); 22 remain open. Four of 25 QA-only stories passed locally; 21 remain open. IMP-49 and BLK-03 are deferred until PayPlus activation and excluded from V1 totals.

Package verification: 67 focused tests passed (41 guest UI, 2 manager and runner UI, 18 standalone server and 6 Firestore emulator). Guest-web and manager-console TypeScript checks passed. Full regression, browser acceptance, physical-device checks and deployment remain pending.

The [traceability matrix](../audit/GAIA_V1.2_REQUIREMENT_TRACEABILITY.md) records the 19 affected requirements. The [QA coverage report](../audit/GAIA_V1.2_QA_COVERAGE.md) links the story checks to their evidence.

## Scope and evidence limits

Phase 0 was a source and existing-test inspection of HEAD `dec9935`. Phase 2 executed targeted and regression suites against the R38 working tree; exact commands and counts are recorded in the implementation report for this task. Historical test counts from older QA documents remain historical. Living product docs previously described a different uncommitted tree at `12102c1`; old `GAIA_SCREEN_PROGRESS.md` referred to V1.0/V1.1 and was not a V1.2 inventory.

## Requirement inventory

### Committed HEAD `dec9935`

| Status | Count | Interpretation |
|---|---:|---|
| IMPLEMENTED_UNVERIFIED | 66 | Required behavior found in committed source; independent current-HEAD acceptance missing |
| PARTIALLY_IMPLEMENTED | 13 | Required behavior still incomplete on committed HEAD |
| VERIFIED | 0 | No requirement has formal independent acceptance |
| OUT_OF_SCOPE | 1 | R79 |

### Working tree after R38

| Status | Count | Interpretation |
|---|---:|---|
| IMPLEMENTED_UNVERIFIED | 67 | Includes R38 source completion without independent acceptance |
| PARTIALLY_IMPLEMENTED | 12 | R38 moved out of this set |
| VERIFIED | 0 | No requirement has formal independent acceptance |
| OUT_OF_SCOPE | 1 | R79 |

The older matrix's five partial rows R09, R16, R42, R56 and R70 stay `IMPLEMENTED_UNVERIFIED`. R42 was not reopened.

## Remaining source gaps

Committed HEAD: `R10, R35, R38, R50, R57, R61, R62, R65, R67, R72, R73, R74, R80`.

Working tree after R38: `R10, R35, R50, R57, R61, R62, R65, R67, R72, R73, R74, R80`.

### R38 — Shared Bill

Committed HEAD remained `PARTIALLY_IMPLEMENTED`: live session-scoped bill existed, but the Bill UI was a flat line list and payment notices were limited to payer/covered guests.

Working-tree implementation: expandable per-diner cards; collapsed identity, amount and status; expanded VAT-inclusive itemized lines, status and recorded payment method; payer and covered-diner attribution; shared allocations without double-counting; table-wide in-app payment notices naming payer and covered diners; session/tenant isolation; fail-closed payment until authoritative resync. Recommended status: `IMPLEMENTED_UNVERIFIED`. Remaining acceptance: independent two-phone QA, visual/RTL acceptance and PM sign-off. Approved decisions remain in `V1_2_IMPLEMENTATION_SEQUENCE.md`.

R38 files on the working tree: `apps/guest-web/src/GuestDinerBill.tsx`, `apps/guest-web/src/guestBillCards.ts`, `apps/guest-web/src/guestBillCards.test.ts`, `apps/guest-web/src/GuestExperience.tsx`, `apps/guest-web/src/GuestExperience.test.tsx`, `apps/guest-web/src/entryFlow.ts`, `apps/guest-web/src/guestFlowLabels.ts`, `apps/guest-web/src/styles.css`, `functions/phoneOrdering.js`, `functions/phoneFloor.test.js`, `packages/i18n/src/messages.ts`.

### R42 — Cash collection

Reclassified to IMPLEMENTED_UNVERIFIED. Current source covers reviewed cash request from Pay/chat/voice, amount/payer/coverage reservation, Waiting for runner, guest cancellation before collection, runner identity card, transactional idempotent one-tap collection and cash undo. Inspection of HEAD `dec9935` did not prove a remaining source defect, so this task does not reopen R42. Unverified: rendered two-phone cash journey, physical runner tablet and manager/report refresh after collection.

### R57 — Runner Done/Undo

Present: one-tap completion for pickup/service/cash/permitted clearing; Done-strip undo for pickup/service/cash; unpaid clearing blocked; recalled pickups remain visible. Missing: clearing correction. User approved bounded Runner undo before new session; after new session, Manager-only audited recovery.

### R74 — Recovery/live consistency

Present in several surfaces: guest loading/error/retry; bill fail-closed refresh; staff stale disable/retry; station offline/resync/revoked handling; runner stale/offline action blocking; hostess loading/stale warning; delayed-confirm duplicate protection; new-party identity isolation. Missing: complete cross-role failure matrix, especially owner/admin loading/empty/offline/pending; independent bill failure and concurrent payment/cash/station recovery acceptance; combined closed/disabled/revoked exits.

## Other partial rows

- R10: complete general quick replies and unsent/waiting/rejected/sent distinctions.
- R35: retain declined-remake and non-food complaint escalation in rendered end-to-end flow.
- R50: complete station language and note translation acceptance; provider-dependent translation and physical behavior unproven.
- R61: incident counts, full Bill/table detail, unified queue and phone layout acceptance.
- R62: real authorized-device Web Push delivery, deep-link context and stale subscription safety.
- R65: owner controls for explicit `isAlcohol` and `shareable` flags.
- R67: owner request-routing table; guest service must remain routed to Runners.
- R72/R73: full responsive and accessibility acceptance across intended devices and surfaces.
- R80: full active-scope cleanup while retaining historical records and backward-compatible reads.

## Outdated documents requiring reconciliation

- `EXECUTION_STATE.md` previously described HEAD `12102c1`, an uncommitted tree and old P0 state.
- Backlog packages retained obsolete claims about missing remakes, move-table, binary stock and cash correction.
- Matrix R42 and R57 notes were stale about cash attribution and cash undo.
- `GAIA_SCREEN_PROGRESS.md` was a pre-V1.2 inventory.
- QA execution, defect and pilot reports were dated 19 Dec 2026; their evidence remains historical and must not be represented as current-HEAD reruns.
- Spec PDF comments about V2 memory/provider methods do not override explicit V1 exclusions.

## Recommended order

Independent acceptance of R38, then R57 → R74 → R65 → R67 → R10 → R35 → R80 → R50/R61/R62 → R72/R73 → independent acceptance of the remaining implemented-unverified rows.

Pilot remains NO GO until physical/manual checks, signed checklist and required live integrations are accepted.
