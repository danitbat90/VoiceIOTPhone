---
name: Phone Waiter Architecture
overview: Architecture review updated for independent branch menus, item payments capped by the remaining table balance, separate tips, and item-payment accounts whose PAID and CLOSED states stay distinct. No application code until this plan is approved.
todos:
  - id: contracts-rules
    content: Add Firestore types, rules, indexes, and isolation tests for sessions, carts, orders, stations, tasks, item-payment accounts, payments, and audit logs.
    status: pending
  - id: sessions
    content: Implement public table tokens and atomic join-or-create TableSession with branch scope.
    status: completed
  - id: guest-shell
    content: "Add guest web app: QR/NFC token, anonymous auth, branch menu, and read-only menu assistant."
    status: completed
  - id: stations-images
    content: Branch preparation stations with ACTIVE/PAUSED, required station on branch menu items and modifiers, Storage images, audited menu writes.
    status: pending
  - id: submit-routing
    content: Draft carts, server submit, ledger projection, preparation task fan-out, reject paused stations.
    status: pending
  - id: kds-waiter
    content: KDS screens, task transitions, branch active-table dashboard, served and audited staff cancel.
    status: pending
  - id: payments-close
    content: Item-payment accounts with reservation, shared-balance coverage, service charge, tips, PAID versus CLOSED, and table closure rules.
    status: pending
  - id: ai-port
    content: Port Agent Gateway and Gemini Live onto guest session membership, then remove the device guest path.
    status: pending
isProject: false
---

# Phone-First Waiter Architecture Review

Product source of truth: [docs/AI_WAITER_PRODUCT_SPEC.md](docs/AI_WAITER_PRODUCT_SPEC.md), including the decisions confirmed on 11 November 2026.

Locked decisions:

- Keep **Restaurant → Branch → Table**. Sessions, orders, the table ledger, preparation stations, service charge, and branch staff stay branch-scoped.
- Guest entry is **phone QR/NFC only**. Do not keep GAIA device-bound guests, Pi pairing, or device authentication as a product path.
- **Do not discard AI.** The guest web app reuses the Agent Gateway for read-only menu questions. Live voice, order actions, and removal of the device guest path wait until ordering, billing, and KDS.
- One table ledger per session. Item-payment accounts are payment-purpose records inside that session, not new tables or personal accounts.
- Each branch has its own menu. There is no restaurant menu with branch overrides.
- An item-payment account bills `MIN(full selection price, remaining shared table balance)`. Service charge is part of the original bill, not a second charge on each payment. Tips are stored separately and do not change the bill balance.
- `PAID` and `CLOSED` are different account statuses. Payment does not close the account or the TableSession.
- A waiter may cancel an unpaid item-payment account, close a paid one, and close a fully settled table. A waiter cannot exceptionally close a table.
- No mandatory guest registration and no hardcoded station names.
- Every menu item and every modifier option belongs to one branch and has exactly one station in that branch. The station id is stored on the item or option. There is no routing table.
- Stations are `ACTIVE` or `PAUSED` only. Pausing does not delete or move existing tasks.
- Service charge is configured on the branch.
- Seed never overwrites restaurant-managed configuration or live operational data.
- Money, reservations, and audit logs are server-authoritative. Audit logs are immutable.

This document distinguishes **existing** behavior from **proposed** behavior. It does not authorize implementation.

## 1. Current architecture and stack

**Existing (active).** Firebase-only platform described in [CLAUDE.md](CLAUDE.md):

- [apps/manager-console](apps/manager-console) — Vite/React staff UI at `/manager/`. Roles today: `PLATFORM_ADMIN`, `RESTAURANT_OWNER`, `SHIFT_MANAGER`. Shift managers are forced into a branch queue.
- [apps/guest-web](apps/guest-web) — Vite/React phone UI at `/g/:publicToken`. Anonymous auth, branch menu, and the read-only menu assistant.
- [apps/device-simulator](apps/device-simulator) — Vite/React GAIA guest UI at `/device/`. Anonymous or custom-token device auth, text agent, Gemini/OpenAI live voice.
- [packages/firebase-data](packages/firebase-data) — Firestore types and client operations.
- [packages/ai-providers](packages/ai-providers), [packages/i18n](packages/i18n).
- [functions](functions) — Node 22 Cloud Functions in `europe-west1`: Agent Gateway, order grounding, voice secrets, device pairing/handoff, knowledge sync, transcript privacy, menu-cache invalidation.
- [firestore.rules](firestore.rules), [firestore.indexes.json](firestore.indexes.json), [firebase.json](firebase.json). No Storage rules.
- Auth: email/password staff authorized by `users/{uid}` (not custom claims). Devices authorized by `devices.authUid` plus `DEVICE` custom claims.

**Existing (legacy, not on the active frontend path).** [apps/api](apps/api) FastAPI/PostgreSQL, [packages/api-client](packages/api-client), [infra/docker-compose.yml](infra/docker-compose.yml).

**Missing relative to the spec.** Order submit, table ledger writes, item-payment accounts, payments, preparation-station entities, preparation tasks, KDS, waiter and kitchen roles, immutable audit log, Firebase Storage, and live voice on the phone. Table QR/NFC join is `joinOrCreateTableSession` and `issueTableEntryToken`. The guest UI at `/g/<publicToken>` joins through that callable, shows the branch menu from `getGuestBranchMenu`, and asks `askGuestMenuAssistant` without placing orders.

```mermaid
flowchart LR
  phone[GuestPhone]
  staff[ManagerConsole]
  kds[KdsScreen]
  fn[CloudFunctions]
  fs[Firestore]
  storage[CloudStorage]
  phone --> fn
  staff --> fn
  kds --> fn
  fn --> fs
  fn --> storage
  phone --> fs
  staff --> fs
  kds --> fs
```

Client listeners are for reads and draft-cart edits. Prices, session creation, order submit, reservations, payments, closure, and audit writes go through Cloud Functions.

## 2. Reuse

Reuse without treating them as the new guest identity:

- Tenant skeleton: `restaurants`, `branches`, `tables`, `users`.
- Staff auth pattern: Firebase email/password plus `users/{uid}` checked in rules and callables. Extend roles; do not switch staff to custom claims.
- Canonical pricing and modifier validation inside [functions/agent/canonicalOrder.js](functions/agent/canonicalOrder.js) and `mutateCanonicalOrderDraft`. New submit and payment functions follow that server-price pattern, not the device order shape.
- Order status history as a precedent for append-only history. New audit logs are a separate collection.
- Menu cache, grounding, short-circuits, and Gemini Live in [functions/agent](functions/agent) and [functions/providers](functions/providers). Freeze them on the device path; port them in the AI phase onto table-session membership.
- [packages/i18n](packages/i18n), restaurant AI config, knowledge base, and the security-test harness in [tests/firebase](tests/firebase).
- Manager console shell and branch scoping. Replace the free-text `kitchenStation` field with a station picker limited to that item's branch.
- Current seed scripts only as a starting point. Their merge-overwrite behavior is not acceptable.

`menuItemBranchSettings` is legacy. The new product does not use a restaurant menu plus branch overrides. Each branch owns its menu documents.

## 3. Legacy to remove or replace

Do not delete production data until the cleanup phase is explicitly approved. Until the AI port finishes, device and AI code may remain in the repo only as the source to port from. It is not a supported guest entry, and no backward-compatibility layer is required.

Remove from the product path:

- Device-bound identity: `devices`, enrollments, `devicePairingClaims`, `deviceBrowserHandoffs`, `DEVICE` claims, `/device/` hosting, Pi docs, and pairing/handoff callables.
- [apps/device-simulator](apps/device-simulator) as the guest UI, after Text Mode and Gemini Live run on the phone app.
- Conversation fields that require `deviceId` / `deviceAuthUid`. The AI phase rebinds conversations to `tableSessionId` plus participant.
- `orderDrafts` as the guest order model. Leave existing documents frozen. New flows use `draftCarts`, `orders`, and `preparationTasks`.
- Free-text `menuItems.kitchenStation` and modifier options with no station.
- FastAPI service-request API and `packages/api-client`. Do not reconnect them.
- Any guest recovery code, SMS, WhatsApp, or personal bill.

Service requests today are zero-price menu lines. The spec does not define a separate service-request product. Keep them as ordinary branch menu items assigned to a station the branch creates. Do not hardcode a station name.

## 4. Proposed Firestore model

**Existing collections kept:** `users`, `restaurants`, `branches`, `tables`, `menus`, `menuCategories`, `menuItems`, `modifierGroups`, `restaurantKnowledge`, `restaurantAiConfigs`, `knowledgeSyncRequests`, `meta`.

**Legacy, not part of the new model:** `menuItemBranchSettings`, `devices`, `devicePairingClaims`, `deviceBrowserHandoffs`, `orderDrafts`. `conversationSessions` are frozen and then reintroduced in the AI phase under session membership.

**New collections:** `tableSessions`, `draftCarts`, `orders`, `preparationStations`, `preparationTasks`, `itemPaymentAccounts`, `paymentIntents`, `payments`, `auditLogs`.

Money is integer minor units. Clients never send authoritative prices or totals. All branches of a restaurant use `restaurants.currency`. Per-branch currency is not a current requirement.

### Authority

Do not keep two editable copies of the same money fact.

- **Authoritative:** order component price snapshots; `quantity`, `quantityCancelled`, `quantityReserved`, and `quantityPaid` on each component; each `itemPaymentAccounts` document's `billAmountMinor` and status; each `payments` document's `billAmountMinor`, `tipAmountMinor`, and `totalCollectedMinor`; `branches.serviceCharge`.
- **Projection only:** numeric totals on `tableSessions`, including `paymentsWithTipsCount`. Every money transaction recomputes them from those records and writes them in the same transaction. Clients cannot edit them.

There is no `sharedCoveredMinor` field. A shared payment does not write per-item coverage.

Selectable quantity is `quantity - quantityCancelled - quantityReserved - quantityPaid`. Releasing a reservation decrements `quantityReserved` and releases that account's `billAmountMinor` back to the shared balance. It does not change `quantity` or preparation tasks.

`quantityCancelled + quantityReserved + quantityPaid <= quantity`.

### `restaurants/{restaurantId}` — existing

Purpose: tenant profile and currency. Not the service-charge source of truth.

```json
{
  "name": "Demo",
  "active": true,
  "currency": "ILS",
  "ownerIds": ["owner-uid"]
}
```

### `branches/{branchId}` — existing, extended

Purpose: location and the branch service-charge policy.

```json
{
  "restaurantId": "demo-restaurant",
  "name": "Main",
  "active": true,
  "orderingEnabled": true,
  "kitchenStatus": "OPEN",
  "timezone": "Asia/Jerusalem",
  "serviceCharge": {
    "enabled": false,
    "rateBps": 1000,
    "basis": "ITEMS_SUBTOTAL"
  }
}
```

`rateBps` 1000 means 10%. `basis` is fixed to non-cancelled item amounts. It is not a tax base. See the rounding rule in section 9. Disabled means zero charge for this branch only.

### `tables/{tableId}` — existing, extended

Purpose: physical table and the lock for its single open visit.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "label": "7",
  "active": true,
  "publicToken": "opaque-url-token",
  "activeTableSessionId": null
}
```

Clients cannot set `publicToken` or `activeTableSessionId`.

### `tableSessions/{sessionId}` — new

Purpose: one visit and the ledger projection. Not a personal bill.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "tableId": "table-7",
  "tableLabel": "7",
  "status": "OPEN",
  "openedAt": "2026-11-11T12:00:00.000Z",
  "closedAt": null,
  "closureType": null,
  "exceptionalReason": null,
  "closedByUid": null,
  "outstandingAtCloseMinor": null,
  "currency": "ILS",
  "grossItemsMinor": 0,
  "serviceChargeMinor": 0,
  "grossTotalMinor": 0,
  "paidMinor": 0,
  "reservedMinor": 0,
  "sharedPayableMinor": 0,
  "outstandingMinor": 0,
  "tipTotalMinor": 0,
  "paymentsWithTipsCount": 0,
  "openOrderCount": 0,
  "activeTaskCount": 0
}
```

