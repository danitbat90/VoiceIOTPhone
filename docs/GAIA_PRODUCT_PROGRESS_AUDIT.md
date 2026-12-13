# GAIA product progress audit

Audit date: 13 December 2026.  
Specification: `docs/blueprint/GAIA – What to Build (Simple Spec v1.0) (9).pdf` (internal title **Simple Spec v1.1**, 24 Nov 2026, 60 pages).  
Compared with the current source, `docs/GAIA_SCREEN_PROGRESS.md`, and `docs/GAIA_CODE_REVIEW.md`.

This pass did not change source, tests, rules, or configuration. It did not run the test suite, a typecheck, a build, the Firestore emulator, or a browser.

## How completion is counted

Each requirement has one primary status:

- **Fully Implemented** — the behavior is in the code and backed by a test or by a direct read of the enforcing function.
- **Partially Implemented** — a real slice works, and a meaningful spec behavior does not.
- **Missing** — not implemented.
- **Needs Verification** — code may exist, and this audit did not find enough evidence that it works.
- **Parked** — explicitly deferred.
- **Out of Scope** — explicitly excluded.

The headline percentage counts only **Fully Implemented** items. Partial and unverified items stay in the denominator and add nothing to the numerator. Parked and out-of-scope items are excluded from every percentage.

A second figure, **half-credit**, counts each partial item as one half. It is a sensitivity check, not the completion number.

Each requirement is counted once, in one primary domain. Domain percentages therefore add up to the overall functional total.

Screens are not the unit. A screen with a working main path is still partial when a required behavior on that screen is absent. Visual match is a separate score, because this audit did not open the app.

## Executive summary

**Overall functional completion: 35% (26 of 75).**  
If partial work is credited at one half: **55% (41 of 75).**  
One requirement is unverified and is not counted as done. Eighteen requirements are missing.

| Score | Strict completion | What the denominator is |
|---|---|---|
| Functional implementation | **35% (26/75)** | Unique in-scope product behaviors below |
| Backend and business logic | **50% (10/20)** | Server rules, transactions, and scheduled work |
| Frontend and screen implementation | **0% (0/21)** | In-scope screens. All 21 are partial. Half-credit **50%** |
| Visual compliance | **0% (0/12)** | Mockups, direction, theme, states. Half-credit **29% (3.5/12)** |
| Security and permissions | **88% (7/8)** | Tenant isolation, App Check, money writes, roles |
| AI and voice | **25% (2/8)** | Same eight AI requirements as the domain score |
| Testing and quality assurance | **25% (2/8)** | Suites that exist versus journeys that are unproven |
| Infrastructure and operations | **38% (3/8)** | Runtime, cleanup, monitoring, backup, deploy |

### Domain completion (functional requirements only)

| Domain | Strict | Half-credit |
|---|---|---|
| Guest experience | 38% (10/26) | 65% |
| Kitchen, bar, and runners | 45% (5/11) | 55% |
| Manager console and staff | 8% (1/13) | 35% |
| Payments and financial operations | 50% (4/8) | 63% |
| Admin settings that change behavior | 44% (4/9) | 44% |
| AI and conversation | 25% (2/8) | 56% |

### What is solid

- A guest can join a hostess-opened table from a tokenized QR, browse a branch menu, hide allergens, open a dish, choose required options and paid extras, name allergens, send an order, and see a shared table.
- Allergy, first-alcohol, and quantity-over-three holds stop the line until a manager decides. Named allergens survive approval and show on the kitchen, bar, runner, and approval surfaces.
- Kitchen and bar can mark a ticket ready in one tap and undo it. Runners can pick up food and drinks, complete service requests, and record cash.
- Cash holds are transactional. A rejected demo card does not write a payment. Clients cannot create orders, payments, tasks, or service requests. App Check is enforced on hosted callables, and `ENFORCE_APP_CHECK=false` does not turn it off.
- The agent is instructed to answer menu facts from tools. Prices and modifier bounds are recomputed in Cloud Functions.
- Saved timezone, shift hours, cutoff, station timers, cash, voice, and the six guest-request buttons are read by the features that use them.

### What still blocks a complete product

- The guest’s drink timing is not what the bar keeps, and a voice send never sends that choice.
- The end-of-day guest count and shift windows can put the same table or payment on two dates.
- There is no licensed card, wallet, or Bit checkout, no provider receipt, and no refund.
- Remakes, complaints, four-state stock, the three-minute approval push, station heartbeats, and “needs clearing” are not built.
- Auto-open, the approval reminder, and restaurant info are saved and do not change guest or staff behavior.
- No in-scope screen has been shown to match its approved mockup. Hebrew, English, and Russian have real copy. Spanish and French guest/manager catalogs are English. Arabic is only partly translated. The spec’s single warm theme is not what shipped: the app also has a dark theme and palettes.

### Production readiness

**GAIA is not ready for production.**

The demo path can seat guests, take an order, hold an allergy, cook it, run it, and take demo-card or cash payment inside one restaurant. That is a pilot skeleton. It is not a complete service. Drink timing and the end-of-day guest and shift totals can still disagree with what the guest or the accountant sees. A remainder hold now keeps the quantities it reserved when it was created. Real card acquiring, receipts, refunds, and the shift-manager exception tools in the spec are absent. Visual and mobile behavior were not confirmed in a browser.

## Settled decisions

These are not open work:

| Decision | Status |
|---|---|
| No Tabit integration | Out of scope |
| Order for a Friend / Invite a Friend | Out of scope (spec V2) |
| Cash collection by runners | In scope, and implemented |
| Guest memory | Parked |
| Tax invoicing / registered receipt provider | Parked (spec section 8) |
| No new infrastructure stack | Respected by this audit |

Where an older note conflicts with the PDF, the PDF wins. `docs/GAIA_CODE_REVIEW.md` is more accurate than `docs/GAIA_SCREEN_PROGRESS.md` on drink timing. The progress note says the guest choice is sent. The server then replaces it. Both statements are true, and the second one means the feature is not done.

## Domain scorecard

| Domain | Full | Partial | Missing | Unverified | Parked / out of scope | Completion |
|---|---:|---:|---:|---:|---|---|
| Guest experience | 10 | 14 | 2 | 0 | Order for a Friend is out of scope | 38% (10/26) |
| Kitchen, bar, runners | 5 | 2 | 4 | 0 | Tabit runner close is out of scope | 45% (5/11) |
| Manager and staff | 1 | 7 | 5 | 0 | — | 8% (1/13) |
| Payments | 4 | 2 | 2 | 0 | Tabit close is out of scope | 50% (4/8) |
| Settings that must take effect | 4 | 0 | 5 | 0 | Guest memory is parked | 44% (4/9) |
| AI and voice | 2 | 5 | 0 | 1 | — | 25% (2/8) |
| **Functional total** | **26** | **30** | **18** | **1** | **4 excluded** | **35% (26/75)** |

