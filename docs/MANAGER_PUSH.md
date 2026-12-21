# Manager phone alerts (R62)

The manager PWA includes an optional Web Push worker and a scheduled Functions dispatcher.
In-app incidents remain active independent of push configuration. No real push was sent during development.

## Configuration before a device trial

- Configure Firebase Cloud Messaging Web Push credentials for the intended test project.
- Set the public web push VAPID key in the frontend environment: VITE_FIREBASE_WEB_PUSH_VAPID_KEY.
- Set GAIA_MANAGER_PUSH_ENABLED=true for Functions only when an authorized test environment is ready. Default is off; the emulator does not send.
- Serve the manager build at /manager/ on HTTPS. On a supported mobile browser, install the PWA if the platform requires it, sign in as an active shift manager, and explicitly enable phone alerts.
- Do not use the production project for development tests.

A subscription is scoped to one user and branch, includes a per-binding nonce that rejects delayed notifications after account/branch re-binding, renewed during active use, and expires after 16 hours. Signing out or disabling alerts removes the local worker marker and attempts server revocation. The worker does not cache authenticated pages. The message contains only category, table or station context, opaque identifiers, and a link; no guest name, order details, allergy text, or balance. Current role is rechecked before dispatch. Resolved incidents stop appearing. The dispatcher deduplicates unresolved event keys and retries transient failures.

## Remaining acceptance

Verify real delivery, permission rejection, sign-out and branch change, resolved incidents, multiple devices, deep links, scope rules, retries and platform differences with a test Firebase project and physical devices. Configured reminder emits at each unresolved interval, coalescing missed intervals to the current occurrence. It does not replay expired earlier occurrences. A push provider error must not block local manager work.
