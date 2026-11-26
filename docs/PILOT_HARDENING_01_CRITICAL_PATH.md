# Pilot Hardening 01 - Guest Turn Critical Path

## Scope
This change addresses the first latency hardening item without changing translation policy or introducing the menu fast path.

## Changes
- Added per-turn latency metrics persisted on `conversationSessions/{sessionId}/agentRuns/{runId}.latency`:
  - `localizationMs`
  - `claimMs`
  - `contextLoadMs`
  - `providerMs`
  - `applyMs`
  - `totalTurnMs`
  - `otherMs`
- Localization and agent-run claiming now execute concurrently because they are independent operations.
- Removed the redundant post-claim session read used only to validate the device actor.
- The authoritative `deviceId` read inside the claim transaction is returned as `expectedDeviceId` and used for the same fail-closed identity validation.
- Fallback/recovery apply latency is accumulated into `applyMs`.

## Safety / edge cases covered
- Matching paired device is accepted.
- Mismatched device is rejected.
- Missing actor/device identity fails closed.
- Localization and claim are proven to start concurrently.
- Localization failure propagates safely.
- Stage timing is captured on success and exception.
- Repeated work in the same stage accumulates rather than overwrites timing.
- Non-monotonic clock deltas are clamped to zero.

## Validation
- 61 runnable Functions unit/regression tests pass.
- JavaScript syntax checks pass.
- Two pre-existing Firebase-dependent suites could not be validated in this environment because the interrupted dependency installation left `firebase-admin` incomplete. This is an environment/package-install issue, not an assertion failure introduced by this change.

## Expected latency effect
The pre-provider critical path changes from serial localization + claim + identity session read to concurrent localization/claim with no extra identity read. Actual production milliseconds should be read from the new per-run `latency` object after deployment/emulator execution with real Firebase/provider calls.
