# AI Waiter – Product Specification

Decisions confirmed on 11 November 2026 are incorporated below. The architecture review that matches this spec is [phone_waiter_architecture_2e8a6a30.plan.md](../.cursor/plans/phone_waiter_architecture_2e8a6a30.plan.md).

This document is the product source of truth. Phase 1, the contracts and security rules, is approved for implementation. Later phases stay in the order in the architecture plan.

## 1. Project Objective

Build a phone-first restaurant ordering and AI waiter platform.

The platform must allow restaurant guests to:

- Open the restaurant experience using QR or NFC.
- Browse the menu without installing an application or registering.
- Place orders independently from their own phones.
- View all orders associated with their table.
- Track preparation status.
- Split and pay the shared table ledger using shared-balance payments or separate item-payment accounts.

The platform must also provide:

- A Manager Console.
- A Waiter / Shift Manager interface.
- Independent Kitchen Display System (KDS) screens for dynamically configured, branch-scoped preparation stations.
- Firebase-based backend and persistent data model.

Tenant hierarchy is:

`Restaurant → Branch → Table`

Branches are first-class. Table sessions, orders, bills, preparation stations, service-charge settings, and branch staff permissions belong to one branch. A restaurant owner manages every branch of their restaurant. A shift manager is limited to one assigned branch.

This product does not include Raspberry Pi devices, dedicated guest hardware, device pairing, or device authentication. Do not add backward-compatibility requirements for that legacy guest model.

Text Mode, Gemini Live Voice, the Agent Gateway, and menu grounding stay in the product. They are ported into the phone Guest Web App only after core ordering, billing, and KDS are in place.

## 2. Important Development Instructions

Before implementing anything:

1. Inspect the existing repository and the architecture review.
2. Treat this spec as the product source of truth.
3. Implement only the approved phase. Do not skip ahead, and do not add a tax or receipt-provider integration while VAT treatment is unresolved.
4. Do not introduce a personal bill or a mandatory guest account.
5. Do not hardcode preparation station names.
6. Keep useful existing Firebase, menu, and AI-waiter capabilities where they do not conflict with this spec.
7. If a product question is still open, leave it documented. Do not invent a policy.

## 3. Core Domain Model

### Restaurant

Each restaurant has its own:

- Branches.
- Staff members and permissions.
- Images and media owned by the restaurant or one of its branches.
- Currency used by all of its branches.

Customer profiles, if introduced later, must be isolated by restaurant. Do not create a global customer identity shared between restaurants. Retention and consent for any future profile are not decided.

### Branch

Each branch belongs to one restaurant and has its own:

- Tables.
- Menu items, categories, and modifiers used at that branch.
- Preparation stations.
- Service-charge configuration.
- Branch-scoped staff assignments.

Two branches of the same restaurant may be configured differently. A change in one branch must not change another branch.

### Table

Each table belongs to one branch of one restaurant.

A table may have only one active TableSession at a time.

The backend must enforce this atomically, using a Firestore transaction and an active-session reference on the table.

### TableSession

Represents one visit to one table.

Rules:

- One active session per table.
- The first guest scanning the QR/NFC opens a new session if none exists.
- Additional guests join that same active session.
- All orders from all phones belong to that session and to one overall table ledger.
- Guests cannot close a session.
- Only authorized staff can close it.
- A new session cannot be opened until the previous session is closed.
- Historical sessions, orders, and payments remain after closure.

Session creation and joining must be protected against concurrent requests.

#### Implemented table entry

Phase 2 implements guest entry. Later ordering, payment, and closure behavior in this spec is not implemented.

QR and NFC both open `https://<host>/g/<publicToken>`. The token is a server-generated 256-bit secret stored on `tables/{tableId}` as `publicToken`, with `publicTokenState` of `ACTIVE`, `DISABLED`, or `REVOKED`. It is not a Firestore id. Clients cannot create or change `publicToken`, `publicTokenState`, or `activeTableSessionId`. An owner, a shift manager for that branch, or a platform admin issues and changes tokens through `issueTableEntryToken`. That response is the only callable response that returns the token, and only to that staff caller. Join responses and function logs do not include it.