Projection identities, recomputed inside each financial transaction:

- `grossItemsMinor` = sum of active component amounts (`unitPriceMinor * (quantity - quantityCancelled)`).
- `serviceChargeMinor` = one branch charge, defined in section 9. It is included in the bill and is not a tip.
- `grossTotalMinor` = `grossItemsMinor + serviceChargeMinor`. This is the original bill total.
- `paidMinor` = sum of `payments.billAmountMinor`. Excludes tips.
- `reservedMinor` = sum of `billAmountMinor` on `RESERVED` item-payment accounts.
- `sharedPayableMinor` = `grossTotalMinor - paidMinor - reservedMinor`. This is the remaining shared table balance.
- `outstandingMinor` = `grossTotalMinor - paidMinor`. Reserved accounts are still unpaid, so they remain inside outstanding and outside the remaining shared balance.
- `tipTotalMinor` = sum of `payments.tipAmountMinor`. It is not part of `paidMinor`, `sharedPayableMinor`, or `outstandingMinor`.
- `paymentsWithTipsCount` = number of payments whose `tipAmountMinor` is greater than zero.

### `tableSessions/{sessionId}/participants/{authUid}` — new

Purpose: anonymous browser identity for attribution and access.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "tableSessionId": "session-id",
  "tableId": "table-7",
  "authUid": "firebase-anonymous-uid",
  "displayName": null,
  "joinedAt": "2026-11-11T12:00:01.000Z"
}
```

Document id is the Firebase Auth uid. A new browser is a new participant. Orders and balances stay on the session.

### `tableSessions/{sessionId}/idempotency/{key}` — new

Purpose: duplicate submit, reserve, and payment retries return the original result. Written only inside the transaction that creates the business document.

### `draftCarts/{cartId}` — new

Purpose: one phone's unsent cart. Id is `{sessionId}_{authUid}`. Not billed and not sent to the kitchen.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "tableSessionId": "session-id",
  "tableId": "table-7",
  "authUid": "firebase-anonymous-uid",
  "lines": [
    {
      "lineId": "client-uuid",
      "menuItemId": "item-burger",
      "quantity": 1,
      "modifierOptionIds": ["opt-fries"],
      "notes": "no onion"
    }
  ],
  "updatedAt": "2026-11-11T12:05:00.000Z"
}
```

Stored fields are ids, quantities, and notes. No prices.

### `orders/{orderId}` — new

Purpose: one submitted order on the session ledger. A session has many. Guests cannot edit it.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "tableSessionId": "session-id",
  "tableId": "table-7",
  "participantAuthUid": "firebase-anonymous-uid",
  "participantDisplayName": "Dana",
  "status": "SUBMITTED",
  "idempotencyKey": "client-key",
  "submittedAt": "2026-11-11T12:06:00.000Z",
  "currency": "ILS",
  "subtotalMinor": 7800,
  "lines": [
    {
      "lineId": "line-1",
      "menuItemId": "item-burger",
      "nameSnapshot": "Hamburger",
      "unitPriceMinor": 6200,
      "quantity": 1,
      "quantityCancelled": 0,
      "quantityReserved": 0,
      "quantityPaid": 0,
      "notes": "no onion",
      "preparationStationId": "st-grill",
      "preparationStationNameSnapshot": "Grill",
      "modifiers": [
        {
          "optionId": "opt-fries",
          "groupId": "grp-sides",
          "nameSnapshot": "French fries",
          "unitPriceMinor": 1600,
          "quantity": 1,
          "quantityCancelled": 0,
          "quantityReserved": 0,
          "quantityPaid": 0,
          "preparationStationId": "st-fry",
          "preparationStationNameSnapshot": "Fry"
        }
      ]
    }
  ]
}
```

The parent item and each modifier remain separate selectable components because a modifier can have its own price. Station ids are snapshots. `quantityReserved` and `quantityPaid` only record item-payment accounts. Shared payments do not change them. Account closure does not change them either.

### `preparationStations/{stationId}` — new

Purpose: one branch kitchen or floor screen.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "name": "Grill",
  "status": "ACTIVE",
  "createdAt": "2026-11-11T08:00:00.000Z",
  "updatedAt": "2026-11-11T08:00:00.000Z"
}
```

`status` is `ACTIVE` or `PAUSED`. There is no `CLOSED` station state. Documents are not hard-deleted.

### `menus`, `menuCategories`, `menuItems`, `modifierGroups` — existing shape, now branch-owned

Purpose: that branch's own menu. Items, prices, availability, modifier groups, and station assignments are not shared with another branch and are not overrides of a restaurant menu. `branchId` is required. `preparationStationId` must reference a station with the same `restaurantId` and `branchId`. The same dish in another branch is a different document.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "menuId": "branch-main-menu",
  "categoryId": "cat-mains",
  "name": "Hamburger",
  "price": 62,
  "available": true,
  "preparationStationId": "st-grill",
  "imageUrl": "https://firebasestorage.googleapis.com/...",
  "imageStoragePath": "restaurants/demo-restaurant/branches/demo-branch/menu/item-burger/cover.webp"
}
```

Catalog `price` stays in major units to match current menu documents. Functions convert to minor units at submit. A modifier option uses the same station rule:

```json
{
  "id": "opt-fries",
  "name": "French fries",
  "priceDelta": 16,
  "available": true,
  "preparationStationId": "st-fry"
}
```

The same dish at another branch is a different item document pointing at that branch's station.

### `preparationTasks/{taskId}` — new

Purpose: one unit of work for one snapshotted station. Created only after submit. Parent item and each selected modifier each get a task.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "tableSessionId": "session-id",
  "tableId": "table-7",
  "tableLabel": "7",
  "orderId": "order-1",
  "orderLineId": "line-1",
  "modifierOptionId": "opt-fries",
  "preparationStationId": "st-fry",
  "preparationStationNameSnapshot": "Fry",
  "nameSnapshot": "French fries",
  "quantity": 1,
  "notes": "no onion",
  "status": "PENDING",
  "createdAt": "2026-11-11T12:06:00.000Z",
  "startedAt": null,
  "readyAt": null,
  "servedAt": null,
  "statusUpdatedAt": "2026-11-11T12:06:00.000Z"
}
```

