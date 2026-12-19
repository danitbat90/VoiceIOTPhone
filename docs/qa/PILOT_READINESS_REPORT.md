# V1.2 pilot decision — 2026-12-19

**CONDITIONAL GO** for continued local candidate work. **NO GO for a live restaurant pilot.**

Independent QA retest after coordinator reports of QA-04 and QA-05 fixes. Those claims were not used as evidence. Sequential repo-root commands, Edge, shared **8080** stack not reset, port **8180** unused. Application commit tested: `c073f41`. Independent QA did not commit, push, deploy, or reset. This cycle updated QA documents only.

| Check | Exit | Evidence |
| --- | ---: | --- |
| Isolated rerun of scenario **29** | **0** | **1 passed, 0 failed** (9.3s) |
| Isolated rerun of scenario **44** | **0** | **1 passed, 0 failed** (5.3s) |
| `$env:PW_CHANNEL='msedge'; npm run test:e2e` | **0** | **52 passed, 0 failed, 0 skipped** of 52 (3.3m) |

Latest distinct functional Playwright result this cycle: **52/52**. First isolated reruns of **29** and **44** were clean, so the full suite was executed and was also clean.

Accessibility **12/12** and visual **12/12** remain earlier same-day independent evidence. They were not re-run in this cycle.

Prior independent non-Playwright evidence from earlier the same day (not re-run in this cycle): typecheck **0**, lint **0**, contracts **110/110**, frontend **216/216**, integration security **51/51** and functions **401/401**.

Live pilot remains blocked:

1. Manual checklist unsigned: physical phones/tablets, QR/NFC, screen reader, speech/mute/fallback, report export reconciliation.
2. No requirements traceability marked **VERIFIED**; automation does not replace signed manual pilot checklist.
3. Voice evidence is tool/transcript simulation, not microphone recognition. Scenario **44** now reaches “Add hummus” on the current default-on assertion, still without live speech.
4. Seating **0/4** after two joins remains an unconfirmed occupancy/refresh observation from an earlier capture.
5. Hosting build, accessibility, visual, and standalone security/functions commands were not re-run in this cycle.
6. Typecheck, lint, contracts, frontend, and integration were not re-run after `c073f41`.

Positive independent evidence this cycle: isolated **29** exit **0**, isolated **44** exit **0**, full functional e2e **52/52** exit **0**, including walking-skeleton, payment **38**, clearing **01/36/37/47/48**, and the previously failing reconnect and voice journeys. Shared **8080** demo stack was not reset. Chat replies remain stubbed; no live providers or real transactions.

QA-04 and QA-05 are closed on this independent retest. That closure does not make the live pilot ready.

Use the [manual checklist](MANUAL_QA_CHECKLIST.md) before any live service.