`joinOrCreateTableSession` accepts an anonymous Firebase user and `{ publicToken }`. The uid comes from `request.auth.uid`. Restaurant, branch, table, session, and participant ids in the payload are ignored. The function loads the token's table, checks that the restaurant and branch are active, the branch `orderingEnabled` is not false, the table is active, and the branch belongs to that restaurant. `orderingEnabled: false` is the ineligible-branch case. Kitchen status does not block seating.

The table document is the lock. Inside one transaction the function reads that document and, when `activeTableSessionId` is a session id, reads that session before any write:

- An `OPEN` session for the same table, restaurant, and branch is reused. The participant is created only when that uid has none.
- A missing pointer, a missing session, a `CLOSED` session, or a session for another table does not by itself start a second visit. The transaction then queries `OPEN` sessions for this table. Exactly one session for this restaurant, branch, and table is reused and the pointer is repaired. None creates one new `OPEN` session and sets the pointer. More than one is an existing invariant break: the call fails, and no session is selected, created, or modified. Reconciliation is manual: leave one `OPEN` session, close the others without deleting history, and set `activeTableSessionId` to the remaining id.
- A `CLOSED` session stays closed. Another table's session is not joined or modified.

A retry or a second tab for the same uid returns the same participant. A lost browser is a new anonymous uid and a new participant on the current open session. Rotating the token does not open a second visit. Closing a session is not implemented in this phase.

The participant may change only `displayName`, a string of 1 to 40 characters or null, through the existing participant update rule. Join does not accept a display name. The guest web app does not collect a display name. No phone number or registration is required.

After a successful join, `getGuestBranchMenu` reads the menu for the participant's branch, and `askGuestMenuAssistant` runs the existing menu agent in read-only mode. Both callables ignore client restaurant, branch, and table ids. Details are in the guest experience section.

### Anonymous Guest Identity

No mandatory registration.

No mandatory phone number.

No mandatory name.

No recovery code, OTP, SMS, or WhatsApp verification.

Firebase Anonymous Authentication identifies a browser participant.

The participant id is for attribution, audit, and access to that table session. It is not a personal bill and not a customer account.

A guest may optionally enter a display name. If present, it may be shown next to orders they submit.

If a guest clears browser data or changes devices, they join the active table session as a new anonymous participant. Existing orders, payments, reservations, and balances stay on the server and must not depend on browser storage.

## 4. Ordering Model

### Personal Draft Cart

Each phone maintains its own temporary draft cart.

Draft orders:

- Belong to the current TableSession and branch.
- Are associated with the anonymous participant who created them.
- Are editable by their creator.
- Are not included in the table ledger.
- Are not sent to the kitchen.

A guest can add items, remove items, change quantities, select modifiers, add preparation notes, and review prices before submit.

### Order Confirmation

1. Guest adds items to their cart.
2. Guest opens the order summary.
3. Guest reviews items, quantities, modifiers, notes, and prices.
4. Guest can return to edit the cart.
5. Guest confirms with an explicit "Confirm and Submit Order" action.
6. The server validates the session, branch, availability, modifier rules, station assignment, and current prices.
7. The order is persisted.
8. Its value is added to the shared table ledger.
9. Preparation tasks are created for the snapshotted stations.
10. The order is visible to the kitchen and to every guest at the table.

Only a successful server-side submit makes the order `SUBMITTED`.

Guests cannot edit or cancel an order after submission. Staff changes and cancellations must be authorized and audited.

Guests may submit further orders during the same open session. Every submitted order stays on the same table ledger.

Store the anonymous participant id, and the display name if one was set, on the order for traceability only.

## 5. Table Ledger and Item-Payment Accounts

There is one TableSession and one overall table ledger. Split payment must not create another table, another TableSession, a personal guest account, or a personal bill.

All guests at the table can see all submitted orders, preparation statuses, and the overall ledger figures below. Nothing is hidden because a different guest placed the order.

The table view must show:

- Original table bill total, including service charge when it is enabled.
- Amount paid toward the restaurant bill.
- Remaining bill balance.
- Amount reserved by unpaid item-payment accounts, which is already held out of the remaining bill balance.
- Total tips received.
- Number of payments that included a tip.

Example: bill total 300 ILS, paid toward the bill 220 ILS, remaining bill balance 80 ILS, tips received 25 ILS, payments with tips 2.

Tips are not part of the bill total, the amount paid toward the bill, or the remaining bill balance. Reserved or paid items remain visible on the original orders. A payment does not delete or edit those orders.

### Separate item-payment amount