Statuses: `PENDING`, `IN_PROGRESS`, `READY`, `SERVED`, `CANCELLED`.

### `itemPaymentAccounts/{accountId}` — new

Purpose: one payment-purpose account for selected quantities. It is not a new table, TableSession, or long-term bill. It reserves component quantities from one or more orders in the same session.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "tableSessionId": "session-id",
  "status": "RESERVED",
  "createdByAuthUid": "firebase-anonymous-uid",
  "idempotencyKey": "guest-key",
  "fullSelectionPriceMinor": 7800,
  "billAmountMinor": 5000,
  "lines": [
    {
      "orderId": "order-1",
      "lineId": "line-1",
      "component": "ITEM",
      "modifierOptionId": null,
      "quantity": 1,
      "unitPriceMinor": 6200,
      "amountMinor": 6200
    },
    {
      "orderId": "order-1",
      "lineId": "line-1",
      "component": "MODIFIER",
      "modifierOptionId": "opt-fries",
      "quantity": 1,
      "unitPriceMinor": 1600,
      "amountMinor": 1600
    }
  ],
  "paymentId": null,
  "cancelledAt": null,
  "cancelledByUid": null,
  "createdAt": "2026-11-11T13:00:00.000Z"
}
```

`status` is `RESERVED`, `PAID`, `CLOSED`, or `CANCELLED`.

- `RESERVED` to `PAID` when staff record payment. The account is not closed by that write.
- `PAID` to `CLOSED` only by an explicit staff close. Quantities, orders, tasks, and the TableSession stay unchanged.
- `RESERVED` to `CANCELLED` releases `quantityReserved` and the account's `billAmountMinor`. It does not change `quantity`, `quantityPaid`, the order body, or preparation tasks.
- `PAID` and `CLOSED` cannot be cancelled. `RESERVED` cannot be closed.
- A failed payment attempt leaves `RESERVED` unchanged.

### `paymentIntents/{intentId}` — new

Purpose: a guest request to pay an amount against the shared balance, or a request to pay an existing item-payment account, including an optional tip. Creating an intent does not reserve components and does not reduce the ledger. Item reservation already happened on `itemPaymentAccounts`.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "tableSessionId": "session-id",
  "requestedByAuthUid": "firebase-anonymous-uid",
  "mode": "ARBITRARY",
  "itemPaymentAccountId": null,
  "guestCount": null,
  "requestedPayableMinor": 15000,
  "requestedTipMinor": 500,
  "status": "OPEN",
  "idempotencyKey": "guest-key",
  "createdAt": "2026-11-11T13:00:00.000Z"
}
```

`mode` is `ARBITRARY`, `EQUAL_SPLIT`, or `ITEM_ACCOUNT`. `EQUAL_SPLIT` stores `guestCount` and the guest's edited amount. The server suggestion is `sharedPayableMinor / guestCount` at request time and is not locked.

Staff may also record a shared-balance or item-bill payment without a prior guest intent, because cash is often taken with no phone request. The payment transaction still enforces the same caps.

### `payments/{paymentId}` — new