Half-credit on the functional total: (26 + 15) / 75 = **55%**.

## Requirement matrix

Evidence is a file that enforces or tests the behavior. “Visual” is separate from functional status.

### A. Guest experience (10/26)

| ID | Spec | Requirement | Status | Evidence | Remaining work | Visual |
|---|---|---|---|---|---|---|
| A1 | p.3, p.14 | One QR per table carries an unguessable token. | Fully Implemented | `packages/firebase-data/src/tableEntry.ts`, `functions/index.js` `issueTableEntryToken` | — | Unverified |
| A2 | p.2–3, p.14 | A closed table tells the guest to ask staff. Default is hostess-gated. | Fully Implemented | `apps/guest-web/src/JoinTableScreen.tsx`, `packages/i18n/src/messages.ts` `tableNotOpen` | — | Unverified |
| A3 | p.14 | Join asks for a name, lists who is already there, offers six languages, and opens the chat. | Fully Implemented | `JoinTableScreen.tsx` labels for he, en, ru, ar, es, fr | The rest of the app does not follow es/fr. See H8. | Unverified |
| A4 | p.2, p.14 | “Join the table” unlocks mobile audio so Gaia can speak, including iOS Safari. | Partially Implemented | `apps/guest-web/src/firebaseGuest.ts` creates an `AudioContext` on a later gesture | Join itself does not prime playback. iOS was not exercised. | Unverified |
| A5 | p.3 | A rescan returns the same guest. After the table is cleared, the next scan is a new session. | Partially Implemented | `functions/tableSession.js` `joinedAfterStarters` | “Needs clearing” does not exist, so the paid-then-cleared cycle is not the spec cycle. | Unverified |
| A6 | p.16–17 | Each guest has a private chat and Chat / Menu / Table / Bill. | Fully Implemented | `apps/guest-web/src/GuestExperience.tsx`, `GuestChatScreen.tsx` | — | Unverified |
| A7 | p.1, p.17 | Push-to-talk, voice shown as text, spoken replies, mute, voice on by default. | Partially Implemented | `useGuestChatVoice.ts` starts unmuted; `GuestChatMute` | Voice submit drops drink timing (F4). Not checked in a browser. | Unverified |
| A8 | p.17 | Chat shows quick replies, an editable unsent card, and an approval status line. | Partially Implemented | Drink choices and chat confirm in `GuestExperience.tsx` | The chat is not the spec status strip for every hold. | Unverified |
| A9 | p.18–19 | Search, categories, vegetarian/vegan, session-only “hide my allergens”, unverified-allergen warning, unavailable dishes not addable. | Fully Implemented | `guestMenuBrowse.ts`, `GuestExperience.test.tsx` (“Allergens not verified”) | Four-state stock is M7, not this row. | Unverified |
| A10 | p.19 | Dish sheet: required choices, paid extras, free removals, allergy names, note, For the table, Ask Gaia, configured total. Unsent lines can be edited. | Fully Implemented | `guestDishDetails.ts`, `GuestDishDetailsSheet.tsx`, `guestDishDetails.test.ts` | Ask Gaia inserts a local line, not a model turn (A11). | Unverified |
| A11 | p.19 | “+ Add” makes Gaia confirm in the chat. | Partially Implemented | Local assistant string in `GuestExperience.tsx` | Not a model turn. | Unverified |
| A12 | p.19 | A dish that sells out while the sheet is open is greyed immediately. | Partially Implemented | Menu load path | No live stock subscription. | Unverified |
| A13 | p.21–22 | Everyone sees the same table: guests, dishes, shared items. | Fully Implemented | `GuestTableView.tsx`, `functions/guestTableView.js` | — | Unverified |
| A14 | p.3, p.22 | Starters go to the kitchen only once the guests who are ordering have confirmed. | Partially Implemented | `orderingConfirmation` and the banner tests in `GuestTableView.test.tsx` | `guestTableView.test.js` still fires a starter while another guest is choosing. The banner does not hold the kitchen. | Unverified |
| A15 | p.22 | Gaia nudges anyone still choosing in their private chat. | Missing | No nudge sender in `functions/` or guest chat | Spec does not give the words or the interval. Do not invent them without a product decision. | — |
| A16 | p.3, p.22 | After starters, Gaia asks before firing mains. No starters means mains fire on confirm. Desserts fire immediately. | Partially Implemented | `courseProgress` phase `mainsPrompt`; `startGuestMains` in `functions/index.js` | The ask is a table banner, not a private Gaia question. Drink timing still collapses to the fire gate (A18). | Unverified |
| A17 | p.4, p.22, p.30 | “For the table” splits across everyone or a subset, locks after any share is paid, and indivisible amounts sum exactly. | Partially Implemented | `setSharedDishAllocation` in `guestTableView.js` stores `ALL` or `SUBSET` and refuses a locked order | No agorot allocator was found. The bill is not a per-guest share of that dish. | Unverified |
| A18 | p.3, p.24, p.39 | Drinks ask now / with starters / with mains, and that choice is what is stored and shown. | Partially Implemented | `GuestExperience.tsx` sends `WITH_MAINS`; chat confirm uses the same value (`GuestExperience.test.tsx`) | `phoneOrdering.js` sets `serviceTiming` to the computed `releaseAt`. `WITH_MAINS` survives only when the visit already has a starter and a main. A drinks-only “with mains” is stored as `NOW`. | Unverified |
| A19 | p.27–28 | Configured request buttons, My requests, cancel, Something else opens chat and does not create a request. A rejected send is not listed as sent. | Fully Implemented | `GuestServiceScreen.tsx`, `cancelGuestService`, `GuestServiceScreen.test.tsx` | Missing Item and Return Dish are A20. | Unverified |
| A20 | p.4, p.28 | A missing item or a returned dish goes through chat so Gaia can offer a remake. | Missing | `GuestServiceScreen.tsx` still sends `MISSING_ITEM` and `RETURN_DISH` as note requests | Remake tickets, pricing, and the manager queue are M3. | — |
| A21 | p.29–30 | Bill shows total, paid, and left, and can pay my share, pay for others, or pay the remainder. | Fully Implemented | `guestBillSummary.ts`, `GuestExperience.test.tsx` | Who-paid is A22. | Unverified |
| A22 | p.30 | Each row shows open, waiting for runner, or paid, who paid, and the method. Everyone is told when someone else pays. | Partially Implemented | Lock badges in the guest bill tests | A payment is not stored against one guest, so “paid by” cannot be shown. No table-wide notification of a covering payment. | Unverified |
| A23 | p.31–32 | Pay shows the amount and the lines, has no tip, calls a runner for cash, and opens the licensed provider for card, Apple Pay, Google Pay, and Bit. | Partially Implemented | `GuestExperience.tsx`, `DemoCardForm.tsx`, `functions/payments/providers.js` (`none` and `demo` only) | Licensed methods, wallets, and Bit are P5. | Unverified |
| A24 | p.4, p.32 | A failed payment asks for a retry or another method, then alerts the shift manager. | Partially Implemented | Failed refresh disables pay (`billUnavailable`) | No manager alert after a failed charge. | Unverified |
| A25 | p.34–35 | After payment, a thank-you shows the amount, method, and lines. If others owe, the guest can return to the bill. When everyone has paid, the table needs clearing. | Partially Implemented | Demo-card receipt in `GuestExperience.tsx` | No provider receipt or email (P5). No needs-clearing status for Hostess and Runners. | Unverified |
| A26 | p.25–26 | Order for a Friend. | Out of Scope | — | Spec V2. Excluded from the percentage. | — |

