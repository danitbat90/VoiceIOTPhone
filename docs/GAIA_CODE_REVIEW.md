# GAIA code review

Reviewed against `docs/blueprint/GAIA – What to Build (Simple Spec v1.0) (9).pdf` and the implemented Firebase product. Older docs were not used to override the spec or `docs/GAIA_SCREEN_PROGRESS.md`.

This pass did not add screens, Tabit, Order for a Friend, or new infrastructure. It did not deploy, merge, or push. Browser, theme switching, mobile layout, and Hebrew RTL were not inspected.

## What already holds

These were read and left alone:

- Restaurant and branch isolation in `firestore.rules`. A restaurant owner cannot read or write another restaurant. A shift manager's rules require that manager's branch. Client create/update/delete is denied for orders, payments, payment intents, item accounts, table sessions, preparation tasks, and service requests.
- App Check is on for callable exports outside the local emulator. `ENFORCE_APP_CHECK=false` does not turn it off.
- Prices, modifier minimums and maximums, allergen ids, and payment amounts are recomputed in Cloud Functions. The guest bill lock is derived in `getGuestTableBill`. Clients do not write it.
- Cash holds are transactional. Two racing remainder requests: one wins. A second payment of a locked remainder is rejected. Cancel releases the hold. A rejected card writes no payment. Selected-line collection already moved `quantityReserved` to `quantityPaid`.
- Named allergens on a personal order travel from the draft cart to the order line, the held task, the approval card, the released kitchen or bar ticket, and the runner pickup. A flag with no name still waits for the manager. An unknown id is rejected.
- Kitchen and bar ready/undo, runner pickup/recall, service-request settings, and the end-of-day use of timezone, shift hours, and cutoff match the progress notes. Settings that are stored only (approval reminder, guest memory, restaurant info) are still stored only.

## Findings

### 1. Paying a line-locked cash account by card left the runner request open

- Severity: High
- Category: functional
- Status: fixed
- Files: `functions/phoneFloor.js` (`recordStaffPayment`, `completeGuestCheckout`)

A selected-line cash request stores an `OPEN` payment intent and a `RESERVED` item account. Cancel closed both. Card checkout and a staff payment that named the account settled the account and left the intent `OPEN`. Runners kept showing the cash job. Collecting it then failed because the account was no longer `RESERVED`.

Correction: in the same transaction that marks the account paid, set a still-open intent for that account to `RECORDED`. No second payment is written.

### 2. A whole-bill payment did not mark the lines paid

- Severity: High
- Category: functional
- Status: fixed for a payment that covers the current open remainder
- Files: `functions/phoneFloor.js`, `functions/phoneOrdering.js`

A cash request with no selected lines, and a demo-card payment of the shared remainder, moved `paidMinor` only. `quantityPaid` stayed 0, so after the balance hit zero the guest bill showed the lines as Open again.

Correction: when an immediate payment equals the current shared payable, mark every unreserved unpaid unit as paid. A smaller shared tender still does not guess which dishes it covered. A remainder hold now stores the open quantities from the moment it is created; collecting it after a newer dish is finding 15.

### 3. Voice and chat quoted a price that dropped paid extras

- Severity: High
- Category: functional
- Status: fixed
- Files: `functions/guestLiveCart.js`

`describeLines` used `item.price * quantity`. `submitGuestOrder` also charges each modifier `priceDelta`. The guest could hear one total and be billed another.

Correction: `quoteCartLine` adds the selected options' `priceDelta`, and the cart description uses it.

### 4. Chat confirmation dropped the drink timing chosen on My order

- Severity: High
- Category: functional
- Status: fixed for chat confirmation. Voice submit is still open.
- Files: `apps/guest-web/src/GuestExperience.tsx`

My order sent `NOW`, `WITH_STARTERS`, or `WITH_MAINS`. The chat confirm button called `submitCart` without that choice, so the server stored `NOW`.

Correction: chat confirm uses the same timing as the order-sheet button. `submitGuestLiveCart` still does not receive it, because the voice tool does not see the sheet. That remains open.

### 5. A shift manager could pin a shared dish to one branch