Purpose: the only record that money was received. Immutable.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "tableSessionId": "session-id",
  "allocationPath": "ITEM_ACCOUNT",
  "itemPaymentAccountId": "account-1",
  "paymentIntentId": "intent-1",
  "method": "CASH",
  "recordingSource": "STAFF_RECORDED",
  "status": "RECORDED",
  "billAmountMinor": 8000,
  "tipAmountMinor": 500,
  "totalCollectedMinor": 8500,
  "initiatedBy": "GUEST",
  "participantAuthUid": "firebase-anonymous-uid",
  "recordedByUid": "waiter-uid",
  "idempotencyKey": "staff-key",
  "createdAt": "2026-11-11T13:02:00.000Z"
}
```

`allocationPath` is `SHARED_BALANCE` or `ITEM_ACCOUNT`. Methods are `CASH` or `EXTERNAL_CARD_TERMINAL`. In this phase `recordingSource` is `STAFF_RECORDED` for both methods. `initiatedBy` is `GUEST` when a participant chose the bill amount and optional tip, and `STAFF` when staff entered the payment without a guest request. `totalCollectedMinor = billAmountMinor + tipAmountMinor`. Tip is not part of `billAmountMinor`. Do not implement a provider adapter now.

A mistaken payment is not edited. A later, still-unspecified correction flow writes a new payment adjustment document and a new audit row. That workflow is unresolved, so the first payment phase only needs immutability and no delete path.

### `auditLogs/{logId}` — new

Purpose: immutable server history.

```json
{
  "restaurantId": "demo-restaurant",
  "branchId": "demo-branch",
  "action": "ITEM_PAYMENT_BILL_RESERVED",
  "entityType": "ITEM_PAYMENT_BILL",
  "entityId": "bill-1",
  "actorUid": "firebase-anonymous-uid",
  "actorRole": "GUEST",
  "at": "2026-11-11T13:00:00.000Z",
  "previousStationId": null,
  "newStationId": null,
  "detail": {
    "tableSessionId": "session-id",
    "totalMinor": 8580
  }
}
```

Station-assignment actions fill `previousStationId` and `newStationId`. Exceptional closure stores the outstanding amount in `detail`.

### Indexes

- `tables`: `restaurantId + branchId`; single-field `publicToken`.
- `tableSessions`: `restaurantId + branchId + status`; `tableId + status`.
- `orders`: `tableSessionId + submittedAt`; `restaurantId + branchId + tableSessionId`.
- `preparationStations`: `restaurantId + branchId + status`.
- `preparationTasks`: `branchId + preparationStationId + status`; `tableSessionId + status`.
- `itemPaymentAccounts`: `tableSessionId + status`; `tableSessionId + createdAt`.
- `paymentIntents` and `payments`: `tableSessionId + createdAt`.
- `auditLogs`: `restaurantId + at`; `branchId + at`; `restaurantId + entityType + entityId`.
- `menuItems`: `restaurantId + branchId`.
- `draftCarts`: `tableSessionId + authUid`.

## 5. Cloud Functions

Existing agent, knowledge, privacy, and menu-invalidation functions stay until the AI port, then drop device checks.

Proposed callables use the Admin SDK and App Check:

- `resolveTableEntry({ publicToken })` — restaurant, branch, and table label. No session write.
- `joinOrCreateTableSession({ publicToken })` — anonymous user; create or join; write participant.
- `setParticipantDisplayName({ sessionId, displayName })`.
- `submitOrder({ sessionId, cartId, idempotencyKey })`.
- `createItemPaymentAccount(...)` — reserve whole unpaid quantities and their service-charge slice.
- `cancelItemPaymentAccount(...)` — creating guest, waiter, shift manager, or owner; only a `RESERVED` account; if payment recording is in the same transaction race, wait for that result before releasing; audit.
- `closeItemPaymentAccount(...)` — waiter, shift manager, or owner; `PAID` only, including after the TableSession is `CLOSED`; set `CLOSED`; do not reopen the session or change orders, payments, or balances.
- `createSharedPaymentIntent(...)` — amount request only; no coverage write.
- `recordStaffPayment(...)` — shared balance or item account; waiter, shift manager, or owner.
- `transitionPreparationTask` — kitchen, owner, and shift manager move `PENDING`, `IN_PROGRESS`, and `READY`. Waiter, shift manager, and owner set `SERVED`. Kitchen cannot set `SERVED`.
- `staffAdjustOrder` — cancel quantity whose full value is still uncovered and unreserved; audit.
- `closeTableSession` — normal: waiter, shift manager, or owner, and only when the closure conditions pass. Exceptional: shift manager only.
- Audited configuration callables: `upsertPreparationStation`, `setStationStatus`, `setMenuItemStation`, `setModifierOptionStation`, `upsertMenuItem`, `upsertModifierGroup`, `setStaffRole`.

`setStaffRole` allows a shift manager to create a shift manager, waiter, or kitchen employee only in that shift manager's branch. It rejects a Restaurant Owner, Platform Admin, or any assignment outside that branch. The same transaction writes an audit row.

No client-trusted payment trigger. Do not auto-expire reservations.

Transaction scope: session, idempotency doc, touched orders, the bill or payment, tasks when relevant, and one audit doc. If that set would exceed Firestore's transaction limit, the callable fails with no partial write. Do not split a reservation across transactions in the first build. A normal table stays far under the limit.

## 6. Auth and rules

**Guests.** Firebase Anonymous Auth. No `users/{uid}` profile. Membership is `participants/{request.auth.uid}`.

Guests may read their session, its orders, tasks, item-payment accounts, payments, and intents while it is `OPEN` and after it is `CLOSED`. They cannot read other sessions, other branches, or audit logs. They cannot join a closed session. A new scan resolves the table's current active session only.

They may write only their draft-cart ids, quantities, and notes, and their own display name. They cannot write orders, tasks, bills, payments, ledger fields, station ids, or tokens. The guest who created an item-payment account may cancel it only through `cancelItemPaymentAccount`, and only while it is still `RESERVED`. That call is serialized with payment recording, as described in section 9.

**Staff.** Keep `PLATFORM_ADMIN`, `RESTAURANT_OWNER`, and `SHIFT_MANAGER`. Add `WAITER` and `KITCHEN_EMPLOYEE` with `restaurantId` and `branchId`. Owners keep restaurant-wide `restaurantIds`.

- Kitchen employees may read stations and tasks in their branch only. They may not read `tableSessions`, `itemPaymentAccounts`, `payments`, `paymentIntents`, or `auditLogs`. Field-level hiding is not available, so money stays off task documents.
- Waiters may read branch operational and payment documents for their branch. They may not read audit logs and may not write financial documents directly.
- Shift managers may read audit logs for their branch. Owners may read audit logs for their restaurants.
- All money, task, role, menu, station, and closure mutations go through callables. Rules deny the equivalent client writes, including updates and deletes of `auditLogs` and `payments`.
- Catch-all deny remains.

Device-principal helpers in [firestore.rules](firestore.rules) are removed in the cleanup phase. They are not reused for phone guests.

### Permission matrix

- Platform Admin: platform administration. Not the exceptional-closure actor for a branch.
- Restaurant Owner: configuration, employees, audit, operational visibility, served, and staff-recorded payments for every owned branch. May cancel a `RESERVED` item-payment account, close a `PAID` one, and normally close a settled TableSession. No exceptional closure.
- Shift Manager: the same class of branch configuration and operations, but only in the assigned branch. May cancel and close item-payment accounts, normally close a settled table, and exceptionally close with a reason. Cannot grant owner or platform-admin rights.
- Waiter: view branch tables, orders, ledger, and payments; mark served; record staff payments; cancel a `RESERVED` item-payment account; close a `PAID` item-payment account; normally close a table when every closure condition passes. No menu, station, staff, audit, or exceptional-closure rights.
- Kitchen Employee: task progress for every station in the branch. No payment visibility.

UI hiding is not authorization. The same checks live in rules and in every callable.

## 7. TableSession concurrency

Implemented in `functions/tableSession.js`. `joinOrCreateTableSession({ publicToken })` requires anonymous authentication. `issueTableEntryToken({ tableId, action })` is the staff workflow for `issue`, `disable`, `enable`, and `revoke`. A branch with `orderingEnabled: false` is ineligible for entry. Kitchen status is not an entry check. Session closure is not implemented; a session that is already `CLOSED` is left unchanged.

The participant document id is the auth uid, so a repeated join is idempotent without a client-supplied key. The `idempotency` subcollection remains reserved for later order and payment retries and is still client-denied.

Token lookup is a single-field equality on `tables.publicToken`, which Firestore indexes automatically. When the pointer is missing or does not name this table's `OPEN` session, the same transaction queries `tableSessions` by `tableId` and `status`. `firestore.indexes.json` contains that composite index. A pointer that already names the open visit does not run the query.

`joinOrCreateTableSession` is one transaction:

1. Load the table by `publicToken`. Reject an inactive table, branch, or restaurant.
2. Read `activeTableSessionId` when it is a session id.
3. If that session is `OPEN` for this table, restaurant, and branch, create `participants/{authUid}` when missing and return that session.
4. Otherwise query this table's `OPEN` sessions before any write. One owned session is reused and the pointer is repaired. None creates a session and sets the pointer. More than one fails without a write. A `CLOSED` session is left unchanged. A session for another table is left unchanged.
5. A concurrent transaction retries. The table write is the lock, so the retry sees the pointer and joins the same session.

QR and NFC both use `https://<host>/g/<publicToken>`. The NFC record layout beyond that URL is unresolved. Token rotation is `issueTableEntryToken` for an owner or the shift manager of that branch. This phase does not write an audit row for rotation. A lost browser rejoins as a new participant.

