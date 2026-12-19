# GAIA V1.2 execution state

Branch `feature/gaia-v1.2-product-completion`, starting point `5042fca`, last local commit `c073f41`. QA report updates after that commit are uncommitted. Local only. No push, deploy, production data or reset. Node 22, JDK 21. Shared demo stack: Auth 9099, Functions 5001, Firestore 8080, Vite 5174/5175. Isolated rules/Functions suites use 8180. Edge via `PW_CHANNEL=msedge`. Never log credentials or commit traces.

Phase: PM withheld every package. Independently accepted points remain 0/100. Designer accepted the latest timing/rejection captures. Independent QA retest of that guest package is still running. Parallel packages continue for Kitchen/Bar, Runners/Hostess, Manager/Admin, and Payments/Reporting. The 50% milestone is not reached. No requirement is VERIFIED. Work stays on `feature/gaia-v1.2-product-completion`; no merge to main, push, or deploy.

## This wave

Implemented, unverified: shared drafts and allocations, four-state stock, remakes/complaints/corrections, seating move, catalog save-time translation cache, guest shortcut un-gating, join theme, station moved-from/remake pins, voice default on unless `voiceEnabled === false`, guest category names from cached translations.

Coordinator checks on the current tree: typecheck passed; contracts 110; guest-web 109 after the category-name test; manager-console 107. Isolated integration after voice-default: security 51/51, functions 401/401, exit 0. Visual recapture 12/12. French/Arabic/Russian/Spanish menus now show cached category and dish names.

Independent QA previously failed integration on `menuCatalog.rules.test.ts` port 0; that guard now reads `FIRESTORE_EMULATOR_HOST` and refuses 8080. Independent retest of the current tree: typecheck and lint exit 0; contracts 110; frontend 216; integration security 51/51 and functions 401/401 on 8180. Playwright was not re-run in that cycle. Later coordinator lint is clean after `locale` hook deps. Visual recapture after the 320 Add fix passed 12/12. Designer accepted that guest suite. QA recommendation remains CONDITIONAL GO for local work and NO GO for a live pilot.

## Next

Next: finish guest timing/rejection fixes and the four parallel packages, then targeted QA and visual review per package. Remaining guest work after the current fixes: R12 chat retention, R09 leftover strings, spoken timing. Do not issue `MILESTONE_50_PERCENT.md` until 100 points are independently accepted.
