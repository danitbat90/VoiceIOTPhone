# V1.2 local execution — 2026-12-19

**Independent QA Playwright re-run** on the uncommitted `feature/gaia-v1.2-product-completion` tree. Commands executed sequentially from repo root with Edge (`PW_CHANNEL=msedge`). Node 22.23.2, JDK 21.0.12.1. Shared demo stack not reset: Auth 9099 / Firestore **8080** / Functions 5001 / hub 4400 / Vite 5174/5175. No emulator reset, no deployment, no live payments. Port **8180** was not used.

PM withheld package acceptance because Playwright had not been independently re-run on the current uncommitted tree. This cycle executed that Playwright re-run.

## Independent Playwright commands and actual results

| Command | Exit | Duration | Result |
| --- | ---: | ---: | --- |
| `$env:PW_CHANNEL='msedge'; npm run test:e2e` | **1** | 277.1s | **50 passed, 2 failed, 0 skipped** (52 tests, 4.6m) |
| `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- floor.spec.ts --grep "29 R51 R74" --output=test-results/functional-29-rerun` | **1** | 30.2s | **0 passed, 1 failed** — same assertion as first pass |
| `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- resilience.spec.ts --grep "44 R11 R19" --output=test-results/functional-44-rerun` | **1** | 6.3s | **0 passed, 1 failed** — same assertion as first pass |
| `$env:PW_CHANNEL='msedge'; npm run test:accessibility` | **0** | 39.0s | **12 passed, 0 failed, 0 skipped** (37.0s) |
| `$env:PW_CHANNEL='msedge'; npm run test:visual` | **0** | 51.6s | **12 passed, 0 failed, 0 skipped** (49.6s) |

First-pass Playwright total on this tree: **74 passed, 2 failed** of 76. Isolated reruns of the two failures both failed again. Latest distinct-test result after allowed reruns: **74/76**. Tests were not weakened.

### Failed tests (exact)

1. `floor.spec.ts` › **29 R51 R74 offline station blocks work then resynchronizes a new ticket**
   - `expect(kitchen.getByRole("alert")).toHaveCount(0)` at `e2e/tests/floor.spec.ts:77`
   - Expected **0**, received **1**, timeout 20000ms
   - After `setOffline(false)`, kitchen still showed `role=alert`: “Station offline. The display will refresh on reconnect.” with **Retry connection**
   - The new hummus ticket was already visible on the kitchen board
   - Evidence: `e2e/test-results/functional/floor-29-R51-R74-offline-s-0163b-resynchronizes-a-new-ticket-chromium/` and `e2e/test-results/functional-29-rerun/`

2. `resilience.spec.ts` › **44 R11 R19 voice tool simulation adds, reviews and explicitly sends**
   - `expect(tool("get_order_draft", {})).rejects.toMatchObject(code("failed-precondition"))` at `e2e/tests/resilience.spec.ts:137`
   - Promise resolved instead of rejected
   - Resolved value: `{ cart: { itemCount: 0, lines: [], sentToKitchen: false, subtotal: 0 }, ok: true, sentToKitchen: false, trust: "CANONICAL" }`
   - The fixture restaurant omits `voiceEnabled`. The test then sets `voiceEnabled: true`. The later “Add hummus” assertion was **not reached**
   - Evidence: `e2e/test-results/functional/resilience-44-R11-R19-voic-c067c-eviews-and-explicitly-sends-chromium/` and `e2e/test-results/functional-44-rerun/`

Walking-skeleton manager orders queue **passed** on this first e2e pass (16.1s). Scenario **18** passed (2.6s). Scenario **38** passed (7.6s). Scenario **19** passed (6.2s).

## Prior independent non-Playwright evidence (not re-executed in this Playwright cycle)

Earlier same-day independent run, sequential repo-root commands:

| Command | Exit | Result |
| --- | ---: | --- |
| `npm run typecheck` | **0** | Passed |
| `npm run lint` | **0** | Passed — 0 errors, **2 warnings** (`GuestExperience.tsx` exhaustive-deps on `locale`) |
| `npm run test:contracts` | **0** | **110 passed, 0 failed** |
| `npm run test:frontend` | **0** | **216 passed, 0 failed** |
| `npm run test:integration` | **0** | Security **51/51**; functions in isolated suite **401/401** on Firestore **8180** |

Not executed in this Playwright cycle: typecheck, lint, contracts, frontend, integration, hosting build, standalone `test:functions`, standalone `test:security`, physical devices, screen reader, live speech.

## Local evidence

This Playwright cycle: `e2e/test-results/functional/`, `functional-29-rerun/`, `functional-44-rerun/`, `accessibility/`, `visual/`.

[Guide](AUTOMATION_GUIDE.md) · [Defects](DEFECT_LOG.md) · [Manual coverage](MANUAL_QA_CHECKLIST.md)

## Historical run ledger

Earlier same-day Playwright on a prior uncommitted snapshot: first `npm run test:e2e` **50 passed, 2 failed** (scenario 18 deadline; walking-skeleton Refresh locator); isolated reruns passed; visual **12/12**; accessibility **12/12**; latest after those reruns **76/76**. Those counts are superseded by this independent re-run on the current tree: first e2e **50/52**, reruns of **29** and **44** failed, accessibility **12/12**, visual **12/12**.

Earlier same-day follow-up: `test:integration` **failed** (exit 1) when `menuCatalog.rules.test.ts` could not read emulator port from env (`port=0`). That failure is superseded by the later independent pass **51/51** security and **401/401** functions inside `test:integration`.

Do not add historical counts to this run.
