# GAIA V1.2 — Cursor Execution Plan

**Baseline:** `VoiceIOTPhone-main (1)(2).zip`, uploaded 21 Dec 2026  
**Product source of truth:** `docs/blueprint/GAIA_Simple_Spec_v1.2.pdf`  
**Primary traceability:** `docs/product/V1_2_REQUIREMENTS_MATRIX.md`  
**Execution record:** `docs/product/EXECUTION_STATE.md`  
**Master work packages:** `docs/product/V1_2_MASTER_BACKLOG.md`

## Non-negotiable product decisions

- V1.2 PDF is authoritative. Explicit user decisions override it.
- Do not reintroduce V1.1 behavior or older backlog assumptions where they conflict with V1.2.
- No Order for a Friend in V1; it is V2.
- No Tabit integration or Tabit-related active UI/work.
- No personal accounts for Kitchen, Bar, Runners or Hostess. Only Owner and Shift Manager have personal accounts. Station tablets use their approved station access model.
- Do not add Raspberry Pi, device pairing, `/device/`, Rabbit, Kafka, Redis, a new backend service, or a new database architecture.
- Keep the existing Firebase/Firestore architecture and tenant boundaries.
- Keep the existing premium preset themes and shared Theme Tokens. No custom color editor and no hard-coded theme colors in screens.
- Preserve the approved allergy model: predefined allergen selection plus free text; free text is not verified against menu allergen data and must never be used to mark a dish safe.
- Preserve the approved ordering rules: each guest confirmation submits immediately; no wait-for-all-guests gate; drinks-only orders go to Bar immediately without a timing question; keep timing consistent across chat, voice, cart, backend and Bar.
- Preserve approved payment scope: Demo Card is demo/test only, never a real payment method. Real provider and payment methods remain blocked pending an explicit provider/scope decision.
- Do not build Guest Memory, tax invoicing, or other explicitly deferred features.
- Do not rewrite or replace working features. Make the smallest safe change supported by a failing acceptance criterion.
- No deployment, production data changes, live payment, provider calls, commit or push without explicit user approval.

## Important baseline interpretation

The matrix contains **80 rows: 79 in-scope requirements and R79 excluded/out of scope**. At the 21 Dec checkpoint it records:
- 61 `IMPLEMENTED_UNVERIFIED`
- 18 `PARTIALLY_IMPLEMENTED`
- 1 `OUT_OF_SCOPE` (R79)
- 0 `VERIFIED`

The reported 88.61% is a source/test implementation proxy (full credit for implemented-unverified and half credit for partial), **not** verified product completion. Do not call these 61 requirements complete or verified. Do not infer that an existing test file means the test passed on the current tree.

The 18 partial rows in the baseline are:
`R09, R10, R16, R35, R38, R42, R50, R56, R57, R61, R62, R65, R67, R70, R72, R73, R74, R80`.

The remaining P0 partial rows explicitly identified in `EXECUTION_STATE.md` are:
`R38, R42, R57, R74`.

The 21 Dec execution-state checkpoint says R12, R13, R17, R28 and R31 were implemented on an uncommitted local tree and independently targeted-tested, but remain `IMPLEMENTED_UNVERIFIED`. Reconfirm against the exact supplied ZIP before relying on those changes.

## Operating model and status rules

Each requirement is owned by four distinct roles:
1. Product Manager: interprets V1.2, resolves conflicts using approved decisions, defines acceptance.
2. Full-stack developer: implements only an accepted, scoped gap.
3. QA engineer: independently tests behavior and failure/recovery cases.
4. UI/UX designer: checks rendered screens against the PDF, approved premium theme language, responsive layouts and RTL/LTR.

Allowed statuses:
- `MISSING`
- `PARTIALLY_IMPLEMENTED`
- `IMPLEMENTED_UNVERIFIED`
- `VERIFIED`
- `BLOCKED`
- `OUT_OF_SCOPE`

A requirement becomes `VERIFIED` only when all applicable evidence exists:
- code/path evidence on the current tree;
- relevant automated tests executed on the current tree, with command and result;
- independent QA journey including negative/retry/concurrency behavior where applicable;
- visual acceptance for user-facing screens;
- manual device/provider evidence where the requirement needs real hardware or an external provider;
- PM acceptance against the exact V1.2 criterion.

Compilation, a rendered screen, a developer's statement, or a pre-existing test file alone is not acceptance.

## Phase 0 — Establish the exact current baseline (audit only)

Start here. Do not implement features during this phase.

