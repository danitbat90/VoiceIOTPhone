# GAIA V1.2 execution state

Branch `feature/gaia-v1.2-product-completion`, starting point `5042fca`, last local commit `1874086`. Current wave is uncommitted. Local only. No push, deploy, production data or reset. Node 22, JDK 21. Shared demo stack: Auth 9099, Functions 5001, Firestore 8080, Vite 5174/5175. Isolated rules/Functions suites use 8180. Edge via `PW_CHANNEL=msedge`. Never log credentials or commit traces.

Phase: third implementation wave plus localization and voice-default follow-up. Independent QA of the five repo-root commands passed. Designer accepted the 12-viewport guest recapture. PM withheld business acceptance: independently accepted points remain 0/100 because Playwright journeys were not independently re-run on this tree. The 50% milestone is not reached. No requirement is VERIFIED.

## This wave

Implemented, unverified: shared drafts and allocations, four-state stock, remakes/complaints/corrections, seating move, catalog save-time translation cache, guest shortcut un-gating, join theme, station moved-from/remake pins, voice default on unless `voiceEnabled === false`, guest category names from cached translations.

Coordinator checks on the current tree: typecheck passed; contracts 110; guest-web 109 after the category-name test; manager-console 107. Isolated integration after voice-default: security 51/51, functions 401/401, exit 0. Visual recapture 12/12. French/Arabic/Russian/Spanish menus now show cached category and dish names.

Independent QA previously failed integration on `menuCatalog.rules.test.ts` port 0; that guard now reads `FIRESTORE_EMULATOR_HOST` and refuses 8080. Independent retest of the current tree: typecheck and lint exit 0; contracts 110; frontend 216; integration security 51/51 and functions 401/401 on 8180. Playwright was not re-run in that cycle. Later coordinator lint is clean after `locale` hook deps. Visual recapture after the 320 Add fix passed 12/12. Designer accepted that guest suite. QA recommendation remains CONDITIONAL GO for local work and NO GO for a live pilot.

## Next

Independent Playwright on this tree: e2e 50 passed / 2 failed; accessibility 12/12; visual 12/12. Coordinator fixed station reconnect (QA-04) and aligned scenario 44 with voice default-on (QA-05). Independent QA retest of those journeys is in progress. Do not issue `MILESTONE_50_PERCENT.md` until 100 points are independently accepted.