The guest app at `apps/guest-web` opens that same path. Anonymous auth is per browser. Refresh calls `joinOrCreateTableSession` again and does not create a second session for the same uid. `getGuestBranchMenu` and `askGuestMenuAssistant` trust the participant document, not a client branch id. Menu threads under `guestMenuThreads` are Admin SDK only. The assistant reuses `runConfiguredAgentProvider` with `guestMenuAssistant: true`, so grounding stays fail-closed and order actions are not applied. Phone ordering, carts, payments, and live voice are not part of this screen. The `tableId + status` composite index is still undeployed; production join is not ready until that index is READY.

Close is not implemented. Historical sessions stay.

## 8. Order submit and station routing

1. The guest edits `draftCarts`.
2. The summary screen shows current menu prices for review only.
3. `submitOrder` reloads the cart, session, branch catalog, and stations in a transaction.
4. Reject when the session is not `OPEN`, the branch `kitchenStatus` is not `OPEN`, the caller is not a participant, an item or option is unavailable, modifier min/max fails, a station is missing, a station belongs to another branch, or any required station is not `ACTIVE`. `PAUSED` and `CLOSED` block every new order in the branch. Existing tasks stay as they are.
5. Recompute minor-unit prices. Ignore client money.
6. Write the order with snapshots. Write one task per parent item and one task per selected modifier, each to its own snapshotted station.
7. Recompute the session projection, including service charge on the new items subtotal.
8. Empty the draft cart.
9. The same participant idempotency key returns the existing order.

If any selected station is `PAUSED`, the whole submit fails. No partial tasks and no silent reassignment. Existing tasks on that station stay where they are.

`staffAdjustOrder` may cancel only quantity that is not reserved or paid through an item-payment account. It recomputes the one service charge and refuses a result that would make `grossTotalMinor` smaller than `paidMinor + reservedMinor`. It cancels related unpaid tasks and writes the audit row in the same transaction. It does not rewrite payments.

## 9. Ledger, reservations, and payments

The earlier per-item `sharedCoveredMinor` model is removed. It is more tracking than the confirmed payment rule needs.

### One service charge on the bill

`serviceChargeMinor = enabled ? roundHalfUp(grossItemsMinor * rateBps / 10000) : 0`.

Half-up is on the minor unit. This is not a tax rule. VAT remains unresolved. The charge is calculated once from the current non-cancelled item subtotal and stored in `grossTotalMinor`. Payments do not multiply `rateBps` again.

`sharedPayableMinor` is the remaining shared table balance. A payment toward the bill, whether shared or from an item-payment account, cannot make `paidMinor + reservedMinor` exceed `grossTotalMinor`.

Because service charge is already inside `grossTotalMinor`, a shared payment of bill amount `P` includes it without a second line. `P` must satisfy `0 < P <= sharedPayableMinor`. Tip is not part of `P`.

### Item-payment cap

`fullSelectionPriceMinor` is the sum of snapshot `unitPriceMinor * quantity` for the selected components.

`billAmountMinor = MIN(fullSelectionPriceMinor, sharedPayableMinor)`.

If `sharedPayableMinor` is 0, or the result is 0, the transaction creates no account.

Examples, in minor units for the same shekel amounts: selection 8000 and balance 10000 bills 8000; selection 8000 and balance 5000 bills 5000; balance 0 bills nothing.

When the cap applies, `billAmountMinor` is the entire remaining balance. Any unpaid service charge still inside that balance is therefore included, and the payment cannot collect more than the outstanding bill. When the selection price is lower, the account bills that price only and leaves the rest of the bill, including any unpaid service charge, on the balance. No extra service-charge amount is added to either result.

The account stores both `fullSelectionPriceMinor` and `billAmountMinor`. The lines store the selected quantities and their snapshot prices. The order documents are not edited except for `quantityReserved` or, once paid, `quantityPaid`.

### What reservation still does

Quantity reservation stays because the cap alone does not stop two guests from selecting the same quantity. The transaction also reserves `billAmountMinor` inside `reservedMinor`, so two accounts cannot each bill the same remaining balance.

A shared payment does not reserve quantities. After it reduces the balance, a later item account uses `MIN` against the new balance. That is the confirmed behavior, not per-item partial coverage.

### Account status

```mermaid
stateDiagram-v2
  [*] --> RESERVED: createItemPaymentAccount
  RESERVED --> PAID: recordStaffPayment
  RESERVED --> CANCELLED: cancelItemPaymentAccount
  PAID --> CLOSED: closeItemPaymentAccount
```

`PAID` does not transition to `CLOSED` by itself. `CLOSED` does not close the TableSession. Cancellation does not delete the order or change task status.

### Item-account reservation transaction

1. Lock the session and every referenced order.
2. Reject a closed session, a duplicate idempotency key, a component from another session, or a quantity above the unreserved and unpaid remainder.
3. Set `billAmountMinor` with the `MIN` rule. Reject when it is 0.
4. Increment `quantityReserved`, write the account as `RESERVED` with `fullSelectionPriceMinor` and `billAmountMinor`, recompute the projection, and write the audit row.

Two guests selecting the same quantity, or two payments that would pass the same remaining balance, contend on the session. One commit wins. The other retries and fails the quantity check or the balance check.

### Shared-balance payment transaction