### B. Kitchen, bar, and runners (5/11)

| ID | Spec | Requirement | Status | Evidence | Remaining work | Visual |
|---|---|---|---|---|---|---|
| B1 | p.7, p.36–37 | One tap marks a kitchen card ready and calls runners. Undo from the Ready strip recalls that pickup. | Fully Implemented | `KitchenBoard.tsx`, `stationTickets.ts`, `functions/phoneFloor.test.js` ready/undo cases | Not a kiosk tablet (B5). | Unverified |
| B2 | p.4, p.37 | Allergy lines appear in high contrast only after approval, with the guest’s allergen names. | Fully Implemented | `functions/phoneOrdering.test.js`, `stationTickets.test.ts`, `approvalQueue.ts` | — | Unverified |
| B3 | p.5, p.37, p.39 | Remakes are pinned at the top of Kitchen and Bar with a reason. | Missing | No remake field on tasks | Depends on A20 and M3. | — |
| B4 | p.3, p.37 | Screen notes follow the station language. Dish names stay Hebrew. | Missing | Tickets render `nameSnapshot` and `notes` as stored | No translation step on the ticket. | — |
| B5 | p.2, p.37, p.39 | Station tablets: fullscreen kiosk, wake lock, chime, 60-second heartbeat, offline banner, resync. | Missing | Boards are tabs in `ManagerQueue.tsx` | No heartbeat writer, chime, or wake lock in the station UI. | Missing |
| B6 | p.39 | Bar shows drinks in NOW / WITH STARTERS / WITH MAINS and uses the bar orange/red thresholds. | Fully Implemented | `stationTickets.ts`, `readStationTimers` defaults 4 and 7 | The label is only as good as A18. The clock is B7. | Unverified |
| B7 | p.37, p.39, p.41 | Orange and red measure cooking or waiting, not the time since the order was created. | Partially Implemented | Thresholds from `gaiaSettings.ts` are applied in `stationTickets.ts` and `runnerJobs.ts` | Age uses `createdAtSeconds`. Hold time counts as cooking. Ready does not store `readyAt`. | Unverified |
| B8 | p.4, p.39 | First alcohol, quantity over three, and allergy stay off the active board until release. | Fully Implemented | Task status `HELD` in `phoneOrdering.js`; held drinks excluded in `stationTickets.test.ts` | — | Unverified |
| B9 | p.5, p.40–41 | Runners complete a pickup, a service request, or a cash collection in one tap. | Fully Implemented | `RunnersBoard.tsx`, `runnerJobs.ts`, `recordStaffPayment` | Cash undo is B10. Tabit is out of scope. | Unverified |
| B10 | p.41 | A wrong tap, including cash, is undone from the Done strip. Kitchen undo removes the matching pickup. | Partially Implemented | Pickup and service undo in `runnerJobs.test.ts`; kitchen recall in `phoneFloor.test.js` | Cash cannot be undone. There is no payment void. | Unverified |
| B11 | p.5, p.41 | A job that passes the red timer alerts the shift manager. | Missing | `phoneFloor.js` comment: lateness is not inferred | No push and no late badge. | — |

### C. Manager, hostess, and admin setup (1/13)

| ID | Spec | Requirement | Status | Evidence | Remaining work | Visual |
|---|---|---|---|---|---|---|
| C1 | p.44–46 | Shift manager home is the floor, with tabs Tables, Menu, Approvals, Stations, and Report, and badges for allergy, alcohol, quantity, remake, complaint, failed payment, and late. | Partially Implemented | `shiftManagerQueue.test.tsx`, `FloorPanel.tsx` | Badges that exist: allergy, alcohol, quantity, cash. The other four are not stored. | Unverified |
| C2 | p.4, p.45 | Manager approves or rejects first alcohol, quantity over three, and allergy. Reject needs a reason of at most 200 characters and cancels the line. | Fully Implemented | `ApprovalsBoard.tsx`, `functions/phoneOrdering.js`, allergy emulator coverage cited in the screen progress | The raw reason is not turned into a Gaia explanation. | Unverified |
| C3 | p.5, p.45 | On a remake the manager sees guest, reason, and price, and chooses charge once, twice, or not at all. | Missing | No remake charge UI or fields | Blocked on A20. | — |
| C4 | p.5, p.46 | Every complaint is queued for the shift manager, including ones with no remake. | Missing | Agent “complaint” tests in `functions/agent/safety.test.js` are about removing a duplicate line, not a guest complaint record | New queue, not a copy of the allergy queue. | — |
| C5 | p.5, p.45 | After send, only the shift manager or owner can edit, void, or comp a line, with a reason in the audit log. | Missing | Cancelling a preparation task exists in `advancePreparationTask` | That is not the edit / void / comp modal. | — |
| C6 | p.4, p.45 | Only the shift manager can close an unpaid guest, with a reason. | Partially Implemented | `closeTableSession` requires a reason when a balance remains (`phoneFloor.test.js`) | Close is the whole table, not one seat. | Unverified |
| C7 | p.3, p.45, p.49 | Availability is Available, Only N left, Out of stock, or Hide. Only N left counts down. Gaia stops offering it immediately. | Missing | Branch flag `available` in `RestaurantOperations.tsx` | Boolean on/off only. | — |
| C8 | p.45, p.50 | Stations can be paused and opened. The manager sees online / last seen. | Partially Implemented | `setPreparationStationStatus`, Stations tab | No `last_seen_at` heartbeat, so “online” is not the spec signal. | Unverified |
| C9 | p.42–43 | Hostess has a map, waitlist, seat, and clear. Move transfers the session, guests, bill, and open tickets. | Partially Implemented | `SeatingBoard.tsx`, `functions/seating.js` | Move is a disabled button (`SeatingBoard.test.tsx`). No needs-clearing colour. | Unverified |
| C10 | p.48–49 | Owner edits Hebrew menu data: price, photo, allergens, diet, alcohol, course, station, and option groups. Save caches the other five languages. | Partially Implemented | `RestaurantOperations.tsx` | No save-time translation. Photo is not confirmed as an upload. Four-state is C7. | Unverified |
| C11 | p.6, p.53–54 | Accounts are Owner and Shift manager only. Kitchen, bar, runners, and hostess have no login; they use a station link. | Partially Implemented | `UserRole` in `packages/firebase-data/src/types.ts` includes `HOSTESS`, `WAITER`, and `KITCHEN_EMPLOYEE` | Secret station links are not built. The extra roles can operate the floor (`phoneFloor.test.js` uses a waiter). | Unverified |
| C12 | p.55–56 | Owner manages tables, areas, map position, and a replaceable QR, including print. | Partially Implemented | `issueTableEntryToken`, floor plan in `floorPlan.ts` | Print-all and PDF/SVG were not found as a finished flow. | Unverified |
| C13 | p.45, p.51 | Unanswered approvals re-alert after the configured minutes. A station silent for 60 seconds alerts the manager. Optional SMS/WhatsApp is specified. | Missing | `approvalReminderMinutes` is only saved | No scheduler sends the push. | — |