Per-item partial coverage is not tracked. When a guest selects quantities for a separate payment, the server sets the billable amount to the lower of the selection's full snapshot price and the remaining shared table balance:

`MIN(full selection price, remaining shared table balance)`

Examples:

- Item price 80 ILS, remaining balance 100 ILS: charge 80 ILS.
- Item price 80 ILS, remaining balance 50 ILS: charge 50 ILS.
- Item price 80 ILS, remaining balance 0 ILS: no charge is possible, and no account is created.

The full selection price is the sum of the submitted snapshot prices of the selected quantities. The remaining shared table balance is the bill still available to pay, after payments already received and amounts already reserved by other unpaid item-payment accounts. The calculation is server-authoritative and runs in one transaction.

The selected quantities are still reserved, so the same quantity cannot be placed on a second item-payment account. That reservation is the only quantity lock. It is not a per-item record of how many shekels of that item have been covered. Releasing it restores the quantity for another item-payment account and returns the reserved bill amount to the shared balance. It does not change the submitted order, send anything to the kitchen, or change preparation status.

A shared-balance payment does not reserve quantities. A later item selection uses the same `MIN` rule against whatever balance remains.

### A. Separate item-payment accounts

An item-payment account exists only so guests can pay selected items separately. It is not a long-term bill and not a table session.

A guest may select quantities that are not already reserved or paid through an item-payment account, from any submitted orders in the same TableSession.

Creating the account:

- Computes the capped bill amount above.
- Reserves those quantities and that bill amount atomically.
- Leaves the same table and the same TableSession active.
- Does not create a kitchen task and does not change preparation status.

A session may contain multiple item-payment accounts. Statuses are distinct:

- `RESERVED` — unpaid. Quantities stay reserved. A failed or abandoned payment does not release them and does not change this status.
- `PAID` — staff successfully recorded payment. The account is not closed automatically. It stays visible until staff close it.
- `CLOSED` — a waiter, shift manager, or restaurant owner explicitly closed a `PAID` account. The account remains in history. This does not close the table or the TableSession.
- `CANCELLED` — staff cancelled an unpaid account. The reserved quantities and the reserved bill amount return to the shared table balance.

Allowed transitions are `RESERVED` to `PAID`, `PAID` to `CLOSED`, and `RESERVED` to `CANCELLED`. `PAID` is not `CLOSED`. A paid account cannot be cancelled. An unpaid account cannot be closed.

### B. Shared-balance payments

These apply only to the remaining shared table balance. The amount paid toward the bill cannot exceed that balance. Because the balance is the outstanding bill, and the bill already includes service charge when the branch has it enabled, the payment includes service charge without adding it a second time. Tip is extra and is not part of that amount.

- Pay an arbitrary amount, not above the remaining shared table balance.
- Split equally by a guest-entered number of people. The suggestion is `remaining shared table balance / guest count`. The guest may change the amount. Example: remaining balance 480 ILS, 4 guests, suggestion 120 ILS, one guest pays 150 ILS, remaining balance becomes 330 ILS, provided 150 was still available and no concurrent reservation or payment took those funds first.

The server calculates the actual remaining balance. The suggestion is not a fixed obligation. A shared payment does not mark individual items paid and does not edit the orders.

### Concurrent payments

The backend must prevent:

- Two item-payment accounts reserving the same quantity.
- A shared payment or item-payment account whose bill amount exceeds the remaining shared table balance.
- Overpayment, including two guests paying at the same time.
- Duplicate recording of the same payment request.
- Lost updates when guests pay or reserve at the same time.

Use Firestore transactions and idempotency keys. Clients never send authoritative prices, totals, or allocation results.

### Service Charge

Service charge is configured on the branch, not on the restaurant.

Each branch independently enables or disables it and sets its own rate. A change in one branch does not affect another. If disabled, that branch adds no service charge.

If enabled, one service charge is calculated from the session's current non-cancelled items subtotal and added once to the original bill total. It is not a tip.

Payments do not calculate a second service charge. A shared payment reduces the remaining bill balance, which already contains that one charge. An item-payment account charges `MIN(full selection price, remaining shared table balance)`. When the remaining balance is lower than the selection price, the capped amount is the rest of the bill, so any unpaid service charge inside that balance is included and nothing beyond the outstanding bill is collected. When the selection price is lower, the examples apply: charge the selection price and leave the rest of the bill, including any still-unpaid service charge, on the balance. The total collected toward the bill cannot exceed the original bill total.

