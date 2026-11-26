# Voice IoT Waiter

Firebase-only restaurant platform: staff manage restaurants and live service from a **Manager Console**, while tabletop **GAIA** devices handle guest text and live-voice conversations with a grounded AI waiter.

## Product surface

| Surface | Role |
|---|---|
| **Manager Console** | Platform Admin, Restaurant Owner, and Shift Manager — restaurants, branches, menus, devices, live queue, conversations, and AI knowledge |
| **Device Simulator** | Guest-facing GAIA tabletop UI (text + live voice), opened as a managed virtual device from the control platform |
| **Cloud Functions** | Trusted Agent Gateway — guest messages, voice turns, grounded menu/order tools, no client-side AI writes |

Conversation **close / table reset for the next guests** is a platform action (Manager Console → Conversations → Close conversation). Guests do not get a reset control on the device.

Shared visual language: warm **GAIA gold / paper** theme across the Manager Console and device presentation.

## Repository layout

```
apps/manager-console/     Staff control platform (Vite + React)
apps/device-simulator/    GAIA tabletop device UI (Vite + React)
packages/firebase-data/   Firestore contracts, subscriptions, management ops
packages/ai-providers/    Shared AI/voice provider types and adapters
packages/i18n/            Locale + theme helpers
functions/                Agent Gateway (2nd-gen Cloud Functions)
firestore.rules           Tenant isolation and write authorization
docs/                     Phase notes, ADRs, and pilot hardening guides
scripts/                  Local start, seed, deploy helpers
```

## Prerequisites

- **Node.js 22** (see `package.json` `engines`)
- **JDK 21** for Firestore emulator security tests
- Firebase CLI via the repo’s `firebase-tools` dependency
- A filled `.env` from `.env.example` (never commit real secrets)

Provider keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`) belong in Firebase Secret Manager (production) or `functions/.secret.local` (emulator). Never put them in `VITE_*` variables.

## Local development

1. Install dependencies:

```bash
npm run install:all
```

2. Copy and fill env:

```bash
cp .env.example .env
```

For local emulators set at least:

```env
VITE_USE_FIREBASE_EMULATORS=true
VITE_FIREBASE_PROJECT_ID=voiceiotwaiter
```

Plus the Firebase web config fields and optional seed user credentials from `.env.example`.

3. Start Auth, Firestore, Functions emulators, seed demo data when needed, and both Vite apps (Windows):

```bash
npm run start:app
```

Or: `.\scripts\start-app.cmd`

When ready:

| App | URL |
|---|---|
| Manager Console | http://localhost:5174/ |
| Device Simulator | http://localhost:5174/device/ |
| Emulator UI | http://127.0.0.1:4000/ |

Logs: `.run/logs/`.

### Useful scripts

```bash
npm run typecheck
npm run test:contracts
npm run test:frontend
npm run test:functions
npm run test:security
npm run bootstrap:emulator
npm run seed:firestore
```

Hosting build (with placeholder public keys for CI-style checks):

```bash
VITE_FIREBASE_API_KEY=test-api-key \
VITE_APP_CHECK_RECAPTCHA_ENTERPRISE_SITE_KEY=test-site-key \
npm run build:hosting
```

## Security & tenancy (non-negotiable)

- No credentials, temporary passwords, device secrets, `.env`, or service-account files in source or frontend bundles.
- Every restaurant-owned document includes `restaurantId`; branch-owned documents include `branchId`.
- UI hiding is not authorization — update `firestore.rules` and security tests with every access change.
- Restaurant owners never cross tenants; shift managers are limited to one branch.
- Service-request identity fields are immutable after creation; status/history writes use atomic batches/transactions.
- Do not use temporary open Firestore rules for seeds or migrations.
- Do not deploy or reset Firebase data without explicit approval and a verified project target.

## Deploy (high level)

Deploying 2nd-generation Cloud Functions requires the Firebase **Blaze** plan.

1. Confirm the Firebase project (`.firebaserc` / `FIREBASE_PROJECT_ID`).
2. Enable Email/Password and Anonymous Auth providers.
3. Bind secrets, then deploy rules/indexes, functions, and hosting via the `npm run deploy:*` scripts (see `functions/README.md` and `docs/FIREBASE_PLATFORM_IMPLEMENTATION.md`).

## Further reading

- `docs/PRODUCT.md` — product purpose for non-technical readers (Hebrew + English)
- `docs/FIREBASE_PLATFORM_IMPLEMENTATION.md` — control platform handoff
- `docs/PHASE2_CONVERSATION_FOUNDATION.md` — conversation model
- `docs/PHASE2_AI_WAITER_HYBRID_RAG.md` — grounded AI / anti-hallucination
- `docs/PHASE2_GEMINI_FREE_TIER.md` — Gemini flash-lite pilot
- `docs/NATIVE_LIVE_VOICE_MODE.md` — live voice mode
- `functions/README.md` — Agent Gateway behavior
- `CLAUDE.md` — agent working rules for this repo
