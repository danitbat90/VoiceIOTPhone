# QA-23 · Owner cannot save the PayPlus toggle

**Status** Open · **Priority** P1 · **Requirements** R41, R42, R81

The owner can select **PayPlus card** in Settings, but saving fails. The guest never sees the enabled payment option because the restaurant flag remains unset.

## Reproduction

Local Edge Playwright on `fe30210` plus local changes, using the demo Firebase Auth, Firestore and Functions emulators. Use a fresh synthetic sandbox restaurant with a unique `qa-q-<uuid>` ID matching `PAYPLUS_RESTAURANT_ID`, `PAYPLUS_MODE=sandbox` and a dummy `PAYPLUS_PAGE_UID`. No live provider credentials are needed.

1. Run the owner journey in [qa-23.spec.ts](../../e2e/tests/qa-23.spec.ts). The test opens a table with a balance and verifies cash is available while the PayPlus flag is unset.
2. Sign in as the restaurant owner, open **Settings**, select **PayPlus card** and click **Save**.
3. Inspect the Settings alert and the value of `restaurants/{restaurantId}.payplusPaymentsEnabled`.

## Expected and observed

| Expected | Observed |
|---|---|
| The owner saves the flag and the guest sees the sandbox card option alongside cash. | Firestore rejects the restaurant update with `PERMISSION_DENIED`. The flag remains unset. |
| The full settings form completes within the Firestore rules evaluation budget. | The error reports the 1,000-expression limit at [firestore.rules](../../firestore.rules) near line 374. |

The failure occurs on the full form submitted by [AdminSettings.tsx](../../apps/manager-console/src/AdminSettings.tsx) through [updateRestaurantProfile](../../packages/firebase-data/src/management.ts). The exact expression or combination of validators responsible remains to be isolated.

## Verification evidence

- Two Edge journeys passed. Cash settled without PayPlus configuration. With controlled flag changes, the sandbox card appeared when enabled, disappeared when disabled, and cash still settled. Direct checkout was rejected while disabled.
- Three synthetic backend checks passed in [phoneFloor.test.js](../../functions/phoneFloor.test.js).
- The owner Settings journey failed. Controlled flag changes establish guest behavior independently of the failing owner save.

## Closure criteria

The owner must be able to save both ON and OFF through the actual Settings form. Verify the saved flags, guest payment options, independent cash settlement and direct checkout rejection while OFF. Run focused rules tests covering the full settings payload, invalid fields and unauthorized writes. Record the passing owner browser run before marking QA-23 passed.

[Defect log](DEFECT_LOG.md) · [Cursor fix prompt](QA-23-Cursor-prompt.md) · [Audit backlog](../audit/GAIA_V1.2_AUDIT_BACKLOG.md)