### D. Payments (4/8)

| ID | Spec | Requirement | Status | Evidence | Remaining work | Visual |
|---|---|---|---|---|---|---|
| D1 | p.4, p.9 | Each guest’s items and the shared bill are accounted in minor units. Guests who already paid can keep ordering. | Fully Implemented | `createItemPaymentAccount`, session `paidMinor` in `phoneOrdering.js` | A second unpaid balance after a full pay was not re-checked end to end. The account model allows further orders on an open session. | — |
| D2 | p.4, p.30 | Two guests cannot pay the same remainder at once. Cancel releases the hold. A rejected card writes no payment. | Fully Implemented | `phoneFloor.test.js` cash race, cancel, and rejected card | A selected-line hold is included. The later-dish case is D3. | — |
| D3 | p.4, p.30 | The paid amount and `quantityPaid` describe the same dishes, including when something new is ordered before a runner collects. | Fully Implemented | `openRemainderSelections` in `phoneFloor.js`; `phoneFloor.test.js` remainder, cancel, race, and legacy-reject cases | A hold opened before this change still has only an amount. Collection of that intent is rejected. Cancel still releases the amount. An immediate payment with no hold still settles the units open in that transaction. A smaller tender still does not assign dishes. | — |
| D4 | p.32 | Demo card checkout charges the server amount and records last4 only. | Fully Implemented | `approveDemoCharge` in `functions/payments/providers.js`; card numbers are rejected | This is a demo, not D5. | Unverified |
| D5 | p.2, p.4, p.32, p.35 | Licensed Israeli provider: card, Apple Pay, Google Pay, Bit, automatic receipts, and owner refunds. | Missing | `PAYMENT_PROVIDERS` is `none` or `demo`. `paymentProviderId` is `"none" \| "demo"` | Provider account, terminal id, and receipt URL are not stored. | — |
| D6 | p.5–6, p.59–60 | End-of-day and shift totals use the restaurant timezone, cutoff, and shift hours. VAT is 18% inside the price. Cash counted versus expected is stored. | Partially Implemented | `endOfDayMath.js`, `EndOfDayReport.tsx`, `endOfDayMath.test.js` | A session opened before the cutoff and paid after it can count on both dates. Morning and dinner are not clipped to the business-day cutoff, so one payment can sit in one date’s All day and the next date’s Morning. Top dishes include unpaid orders. `refundMinor` is always 0. | Unverified |
| D7 | p.6, p.60 | The report lists refunds, voids, comps, remakes, closed seats, and out-of-stock windows, each with manager, reason, and amount. | Missing | `summarizeEndOfDay` returns `adjustments: []` and `outOfStockRecorded: false` | Those documents are not written. | — |
| D8 | p.24, table view | Sent and unsent rows show base price plus extras. | Partially Implemented | Sent rows in `guestTableView.js` add `unitPriceMinor` of modifiers. `quoteCartLine` in `guestLiveCart.js` does the same for the spoken cart | `unsentRows` still uses the menu base price. The draft does not store option prices. | — |

### E. Settings that must change behavior (4/9)

| ID | Spec | Requirement | Status | Evidence | Remaining work | Visual |
|---|---|---|---|---|---|---|
| E1 | p.57–58 | Name, logo address, voice on/off, cash on/off, and GAIA demo payments are saved and used. | Fully Implemented | `AdminSettings.tsx`, `packages/firebase-data/src/management.ts` | Logo is an address, not an upload. Voice defaults off until an owner enables it, which is stricter than the spec’s “on by default”. | Unverified |
| E2 | p.58 | Kitchen 10/15, bar 4/7, and runners 2/5 are the defaults, and saved timers replace them. | Fully Implemented | `DEFAULT_STATION_TIMERS`, security test described in the screen progress | The clock they measure is B7. | Unverified |
| E3 | p.58, p.60 | Timezone, shift hours, and end-of-day cutoff drive the report, including a Jerusalem daylight-saving day. | Fully Implemented | `endOfDayMath.js`, `endOfDayMath.test.js` | Empty hours leave Morning and Dinner unavailable. No invented clock times. | Unverified |
| E4 | p.58 | The six guest buttons can be hidden, and the server rejects a hidden kind. Cash off is rejected the same way. | Fully Implemented | `readServiceButtons`, guest service tests cited in the screen progress | — | Unverified |
| E5 | p.4, p.58 | The approval reminder (default 3 minutes) re-alerts the manager, and Gaia tells the guest it is still waiting. | Missing | Field saved in `AdminSettings.tsx` | No job reads `approvalReminderMinutes`. | — |
| E6 | p.3, p.58 | “Auto-open free tables on scan” opens a free table when on, and stays off by default. | Missing | Checkbox in `AdminSettings.tsx` | `autoOpenOnScan` is not read by join or `tableSession.js`. | — |
| E7 | p.3, p.58 | Gaia answers Wi-Fi, toilets, hours, kosher, and parking from saved restaurant info. | Missing | Fields in `gaiaSettings.ts` and `AdminSettings.tsx` | No read of `restaurantInfo` under `functions/`. | — |
| E8 | p.58 | Card, Apple Pay, Google Pay, and Bit are separate switches, with terminal id and business number. | Missing | One demo/none switch | Same gap as D5. | — |
| E9 | p.3, p.49 | Saving a Hebrew dish caches names, descriptions, and options in the other five guest languages. | Missing | No menu-translation writer in `functions/` | Guest menu cannot load pre-translated copy. | — |
| E10 | p.5, p.11 | Returning-guest memory, asked only at goodbye, allergies never stored. | Parked | Toggle is stored and does not start a flow | Excluded from the percentage. | — |