VAT, tax inclusivity, and Israeli legal receipts are not decided. Do not invent a tax policy and do not integrate a receipt provider in the initial implementation. The money model stays in integer minor units, with bill amount, service charge, and tip stored separately, so a later tax or receipt integration can be added without rewriting payments. Until that decision, the server uses the branch service-charge rate on the stored item amounts and does not decompose tax.

### Tip

A guest may add an optional tip to any payment. This includes a shared table payment, a separate item-payment account, cash recorded by staff, and an external card-terminal payment recorded by staff.

Tip:

- Is optional.
- Is stored on that payment, separate from the bill amount.
- Does not increase the outstanding restaurant bill.
- Does not reduce or increase the remaining bill balance.
- Is not part of the service-charge calculation.
- Is not restaurant bill revenue.
- Is included in the table tip summary.

### Payment Infrastructure – Phase 1

Implement ledger, reservation, and payment recording now. Do not integrate a payment service provider.

Staff-recorded methods:

- Cash.
- External credit card terminal.

Every such payment is `STAFF_RECORDED`. Do not represent it as a provider-confirmed online payment.

Every payment record stores, separately, the bill amount paid, the tip amount, and the total collected. It also stores the payment method, whether it was initiated by a guest or entered by staff, the participant or staff identity when available, the allocation path (shared balance or one item-payment account), timestamp, idempotency information, and status.

Phase 1 cash and external-terminal payments are still recorded by staff and are not provider-confirmed. A guest may choose the bill amount and an optional tip, and the staff record is the payment. The record keeps both the staff identity and the guest participant when the guest started the request.

Keep a provider adapter boundary for a later Google Pay, Apple Pay, or hosted-checkout integration. Do not implement those providers in the current phases.

A payment record is immutable. An incorrect payment is corrected by a new audited adjustment, not by editing or deleting the original. The operational steps for that correction are not fully specified yet.

## 6. Menu Management

Each branch has its own independent menu. Menu items, prices, availability, modifier groups, and preparation-station assignments belong to that branch. The same dish may exist separately in another branch. A change in one branch does not change the other. There is no shared restaurant menu with branch overrides.

Each menu item supports name, description, price, category, image, availability, and exactly one preparation station in that same branch.

Each modifier option supports name, price adjustment, availability, and exactly one preparation station in that same branch. The option's station may differ from the parent item.

Store `preparationStationId` on the menu item and on the modifier option. Do not add a station routing table.

A dish sold at two branches is two item records. Editing stations or assignments in one branch must not change the other branch.

Station names are restaurant-defined data. Do not hardcode names such as HOT, COLD, GRILL, BAR, or DESSERT.

Example:

- Hamburger → Grill at this branch.
- French fries modifier → Fry at this branch.
- Side salad modifier → Cold kitchen at this branch.

A hamburger with fries creates a Grill task and a Fry task. Routing follows the selected item and modifiers.

On submit, snapshot the station id and station name onto the order component and the preparation task. Later station or assignment changes affect only new orders.

A new order is accepted only when the branch kitchen status is `OPEN` and every required preparation station is `ACTIVE`.

Branch kitchen status:

- `OPEN` — new orders are allowed when the stations they need are `ACTIVE`.
- `PAUSED` — blocks every new order in the branch, even if a station is `ACTIVE`.
- `CLOSED` — blocks every new order in the branch, even if a station is `ACTIVE`.

Changing the branch kitchen status does not delete, cancel, or reassign existing preparation tasks. Those tasks stay visible and actionable.

A new task can be created only for a station in `ACTIVE` state, and only when the branch kitchen status is `OPEN`. If a required station is `PAUSED`, or the branch is `PAUSED` or `CLOSED`, submission of that order fails as a whole. Do not create a partial set of tasks and do not silently move the item to another station. The legacy `BUSY` value is not part of this rule.

## 7. Preparation Stations

Each branch defines its own stations. Example names, which are data rather than code: Grill, Fry, Cold Kitchen, Hot Kitchen, Bar, Desserts, Pizza.

Station fields include id, restaurant id, branch id, name, state, and creation and update timestamps.

States:

- `ACTIVE` — accepts new preparation tasks and is a KDS destination for new work.
- `PAUSED` — does not accept new tasks. Existing tasks stay visible. They are not deleted, cancelled, or silently reassigned.

