# GAIA V1.2 master backlog

> **30 December 2026** — The [audit summary](../audit/GAIA_V1.2_AUDIT_SUMMARY.md) and [story backlog](../audit/GAIA_V1.2_AUDIT_BACKLOG.md) track the package based on `136027f` with local changes through IMP-54. Focused checks passed for 60 of 82 V1 implementation stories, with 22 open. The baseline and counts below describe the earlier checkpoint.

This backlog is the current execution queue for the `main` baseline `dec9935c79588be19e8e1925a3666174f119a6aa` (2026-12-21). Committed HEAD still matches that source. The working tree now contains the uncommitted R38 implementation. Untracked `docs/product/GAIA_V1_2_Cursor_Execution_Plan.md` was already present. The detailed requirement definitions and source-based statuses are in [V1_2_REQUIREMENTS_MATRIX.md](V1_2_REQUIREMENTS_MATRIX.md).

## Operating rules

- Continue through the complete V1.2 scope; there is no 50% milestone pause.
- Committed HEAD inventory: 66 `IMPLEMENTED_UNVERIFIED`, 13 `PARTIALLY_IMPLEMENTED`, 0 `VERIFIED`, R79 `OUT_OF_SCOPE`.
- Working-tree inventory after R38: 67 `IMPLEMENTED_UNVERIFIED`, 12 `PARTIALLY_IMPLEMENTED`, 0 `VERIFIED`, R79 `OUT_OF_SCOPE`. R38 is recommended `IMPLEMENTED_UNVERIFIED`, not `VERIFIED`.
- Implement only source gaps. Do not rebuild existing behavior merely because its acceptance is pending.
- A requirement is not accepted on compilation alone. Require independent QA, visual acceptance for rendered surfaces, and PM acceptance.
- Record exact commit/tree, commands, pass/fail/skip counts and limitations. Do not combine results from different trees.
- No deploy, commit, push, production data change or real payment without explicit user approval.

## Approved product decisions

### R38 — Shared Bill

- Every participant sees the same live table Bill.
- Display one expandable card per diner.
- Expanded details show itemized VAT-inclusive lines, amount, payment status and payment method.
- Make payer attribution and coverage explicit: who paid and for whom.
- Every participant at the table receives a payment update, including diners who neither paid nor were covered. The update identifies payer and coverage.
- If refresh fails, payment remains disabled until authoritative resync succeeds; never show stale payable amounts or another table's Bill.

### R57 — Table clearing correction

- Runner may undo a mistaken clearing only while no new party/session has been opened for that table.
- Once a new party/session exists, reject Runner undo of the prior clearing.
- In that case, only Manager may perform a controlled, audited recovery.
- Recovery must never copy prior guests, orders, balances or debt into the new visit; unpaid debt must not be silently cleared.

## Prioritized implementation sequence

### Wave A — P0 source gaps

| Order | Requirement | Work | Dependencies / guardrails | Acceptance |
|---:|---|---|---|---|
| 1 | R38 | Complete shared Bill presentation and table-wide payment notification | Implemented on the current working tree. Reused session-scoped bill, line locks, payment records and cash path. R42 was not rebuilt. Remaining work is independent QA and product acceptance, not a source rewrite. | Two joined phones show identical live totals; expandable per-diner itemized VAT-inclusive details; method/status and payer/coverage; all participants notified; failed refresh blocks payment; tenant/session isolation. Status recommendation: IMPLEMENTED_UNVERIFIED. |
| 2 | R57 | Add safe table-clearing correction | Depends on existing visit-bound clearing and cash/pickup/service undo. Enforce bounded rule above transactionally. | Runner can undo only before new session; after new session, Runner is blocked and Manager recovery is audited; no old data leaks into new visit; no unpaid balance is erased. |
| 3 | R74 | Complete recovery/live consistency matrix | Depends on R38 and R57. Cover guest, stations, runners, hostess, manager and owner/admin. | Loading/empty/failed/offline/pending/completed states are explicit; retry/reconnect returns authoritative state; valid inputs preserved; no duplicate order/payment/service/station/history events; closed/disabled/revoked exits safe. |

### Wave B — remaining P1 source gaps

| Order | Requirement | Work | Acceptance |
|---:|---|---|---|
| 4 | R65 | Owner controls alcohol. All dishes support shared allocation regardless of legacy flags (product decision 2026-12-22). | Owner can save/edit; guest and operational flows consume the same values; no inference-only mismatch; historical orders remain stable. |
| 5 | R67 | Add owner request-routing configuration. | Owner selects destination by service type. Default RUNNERS. Preserve manager escalation and keep existing work at its original station. |
| 6 | R10 | Complete general quick replies and message lifecycle distinctions. | Unsent, waiting, rejected and sent are visually and behaviorally distinct; draft survives failure/retry; shortcuts and quick replies match spec. |
| 7 | R35 | Complete declined-remake and non-food complaint retention journey. | Complaint remains visible/escalated when remake is declined/unavailable; runner assistance and manager escalation are not lost or duplicated. |
| 8 | R80 | Audit and remove active-scope remnants of excluded workflows. | No active excluded UI, prompts, settings or actions; preserve historical records and backward-compatible reads. |
| 9 | R50 | Complete station language and note translation behavior. | HE/EN/AR station labels; canonical Hebrew dish names; original-note fallback; correct RTL/LTR urgency layout; no reset of active jobs. |
| 10 | R61 | Complete manager live-console counts, Bill detail and responsive rendered flows. | Counts match actionable incidents; unified queue and table detail accurate; browser and phone accepted. |
| 11 | R62 | Complete manager Web Push end-to-end acceptance. | Authorized real device delivery, correct deep link/context, deduplication and stale-subscription safety; in-app fallback retained. |
| 12 | R72 | Complete responsive acceptance across all intended devices and surfaces. | Guest mobile, station tablet portrait/landscape, manager phone/browser, owner phone/laptop; no clipped controls or lost state. |
| 13 | R73 | Complete accessibility acceptance across all roles/surfaces. | Keyboard/focus, names/labels, screen reader, contrast, touch targets, status announcements and allergy warnings. |

### Wave C — independent acceptance of implemented behavior

Run independent QA against the exact current tree for all implemented-unverified rows, including R38. After this R38 change the working tree has 67 such rows. Prioritize R12, R13, R17, R28, R31, R38 and R42, then the remaining rows in risk/dependency order. This is acceptance work, not permission to rewrite working features. Include two-phone journeys, station concurrency, payment/cash/report consistency, tenant isolation and historical-data compatibility.

## Explicit exclusions

R79 remains out of scope. Do not implement Invite Friend / Order for a Friend, Tabit, tips, guest memory/profiles, tax invoices, real card/payment providers, Apple Pay, Google Pay, Bit, SMS/WhatsApp fallback, custom color editor or printer backup. Demo Card remains simulation only. Do not add Raspberry Pi, `/device/`, Rabbit, Kafka or Redis architecture.

## Completion evidence

For every requirement/package, record: exact commit; files changed; tests and exact commands; pass/fail/skip counts; independent QA result; visual/accessibility result where applicable; known limitations; PM acceptance. Only then may the matrix status move to `VERIFIED`.