### F. AI and voice (2/8)

| ID | Spec | Requirement | Status | Evidence | Remaining work | Visual |
|---|---|---|---|---|---|---|
| F1 | p.1–2 | Cart edits, prices, stock, and status come from backend tools. The model does not invent them. | Fully Implemented | `functions/agent/tools.js`, `functions/agent/provider.js`, `functions/agent/safety.js` | Stock is still the boolean in C7. | — |
| F2 | p.3–4 | Allergen answers use menu data and say when it is missing. Unverified data is never presented as safe. | Fully Implemented | `functions/agent/safety.test.js` fail-closed cases; guest copy `allergensUnverified` | — | — |
| F3 | p.1, p.17 | Speech-to-text and text-to-speech run in the guest’s language. Voice audio is not stored. Chat text follows a retention window. | Partially Implemented | `packages/ai-providers/src/geminiLive.ts`, `speakGuestMenuReply`, `cleanupVoiceTranscriptPrivacy` | Live audio was not re-run. Retention is implemented for transcripts (`functions/agent/transcriptPrivacy.js`). | Unverified |
| F4 | p.17, p.24 | A voice or chat send uses the same cart rules as My order, including drink timing. | Partially Implemented | Chat confirm passes timing (`GuestExperience.tsx`) | `submitGuestLiveCart` calls `submitOrder` with only `sessionId` and an idempotency key. The voice tool cannot see the sheet. | — |
| F5 | p.3 | Recommendations give a short reason, sound like a warm Israeli waitress, and never claim to be human. | Needs Verification | Tone rules in `functions/agent/provider.js` | No eval in this audit checked the tone on a fixed prompt. | — |
| F6 | p.3 | Gaia follows the guest’s language. Menu text is Hebrew plus five cached translations. | Partially Implemented | Locale is stored on the guest; `LOCALES` has six codes | `packages/i18n/src/messages.ts` sets `es` and `fr` to the English catalog. Menu translation is E9. | Partial |
| F7 | p.2 | If the system has not accepted the order, Gaia does not say a station has it. Failures recover without a second charge. | Partially Implemented | Idempotency keys in `phoneOrdering.js` and `phoneFloor.js`; evidence-recovery tests | The screen progress records a failing functions assertion: the test expects “Do not say the kitchen has the order” and the instruction now says “Do not say a station has the order yet.” That suite was not re-run here. | — |
| F8 | p.2, p.58 | Each restaurant’s voice flag and provider choice are separate from another restaurant’s. | Partially Implemented | Voice flag on the restaurant document; Gemini and OpenAI provider modules | Restaurant info is not in the prompt (E7). Provider separation for payments is only demo versus none. | — |

### G. Backend, security, and operations

These rows are the separate security and infrastructure scores. They are not added again to the 75.

| ID | Requirement | Status | Evidence | Remaining work |
|---|---|---|---|---|
| G1 | An owner cannot read or write another restaurant. | Fully Implemented | `ownsRestaurant` in `firestore.rules` | Not re-run this audit. The rules file is the evidence. |
| G2 | A shift manager is limited to one branch. | Fully Implemented | `managesBranch` in `firestore.rules` | Same caveat. |
| G3 | Clients cannot create or update orders, payments, payment intents, item accounts, or preparation tasks. | Fully Implemented | `firestore.rules` matches around lines 1461–1491: `allow create, update, delete: if false` | Service requests are created by callables, not by client writes. |
| G4 | Hosted callables require App Check. | Fully Implemented | `functions/appCheck.js` ignores `ENFORCE_APP_CHECK` | — |
| G5 | Prices, modifier bounds, allergen ids, and payment amounts are recomputed on the server. | Fully Implemented | `phoneOrdering.js`, `guestAllergens.js`, `providers.js` | — |
| G6 | Approval decisions are staff-only and a repeated decision does not double-apply. | Fully Implemented | `approveTableOrderLine` | — |
| G7 | Card numbers and CVV are rejected by the server. | Fully Implemented | `assertNoCardSecrets` | — |
| G8 | The spec role model: two login roles, and station access by a resettable secret link. | Partially Implemented | Extra roles in `types.ts`. No station secret link in `upsertPreparationStation` | C11. |

Security score: **88% (7/8)**. G8 is the gap.

| ID | Requirement | Status | Evidence | Remaining work |
|---|---|---|---|---|
| I1 | Firebase Auth, Firestore, Functions, and Hosting are the runtime. | Fully Implemented | `CLAUDE.md`, `functions/index.js`, hosting scripts in `package.json` | — |
| I2 | Submit and pay are idempotent. | Fully Implemented | Idempotency documents in `phoneOrdering.js` and `phoneFloor.js` | — |
| I3 | Voice transcripts are scrubbed on a schedule. | Fully Implemented | `cleanupVoiceTranscriptPrivacy` in `functions/index.js` | — |
| I4 | Operational logs are enough to diagnose a bad order or payment. | Partially Implemented | `logger` in functions; `npm run logs:latency` | No product dashboard was found. |
| I5 | Someone is alerted when stations, payments, or functions fail. | Missing | No alerting config in the repo | B5 and C13. |
| I6 | Backup and restore are defined for Firestore. | Missing | No backup schedule or restore runbook in the repo | Firebase’s own backups were not inspected in a live project. |
| I7 | Retention covers more than voice text. | Partially Implemented | Transcript retention bounds in `transcriptPrivacy.js` | Orders and payments have no cleanup policy in code. |
| I8 | Deploy scripts exist and target a named project only with approval. | Partially Implemented | `scripts/deploy-firebase.sh`, `firebase.json` | This audit did not deploy and did not verify a live project. |