- Severity: Medium
- Category: security
- Status: fixed
- Files: `functions/phoneOrdering.js` (`setMenuItemPreparationStation`), `firestore.rules` (menu item updates are already owner-only)

The callable used the Admin SDK. It let any staff member who can operate the station write `preparationStationId` and `branchId` onto the restaurant menu item. A shift manager of branch A could make a shared dish fail ordering at branch B. Direct client updates were already denied.

Correction: only `PLATFORM_ADMIN` and `RESTAURANT_OWNER` may call it. The update sets `preparationStationId` and does not write `branchId`. An item that already belongs to another branch is rejected.

A shared item still has one station id. Submit rejects a station from another branch. Multi-branch routing is not solved here; the callable no longer scopes the item as a side effect.

### 6. Voiding a dish from the pass left its priced extras on the bill

- Severity: Medium
- Category: functional
- Status: fixed
- Files: `functions/phoneFloor.js` (`advancePreparationTask`)

Manager rejection cancels the line and its modifiers. Cancelling the primary preparation task cancelled only that component. Modifier prices stayed in the gross, and the modifier tasks stayed open.

Correction: cancelling the primary task cancels its modifiers and their open tasks in the same transaction, with the same reserved-or-paid guard.

### 7. Reserving part of a line locked the whole line

- Severity: Medium
- Category: functional
- Status: fixed
- Files: `functions/phoneOrdering.js` (`getGuestTableBill`)

`claimSelection` reserves the requested quantity. The lock treated any `quantityReserved > 0` as the whole line, so the guest could not pay the units still available.

Correction: the line is `reserved` or `waiting_for_runner` only when no unit remains. A partial reservation stays `open` for the leftover quantity. A new remainder hold no longer paints every later open line as waiting; that hold stores its own lines, which is finding 15.

### 8. The same dish with a different kitchen note collapsed into one cart line

- Severity: Medium
- Category: functional
- Status: fixed
- Files: `functions/guestLiveCart.js`, `apps/guest-web/src/GuestExperience.tsx` (the sheet already included the note)

The server signature ignored notes, then added the quantities and dropped the incoming note. The kitchen could see one note on a larger quantity.

Correction: the signature includes the trimmed note. Different notes stay separate lines.

### 9. The table priced the dish base while the bill priced base plus extras

- Severity: Medium
- Category: functional
- Status: fixed for sent lines
- Files: `functions/guestTableView.js`

Sent personal rows used `unitPriceMinor` without modifier prices. Shared rows already used `lineTotalMinor`.

Correction: a sent row's unit price includes per-unit modifier prices. Unsent draft rows still use the menu base price, because the draft does not store option prices.

### 10. Shared dishes dropped the allergy flag on the guest table

- Severity: Medium
- Category: functional
- Status: fixed
- Files: `functions/guestTableView.js`, `apps/guest-web/src/GuestTableView.tsx`, `apps/guest-web/src/entryFlow.ts`

For the table, submit stored `allergyFlag`, `guestAllergens`, and the note on the order and the kitchen task. The shared card published to guests had none of them.

Correction: the shared item carries the flag, the names, and the note, and the card shows them.

### 11. The floor task list kept the allergy flag and dropped the names

- Severity: Medium
- Category: functional
- Status: fixed
- Files: `functions/phoneFloor.js` (`getTableFloor`), `apps/manager-console/src/FloorPanel.tsx`

Kitchen, bar, runners, and the approval card already showed gluten and egg. The floor row printed "Allergy" only.

Correction: the floor payload includes `guestAllergens`, and the row uses the existing label map.

### 12. A failed bill refresh was treated as success

- Severity: Medium
- Category: functional
- Status: fixed
- Files: `apps/guest-web/src/GuestExperience.tsx`, `packages/i18n/src/messages.ts`

The first load, the five-second poll, the post-chat reload, and opening the bill all swallowed a `loadBill` failure. Pay kept using the last `sharedPayableMinor`. A short stale amount can still be recorded as a partial tender.

Correction: a failed load sets `billUnavailable`, shows that payment is off, and disables cash, split save, and demo pay until a load succeeds. Cancel of an existing hold stays available.

### 13. A station whose name contains "bar" or "בר" was treated as drinks