1. Inspect the exact current repository tree and git status/commit. Identify whether the ZIP includes uncommitted work described in `EXECUTION_STATE.md`.
2. Read the V1.2 PDF, the complete requirements matrix, master backlog, execution state, screen progress, code review, QA strategy, test plan, test execution report, defect log, manual QA checklist, pilot readiness report, visual acceptance report, and all four Cursor agent definitions.
3. For all 79 in-scope requirements, compare current code and tests against each V1.2 success criterion and failure/recovery criterion.
4. For the 18 partial rows, identify the exact remaining behavior, affected files, existing tests, missing tests, dependencies, and whether a real-device/provider check is needed.
5. For the 61 implemented-unverified rows, do not assume completion. Identify the smallest missing verification evidence and any known regressions or conflicting older behavior.
6. Reconcile stale or contradictory docs. V1.2 and explicit user decisions win. Do not silently change product behavior to match old backlog descriptions.
7. Check the four P0 partials first: R38, R42, R57, R74. Confirm their actual state on this tree before planning code changes.
8. Identify blockers that require a user decision, especially real payment provider/methods. Do not invent a provider or implement a live payment integration.
9. Produce a dependency-aware sequence, with critical-path items and parallelizable work clearly separated.
10. Update documentation only in this phase; do not change application behavior.

### Phase 0 deliverables

- `docs/product/V1_2_CURRENT_STATE_AUDIT.md`: requirement-by-requirement current evidence, true gap, files, tests and confidence.
- Updated `docs/product/V1_2_REQUIREMENTS_MATRIX.md`: preserve history but add a dated current-tree reassessment column; never erase prior evidence.
- Updated `docs/product/V1_2_MASTER_BACKLOG.md`: remove stale tasks already satisfied, add exact remaining tasks and dependencies, and keep excluded scope out.
- Updated `docs/product/EXECUTION_STATE.md`: exact commit/tree, commands actually run, results, skipped tests and unresolved manual checks.
- A short `docs/product/V1_2_IMPLEMENTATION_SEQUENCE.md` with ordered batches and acceptance gates.

Stop after these deliverables and report findings. Do not start implementation until the user reviews the refreshed plan.

## Phase 1 — Close the four remaining P0 partials

Work in this order, adjusting only if the audit proves a dependency requires it:

### P0-A: R38 — Shared Bill
Acceptance must cover:
- Every participant sees the same live authoritative bill.
- Correct totals: total, paid, remaining and progress.
- Per-diner itemized VAT-inclusive amounts.
- Payment method and `Open / Waiting for runner / Paid` state per relevant share.
- Correct payer-to-beneficiary attribution, including paying for another diner.
- Shared allocations and payment notifications.
- Refresh/reconnect does not duplicate, lose or misattribute a payment.
- No stale bill amount can be used to collect payment after a failed refresh.
- Concurrent guests cannot reserve the same quantity.

### P0-B: R42 — Cash Collection
Acceptance must cover:
- Exact amount and correct payer/diner shown before request.
- Runner job contains table, diner, payer and amount.
- Bill changes to `Waiting for runner` and locks the same share against duplicate card payment.
- Runner completes with one tap and no confirmation dialog.
- Completion records cash exactly once and updates guest bill, manager view and cash reporting.
- Guest can cancel before collection and choose another enabled method.
- Retry, double tap, stale client and concurrent collection are safe.
- Cash attribution remains correct when one guest pays for another.

### P0-C: R57 — Runner Done and Undo
Acceptance must cover:
- One tap completes pickup, service request, cash collection and only the permitted clearing actions.
- No “On it” step or confirmation popup.
- Done strip supports safe correction.
- Undo restores the exact prior state and does not create duplicate work.
- Pickup updates to served; request updates to done; guest status updates live.
- Cash undo uses a compensating/audited operation and never silently erases a recorded tender.
- Clearing undo/reopen respects unpaid balance and table-session rules.

### P0-D: R74 — Recovery and Live Consistency
Acceptance must cover:
- Every data-dependent surface distinguishes loading, empty, failed, offline, pending and completed states where relevant.
- Reconnect/retry reloads authoritative server state.
- Valid user input is preserved without replaying mutations.
- Guest/session/tenant scope is retained and revalidated.
- Cross-screen changes synchronize.
- Idempotency prevents duplicate orders, payments, service requests, station transitions and audit events.
- Stale sessions, revoked access, partial failures and concurrent writes fail safely.
- No UI reports success before server confirmation.

After each P0:
1. Developer adds/updates focused tests.
2. QA independently runs the focused suite and relevant regression journeys.
3. Designer reviews changed screens/states.
4. PM checks the exact requirement.
5. Update evidence and status. Do not mark VERIFIED until every applicable gate passes.

## Phase 2 — Complete remaining partial P1 requirements

Use dependency order rather than blindly following requirement number:

1. `R09` — six guest languages, complete rendered translation coverage, Hebrew/Arabic RTL and other languages LTR, language switching without losing state, translated voice and safe fallback.
2. `R10` — chat navigation, quick replies, active service shortcuts, editable unsent item cards, mute/settings and truthful sending/approval/sent/rejected states.
3. `R16` — dish details, required and optional modifiers, free removals, calculated price, allergy flag, shareable-for-table behavior, stock enforcement and Ask Gaia context.
4. `R35` — complete complaint paths: food issue, non-food complaint, remake offered/accepted/declined, runner assistance, manager notification and correct charge choice.
5. `R50` — independent station language preference (Hebrew/English/Arabic), translated labels and guest notes, canonical Hebrew dish names, RTL/LTR order and urgency preservation.
6. `R56` — unified runner jobs: Kitchen/Bar pickups, guest, table, allergy and notes, service requests, cash payer/amount, clearing, correct waiting-time clock and urgent-first ordering.
7. `R61` — manager live console, floor map, five tabs, actionable counts, all incident types, table details and unified approvals/exception queue.
8. `R62` — PWA Web Push delivery to the authorized manager on a real supported device/browser, correct deep link/context, reminders and stale subscription/account protection. External SMS/WhatsApp are excluded.
9. `R65` — complete Owner menu authoring, reorder, image, allergens and verification, dietary flags, alcohol, shareability, course, dynamic station, four-state stock, option groups and save-time translation/cache behavior.
10. `R67` — station setup, standard and custom preparation stations, status/last-seen, open/copy/show/rotate links, old-link invalidation, dish assignment and constrained request routing.
11. `R70` — all settings persist and affect their actual server-side consumers: business profile, logo, enabled payment methods, voice default/on-off, staff language, timers, approval reminder, timezone, shift hours, day cutoff, restaurant FAQ, preset theme and service buttons.
12. `R80` — full active-scope cleanup: remove excluded features, obsolete navigation, misleading prompts, stale settings, placeholder methods and outdated waiter/table confirmation behavior while preserving historical data and backward-compatible reads.

For each row, derive exact tests from the V1.2 PDF and matrix. Do not expand scope beyond the row's acceptance criteria.

## Phase 3 — Cross-cutting quality and screen acceptance

- `R72` Responsive: guest mobile; station tablets in portrait/landscape; manager phone/browser; Owner setup/report phone/laptop. Check narrow widths, keyboard, sheets, maps, dense queues, scrolling and horizontal overflow.
- `R73` Accessibility: keyboard operation, visible focus, logical focus order, labels, screen-reader announcements, contrast, touch targets, non-color status indicators, allergy warnings readable at distance, text alternatives for audio.
- Hebrew RTL review across all relevant guest, manager, admin and station screens. Arabic RTL; English/Russian/Spanish/French LTR.
- Theme review: every surface consumes shared Theme Tokens and the selected preset theme; no one-off hard-coded premium colors.
- Visual regression on representative viewport/device sizes and every changed screen.
- Performance and peak-load behavior for the agreed target, including reconnect and simultaneous table activity.
- Security regression: tenant boundaries, roles, callable authorization, App Check, QR token behavior, station access, audit integrity and client write denial.

Do not mark R72/R73 accepted based only on a small number of automated accessibility or viewport tests. Include rendered review and manual assistive/device checks where applicable.

## Phase 4 — Pilot readiness (separate from code completion)

Maintain a clear distinction between product code completion and pilot approval.

Required before live pilot:
- Signed manual QA checklist.
- Physical iOS and Android phones; Android station tablets.
- QR and NFC scan/revocation checks.
- Live microphone recognition, push-to-talk, TTS, mute, autoplay unlock and fallback.
- Real PWA push delivery and click-through.
- Reconnect/offline and multi-device concurrency.
- Cash reconciliation and end-of-day report reconciliation.
- Performance/load test at the approved peak.
- Production security/configuration review and scheduled cleanup verification.
- Explicit payment provider/method decision and sandbox certification before any live provider use.
- No demo payment in production.
- PM, QA and owner sign-off.

The pilot remains **NO GO** until all applicable manual and external-dependency checks pass. Never perform a real payment or production deployment as part of automated testing.

## Implementation rules for Cursor agents

- Start every task with `/product-manager` review of the requirement and its acceptance criteria.
- `/full-stack-developer` implements the smallest scoped change and records exact files changed.
- `/qa-automation-engineer` independently tests the behavior, negative cases, retries, race conditions and regression. QA must not rely on developer claims.
- `/ui-ux-designer` reviews actual rendered screens, not just component code or screenshots from stale builds.
- Keep tasks small and independently reviewable. Do not run multiple agents that edit the same files concurrently.
- Before changing a shared file, identify ownership and dependencies.
- Never delete tests merely because they fail. Diagnose whether the test, implementation or product expectation is wrong.
- Run commands from the repository root using PowerShell-compatible npm scripts. Do not assume Bash is installed.
- Do not claim a test passed unless the command was executed on the current tree and its exit/result is recorded.
- Record skipped tests separately; skipped is not passed.
- Do not mark a package complete because its point estimate is reached.
- No intermediate milestone pause: continue through all in-scope V1.2 work after each accepted batch, but stop for explicit user decisions or safety-critical blockers.

## Required report format after every batch

1. Requirement IDs and acceptance criteria addressed.
2. Before/after status for each ID.
3. Exact files changed.
4. Tests executed: command, pass/fail/skip counts and environment.
5. Independent QA findings.
6. Visual review findings and viewport/device coverage.
7. Remaining gaps and blockers.
8. Whether any manual/provider/device work remains.
9. Updated matrix, backlog and execution state.
10. Explicit statement: `VERIFIED`, `IMPLEMENTED_UNVERIFIED`, `PARTIALLY_IMPLEMENTED` or `BLOCKED` — never ambiguous “done”.
