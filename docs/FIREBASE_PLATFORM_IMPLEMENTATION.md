# Firebase Control Platform — Implementation Handoff

Date: 22 July 2026

> **17 August 2026 update:** the Phase 2 conversation UI and server-side Agent Gateway are now implemented. The AI model provider itself remains disabled. See `docs/PHASE2_CONVERSATION_FOUNDATION.md`.

## Delivered scope

- Unified Firebase Authentication login for Platform Admin, Restaurant Owner, and Shift Manager.
- Role-based landing behavior.
- Platform Admin dashboard with access to all restaurants.
- Restaurant Owner dashboard restricted to assigned restaurants.
- Restaurant, branch, table, virtual-device, and user creation.
- User activation/deactivation.
- Device enable/disable, TEST, RESET, heartbeat, and explicit device pairing.
- A paired device uses its own Firebase Auth identity; it does not inherit an Admin/Owner session. The browser virtual-device simulator is not part of the platform.
- Admin/Owner approval binds a device Auth UID to exactly one `devices/{deviceId}` document before operational access is granted.
- Branch live queue available to admins, owners, and the assigned shift manager.
- Multi-restaurant fields added to the active Firestore model.
- Atomic Firestore batches for request creation, status history, and device heartbeat updates.
- Firestore rules for tenant isolation, immutable request identity, and legal status transitions.
- Safe Firebase Admin bootstrap; the temporary open-rules seed flow was removed.
- Default manager password and device secret removed from frontend source and build output.
- Restaurant context for future recommendations: concept, cuisines, audience, atmosphere, languages, currency, and operating mode.
- Menu/category/dish administration with ingredients, allergens, dietary tags, preparation times, availability, and modifiers.
- Branch operating hours, kitchen state, current wait estimate, and ordering pause controls.
- Branch-specific dish availability/preparation overrides, including shift-manager sold-out control within the assigned branch.
- Live conversation sessions/messages, Device AI Waiter chat, Manager Conversations screen, structured summary contract, and server-side Agent Gateway for a later text AI and voice channel.
- Internal order lifecycle through served state with immutable price snapshots, mandatory explicit guest confirmation, and atomic transition audit history.
- Nullable Tabit mapping fields without any current Tabit transmission.

## Verification evidence

The earlier Firebase baseline had recorded successful local type checks, frontend tests, hosting builds, credential scans, and JSON/bootstrap syntax checks. The current Phase 1 hardening pass changes the data contracts, UI, queries, rules, and security tests, so those earlier results must not be treated as verification of this updated artifact.

For this updated artifact:

- modified TypeScript/TSX files were syntax-checked with the TypeScript compiler API;
- `scripts/seed-firestore.mjs` passed Node syntax checking;
- `firebase.json` and `firestore.indexes.json` parsed successfully;
- Firestore rule delimiters were checked locally;
- security tests were extended for device enrollment, branch-scoped manager queries, branch operations, branch-menu isolation, menu numeric validation, and atomic order-history enforcement.

A full workspace typecheck/test/emulator run could not be completed in the artifact environment because the available `node_modules` tree is incomplete (`vitest/globals` is missing). Run the normal typecheck, frontend, security-emulator, and hosting-build commands on a clean install before deployment.

See `docs/PHASE1_FOUNDATION_HARDENING.md` for the current hardening scope.

## Deployment gate

Before deployment:

1. Review `.firebaserc` and confirm the Firebase project ID.
2. Enable Email/Password and Anonymous providers in Firebase Authentication.
3. Fill `.env` with Firebase web configuration and unique bootstrap credentials.
4. Authenticate Firebase Admin locally.
5. Run the non-destructive bootstrap with `npm run seed:firestore`.
6. If legacy data needs cleanup, use a separate reviewed migration scoped to explicit document IDs or a single restaurant; do not use the bootstrap for deletion.
7. Run `npm run test:security` with JDK 21.
8. Deploy Firestore rules/indexes, then Cloud Functions, then Hosting.
9. Verify all three roles with separate browser profiles.

No deployment or remote data reset was performed while preparing this version.

## Deliberate next-phase boundary

This release now provides the text conversation UI and trusted server-side Agent Gateway, but it does not yet call an AI model, capture voice, or submit to Tabit. The intended sequence is to connect the model provider to the existing Agent Gateway, stabilize text AI, then add voice over the same message pipeline, and finally a server-side Tabit adapter. Missing allergen data must never be treated as proof that a dish is safe.

## Known boundary

The conversation Agent Gateway is deployed as a 2nd-generation Cloud Function, so the Firebase project must support Cloud Functions deployment. Staff Auth accounts are still created from a secondary client Auth instance and receive application access only after an authorized Firestore `users` profile is written. Table devices use isolated anonymous Auth identities plus an Admin/Owner approval step. Web clients initialize Firebase App Check and callable Functions enforce attestation outside the emulator. Before public hardware rollout, anonymous enrollment should still be replaced with stronger provisioning (for example a backend-issued custom token or one-time secret).