- Severity: Medium
- Category: functional
- Status: fixed for the substring false positive
- Files: `apps/manager-console/src/runnerJobs.ts`

`isDrinkPickup` matched `bar` inside `Barbecue` and `בר` inside `ברביקיו`. Those mains left the kitchen board and showed as drink pickups. Course `drink`, `drinks`, and `beverage` were already correct.

Correction: the station name matches `bar` or `בר` as its own word. `Bar` and `בר` still count as drinks.

Wine stored as course `wine`, the menu-search drink lane, and alcohol-without-a-drink-course are still three definitions. They were not merged. See the open item below.

### 14. Guest allergen ids are copied in two places

- Severity: Medium
- Category: maintainability
- Status: guarded, not merged
- Files: `functions/guestAllergens.js`, `packages/i18n/src/messages.ts`, `apps/guest-web/src/guestDishDetails.ts`

The server allow-list and the i18n label keys match today, including `peanut` / `peanuts` and `nuts` / `tree-nuts`. Nothing previously failed if they drifted. A new label would show a chip the cart save rejects.

Correction: `functions/guestAllergens.test.js` fails if any `allergenLabels` block in the message catalog disagrees with `GUEST_ALLERGEN_IDS`. The lists were not moved into a new package.

## Open items

These were confirmed in code and not changed. Each one either needs a product decision or would change report or firing behavior that this pass was not authorized to reinterpret.

### Guest drink timing is still rewritten to the fire gate

- Severity: Medium
- Category: functional
- Files: `functions/phoneOrdering.js` (the `releaseAt` / `serviceTiming` assignment), `apps/manager-console/src/stationTickets.ts`

The sheet and chat now send the guest's choice. The server stores `serviceTiming` equal to the computed `releaseAt`. `WITH_MAINS` is kept only when the visit already has a starter and a main. `WITH_STARTERS` is kept only when this is the first starter order and every starter needs approval. Every other choice is stored as `NOW`. Bar groups by `serviceTiming`.

A drinks-only cart sent "With mains" is ticketed as `NOW` and fires immediately. Keeping the guest's words on the ticket while firing now would put an active drink in the "with mains" group. Holding it until a main exists would change when the bar sees it. That choice is open.

`submitGuestLiveCart` still omits timing, so a voice send does not use the sheet's choice.

### Runner, kitchen, and bar age from order creation

- Severity: Medium
- Category: functional
- Files: `apps/manager-console/src/runnerJobs.ts`, `apps/manager-console/src/stationTickets.ts`, `functions/phoneFloor.js`

Ready pickups age from `createdAt`. A dish that cooked for longer than the runner red threshold is already red when it becomes ready. Kitchen and bar age from the same stamp, so allergy hold time counts as cooking time. Ready does not store `readyAt`. Release does not store a release time.

The saved timers are applied. The clock they measure is the open question. Stamping `readyAt` and a release time would change which cards are orange and red. Not changed in this pass.

### End-of-day guest counts and shift windows do not follow the payment day

- Severity: Medium
- Category: functional
- Files: `functions/endOfDayMath.js`, `apps/manager-console/src/EndOfDayReport.tsx`

Sales sum `RECORDED` payments inside the zoned window and exclude tips. `refundMinor` stays 0 because there is no refund document.

A session is included when it opened in the window or any of its payments fall in the window, so a table opened before the cutoff and paid after it can count on both dates. Top dishes use `orders.submittedAt` and include unpaid orders. Morning and dinner use clock times on the calendar date and are not clipped to the business-day cutoff, so one payment can sit in one date's All day and the next date's Morning. The on-screen total includes `unclassifiedMinor`; the card and cash rows do not. Current methods are cash, demo card, and external terminal, so that gap is latent.

Changing these numbers changes the report. Not changed here.

### A remainder hold does not follow dishes added later

- Severity: Medium
- Category: functional
- Status: fixed
- Files: `functions/phoneFloor.js`, `functions/phoneFloor.test.js`

The hold stored an amount, not the lines. If a new dish arrived before collection, `sharedPayableMinor` was no longer 0, so collection did not mark the original units paid. The amount-only flag also marked those newer open lines as waiting for the runner.

