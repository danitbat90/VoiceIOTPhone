# V1.2 local execution — 2026-12-19

**72 passed, 2 failed, 0 skipped or unrun** across 74 distinct tests using the latest result for each. This combines reruns during active development, not one run on a frozen build. Edge via Playwright's Chromium project on Windows, local Vite and `demo-voice-iot-waiter` emulators. Browser journeys and authenticated SDK calls are both included; not all cases drive a UI.

- Numbered 01–46: **44/46**. Failures: **38** mixed demo/cash dish metrics (R44/R76) and **44** English voice imperative (R09/R11/R13). [Reproduction details](DEFECT_LOG.md).
- **12/12 visual**, **12/12 accessibility**, **4/4 existing smoke/entry**. Owner setup and fresh English now pass. All 12 viewport cases rendered, not a full locale × theme cross-product.
- Strict TypeScript passed; no IDE lint errors. No deployment, live payments, data reset or destructive test suites.

## Run ledger

Prefix: `$env:PW_CHANNEL='msedge'; npm test --prefix e2e --` with `--reporter=list --output=test-results/<name>` and one worker unless noted. Run names below are local output folders. Do not add these counts; they overlap.

- `layout`: `visual.spec.ts accessibility.spec.ts --workers=3 --fully-parallel` — 24 failed (preflight, slow UI and cleanup timeouts). `ordering`: `ordering.spec.ts --max-failures=3` — 3 failed, 10 unrun (teardown/preflight). Reduced fixture menus and defaulted to one worker.
- `journeys`: `ordering.spec.ts resilience.spec.ts` — 22 passed, 3 failed. `settlement`: `payment.spec.ts floor.spec.ts --max-failures=5` — 15 passed, 5 failed, 1 unrun. These jobs overlapped. Updated quantity confirmation in 31 and explicit voice enablement for local tools.
- `layout-replay`: `visual.spec.ts accessibility.spec.ts --max-failures=3` — 23 passed, 1 connection timeout.
- `recheck`: `--grep '10 R16|15 R34|19 R39|28 R08|29 R51|31 R26|38 R75|41 R20|keyboard.*1024x768|fresh guest defaults|owner can select'` — 10 passed, 38 failed.
- `handoff`: `--grep '44 R11|45 R11|46 R20|manager orders queue|branch station displays'` — 4 passed, 44 failed. The alternate wording, review, send and amount checks completed. Both ambiguous speech and the multi-guest turnover passed.

## Local evidence

17 baseline masked PNGs preserved under `.run/before/` before new executions. `e2e/test-results/layout-replay/` contains 36 guest join/chat/menu captures, six manager captures and 11 keyboard-focus PNGs; `recheck/` has the remaining 1024×768 focus PNG. Manager login is English; filenames indicate the paired guest locale/mode. See `handoff/` for station and queue screens. Failure context is under the corresponding result directory, with traces for browser flows only. Artifacts are local and ignored.

Removed verified late invalidation markers from timed-out test tenants only. Final prefix-scoped check across 25 Firestore collections returned zero matching rows. [Guide](AUTOMATION_GUIDE.md) · [Remaining manual coverage](MANUAL_QA_CHECKLIST.md)