There is no separate station `CLOSED` state unless a later product decision adds one. Pausing is the approved way to stop new work. Audit both pause and resume.

Restaurant Owner and Shift Manager can change station state for branches they are allowed to manage. A Shift Manager can change stations only in their branch.

### Station Access

Kitchen employees may open any station in their branch, including a paused station, so existing tasks can be finished. They are not permanently assigned to one station.

Waiters and shift managers can see preparation status for the branch. Guests see preparation status for their table in the guest app. No push-notification system is required in this phase.

## 8. Preparation Tasks

Create a preparation task for each item or modifier component routed to a station, only after successful order submission. Draft carts create no tasks.

A task includes restaurant id, branch id, TableSession id, order id, order component id, preparation station id, station name snapshot, item name snapshot, quantity, notes, creation time, status, and status timestamps.

Statuses: `PENDING`, `IN_PROGRESS`, `READY`, `SERVED`, `CANCELLED`.

Kitchen employees update preparation progress for tasks in their branch. Waiters, shift managers, and restaurant owners may mark a dish served. Kitchen employees cannot mark served and cannot view payment details. Cancellation of a task is a staff operation with an audit record, not a guest action.

Each station has its own realtime KDS view. A station created in the Manager Console becomes available without a code change. The screen shows that station's tasks, notes, table and order identifiers, and elapsed time since creation.

## 9. Staff and Permissions

Enforce every permission in Cloud Functions and Firestore Security Rules. Hiding a button is not authorization.

A branch-scoped role cannot read or mutate another branch. Restaurant Owner and Platform Admin are the roles with broader scope.

### Platform Admin

Platform-level administration. Exceptional table closure is not a platform-admin substitute for the shift manager of the branch.

### Restaurant Owner

Full management of every branch of their restaurant:

- Menu, prices, modifiers, images.
- Preparation stations, states, and assignments.
- Branch service-charge configuration.
- Employees and roles in the restaurant.
- Audit history for the restaurant.
- Operational visibility: tables, orders, ledger, payments, and preparation status.
- Mark dishes served and record cash or external-terminal payments.
- Cancel an unpaid item-payment account and close a paid item-payment account.
- Close a TableSession normally when every normal closure condition is met.

Exceptional closure with outstanding debt is not part of the owner flow. Only a Shift Manager may do that.

### Shift Manager

Limited to the assigned branch:

- Manage that branch's menu, prices, modifiers, preparation stations, station assignments, and service-charge configuration.
- Manage branch employees within the limits below.
- View active tables, orders, bills, payments, and preparation status.
- Update preparation task status and mark dishes served.
- Record cash and external-terminal payments.
- Read audit history for the branch.
- Cancel an unpaid item-payment account and close a paid item-payment account.
- Close a TableSession normally when every normal closure condition is met.
- Exceptionally close a table with outstanding debt, with a mandatory reason and an audit record.

A Shift Manager may create another Shift Manager, a waiter, or a kitchen employee, and only inside the Shift Manager's own branch. A Shift Manager cannot create or promote a Restaurant Owner or Platform Admin, cannot change a Restaurant Owner's permissions, and cannot grant access outside that branch. Staff creation and role changes are server-authorized and audited.

### Waiter

Limited to the assigned branch:

- View active tables, submitted orders, the table ledger, and payment status.
- Mark dishes served.
- Record cash and external-terminal payments.
- Cancel an unpaid item-payment account.
- Close a paid item-payment account after it is `PAID`.
- Close a TableSession normally when every normal closure condition is met.

A waiter cannot manage menu, prices, stations, service charge, or staff roles. A waiter cannot perform exceptional table closure.

### Kitchen Employee

Limited to the assigned branch:

- View and update preparation tasks for stations in the branch.
- Open any station in the branch to work existing tasks.

A kitchen employee cannot view payment details, ledger amounts, or bills, and cannot change orders, menu, stations, staff, or payments.

### Item-payment account cancellation and closure

These are different from TableSession closure.

Cancellation is allowed only while the account is still `RESERVED`. The guest who created it may cancel it if they change their mind before payment is completed. A waiter, shift manager, or restaurant owner, inside their existing scope, may also cancel it. Cancellation releases that account's reserved quantities and returns its reserved bill amount to the shared table balance. It does not delete or edit the submitted order, does not create preparation tasks, and does not change preparation status. A `PAID` or `CLOSED` account cannot be cancelled.

