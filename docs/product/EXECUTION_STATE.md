# GAIA V1.2 execution state

> **30 December 2026** — The [audit summary](../audit/GAIA_V1.2_AUDIT_SUMMARY.md) and [story backlog](../audit/GAIA_V1.2_AUDIT_BACKLOG.md) track the package based on `136027f` with local changes through IMP-54. Focused checks passed for 60 of 82 V1 implementation stories, with 22 open. The baseline and counts below describe the earlier checkpoint.

**Current checkpoint:** 2026-12-21. Repository `main`, HEAD `dec9935c79588be19e8e1925a3666174f119a6aa` (`feat: enhance guest privacy notices, allergen disclosures, and table view split previews`). Committed application source still matches that commit. The working tree now contains the uncommitted R38 Shared Bill implementation plus living-doc updates. Untracked `docs/product/GAIA_V1_2_Cursor_Execution_Plan.md` was already present.

## Current requirement status

- Committed HEAD inventory: **66 IMPLEMENTED_UNVERIFIED**, **13 PARTIALLY_IMPLEMENTED**, **0 VERIFIED**.
- Working-tree inventory after R38: **67 IMPLEMENTED_UNVERIFIED**, **12 PARTIALLY_IMPLEMENTED**, **0 VERIFIED**.
- R79 remains **OUT_OF_SCOPE**.
- These splits are source-based classifications, not test pass rates or production-readiness percentages.
- R42 remains **IMPLEMENTED_UNVERIFIED**. Inspection of HEAD `dec9935` did not prove a remaining source defect, so R42 was not reopened.
- R38 is recommended **IMPLEMENTED_UNVERIFIED** on the working tree. It is not `VERIFIED`.
- Pilot: **NO GO**. Manual checklist is unsigned; live Gemini, physical devices, printed QR/NFC, screen reader and real Web Push have not been accepted.

## Current HEAD and evidence boundary

The committed application tree remains `dec9935c79588be19e8e1925a3666174f119a6aa`. Uncommitted R38 files are listed in `V1_2_CURRENT_STATE_AUDIT.md`. Historical test results in older QA documents must retain their original commit/tree context and must not be represented as fresh results on `dec9935`. Fresh R38 evidence belongs only to the uncommitted working tree.

## P0 remaining source gaps

1. **R57 Runner Done/Undo — PARTIALLY_IMPLEMENTED.** Pickup, service and cash undo exist. Missing: safe clearing correction. Approved bounded rule: Runner undo only before a new party/session opens; after that, Manager-only audited recovery. Never restore old visit data into a new visit. Not implemented in this task.
2. **R74 Recovery/live consistency — PARTIALLY_IMPLEMENTED.** Several guest/station/runner recovery paths exist. Missing: complete cross-role failure matrix and independent concurrent-action recovery acceptance. Not implemented in this task.

**R38 Shared Bill is no longer a remaining source gap on this working tree.** Expandable per-diner cards, VAT-inclusive itemized details, payer/coverage attribution, table-wide payment notices and fail-closed refresh are present. Independent two-phone QA and PM acceptance remain outstanding.

**R42 cash collection is IMPLEMENTED_UNVERIFIED, not a remaining source gap.** The reviewed request, waiting state, runner identity, transactional one-tap collection, cancellation and idempotency paths exist. Two-phone rendered, physical runner tablet and manager/report refresh acceptance remain outstanding.

## Remaining partial requirements

`R10, R35, R50, R57, R61, R62, R65, R67, R72, R73, R74, R80`.

## Next actions

- Independent QA and product acceptance of R38 on this working tree. Do not mark R38 VERIFIED without that evidence.
- Next source implementation in the approved sequence is R57, then R74. Do not start those until asked.
- Do not deploy, commit, push, change production data or perform real payments without explicit user approval.
- Never mark a requirement VERIFIED based only on source inspection or developer-authored tests. Require independent QA, rendered/visual acceptance where applicable, and PM acceptance with exact commit and evidence.