1. Lock the session.
2. Reject a bill amount outside `0 < P <= sharedPayableMinor`, a negative tip, or a duplicate idempotency key.
3. Write the payment with `billAmountMinor = P`, the separate tip, and `totalCollectedMinor`. Do not change component quantities and do not add a service-charge field.
4. Recompute `paidMinor`, `sharedPayableMinor`, `outstandingMinor`, `tipTotalMinor`, and `paymentsWithTipsCount`. Write the audit row.

A concurrent item reservation locks the same session. The loser sees the updated `sharedPayableMinor`.

### Paying, cancelling, and closing an account

`recordStaffPayment` for `ITEM_ACCOUNT` requires `RESERVED`. It moves `quantityReserved` to `quantityPaid`, sets the account `PAID`, and writes a payment whose `billAmountMinor` equals the account's `billAmountMinor`. The tip, if any, is only on the payment. It does not set `CLOSED` and does not change the TableSession status. If the call fails, the account stays `RESERVED`.

`cancelItemPaymentAccount` is allowed for the participant who created the account, and for a waiter, shift manager, or owner in scope. It runs only while the account is `RESERVED`. It decrements `quantityReserved`, sets `CANCELLED`, returns `billAmountMinor` to the shared balance, and writes the audit row. A reason is stored only when the caller supplies one. The call rejects `PAID` and `CLOSED`. It does not write tasks or change order quantities.

`cancelItemPaymentAccount` and `recordStaffPayment` lock the same account. If payment recording is already in progress, cancellation does not release quantities beside it. The cancel transaction retries after the payment transaction finishes. A successful payment leaves the account `PAID`, and the cancel then stops without a release. A payment that rolls back leaves the account `RESERVED`, and the cancel then releases the quantities and the reserved bill amount. If cancellation commits first, the payment transaction retries, sees `CANCELLED`, and does not record money.

`closeItemPaymentAccount` requires `PAID` and a waiter, shift manager, or owner in scope. It is allowed while the TableSession is `OPEN` and after it is `CLOSED`. It sets the account to `CLOSED` and writes an audit row. It does not reopen the session, and it does not change quantities, bill amounts, orders, tasks, payments, or session status. The creating guest cannot close a paid account.

### Phase 1 money movement

Guest intent and guest item selection do not record money. A waiter, shift manager, or owner records `CASH` or `EXTERNAL_CARD_TERMINAL`. That row is `STAFF_RECORDED`. `initiatedBy` is `GUEST` or `STAFF`. Both paths store `billAmountMinor`, `tipAmountMinor`, and `totalCollectedMinor` separately. A tip may be zero.

## 10. KDS and dashboards

New Vite/React app [apps/kds](apps/kds), hosted at `/kds/`, sharing `firebase-data`. A kitchen tablet can stay on one station without loading the manager shell.

- Kitchen employees, and also owners and shift managers, may open any `ACTIVE` or `PAUSED` station in their branch. `PAUSED` is openable so existing tasks can be finished. It receives no new tasks.
- The screen listens to `preparationTasks` for that `branchId` and `preparationStationId`, excluding `SERVED` and `CANCELLED`.
- Show name snapshot, quantity, notes, table label, order id, and elapsed time. Realtime means the Firestore listener. No push channel.
- Guests listen to tasks for their `tableSessionId`.
- A new station document appears in the picker with no deploy.

The branch active-table dashboard for waiters, shift managers, and owners shows table label, original bill total, amount paid toward the bill, remaining bill balance, tips received, payments with tips, open order count, and preparation summary. Drill-in shows orders, tasks, item-payment accounts, and each payment's bill amount, tip, and total collected. Kitchen employees do not get this dashboard. Example figures: bill 300 ILS, paid toward bill 220 ILS, remaining 80 ILS, tips 25 ILS, payments with tips 2.

Account actions in that drill-in:

- `RESERVED`: record payment, or cancel. Cancel is shown to waiter, shift manager, and owner.
- `PAID`: close account. Payment success must not navigate as if the account or the table were closed.
- `CLOSED` and `CANCELLED`: historical, with no cancel or close action.
- Table close is a separate control. It is enabled for waiter, shift manager, and owner only when the normal closure conditions pass. Exceptional close is shown only to the shift manager and requires a reason. Closing an account never invokes table close.

## 11. Audit

Every configuration, payment, reservation, release, order adjustment, and exceptional closure writes one `auditLogs` document in the same transaction as the business write.

Minimum actions: `MENU_ITEM_UPSERTED`, `MENU_ITEM_DELETED`, `MODIFIER_UPSERTED`, `MODIFIER_DELETED`, `STATION_CREATED`, `STATION_UPDATED`, `STATION_PAUSED`, `STATION_RESUMED`, `STATION_ASSIGNMENT_CHANGED`, `STAFF_ROLE_CHANGED`, `PAYMENT_RECORDED`, `ITEM_PAYMENT_ACCOUNT_RESERVED`, `ITEM_PAYMENT_ACCOUNT_PAID`, `ITEM_PAYMENT_ACCOUNT_CLOSED`, `ITEM_PAYMENT_ACCOUNT_CANCELLED`, `ORDER_ADJUSTED`, `TABLE_SESSION_CLOSED_NORMAL`, `TABLE_SESSION_CLOSED_EXCEPTIONAL`.

Cancellation detail includes actor uid, role, timestamp, account id, and each released quantity. It includes a reason only when one was supplied. Exceptional table closure still requires a reason and stores the outstanding amount. Account closure detail includes actor, role, timestamp, and account id. It does not include a table-session close.

Pause is the audited stop of new work. There is no third station state hiding under "deactivation". Resume is a separate action. Assignment entries include restaurant, branch, entity type, entity id, previous station, new station, actor uid, actor role, timestamp, and action.

No client writes, updates, or deletes. Corrections are new rows.

## 12. Persistence, seed, and images

