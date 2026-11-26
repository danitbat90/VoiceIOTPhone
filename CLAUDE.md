# CLAUDE.md — Voice IoT Waiter Firebase Platform

## Active architecture

The active product is Firebase-only:

- `apps/manager-console` — unified login, Platform Admin, Restaurant Owner, and Shift Manager UI.
- `apps/guest-web` — guest phone UI at `/g/:publicToken` for anonymous table join, branch menu, and the menu assistant.
- `apps/device-simulator` — managed virtual device opened from the control platform.
- `packages/firebase-data` — Firestore contracts, transactions, subscriptions, and management operations.
- `firestore.rules` — source of truth for tenant isolation and write authorization.
- Firebase Authentication, Firestore, and Hosting; deploying 2nd-generation
  Cloud Functions requires the Blaze plan.

There is no separate API server or SQL database in this repository. Authentication, data, and trusted server logic stay in Firebase Authentication, Firestore, and Cloud Functions.

## Non-negotiable rules

- Never add credentials, temporary passwords, device secrets, `.env`, or service-account files to source or frontend bundles.
- Every restaurant-owned document must include `restaurantId`; branch-owned documents must include `branchId`.
- UI hiding is not authorization. Update `firestore.rules` and security tests with every access change.
- A restaurant owner must never read or write another restaurant's data.
- A shift manager is restricted to one branch.
- Service-request identity fields are immutable after creation.
- Status updates and history writes use atomic Firestore batches/transactions.
- Do not use temporary open Firestore rules for seeds or migrations.
- Do not deploy or reset Firebase data without explicit approval and a verified project target.

## Verification

```bash
npm run install:all
npm run typecheck
npm run test:contracts
npm run test:frontend
npm run test:functions
npm run test:security
VITE_FIREBASE_API_KEY=test-api-key VITE_APP_CHECK_RECAPTCHA_ENTERPRISE_SITE_KEY=test-site-key npm run build:hosting
```

Use Node.js 22. Firestore emulator tests require JDK 21.