Infrastructure score: **38% (3/8)**.

Backend and business-logic score, using the server rows that decide money, firing, and policy:

| Included | Status |
|---|---|
| G3, G4, G5, G6, I2, E4, D2, D3, D4, F1 | Full (10) |
| A14, A16, A18, D6 | Partial (4) |
| D5, C3, C7, E5, E9, E7 | Missing (6) |

**50% (10/20).** Course firing, drink timing, and the end-of-day window are the partials. Licensed payments, remakes, four-state stock, the reminder, menu translation, and restaurant info are missing.

### H. Visual, language, and UX (0/12)

| ID | Requirement | Status | Evidence | Remaining work |
|---|---|---|---|---|
| H1 | Guest screens match the approved mockups (join, chat, menu, dish, table, my order, service, bill, pay, receipt). | Needs Verification | Components exist and use theme tokens | No browser pass in this audit or in the prior progress note. |
| H2 | Kitchen, bar, and runners match the tablet mockups, including kiosk chrome. | Missing | Console tabs, not tablets | B5. The card body cannot match a chrome that is not built. |
| H3 | Hostess and shift-manager maps match the mockups, including move, needs clearing, and the missing badges. | Partially Implemented | Floor and seating components | Disabled move and absent badges are visible gaps even before a browser pass. |
| H4 | Admin screens match the mockups. | Needs Verification | `AdminSettings.tsx`, `RestaurantOperations.tsx`, `EndOfDayReport.tsx` | Not opened in a browser. |
| H5 | Hebrew and Arabic lay out right to left. | Partially Implemented | `locales.ts` `dir: "rtl"`; guest tests set `dir=rtl` | Not confirmed on a phone. |
| H6 | English and Russian lay out left to right. | Partially Implemented | `dir: "ltr"` and Russian guest tests | Not confirmed on a phone. |
| H7 | Arabic copy is complete. | Partially Implemented | `messages.ts` `ar` overrides a subset and spreads English | Large guest and manager trees stay English. |
| H8 | Spanish and French copy is complete. | Partially Implemented | Join screen has es/fr strings. `MESSAGES` maps `es` and `fr` to `en` | The app after join is English. |
| H9 | v1 is one warm theme and has no dark mode. | Partially Implemented | `packages/i18n/src/theme.ts` light and dark; palette settings | This is a spec deviation, not an unfinished mockup. |
| H10 | Loading, empty, error, and disabled states exist on the flows that were built. | Partially Implemented | Guest tests for failed bill refresh, empty menu, closed table | Not walked in a browser. |
| H11 | Mobile layout matches a phone. | Needs Verification | Guest CSS exists | Not measured. |
| H12 | Accessibility: names, focus, and contrast. | Needs Verification | Some `aria-label`s, including mute | No audit pass. |

Visual score: **0% (0/12)** strict. Half-credit **29%** (H3, H5, H6, H7, H8, H9, H10).

### I. Testing (2/8)

| ID | Requirement | Status | Evidence | Remaining work |
|---|---|---|---|---|
| T1 | Guest unit tests cover join, menu, dish, table, service, bill, and chat confirm. | Fully Implemented | `apps/guest-web/src/*.test.ts(x)` | They were not re-run in this audit. |
| T2 | Manager unit tests cover tickets, runners, approvals, floor, navigation, and the CSV. | Fully Implemented | `apps/manager-console/src/*.test.ts(x)` | Same caveat. |
| T3 | Functions and emulator tests cover orders, holds, payments, allergens, table view, and end of day. | Partially Implemented | `functions/*.test.js` | The known voice-instruction mismatch was not re-run. Emulator cases skip when the emulator is down. |
| T4 | Security rules tests cover tenant isolation. | Partially Implemented | `tests/firebase/firestore.rules.test.ts` | The suite exists. This audit did not execute it. |
| T5 | AI unit tests cover grounding, safety, and cart tools. | Partially Implemented | `functions/agent/*.test.js` | No live-model eval was run. |
| T6 | End-to-end tests walk a guest from join to paid. | Missing | `e2e/tests/walking-skeleton.spec.ts` only logs into the manager queue | One smoke test. |
| T7 | A browser pass has checked theme, phone width, and Hebrew. | Missing | Progress note says this was not done | Still not done. |
| T8 | The six cross-feature workflows below have an automated regression. | Missing | Pieces are unit-tested | No single test joins, orders, cooks, runs, and pays. |

Testing score: **25% (2/8)**.

### Frontend screens (0/21)

A screen is full only when its in-scope spec behavior is present. Visual polish is not required for this score, and it is still not enough.

| Screen | Status | Why it is not full |
|---|---|---|
| Join | Partial | Audio unlock and the new-session-after-clear cycle |
| Chat | Partial | Voice timing, approval strip, model confirmation |
| Menu | Partial | Stock is not live and is not four-state |
| Dish details | Partial | Confirmation is local text; stock is not live |
| Table | Partial | Fire gate, nudge, exact shared split |
| My order | Partial | Server drink timing |
| Service requests | Partial | Missing item and return dish |
| Bill | Partial | Who paid, and method |
| Pay | Partial | Licensed methods and failure alert |
| Receipt | Partial | Provider receipt and needs clearing |
| Kitchen | Partial | Remake, translated notes, kiosk, timer clock |
| Bar | Partial | Timer clock and kiosk. Grouping itself is implemented |
| Runners | Partial | Cash undo, late alert, needs clearing, kiosk |
| Hostess | Partial | Move and needs clearing |
| Shift manager | Partial | Badges, remake, complaint, edit/void/comp, stock |
| Admin menu | Partial | Translation cache and four-state |
| Stations | Partial | Secret link and heartbeat |
| Staff | Partial | Extra roles; no station-only access |
| Tables and QR | Partial | Print pack |
| Settings | Partial | Four saved fields do nothing (E5–E8) |
| End-of-day report | Partial | Guest count, shift clipping, empty adjustment lists |

Order for a Friend is out of scope and is not one of the 21.

**Strict screen completion: 0% (0/21).** Every one of the 21 has a working primary path, so half-credit is **50%**.

## Known issues, checked again

### Still open

