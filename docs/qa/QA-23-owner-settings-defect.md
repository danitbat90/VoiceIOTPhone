# QA-23 · Owner cannot save the PayPlus toggle

**Status** Closed · **Priority** P1 · **Requirements** R41, R42, R81

The owner can select **PayPlus card** in Settings and save. The guest sees the enabled payment option after the restaurant flag is stored.

## Reproduction

Local Edge Playwright on `fe30210` plus local changes, using the demo Firebase Auth, Firestore and Functions emulators. Use a fresh synthetic sandbox restaurant with a unique `qa-q-<uuid>` ID matching `PAYPLUS_RESTAURANT_ID`, `PAYPLUS_MODE=sandbox` and a dummy `PAYPLUS_PAGE_UID`. No live provider credentials are needed.

1. Run the owner journey in [qa-23.spec.ts](../../e2e/tests/qa-23.spec.ts). The test opens a table with a balance and verifies cash is available while the PayPlus flag is unset.
2. Sign in as the restaurant owner, open **Settings**, select **PayPlus card** and click **Save**.
3. Inspect the Settings alert and the value of `restaurants/{restaurantId}.payplusPaymentsEnabled`.

## Expected and observed

| Expected | Observed after the fix |
|---|---|
| The owner saves the flag and the guest sees the sandbox card option alongside cash. | The owner Settings form saved ON and OFF. The guest saw the sandbox card only while the flag was true. |
| The full settings form completes within the Firestore rules evaluation budget. | The full owner save stayed inside the 1,000-expression limit. |

The original failure occurred on the full form submitted by [AdminSettings.tsx](../../apps/manager-console/src/AdminSettings.tsx) through [updateRestaurantProfile](../../packages/firebase-data/src/management.ts). Restaurant updates revalidated every field on the merged document, then repeated profile reads for authorization. That combination exhausted the Firestore 1,000-expression budget at the restaurant update rule.

## Cause and fix

`validRestaurantData` ran on every restaurant update, including nested timers, shift hours, service routes, buttons and restaurant information. After that succeeded, `isAdmin()` and `ownsRestaurant()` each loaded the caller profile again, and `diff().affectedKeys()` ran three times. The full Settings payload pushed evaluation over 1,000 expressions, so Firestore returned `PERMISSION_DENIED` and left `payplusPaymentsEnabled` unset.

Updates now validate only changed fields and their dependents, compute affected keys once, and authorize the writer from a single profile read. Creates still use full `validRestaurantData`. Tenant isolation, owner authorization, the field allowlist, type checks and protected-field restrictions remain in place.

## Verification evidence

- Focused Firestore rules: 62 passed, including the full owner Settings payload, ON and OFF, malformed nested values, protected `ownerIds`, shift-manager writes and cross-tenant writes.
- Synthetic PayPlus backend checks: 11 passed in `functions/phoneFloor.test.js` and `functions/payments/payplus.test.js`.
- Edge Playwright `e2e/tests/qa-23.spec.ts`: 3 passed. Cash settled with no PayPlus configuration. The owner form saved ON and OFF. The guest saw the sandbox card only when enabled. Direct checkout was rejected while disabled. Cash remained available and settled.

## Closure criteria

The owner saved both ON and OFF through the actual Settings form. Saved flags, guest payment options, independent cash settlement and direct checkout rejection while OFF were verified. Focused rules tests covered the full settings payload, invalid fields and unauthorized writes. The passing owner browser run is recorded above.

[Defect log](DEFECT_LOG.md) · [Cursor fix prompt](QA-23-Cursor-prompt.md) · [Audit backlog](../audit/GAIA_V1.2_AUDIT_BACKLOG.md)