- Production data lives in Firestore and Storage. Deploys and restarts do not clear it.
- Emulator persistence is export/import. A restart without import is an empty database, not a seed bug.
- Separate `seed-production-init` from `seed-demo`. Both use stable ids and create a document only when it is missing.
- Seed must not overwrite service charge, `preparationStationId`, images, sessions, orders, bills, payments, tasks, or audit logs.
- Remove the current [scripts/seed-firestore.mjs](scripts/seed-firestore.mjs) behavior that merge-writes `imageUrl: ""` and deletes menu ids on every run. That change waits for implementation approval. `seed-live-menu-replace.mjs` stays emulator-only and opt-in.
- Destructive reset throws unless the target is the emulator.
- Storage path: `restaurants/{restaurantId}/branches/{branchId}/menu/{itemId}/cover`. Replacing a cover overwrites that object only.
- `storage.rules`: public read of menu images; writes only through Admin SDK or the audited owner/shift-manager callable. No client delete of unrelated prefixes.

## 13. Implementation phases

Do not start these until this plan is explicitly approved.

1. **Contracts and rules.** Types, deny-by-default rules, indexes, and branch-isolation tests, including the reservation fields and role matrix.
2. **Sessions.** Public token and atomic join-or-create.
3. **Guest web shell.** `apps/guest-web` at `/g/:publicToken`. Anonymous auth, join, branch menu, and the read-only menu assistant. Display name, carts, and ordering stay later.
4. **Branch catalog.** Stations, `ACTIVE`/`PAUSED`, required station on items and options, Storage, audited menu writes.
5. **Submit and routing.** Draft carts, `submitOrder`, task fan-out, ledger projection. Paused stations reject the submit.
6. **KDS and dashboards.** `/kds/`, task transitions, branch table board, audited staff cancel.
7. **Payments and closure.** Item-payment cap, shared-balance payments, one service charge, separate tips, races, account close, normal table close, and exceptional table close.
8. **AI port.** Agent Gateway and Gemini Live authorize a session participant instead of a device. Then remove `/device/` hosting, pairing callables, device rules, and the simulator app.
9. **Hardening.** The payment acceptance tests below, plus seed idempotency, multi-branch menu isolation, routing, KDS listeners, and audit immutability.

Payment acceptance tests:

1. An item-payment account bills `MIN(full selection price, remaining shared table balance)`.
2. A selection is rejected when that remaining balance is zero. No account is written.
3. Two concurrent payments cannot make bill collections exceed the original bill total.
4. A shared payment reduces the remaining bill balance and does not add a second service charge. The original bill already includes the one branch charge.
5. An item-payment account uses the same cap. When the cap is the remaining balance, the account does not add service charge on top of that balance.
6. The sum of `billAmountMinor` on recorded payments cannot exceed `grossTotalMinor`.
7. A shared payment can store a tip separately from its bill amount.
8. An item-payment payment can store a tip separately from the account's `billAmountMinor`.
9. A staff-recorded cash payment stores bill amount, tip, and total collected as separate fields.
10. A staff-recorded external card-terminal payment stores those same three fields.
11. A tip does not change `outstandingMinor` or `sharedPayableMinor`.
12. The table summary shows bill total, paid toward the bill, remaining balance, tip total, and the count of payments with a tip.
13. A stored payment keeps bill amount, tip, and total collected after later account closure or table closure.
14. Successful payment sets the account to `PAID` and does not write `CLOSED`.
15. Explicit staff closure moves `PAID` to `CLOSED`. If the TableSession is already `CLOSED`, it stays `CLOSED` and is not reopened.
16. The creating guest, a waiter, a shift manager, or an owner can cancel a `RESERVED` account when no payment is in progress. Cancellation releases the quantity and the reserved bill amount, and does not change order quantity or task status.
16a. If `recordStaffPayment` is in progress, cancellation waits for that transaction. Success leaves the account `PAID` with no release. Failure leaves it `RESERVED`, and cancellation then releases it.
17. Cancellation of a `PAID` account is rejected.
18. The same quantity cannot be reserved by two accounts.
19. Normal table closure is rejected until every order is served or cancelled, no task is active, no account is `RESERVED`, and the remaining bill balance is zero.
20. Cancellation and both kinds of closure write immutable audit rows.

Legacy FastAPI is not a phase of work.

## 14. Risks and unresolved items

Risks:

- Existing `orderDrafts` and device conversations are a different product. Do not mix them into `orders`.
- Today's seed merge will wipe `imageUrl` and would wipe station assignments if reused as-is.
- A reservation that touches more orders than one Firestore transaction allows must fail closed. Do not build a multi-transaction saga in the first payment phase.
- A leaked `publicToken` is the table capability. It must be unguessable. App Check is additional, not an account system.
- Porting Gemini Live off device claims is the highest regression in phase 8. Move grounding tests with it. Delete device enrollment tests only in that phase.
- The manager console has no React Router today. Guest and KDS apps should use a router. Reworking the whole console is out of scope.
- A shared payment does not reserve item quantities. A later item account can still select those quantities, but only up to the remaining balance. That is the confirmed `MIN` rule.

Still unresolved, and not to be invented during implementation:

- VAT, tax inclusivity, and Israeli legal receipts. No tax fields or receipt provider are part of the current model. Bill amount, service charge, and tip stay separate so a later integration does not require a new payment shape.
- Legal service-charge display and rounding beyond the single half-up charge on the item subtotal.
- NFC record layout beyond the same HTTPS URL as the QR.
- Retention and consent for any future customer profile.
- Screen-by-screen Hebrew, English, and RTL copy.
- The full list of staff order adjustments beyond audited cancellation of `AVAILABLE` quantity.
- The operational steps for correcting a wrongly recorded payment, beyond a new immutable adjustment.

Contradictions found while applying the 11 November decisions, and how this plan resolves them:

- The earlier plan put service charge on the restaurant. It is now on the branch only.
- The earlier plan paid item quantities directly from one bill via `quantityPaid` only. Item accounts now reserve quantities and one capped `billAmountMinor`.
- An earlier pass of this plan said a waiter could not close a settled table. The later decision restores normal table closure for the waiter and still reserves exceptional closure for the shift manager.
- Per-item shared-coverage amounts were removed. A later item account uses `MIN(full selection price, remaining shared table balance)`.
- Audit text said "deactivation" while the state decision allows only `ACTIVE` and `PAUSED`. Pause and resume are the audit actions. No `CLOSED` station state was added.
