# Phase 1 Completion Status

Date: 17 August 2026

> **Update:** Phase 2 conversation foundation has now been implemented on top of this completed Phase 1 baseline. See `docs/PHASE2_CONVERSATION_FOUNDATION.md`.

Phase 1 is now considered **foundation-complete for a controlled pilot**, subject to the deployment verification gate below.

## Completed foundation

### Tenant and identity security

- Restaurant, branch, table, device, service-request, conversation-session, menu, and order documents are scoped by restaurant/branch identity.
- Firestore Rules verify the Restaurant → Branch → Table identity chain on new operational documents instead of trusting client-supplied IDs.
- A Restaurant Owner cannot create a device or conversation that mixes another restaurant's branch/table IDs.
- Shift Manager queries are branch-scoped and do not rely on client-side filtering.
- Table devices use a separate Firebase Auth identity and explicit Admin/Owner pairing.
- Shift Managers cannot impersonate device heartbeats.
- The Firebase bootstrap is non-destructive: `RESET_FIRESTORE_DATA=true` aborts immediately and cannot wipe operational collections. Legacy cleanup must use a separate reviewed migration.

### Operational controls

- Restaurants have an `active` switch and a global `orderingEnabled` kill switch.
- Branches can be activated/deactivated and store `orderingEnabled`, kitchen status, current wait estimate, timezone, and weekly service hours.
- Tables can be activated/deactivated.
- New devices can be provisioned only against active tables in active branches.
- New orders are blocked by Rules when the restaurant/branch/table is inactive, restaurant/branch ordering is disabled, or the kitchen is `PAUSED`/`CLOSED`.

### Menu integrity

- Menus and categories can be enabled/disabled.
- Effective item availability respects menu status, category status, global item availability, branch item availability, and branch assignment.
- Items store price, ingredients, allergens, dietary/recommendation tags, preparation range, station/course metadata, aliases, portion size, and Tabit mapping placeholders.
- Branch-specific item settings support availability, preparation range, and additional delay.
- Modifier groups enforce valid selection ranges and required-group consistency.
- Menu-item category/menu relationships are validated by Rules.

### Requests and orders

- Service Request creation writes the parent request and immutable `history/created` event atomically.
- Every later Service Request status transition must write a matching immutable history event in the same transaction.
- The internal order lifecycle is:
  `DRAFT → PENDING_CONFIRMATION → CONFIRMED → SUBMITTED → ACCEPTED → PREPARING → READY → SERVED`.
- Controlled cancellation paths exist before preparation.
- Explicit guest confirmation is required before `CONFIRMED`.
- Every order creation/status transition has an immutable audit event linked by `lastTransitionId`.
- Audit timestamps use server timestamps and cannot be rewritten later.

### AI-ready contracts already present

- Restaurant context and language/currency settings.
- Structured menus, item aliases, allergens, modifiers, availability, and preparation context.
- `conversationSessions` with TEXT/VOICE channel contract and summary structure.
- `orderDrafts` with stable menu-item snapshots and lifecycle.
- Nullable Tabit mapping fields without any current Tabit transmission.

## Intentional Phase 2 boundary

The AI must **not** write directly to Firestore from the browser/device.

Phase 2 should start with a server-side AI orchestration/validation boundary that:

1. reloads canonical restaurant/branch/menu data;
2. verifies operational state and availability;
3. validates menu item IDs and quantities;
4. validates modifier IDs/selection rules;
5. recalculates canonical prices/totals;
6. commits only validated actions to the existing conversation/order contracts.

The current manual staff order UI is still a trusted-client pilot tool; its item/name/price snapshots are client-supplied. That is acceptable for Phase 1 staff testing but is not the trust model for AI.

## Non-blocking pilot notes

- Weekly hours are stored as structured context, but the live ordering gate is the explicit restaurant/branch active + ordering + kitchen state. If automatic schedule enforcement is desired, implement it in the Phase 2 server validator so the same rule is used by text and voice.
- Modifier-option availability is currently global within a modifier group; branch-specific modifier-option inventory can be added later if the pilot needs it.
- Web clients now use Firebase App Check and callable Functions enforce it outside the emulator. Production hardware should additionally use stronger provisioning (for example a backend-issued custom token/one-time provisioning secret); anonymous-auth + staff approval remains intended for a controlled pilot.

## Deployment verification gate

The artifact environment could not run the full workspace suite because its `node_modules` install is incomplete (`vitest/globals` is missing). Before deployment, run on a clean Node 20/22/24 environment:

```bash
npm install
npm run typecheck
npm run test:frontend
npm run test:security
VITE_FIREBASE_API_KEY=test-api-key npm run build:hosting
```

Firestore emulator security tests require JDK 21 in the current project setup.