If payment recording has already started, cancellation does not release the items in parallel with that payment. It waits for the payment result. When the payment succeeds, the account is `PAID` and the cancellation does not release anything. When the payment does not succeed and the account is still `RESERVED`, the cancellation then releases the quantities and the reserved bill amount.

The audit record includes actor, role, timestamp, account, and the affected quantities. The current audit policy does not require a reason for this cancellation. Exceptional table closure still requires a reason.

Closing an item-payment account is allowed only when its status is `PAID`. A waiter or shift manager, inside their branch, may close it. A restaurant owner may close it for any branch of their restaurant. They may do this while the TableSession is open and also after that TableSession is `CLOSED`. Closing the account does not reopen the table or the session, does not change orders, payments, or balances, and is audited. It is not performed automatically when payment succeeds. The account stays in history.

## 10. Waiter and Shift Manager Dashboard

Shared active-tables dashboard for the staff member's branch. Restaurant owners can open the same view for any branch they own.

For every active table show:

- Table label.
- Original bill total, including service charge.
- Amount paid toward the bill.
- Remaining bill balance.
- Tips received.
- Number of payments that included a tip.
- Number of open orders.
- Preparation status summary.

Opening a table shows submitted orders, preparation statuses, item-payment accounts, and each payment's bill amount, tip, and total collected. Staff can tell those three figures apart. Staff actions follow the status: cancel is available only for `RESERVED`; close account is available only for `PAID`; a `CLOSED` account is historical. Closing an account does not show or perform table closure.

## 11. Table Closure

Guests cannot close a TableSession.

Normal closure may be performed by a Waiter or Shift Manager for their branch, or by a Restaurant Owner for their restaurant, and only when all of the following are true:

- All orders are fully served or cancelled.
- No preparation task is still active (`PENDING`, `IN_PROGRESS`, or `READY`).
- No payment operation is still pending. An item-payment account in `RESERVED` is pending. An account that is `PAID` and not yet `CLOSED` is not pending and does not by itself block table closure.
- Outstanding balance is zero, including unpaid item-payment accounts.

A Waiter cannot perform exceptional closure. Closing an item-payment account is not table closure.

Exceptional closure:

- Only a Shift Manager may perform it.
- It may leave an outstanding balance.
- It requires explicit confirmation and a mandatory reason.
- The audit record stores actor, timestamp, restaurant, branch, session, and outstanding amount.
- Open item reservations are not silently marked paid and are not moved to the next session. They remain historical records on the closed session, included in the outstanding snapshot.

After any closure:

- The session status is `CLOSED`.
- Orders, item-payment accounts, payments, and tasks are kept.
- The table's active-session pointer is cleared so a later visit can open a new session.

Never delete historical orders or payments as part of closure.

## 12. Audit Logging

Audit records are created only by the server and are immutable. Clients cannot create, update, or delete them. A correction is a new audit record.

At minimum, log:

- Menu item and modifier creation, update, and deletion.
- Preparation station creation, update, pause, resume, and assignment changes.
- Staff role and permission changes.
- Payment recording and later payment adjustments.
- Item-payment account creation, reservation, payment, cancellation, release, and explicit closure.
- Order cancellation and other staff changes to submitted orders.
- Exceptional table closure.

Station-assignment entries include restaurant id, branch id, entity type, entity id, previous station id, new station id, actor uid, actor role, timestamp, and action.

Commit the business write and its audit record in the same transaction whenever the write set fits in one Firestore transaction.

Restaurant Owners read audit history for their restaurants. Shift Managers read it for their branch. Waiters, kitchen employees, and guests cannot read it.

## 13. Firebase Persistence and Seed Strategy

Firestore and Firebase Storage data must persist across emulator export/import restarts, backend restarts, Cloud Function deploys, application restarts, and repeated seed runs. Restarting a process is not the same as intentionally clearing an emulator database.

Seed may create missing initial data: restaurant, branch, tables, stations, menu categories, items, modifiers, initial station assignments, image references, and initial configuration.

Seed must:

- Use stable ids and an explicit seed version.
- Create missing documents rather than overwrite managed fields.
- Never overwrite service-charge settings, station assignments, menu images, or other restaurant-managed configuration.
- Never reset or delete live sessions, orders, payments, item-payment accounts, tasks, or audit logs.
- Be safe to run repeatedly.

