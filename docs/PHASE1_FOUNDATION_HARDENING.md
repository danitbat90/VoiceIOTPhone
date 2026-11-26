# Phase 1 Foundation Hardening

Date: 17 August 2026

This pass closes the remaining high-priority platform gaps before the AI layer is introduced.

## Branch operations

Branches now store deterministic operational context needed by a future ordering agent:

- `orderingEnabled`
- `kitchenStatus`: `OPEN | BUSY | PAUSED | CLOSED`
- `estimatedWaitMinutes`
- structured `weeklyHours` with one pilot service window per day

Restaurant owners/admins can edit these values from the control platform. Shift managers can edit only operational fields for their assigned branch.

## Branch-scoped menu availability

`menuItemBranchSettings` is now active platform behavior instead of a dormant schema:

- branch-specific availability;
- branch-specific preparation minimum/maximum;
- additional kitchen delay;
- owner/admin controls in the menu screen;
- shift-manager sold-out controls in the branch operations screen.

Global item availability still acts as a hard upper bound: a shift manager cannot make a globally disabled item available.

## Shift-manager query isolation

The shift-manager screen no longer subscribes to restaurant-wide tables/devices and filters them in the browser. It uses branch-scoped Firestore queries so Security Rules can prove that every returned document belongs to the manager's assigned branch.

## Order lifecycle and audit

The internal pilot state machine is now:

`DRAFT → PENDING_CONFIRMATION → CONFIRMED → SUBMITTED → ACCEPTED → PREPARING → READY → SERVED`

Cancellation is permitted before preparation according to the domain state machine.

Every order creation/status transition generates an immutable `orderDrafts/{orderId}/history/{transitionId}` event. The parent order stores `lastTransitionId`, and Firestore Rules require the matching history document to exist in the same atomic batch. This prevents a normal client from changing an order status without also creating its audit event.

## Rule validation hardening

Rules now reject invalid updates such as:

- negative menu prices;
- negative preparation times;
- preparation maximum below minimum;
- invalid modifier min/max ranges;
- invalid branch wait time or kitchen status;
- cross-branch branch-menu changes;
- order status changes without matching audit history.

## Remaining intentional boundary before Phase 2

Manual order creation is still performed by authenticated restaurant staff in the client application. The order stores price/name snapshots supplied by that trusted staff client. Before an AI agent is allowed to create or modify orders, the AI path must use a server-side orchestration/validation layer that re-reads canonical menu data and validates item IDs, availability, modifiers, quantities, and prices before committing an order action.

That validation boundary belongs at the start of Phase 2 and should not be implemented as direct AI-to-Firestore writes.

## Additional completion hardening

The final Phase 1 pass also adds:

- atomic Service Request audit enforcement (including the deterministic `history/created` event);
- Restaurant → Branch → Table tenant-chain validation for devices, service requests, conversations, and orders;
- restaurant/branch/table active controls and ordering kill switches;
- menu/category enable-disable state respected by effective item availability;
- stronger modifier-group validation;
- server-timestamped immutable request/order audit events;
- UI controls to activate/deactivate branches, tables, menus, and categories;
- prevention of Shift Manager device-heartbeat impersonation.

See `docs/PHASE1_COMPLETION_STATUS.md` for the final Phase 1 boundary and deployment gate.