| Issue | Still true? | Where |
|---|---|---|
| Drink timing is rewritten to the fire gate | Yes | `functions/phoneOrdering.js` assigns `serviceTiming: releaseAt`. `WITH_MAINS` is kept only when the visit already has a starter and a main. `WITH_STARTERS` is kept only for the first starter order when every starter needs approval. |
| Voice submit drops drink timing | Yes | `functions/guestLiveCart.js` `submitGuestLiveCart` does not pass `drinkTiming`. |
| Kitchen, bar, and runner timers start at order creation | Yes | `stationTickets.ts` and `runnerJobs.ts` age from `createdAtSeconds`. No `readyAt`. |
| End-of-day guests and shift windows | Yes | `endOfDayMath.js`: a session counts if it opened in the window **or** any of its payments fall in the window. Shift bounds are not clipped to the cutoff. |
| `quantityPaid` on an older remainder hold | No. New holds store lines. An older `holdMinor` intent cannot be collected | `recordStaffPayment` rejects an OPEN intent with `holdMinor` and no `accountId` before any balance or quantity write. `phoneFloor.test.js` `a legacy amount-only hold cannot be collected and can be replaced`: 17 passed, 0 skipped. Cancel still releases only the amount. No backfill. |
| Modifier prices on unsent table rows | Yes | `unsentRows` in `guestTableView.js` uses `item.priceMinor` only. |
| Private-chat nudge | Yes | Not found. |
| Missing Item and Return Dish remake | Yes | Still note requests. |
| Remake pricing | Yes | Not found. |
| Guest complaints | Yes | No complaint queue. Agent tests use “complaint” for a duplicate-quantity remove. |
| Four-state stock | Yes | Boolean `available`. |
| Three-minute push | Yes | Minutes are stored. Nothing sends them. |
| Provider receipts and email | Yes | Demo thank-you card only. |
| Licensed payments | Yes | `none` and `demo`. |
| Hostess and Runners “needs clearing” | Yes | Not a session status. |
| Visual verification | Yes | Not done in the progress note, the code review, or this audit. |

### Reported fixed, and not re-tested here

The code review’s fixes were not executed again. Spot reads still match the corrected code for these, so they are not reopened:

- A card payment of a line-locked cash account closes the runner request (`phoneFloor.js`).
- A whole-bill payment that covers the current remainder can mark units paid (`settleUnreservedQuantities`).
- Spoken cart prices include modifier `priceDelta` (`guestLiveCart.js`).
- Chat confirm sends the sheet’s drink timing. Voice does not.
- Only an owner or platform admin can assign a preparation station, and that call does not stamp `branchId`.
- Cancelling a primary task cancels its priced extras.
- A partial reservation leaves the leftover units selectable.
- A different kitchen note stays a different cart line.
- Sent table rows include extras. Shared cards keep the allergy flag, names, and note.
- The floor row shows allergen names.
- A failed bill refresh turns payment off.
- A station named Barbecue is not treated as the bar (`runnerJobs.ts`).
- Guest allergen ids are checked against the message catalog in `functions/guestAllergens.test.js`.

`docs/GAIA_SCREEN_PROGRESS.md` is stale in one important way: it describes drink timing as functionally complete aside from visual QA. The server rewrite was already recorded in the code review and is still present.

## Cross-feature workflows

| Workflow | Status | What works | What does not |
|---|---|---|---|
| Join → menu → dish → send → kitchen → runner | Partial | Hostess-open, join, menu, dish, submit, ready, pickup are implemented and covered by separate tests | No one test runs the chain. Auto-open does not. Fire does not wait for every ordering guest. |
| Allergy → manager → kitchen | Partial | Flag, names, hold, approve, show on the ticket | Reject reason is not explained by Gaia. No push if the manager waits. |
| Guest request → staff → done | Partial | The six buttons, cancel, runner tap, guest status | Missing item and return dish do not become remakes. No late alert. |
| Bill → reserve → pay → confirm → table closes | Partial | Locks, demo card, cash, thank-you card, remainder quantities | Needs clearing is absent. Licensed pay and receipts are absent. |
| Several guests, one shared bill | Partial | Share, pay for others, remainder, shared-split mode | No “paid by”, no exact agorot split, no covering-payment notice. |
| Shift manager handles exceptions | Partial | The three approval types, pause station, close a table with a balance, 86 a dish | Remake price, complaints, edit/void/comp, four-state stock, late and failed-payment badges. |
| Owner settings change guest and staff behavior | Partial | Timers, timezone, shifts, cutoff, buttons, cash, voice, demo pay | Auto-open, reminder, restaurant info, method switches, and menu translation do not. |

## Critical risks

1. **Drinks fire on the wrong course (operational).** The bar groups by `serviceTiming`, and the server overwrites that with the fire gate. A drinks-only “with mains” is ticketed as NOW. Voice never sends the sheet’s choice. Food can arrive without the drink the guest timed, or the bar can make it immediately.
2. **End-of-day figures can double-count (financial reporting).** Guest counts and shift windows do not follow one business day. An accountant using Morning plus the next All day can add the same payment twice. Refunds and comps are structurally zero, so a future void would not appear until the report is taught about it.
3. **Demo card is the only “GAIA payments” switch (financial).** Shipping the current Pay screen as card acquiring would store a demo approval, not a licensed charge, and would not produce a provider receipt or a refund. Last4 is kept; the full card is rejected, which is the right demo boundary and the wrong production boundary.
4. **Unsent table prices omit extras (guest trust).** My order and the spoken cart include extras. The table’s unsent row does not. Two guests can see two totals for the same dish before send. The charged total on submit is the server total.
5. **Station age includes hold time (operational).** An allergy that waited with the manager can land on the kitchen already red. Runners inherit the cook time as if it were pickup time. Staff will treat the colour as lateness.
6. **Owner controls that do nothing (operational).** Turning on auto-open, writing restaurant info, or shortening the approval reminder does not change the floor. Staff will trust the settings screen.
7. **Role surface is wider than the spec (security).** Waiter, hostess, and kitchen logins exist, and tests drive payments and ticket advances as a waiter. This is not cross-restaurant access. It is more privilege than “station tablet, no account”. Isolation between restaurants is in the rules and was not re-executed here.
8. **No station heartbeat (reliability).** A dead kitchen tablet is invisible. Tickets sit until a person notices. The spec’s 60-second alert is the mitigation, and it is absent.
9. **Language fallback (guest trust).** A Spanish or French guest joins in that language and then reads English. Allergen and payment copy in the wrong language is an operational risk, not only a translation gap.

Cross-restaurant reads were not found in the rules that were read. That risk is residual until `npm run test:security` is run again. It is not listed as a current defect.

## Remaining work

### P0 — money, firing, and reporting

