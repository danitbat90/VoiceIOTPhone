# GAIA V1.2 execution state

Branch `feature/gaia-v1.2-product-completion`, clean starting point `5042fca`, manifest 0.1.0. Local only. No push, deploy, production data or reset. Node 22.23.2, JDK 21. Existing localhost demo-voice-iot-waiter stack (Auth 9099, Functions 5001, Firestore 8080, Vite 5174/5175); disposable rules/Functions suites exclusively on 8180. Edge via PW_CHANNEL=msedge. Never log credentials or commit traces.

Phase: implementation following parallel reviews. PM extracted 80 rows (79 in scope); master backlog 200 remaining points. Sequence A/B/M → C/D/H → E/F/G → I/J/K/L → N/O/P; QA Q runs throughout. No business acceptance yet. Course drinks follow Ready of the exact guest/order/course; eligible food routes immediately. Unresolved holds are visible, never payable and block settlement.

Baseline QA: contracts 106, frontend 152, rules 45, table subset 69 passed. Functions 362 passed/1 lock timeout, serial rerun 363 passed. Browser 2 passed/2 failed (owner list, phone defaults); designer inspected 13 Edge captures and withheld acceptance. Typecheck failed Element.click, lint 6 errors/4 warnings. See matrix and backlog for active defects. QA NO GO.

Checkpoint `57556a4`: baseline inventory and QA fixtures. First implementation wave: A/B/C/D/E/F/G/H/N/P partial, Q automation added. QA reruns across changing builds: 72/74 including owner setup, locale, timings and settlement. Confirmed failures: mixed cash/demo dish reporting (38), English voice imperative (44). Shared checkout needs client integration; clearing must bind the visit. Do not count mixed runs as a release pass.

`bd417a1` first implementation; `4ae7ff1` QA harness. Second wave: developer targeted fixes for QA 38/44, exact Ready/Done transactions and recall, scoped clearing and moves, payment share selection. Added clearing marker rules, report indexes and language on join. First combined integration during edits failed (344 passed, five failures: translated allergen key parsing, old course expectation, seating module mid-edit, two stale role fixtures). Production build passed with chunk warning. Designer inspected 68 captures covering 18 states, accepted specific entry/checkout/layout improvements; allergen clipping, composer, preview theme and manager map remain.

Next: integrate shared draft server contract, align QA clear calls with required visit ID, finish operational gaps and rerun stable checks. At 100 independently accepted points run regression and issue milestone; not yet reached.
