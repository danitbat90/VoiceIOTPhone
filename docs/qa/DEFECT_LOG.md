# V1.2 defect log — 2026-12-19

## QA-01 · P0 · R44/R76 · demo activity in real report metrics

Reproduced independently against `summarizeEndOfDay` in `functions/endOfDayMath.js`, using only synthetic in-memory records. In a single window pass one table, one guest, a single Hummus order (quantity 1 at 3200 minor units) and a recorded DEMO_CARD payment for 3200. Sales and VAT are zero but the report returns one table, one guest and one dish worth 3200. Add a second identical order paid in cash: sales 3200, VAT 488, yet dishes show **2 / 6400** instead of **1 / 3200**.

Scenario 38 reproduced the mixed result twice via `getEndOfDayReport`; see `e2e/test-results/recheck/payment-38-*/error-context.md`. Sales, VAT and signed cash variance were correct. Filter derived metrics using real settled allocations, not just payment totals. Preserve the real portion of a mixed visit. Recheck demo-only, mixed, partial, reversed and exported rows.

## QA-02 · P1 · R09/R11/R13 · English voice add rejected

With a single available Hummus item and confirmed tool arguments, scenario 44 receives `ok: false` from `add_order_item` for “Add hummus”. In `functions/agent/liveVoiceOrder.js`, `isLiveVoiceAddAuthorized` returns false for that exact transcript but true for “Add the hummus” and “תוסיף חומוס”. Accept explicit article-free orders for grounded items while retaining ambiguity, negation and separate send confirmation checks. Tool-level evidence only, not a speech recognition result.

## Prior findings passing on recheck

- **R02:** assigned restaurant listing and owner setup initially failed; both passed in `entry-regressions.spec.ts`.
- **R07/R09:** fresh `en-US` browser initially selected Hebrew; fresh English default passed on recheck.
- **R08/R19:** after refresh the Bill showed “No items yet” despite a prior Hummus draft. Recheck verified the saved line, restored Bill and single participant. Keep regression 28; candidate code changed between runs.

## Test infrastructure

Concurrent Functions reloads and large menu-trigger batches coincided with preflight, pairing and teardown timeouts. Do not treat these as confirmed app defects. Use one worker, limited menus and a stable emulator window; retain individual failures until rerun.
