# V1.2 pilot decision — 2026-12-19

**CONDITIONAL GO** for continued local candidate work. **NO GO for a live restaurant pilot.**

Independent Playwright re-run on this uncommitted build (sequential repo-root commands, Edge, shared **8080** stack not reset, port **8180** unused):

| Check | Exit | Evidence |
| --- | ---: | --- |
| `$env:PW_CHANNEL='msedge'; npm run test:e2e` | **1** | **50 passed, 2 failed** of 52 |
| Isolated rerun of scenario **29** | **1** | Failed again with the same offline-alert assertion |
| Isolated rerun of scenario **44** | **1** | Failed again; `get_order_draft` succeeded while `voiceEnabled` was unset |
| `$env:PW_CHANNEL='msedge'; npm run test:accessibility` | **0** | **12/12** |
| `$env:PW_CHANNEL='msedge'; npm run test:visual` | **0** | **12/12** |

Latest distinct Playwright result after allowed reruns: **74/76**. First e2e pass was not clean.

Prior independent non-Playwright evidence from earlier the same day (not re-run in this cycle): typecheck **0**, lint **0**, contracts **110/110**, frontend **216/216**, integration security **51/51** and functions **401/401**.

Live pilot remains blocked:

1. Build is uncommitted. Independent e2e on this tree failed **29** (station offline banner remained after reconnect) and **44** (voice tools allowed when `voiceEnabled` is unset). Both failures reproduced on one isolated rerun.
2. Manual checklist unsigned: physical phones/tablets, QR/NFC, screen reader, speech/mute/fallback, report export reconciliation.
3. No requirements traceability marked **VERIFIED**; automation does not replace signed manual pilot checklist.
4. Voice evidence is tool/transcript simulation, not microphone recognition. Scenario **44** did not reach the “Add hummus” assertion on this run.
5. Seating **0/4** after two joins remains an unconfirmed occupancy/refresh observation from an earlier capture.
6. Hosting build and standalone security/functions commands were not re-run in this Playwright cycle.

Positive independent evidence this cycle: accessibility **12/12** exit **0**, visual **12/12** exit **0**, and **50** functional journeys including walking-skeleton, payment **38**, and clearing **01/36/37/47/48**. Shared **8080** demo stack was not reset. Chat replies remain stubbed; no live providers or real transactions.

Use the [manual checklist](MANUAL_QA_CHECKLIST.md) before any live service.