Keep demo/emulator seed separate from production initialization. Destructive reset is disabled in production and must fail if the target is not the emulator.

Store menu images in Firebase Storage. Store the object path and URL metadata in Firestore. Do not use local temporary filesystem paths as the source of truth. Replacing one image must not delete unrelated menu data. Application restarts must not remove images.

## 14. Firestore and Backend Requirements

All business data is scoped by `restaurantId`. Branch-owned data also has `branchId`.

Server-side validation is required for restaurant and branch ownership, the active TableSession, menu availability, current prices, modifier rules, station assignment and station state, order submission, component reservation, shared payable balance, staff permissions, and table closure.

Never trust prices, totals, station ids, or payment amounts from the browser.

Use transactions for shared state. Use realtime listeners for guest, staff, and kitchen views.

Financial authority is defined as follows:

- Order component snapshots are authoritative for what was ordered and the unit price.
- Item-payment account quantities and reserved bill amounts are authoritative for which quantities are held and how much of the shared balance those unpaid accounts hold. Shared payments do not add per-item coverage fields.
- Item-payment accounts are authoritative for which reserved quantities belong to which account, and for whether that account is `RESERVED`, `PAID`, `CLOSED`, or `CANCELLED`.
- Payment documents are authoritative for bill amount, tip, total collected, method, and status.
- Branch service-charge settings are authoritative for the rate.
- Session ledger totals are a projection written in the same transaction as the change that caused them. They are not a second place to edit money.

## 15. Guest Experience

### Implemented guest web

QR and NFC both open the same mobile-browser URL, `/g/<publicToken>`. The guest app is `apps/guest-web`, hosted at `/g/`. It does not resolve the token or choose a restaurant, branch, or table in the browser.

1. The page initializes Firebase and keeps production App Check. Local Vite can use the emulators.
2. If this browser has no Firebase user yet, the app signs in anonymously and keeps that user on refresh. A returning anonymous user is not signed in again. A lost browser is a new anonymous user and a new participant on the current open session. There is no recovery code.
3. The app calls `joinOrCreateTableSession` with `{ publicToken }` only. A failed join stays on an error screen.
4. The app calls `getGuestBranchMenu` with `{ sessionId }` from that join. The callable loads the participant, requires the session to be `OPEN`, and reads the menu for that session's branch. A client-supplied restaurant, branch, or table id is ignored. The browser does not query menu collections.
5. The screen shows the restaurant name, branch name, table label, a connected state, and the branch menu: category, name, description, price, image, and availability when those fields exist. An empty menu and a menu read failure stay on screen as guest-facing messages.
6. `askGuestMenuAssistant` answers from the same Agent Gateway, Gemini or OpenAI configuration, menu catalog, and fail-closed grounding as the device waiter. The turn is marked menu-only: order mutations are not applied, and a request to order is told that phone ordering is not available yet. If the menu data does not support the answer, the assistant says so and the UI marks that the answer is not a guess. Guest text cannot switch the restaurant, branch, table, or session. `get_menu_item` returns an item only when that item is in the current branch catalog: active menu for the branch, active category, item available, and branch setting available. An id from another branch or restaurant is not returned.

The UI is mobile-first, uses the existing Hebrew, English, and Russian resources, and sets RTL for Hebrew. Menu text stays in the language stored on the menu. The page does not show the public token, Firebase ids, or participant ids. Guest Analytics does not collect the raw `/g/<publicToken>` path. Automatic page views are off, and any configured page location uses `/g/:publicToken`.

Guest menu-assistant history is stored by the Admin SDK at `tableSessions/{sessionId}/guestMenuThreads/{authUid}`. Clients cannot read or write that thread. The history write re-reads the session in the same transaction and writes only while that session still exists, is `OPEN`, and still has the same restaurant and branch. A session that closes during the request is left closed, the turn is not stored, and the guest is told the message was not saved. Refresh reuses the anonymous user, calls join again, and reloads the menu. Join remains idempotent.

A participant can still get the session document, including its ledger fields, and a same-session order, payment, payment intent, or item-payment account whose restaurant and branch match that session. A document for another session is denied. That read is the current rules behavior. It is not a guest-app query, and the payments-phase visibility decision is still open.

### Not in this guest release

