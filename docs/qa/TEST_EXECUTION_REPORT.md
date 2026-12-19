# V1.2 local execution — 2026-12-19

**Independent QA retest of developer claims that QA-06 and QA-07 are fixed.** Coordinator and developer Playwright runs were not treated as evidence. Commands executed from repo root with Edge (`PW_CHANNEL=msedge`). Shared demo stack not reset: Auth 9099 / Firestore **8080** / Functions 5001 / Vite 5174/5175. Ports were listening before and after the runs. No emulator reset, no deployment, no live payments. Port **8180** was not used. `npm run test:integration` was not run. The full 52+ functional suite was not run.

Independent QA did not commit, push, deploy, or reset the stack. Production application code was not changed by this QA cycle. Scenario **57** and **58** product assertions were not weakened. After the passing independent run, Chat capture timing in scenario **58** was moved until after `.guest-chat-held` showed the rejection reason, then Chat was recaptured.

Application tree tested: branch `feature/gaia-v1.2-product-completion`, last commit `c073f41`, plus the current uncommitted guest timing/rejection work.

## Independent Playwright commands and actual results

| Command | Exit | Duration | Result |
| --- | ---: | ---: | --- |
| `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --workers=1 --reporter=list --output=test-results/timing-rejection-qa-retest` | **0** | 28.3s | **3 passed, 0 failed, 0 skipped** of 3 |
| `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --grep "58 R25 R28" --workers=1 --reporter=list --output=test-results/timing-rejection-qa-retest-chat-recapture` | **0** | 14.2s | **1 passed, 0 failed, 0 skipped** of 1 — Chat recapture after rejection text |

Recorded result for this independent retest is **3/3**. Scenario **56 passed** (8.6s), scenario **57 passed** (6.2s), scenario **58 passed** (11.0s). The later **58** recapture also passed (11.8s).

### Scenario 56 · independent result

`timing-rejection.spec.ts` › **56 R21 R22 R23 two drinks keep independent Now and With mains timings**

- Independent retest: **passed**
- Rendered guest added Hummus, Pasta, Lemonade and Tea
- Confirm stayed disabled until Lemonade was **Now** and Tea was **With mains**
- After send, order lines kept `NOW` and `WITH_MAINS`; bar tasks were Lemonade `PENDING`/`NOW` and Tea `HELD`/`WITH_MAINS`
- Capture: `docs/qa/captures/timing-rejection/timing-cart.png`

### Scenario 57 · independent result

`timing-rejection.spec.ts` › **57 R22 typed chip label must not overwrite every drink when each needs a choice**

- Independent retest: **passed**
- After Chat send of `With mains`, draft drink lines were not both `WITH_MAINS`
- Per-drink **With mains** chips stayed `aria-pressed=false`; Confirm stayed disabled; no order was written
- Capture: `docs/qa/captures/timing-rejection/typed-timing.png`
- Remaining observation, not the original QA-07 assertion: at 390×844 the per-drink chips sit below the visible Chat fold. The heading **Choose timing for each drink** is visible; the Lemonade and Tea chip groups are clipped.

### Scenario 58 · independent result

`timing-rejection.spec.ts` › **58 R25 R28 Table and Chat show the manager rejection reason and ask staff**

- Independent retest: **passed**
- Manager reject stored `Cannot confirm ingredients` and cancelled the held Hummus task
- Table guest card showed Hummus, `Not approved: Cannot confirm ingredients`, and `This item was not approved. You can ask staff.` No invented `From the menu:` dish. Dana's order detail contained the same reason.
- Chat `.guest-chat-held` showed `Hummus declined by the manager · Not approved: Cannot confirm ingredients · This item was not approved. You can ask staff.`
- The first independent capture of Chat ran before the held rejection text appeared, so that PNG still showed `Hummus waiting for manager approval`. Capture timing was then moved until after the held text, without changing assertions. Recapture passed and the durable PNG now matches the asserted Chat state.
- Captures: `docs/qa/captures/timing-rejection/table-rejection.png`, `docs/qa/captures/timing-rejection/chat-rejection.png`
- Remaining observations, not the original QA-06 assertions: Table still labels Dana **Choosing…** after the rejected-only order; Table header still shows **0/1**; nav still shows **Bill 1** on Table and Chat after rejection. Scenario **58** did not open the Bill screen.

Not executed in this cycle: full `npm run test:e2e`, `npm run test:accessibility`, `npm run test:visual`, typecheck, lint, contracts, frontend, integration, hosting build, spoken/voice timing, staff order-entry timing, physical devices, screen reader, live speech, Bill screen after rejection.

## Prior independent evidence (not re-executed in this cycle)

Earlier same-day independent timing/rejection cycle **r4**:

| Command | Exit | Result |
| --- | ---: | --- |
| `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --workers=1 --reporter=list --output=test-results/timing-rejection` | **1** | **0 passed, 3 failed** — harness locators |
| `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --workers=1 --reporter=list --output=test-results/timing-rejection-r2` | **1** | **0 passed, 3 failed** — Bill heading copy; `Send` matched `Confirm and send` |
| `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --workers=1 --reporter=list --output=test-results/timing-rejection-r3` | **1** | **0 passed, 3 failed** — **56** bar-task `menuItemId`; **57** and **58** product assertions |
| `$env:PW_CHANNEL='msedge'; npm test --prefix e2e -- timing-rejection.spec.ts --workers=1 --reporter=list --output=test-results/timing-rejection-r4` | **1** | **1 passed, 2 failed, 0 skipped** of 3 — **56** passed; **57** and **58** failed |

Earlier same-day independent Playwright after QA-04/QA-05:

| Command | Exit | Result |
| --- | ---: | --- |
| Isolated rerun of scenario **29** | **0** | **1 passed** |
| Isolated rerun of scenario **44** | **0** | **1 passed** |
| `$env:PW_CHANNEL='msedge'; npm run test:e2e` | **0** | **52 passed, 0 failed, 0 skipped** of 52 |

Earlier same-day independent non-Playwright, not re-run after this uncommitted tree:

| Command | Exit | Result |
| --- | ---: | --- |
| `npm run typecheck` | **0** | Passed |
| `npm run lint` | **0** | Passed |
| `npm run test:contracts` | **0** | **110 passed, 0 failed** |
| `npm run test:frontend` | **0** | **216 passed, 0 failed** |
| `npm run test:integration` | **0** | Security **51/51**; functions **401/401** on Firestore **8180** |

## Local evidence

This cycle: `e2e/test-results/timing-rejection-qa-retest/`, `e2e/test-results/timing-rejection-qa-retest-chat-recapture/`, `docs/qa/captures/timing-rejection/`.

[Guide](AUTOMATION_GUIDE.md) · [Defects](DEFECT_LOG.md) · [Manual coverage](MANUAL_QA_CHECKLIST.md)

## Historical run ledger

Earlier same-day independent Playwright retest of QA-04 and QA-05: isolated **29** pass, isolated **44** pass, full e2e **52/52**. Timing/rejection **r4** recorded **1/3**. Those counts are prior evidence only. This independent retest recorded **3/3** on scenarios **56–58**.

Do not add historical counts to this run.