Correction: a remainder cash request now reserves the quantities that are open in that transaction and stores them on an item account linked to the intent. Collection and cancellation use those stored lines. A dish ordered afterward is not on the account, stays unpaid, and can be reserved on its own. Two remainder requests in one race leave a single reserved unit.

Evidence: `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/phoneFloor.test.js"` — 17 tests, passed, 0 skipped. Includes `a remainder hold keeps its original quantities when a later dish is ordered`, `cancelling a remainder hold releases only the quantities it reserved`, `two remainder holds cannot reserve the same quantity`, and `a legacy amount-only hold cannot be collected and can be replaced`.

A hold created before this change still has only `holdMinor`. `recordStaffPayment` rejects that intent before any write: totals and quantities stay as they were, and the same idempotency key does not record a payment. Cancel still subtracts `holdMinor` from `reservedMinor` and does not touch quantities. A new remainder request after that cancel stores the quantities that are open then. Demo card checkout and a staff payment that does not name the intent cannot collect it either. An immediate payment of whatever the bill is at that moment, with no prior hold, still settles the units open in that same transaction. A smaller tender still does not guess dishes.

### Unsent table rows omit modifier prices

- Severity: Low
- Category: functional
- Files: `functions/guestTableView.js` (`unsentRows`)

Draft lines store modifier ids, not prices. The sent-line fix does not cover the unsent row. The cart total on My order already includes extras.

### Unused order-draft client writers

- Severity: Low
- Category: maintainability
- Files: `packages/firebase-data/src/menuOrders.ts`

`subscribeOrderDraft`, `createConversationSession`, `saveConversationSummary`, `createOrderDraft`, `updateOrderDraftContents`, and `transitionOrderDraft` have no UI or test caller. `subscribeOrderDrafts` and `subscribeBranchOrderDrafts` are used. They were not deleted. They are package exports, and the order-draft collection is still read by the table view.

### Direct `addGuestOrderLine` still omits the note, the allergy flag, and the named allergens

- Severity: Low
- Category: functional
- Status: already recorded in the screen progress. Not the path Guest Web uses when draft save exists.

## Verification

Passed:

- `node --test functions/guestAllergens.test.js functions/guestTableView.test.js` — 10 passed, 2 skipped because the Firestore emulator was not set. Includes the allergen-list match and the shared-dish allergy and extra-price checks.
- `node --test functions/guestExperience.test.js --test-name-pattern "quoted cart|guest live cart keeps"` — the quoted-line and note-signature tests passed. The file's emulator cases were skipped in that run.
- `node --test functions/phoneFloor.test.js --test-name-pattern "settling open units"` — 1 passed. The emulator cases were skipped.
- `npm test --workspace guest-web -- --run src/guestDishDetails.test.ts src/GuestExperience.test.tsx src/GuestTableView.test.tsx src/guestMenuBrowse.test.ts` — 4 files, 57 tests, passed. Includes chat confirm sending `WITH_MAINS`, payment turning off after a failed bill refresh, and the shared-card allergy note.
- `npm test --workspace manager-console -- --run src/runnerJobs.test.ts src/stationTickets.test.ts src/approvalQueue.test.ts` — 3 files, 7 tests, passed. Includes `Barbecue` and `ברביקיו` staying food.
- `npm run typecheck --workspace guest-web` — passed.
- `npm run typecheck --workspace manager-console` — passed.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/phoneFloor.test.js"` — 12 tests, passed. Includes the previous cash-hold cases plus whole-bill line settlement, a card payment closing the runner request, a partial reservation staying open, modifier cancel, and the shift-manager station denial.

Not run:

- `npm run test:security`. Firestore rules were not edited.
- `npm run test:functions` as a full suite. The known voice-instruction mismatch recorded in the screen progress was not part of this change and was not re-run.
- `npm run typecheck` at the repo root.
- Browser checks for theme, mobile, or RTL.

`packages/i18n` has no `typecheck` script. Guest-web typecheck covers the new `billUnavailable` string.

## Resume

Implementation of the remaining screens can resume. The next screen in the progress file is still the guest table view confirmation banner. The open items above should be decided before treating drink timing, station age colors, or the end-of-day guest count as finished. Visual completion of the screens already marked functionally complete is still outstanding.