These stay later phases. The guest app does not collect a name or phone number, and it does not implement them partially:

- Optional display name.
- Draft carts, modifiers in an order, confirmation, and submit.
- Table orders, preparation status, and the shared ledger.
- Item-payment accounts, shared-balance payments, service charge, and tips.
- Staff payment recording.
- Live voice on the phone.
- Push notifications, recovery codes, and mandatory registration.

No mandatory registration, phone number, recovery code, SMS, WhatsApp, or push notification.

## 16. Important Data Integrity Rules

1. One active TableSession per table.
2. One overall ledger per TableSession.
3. No personal bills or personal guest accounts.
4. Draft carts are not part of the ledger and create no kitchen tasks.
5. Only submitted orders affect the ledger.
6. Guests cannot edit or cancel submitted orders.
7. Guests may submit more orders during an open session.
8. All guests can see all submitted orders and ledger figures for that session.
9. A quantity reserved or paid through an item-payment account cannot be selected onto another item-payment account.
10. Releasing a reservation restores that quantity and that reserved bill amount. It does not change the order or the kitchen.
11. Partial quantities are supported. The billable amount for a selection is `MIN(full selection price, remaining shared table balance)`.
12. No payment toward the bill can exceed the remaining shared table balance, including when several guests pay at once.
13. Tips never change the remaining bill balance. The total collected toward the bill never exceeds the original bill total.
14. All financial calculations, reservations, and payments are server-authoritative, transactional, and idempotent.
15. A failed payment does not auto-release a reservation, and a successful payment does not auto-close the item-payment account.
16. Each menu item and modifier option has exactly one station in its own branch.
17. Station changes affect new orders only.
18. A paused station accepts no new tasks and keeps existing tasks.
19. Service charge is branch-scoped and must not be applied twice.
20. Audit logs are immutable and server-generated.
21. Seed never resets live operational data or managed configuration.
22. Restarts and deploys must not erase persistent Firestore or Storage data.
23. Normal operational workflows must not delete historical orders or payments.

## 17. Implementation Phases

Implement only after explicit approval of the architecture plan, and only in dependency order:

1. Contracts, security rules, indexes, and the payment-allocation model.
2. Restaurants, branches, tables, QR/NFC resolution, anonymous participants, and atomic session join.
3. Guest web at `/g/<publicToken>`: anonymous join, branch menu, and the existing menu assistant in read-only mode. Draft carts, confirmation, and server-side submit stay later.
4. Branch preparation stations, assignment, task generation, KDS, and realtime status.
5. Table ledger, item-payment accounts, shared-balance payments, service charge, tips, and concurrency protection.
6. Staff dashboards, roles, payment recording, normal closure, exceptional closure, and audit history.
7. Rules tests, concurrent session tests, concurrent payment and double-allocation tests, seed idempotency, multi-branch isolation, routing, KDS, and audit immutability.
8. Port live voice and order actions onto guest session membership, then remove the legacy device guest path. Text menu questions already use the Agent Gateway from the guest web app and do not place orders.

## 18. Still Unresolved

These items are intentionally not decided. Implementation must not invent answers for them:

- VAT, tax inclusivity, and Israeli legal receipt treatment. Do not implement a tax policy or a receipt provider until this is decided. The ledger keeps bill amount, service charge, and tip separate so that integration can be added later.
- Legal service-charge display and rounding requirements beyond the single half-up charge on the item subtotal.
- NFC payload details other than "the same HTTPS URL as the QR".
- Retention, deletion, and consent for any future customer profile.
- Screen-by-screen Hebrew and English copy, including RTL layout.
- The full catalog of staff order adjustments beyond audited cancel/change of unpaid, unreserved quantities.
- The operational workflow for correcting a payment that was recorded incorrectly, beyond "new audited document, never edit or delete the payment".

## 19. Approval

Phase 1 contracts and security rules are approved. Phase 2 table-entry tokens and atomic `joinOrCreateTableSession` are implemented. The guest web app now joins through that callable, shows the server-resolved branch menu, and asks the existing menu agent without ordering. Draft carts, order submit, payments, kitchen, and live voice on the phone are still later phases.

The `tableSessions` composite index on `tableId` and `status` is in `firestore.indexes.json` and is still required when a join repairs a missing session pointer. It has not been confirmed deployed. Do not treat production entry as ready until that index is deployed and READY.
