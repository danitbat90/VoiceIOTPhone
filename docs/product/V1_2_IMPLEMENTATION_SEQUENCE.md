# GAIA V1.2 implementation sequence and approved decisions

> **30 December 2026** — The [audit summary](../audit/GAIA_V1.2_AUDIT_SUMMARY.md) and [story backlog](../audit/GAIA_V1.2_AUDIT_BACKLOG.md) track the package based on `136027f` with local changes through IMP-54. Focused checks passed for 60 of 82 V1 implementation stories, with 22 open. The baseline and counts below describe the earlier checkpoint.

**Approved by user:** 2026-12-21. Baseline: `main` HEAD `dec9935c79588be19e8e1925a3666174f119a6aa`. Committed application source matched that commit. Untracked `docs/product/GAIA_V1_2_Cursor_Execution_Plan.md` was already present. R38 was then implemented on the uncommitted working tree; R57 and R74 were not.

## Binding decisions

### R38 — Shared Bill

1. Every table participant sees the same live Bill.
2. Render a separate expandable card for each diner.
3. Collapsed card shows diner identity, amount and payment state.
4. Expanded card shows itemized VAT-inclusive lines, amounts, payment method and status.
5. Explicitly identify who paid and which diner(s) were covered by that payment.
6. Every participant at the table receives a payment notification, including participants who neither paid nor were covered. The notification identifies the payer and covered diner(s).
7. On failed refresh, disable payment until successful authoritative resync. Never permit payment against stale data or show another table's Bill.

### R57 — Bounded table-clearing Undo

1. A Runner may undo a mistaken clearing only while the table has not been opened for a new party/session.
2. Once a new party/session has been opened, the old clearing is immutable to Runner; reject the stale undo action.
3. After a new session begins, only Manager may perform a controlled, audited recovery.
4. Manager recovery must not transfer old guests, orders, balances or debt into the new session. It must not erase unpaid debt or duplicate a visit.
5. Enforce the rule transactionally on the server, not only by hiding/disabling the client button. Preserve idempotency and audit attribution.

## Implementation order

1. **R38** — expandable per-diner Bill and table-wide payment notifications. Source implemented on this working tree; status recommendation `IMPLEMENTED_UNVERIFIED`. Independent QA and PM acceptance remain.
2. **R57** — bounded clearing correction and Manager-only audited recovery after new session. Implemented for the immediately preceding clearing. See R57_R74_CHECKPOINT.md for scope and outstanding acceptance.
3. **R74** — full cross-role recovery/live consistency matrix.
4. **R65** — owner-managed alcohol/shareable flags.
5. **R67** — service routes default to Runners and can be changed by owner per request type (2026-12-22).
6. **R10** — chat quick replies and message lifecycle states.
7. **R35** — declined-remake/non-food complaint retention journey.
8. **R80** — active-scope cleanup, historical compatibility preserved.
9. **R50, R61, R62** — station language, manager console, push acceptance.
10. **R72, R73** — responsive and accessibility acceptance.
11. Independent QA of the implemented-unverified requirements on the exact current tree, including R38. Committed HEAD still has 66 such rows; the R38 working tree has 67.

## Non-negotiable operating constraints

- Start with a fresh audit of the actual checked-out repository and confirm HEAD/working tree before editing.
- No deploy, commit, push, production data changes or real payments.
- No new architecture or excluded V1 features. R79 remains excluded.
- Do not reimplement behavior already present. Inspect exact source and tests first.
- Keep source status separate from acceptance status. Never claim VERIFIED without independent evidence.
- Every financial/visit-bound correction must be transactional, idempotent and auditable.
