# Local automation guide

Use Node 22, installed workspace dependencies, `npm install --prefix e2e` and local Edge. Start only with the preconfigured demo stack: hub 4400, Auth 9099, Firestore 8080, Functions 5001, manager 5174, guest 5175. All must be on `127.0.0.1` for `demo-voice-iot-waiter`. No reset, deployment, live provider or destructive suite is part of these commands.

```powershell
$env:PW_CHANNEL='msedge'
npm test --prefix e2e -- --list
npm test --prefix e2e -- ordering.spec.ts floor.spec.ts payment.spec.ts resilience.spec.ts corrections.spec.ts --workers=1 --reporter=list --output=test-results/functional
npm test --prefix e2e -- visual.spec.ts accessibility.spec.ts --workers=1 --reporter=list --output=test-results/layout-replay
npm test --prefix e2e -- --grep '06 R|07 R|08 R|09 R' --workers=1 --output=test-results/timing
npm test --prefix e2e -- timing-rejection.spec.ts --workers=1 --reporter=list --output=test-results/timing-rejection
npx tsc --noEmit --strict --target es2022 --module node16 --moduleResolution node16 --skipLibCheck (Get-ChildItem e2e/tests/*.ts).FullName
```

Run one command at a time. Playwright replaces the chosen output directory; pick a fresh suffix to preserve evidence. `node e2e/preserve-baseline.mjs` is a **one-time** copy from original smoke result folders to `.run/before`; already done, refuses overwrite. Do not run a bare suite if prior results matter.

## Fixture contract

Import `test, expect` from `../fixtures`. `test.use({ dishes: ["starter", "drink"] })` limits menu-trigger load; omit for the default seven-dish menu. Optional `tea` is a second non-alcohol drink for per-drink timing journeys and is not in the default venue. `test.use({ extraTable: true })` seeds a second FREE table `14` in the same branch for move-table journeys; the default venue still has only table `12`. Each `gaia` owns a new scoped venue with kitchen/bar and demo/cash. `gaia.actor("manager" | "owner")` or `gaia.actor()` returns an authenticated callable client. `open`, `visit`, `diner`, `line`, `task`, `stationActor`, `deliver`, `collect` in `journey.ts` handle repeated flows. `gaia.scan(locale?, theme?)`, `join(page, name, language?)`, `staff(role?)`, `station(mode)` use independent browser contexts. `gaia.rows(collection)` scopes observations. Avoid unscoped reads/writes.

The fixture checks emulator hosts and both Vite configurations before setup, restricts browser traffic, disables AI, creates random accounts in memory and removes only its tenant and tracked accounts. No saved login state. A timeout during menu-trigger cleanup is an infrastructure failure: inspect only that run's IDs for late markers, never clear collections. Do not interrupt teardown.

`gaia.capture(page, label)` writes masked PNGs. Failure PNGs and post-login/pairing traces are best effort for browser flows, not SDK-only cases. Keep traces local: images and URLs may contain synthetic identifiers. Share reviewed masked PNGs only. Chat uses a local stub; voice uses transcript/tool calls, not microphone or network inference.

Rendered timing and rejection journeys live in `e2e/tests/timing-rejection.spec.ts`. They open the table and reject from the manager UI, join from the guest phone, and copy masked captures to `docs/qa/captures/timing-rejection/`.