| ID | Work | Depends on | Done when |
|---|---|---|---|
| P0-1 | Store the lines and units on a remainder hold. Collection marks those units and only those units. A later dish stays open. | D3 | Resolved. `functions/phoneFloor.js`. A leftover `holdMinor` intent is refused at collection. Emulator: `node --test functions/phoneFloor.test.js` under `firebase.security.json`, project `demo-voice-iot-waiter`, 17 passed, 0 skipped. |
| P0-2 | Persist the guest’s `NOW` / `WITH_STARTERS` / `WITH_MAINS` separately from `releaseAt`. Voice submit sends the same value as the sheet. Bar groups by the guest value. | A18, F4 | A drinks-only “with mains” stays WITH MAINS. The fire gate may still decide when it becomes active, and that decision is explicit. |
| P0-3 | End-of-day: a session and a payment belong to one business window. Morning and dinner are clipped to that window. Top dishes use paid lines. | D6 | The Jerusalem cases still pass, and a payment at 00:30 with a 04:00 cutoff is not in both days. |
| P0-4 | Do not present demo card as a licensed charge. Until D5 exists, the Pay screen and the report say demo. | D4, D5 | A restaurant on `none` cannot check out by card. The report does not label demo as Card (GAIA) in the spec’s sense. |

P0-1 is resolved. Suggested order from here: P0-2, then P0-3. P0-4 is a copy and labelling change and can land with either.

### P1 — required product behavior

| ID | Work | Depends on | Done when |
|---|---|---|---|
| P1-1 | Starters wait until ordering guests have a server-accepted personal order. Latecomers still fire immediately. | A14 | The existing “fires while another guest is choosing” test is replaced by the spec behavior. |
| P1-2 | Private nudge for a guest who is still choosing. | A product decision on the words and the interval | A15. Do not invent the copy in the implementation. |
| P1-3 | Needs clearing on Hostess and Runners when the balance is zero. Clear returns the table to free. | A25, C9 | A fully paid table cannot take a new guest until staff clear it. |
| P1-4 | Missing item and return dish open chat and can create a remake. Manager chooses 1×, 2×, or free. Kitchen pins it. | A20, B3, C3 | The guest is not charged twice unless the manager picks 2×. |
| P1-5 | Complaint queue with guest, reason, and no automatic remake. | C4 | A noise or cold-food complaint appears for the shift manager. |
| P1-6 | Four-state availability, including Only N left. | C7 | Gaia and the guest menu omit Hidden and stop at zero. |
| P1-7 | Auto-open, approval reminder, and restaurant info actually run. | E5, E6, E7 | Join reads the flag. A scheduled job uses the saved minutes. The agent answers from the saved info and from nothing else. |
| P1-8 | Unsent table rows include extra prices. | D8 | Table, My order, and the server quote match before send. |
| P1-9 | Timer clocks: kitchen and bar from release, runners from ready. | B7 | A held allergy does not age on the kitchen board. |
| P1-10 | Licensed provider, or a written pilot limit that demo card and cash are the only methods. | D5, E8 | Receipt link, failure alert, and owner refund exist, or the spec row is explicitly waived. |
| P1-11 | Edit, void, and comp with a reason, and one-seat close. | C5, C6 | The audit log has before, after, actor, and reason. |
| P1-12 | Move table. | C9 | Open tickets show the new table. |

Order: P1-1 and P1-8 are small and unblock trust. P1-7 makes the settings screen honest. P1-3 finishes the table. P1-4 and P1-5 are one design. P1-6 is independent. P1-10 is the production payment decision and should be made before more Pay UI. P1-9 should follow P0-2 so the clock and the label change together. P1-2 waits on the copy decision.

### P2 — visual and UX

| ID | Work | Depends on |
|---|---|---|
| P2-1 | Browser pass of every in-scope screen at phone width and tablet width, light theme, Hebrew and English. | A stable build |
| P2-2 | Finish Arabic. Replace the Spanish and French English fallbacks, or hide those languages until the catalogs exist. | H7, H8 |
| P2-3 | Decide whether dark mode and extra palettes stay. The spec says one warm theme. | H9 |
| P2-4 | Station presentation: Hebrew dish names, translated notes, language switch limited to Hebrew, English, and Arabic. | B4, C11 |
| P2-5 | Bill rows that name the payer, once payments store that fact. | A22, D3 |

### P3 — deferred and enhancements

| ID | Work | Note |
|---|---|---|
| P3-1 | Kiosk, wake lock, chime, 60-second heartbeat | B5, C13. After the boards are behaviorally right. |
| P3-2 | Web push, then SMS/WhatsApp if still required | C13 |
| P3-3 | Secret station links and removing waiter/kitchen logins if the spec role model is adopted | C11 |
| P3-4 | Menu translation cache on save | E9 |
| P3-5 | Guest memory | Parked |
| P3-6 | Tax invoicing | Parked pending an accountant |
| P3-7 | Cash void | Only if undo-cash remains a requirement after P1-10 |
| P3-8 | Order for a Friend, Tabit | Out of scope |

## Verification performed in this audit

Read:

- The 60-page specification PDF.
- `docs/GAIA_SCREEN_PROGRESS.md`
- `docs/GAIA_CODE_REVIEW.md`
- `firestore.rules` (authorization helpers and the order, payment, task, and account matches)
- `functions/appCheck.js`
- `functions/phoneOrdering.js` (release and `serviceTiming`)
- `functions/guestLiveCart.js` (`submitGuestLiveCart`)
- `functions/guestTableView.js` (`unsentRows`, `courseProgress`, `setSharedDishAllocation`)
- `functions/phoneFloor.js` (`settleUnreservedQuantities`)
- `functions/endOfDayMath.js`
- `functions/payments/providers.js`
- `functions/index.js` exports, including `startGuestMains` and `cleanupVoiceTranscriptPrivacy`
- `packages/i18n/src/locales.ts` and the locale map at the end of `messages.ts`
- `packages/firebase-data/src/gaiaSettings.ts` and `types.ts` roles
- `apps/guest-web/src/JoinTableScreen.tsx`, `GuestServiceScreen.tsx`, `useGuestChatVoice.ts`
- `apps/manager-console/src/stationTickets.ts`, `runnerJobs.ts`, `SeatingBoard.tsx`
- `e2e/tests/walking-skeleton.spec.ts`

Searches covered remake, complaint, four-state stock, auto-open, restaurant info, nudge, needs clearing, menu translation, heartbeats, and payment providers.

Not run:

- `npm run typecheck`
- `npm run test:contracts`, `test:frontend`, `test:functions`, `test:security`
- `npm run build:hosting`
- Firestore or Functions emulators
- Playwright
- Any browser, theme, mobile, or RTL check

Historical test names in the progress note and the code review are reports from those earlier passes. They are not results of this audit.
