# GAIA screen progress

Living inventory for the screen-completion phase. The source of truth for behavior is `docs/blueprint/GAIA – What to Build (Simple Spec v1.0) (9).pdf` (document title Simple Spec v1.1, 24 Nov 2026). Order for a friend, guest memory, and tax invoicing stay out of this phase. Tabit integration is an explicit out-of-scope decision: GAIA will not integrate with Tabit, and this phase does not add Tabit APIs, payment flows, or Tabit runner jobs.

## GAIA-001 — Guest allergy flag and hold

Status: implemented. Not in a refinement cycle.

A guest can flag or unflag an unsent line. Submit holds that line. Held tasks stay off the active kitchen and bar list. Approve releases the line and keeps the allergy flag through a later course release. Reject requires a non-empty reason of at most 200 characters, checked on the server, and stores it on the order line, the tasks, and the audit record. The raw reason is not shown to the guest. Alcohol approval and quantity over three still hold. An invalid decision does not approve the line. The same decision again is a no-op. The opposite decision is rejected.

Tests that were executed:

- `npm run typecheck` — passed.
- `npm test --workspace guest-web -- --run src/GuestExperience.test.tsx src/GuestTableView.test.tsx` — 2 files, 30 tests, passed.
- `npm test --workspace manager-console -- --run` — 10 files, 44 tests, passed. This count is from before the Runners screen.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/phoneOrdering.test.js functions/guestTableView.test.js"` — 9 tests, passed.
- `npm run test:security` — 44 tests, passed.

A broader functions run that also included `functions/guestExperience.test.js` did not pass as a suite. 35 tests passed and `voice adds stay in the cart until the guest confirms the review` failed. The test expects “Do not say the kitchen has the order”. The current instruction says “Do not say a station has the order yet.” That string was not part of the allergy change.

### Follow-up, not current work

- Connect a stored rejection reason to Gaia’s guest explanation, including a safe alternative. Do not show the raw manager text to the guest.
- The 200-character maximum stays.
- Review whether station cards should also show allergen names beside ALLERGY.
- Review guest-declared allergens, menu allergen data, and the approval flow together.
- Review the voice-add instruction test during QA. Do not change voice behavior for it now.
- Check localization against the full language list during the screen review phase.

## Screen inventory

| Screen | Status | Notes |
|---|---|---|
| Guest: Join table | Foundation | Closed QR and join exist. Auto-open stays off, and the toggle is not built. |
| Guest: Chat | Foundation | Private text and voice exist. |
| Guest: Menu | Foundation | Search, categories, veg, and session allergen hide exist. Stock is still on/off. |
| Guest: Table view | Functionally complete for the confirmation banner, visually incomplete | The banner shows how many guests who joined before starters fired have a server-accepted personal order, for example 1/2. An unsent cart, a shared-only dish, a cancelled order, and a latecomer do not increase that count. The kitchen sentence appears only when the server course phase says starters, mains, or dessert are underway. A full count stays pending until that phase changes. Loading and a failed table load hide the banner. Starter firing was not changed. Outstanding specification gap: the private-chat nudge for a guest who is still choosing is not built. The spec does not give the message or how often it is sent. Not fully complete. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Guest: My order | Functionally complete for unsent lines, visually incomplete | Unsent lines can change quantity, edit modifiers and the kitchen note, flag allergy, or be removed. A cart that contains a drink asks Now, With starters, or With mains, and that choice is sent with the order. Food-only carts do not ask. Sent lines stay locked. Order for a friend is out of scope, so there is no separate "Mine" vs "For Grandma" breakdown. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Guest: Dish details | Functionally complete, visually incomplete | Tapping a dish opens the details sheet. + Add goes straight to the cart, or opens the sheet when the dish has a required option. The sheet covers required choices, optional paid extras, free removals that are already modifier options, the allergy switch, a multi-select of the existing allergen labels, a kitchen note, For the table, Ask Gaia, and the configured total. Named allergens stay on the cart line, the submitted order, and the held kitchen task, and they show on Kitchen, Bar, Runners, and the manager approval card. A flag with no named allergen still waits for the manager. Not fully complete. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Guest: Service requests | Initial sheet in, visually incomplete | The sheet shows the request grid and My requests together, with Back. Something else opens chat and does not create a request. A rejected send shows the failure and does not list the request as sent. Incomplete flows: Missing Item and Return Dish still create the existing note requests. The spec sends those through chat so Gaia can offer a remake, and that remake behavior does not exist yet. Not fully complete. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Guest: Bill | Functionally complete for the shared summary and existing payments, visually incomplete | The bill shows Total, Paid, and Left from the server totals, with a progress bar. Pay for others opens the existing line picker. Pay my share selects only that guest's open personal lines. Pay remaining balance opens the payment-method step for the shared remainder. Locks, cash cancel, and payment-off after a failed refresh stay. A row does not name who paid or the method, because a shared payment is not stored against one guest. Shared-split editing stays on the table view. Not fully complete. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. Tabit is omitted. |
| Guest: Pay | Functionally complete for the method step on existing payments, visually incomplete | Choosing a share, selected items, or the remaining balance opens a method step with Back, the amount, and the covered lines. Card stays the existing demo form and is hidden unless checkout mode is demo card. Cash is labeled as a runner request for that amount and uses the existing cash request. There is no tip field. Apple Pay, Google Pay, Bit, a licensed provider page, and a manager alert after a failed payment are not built. Tabit is omitted. Not fully complete. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Kitchen | Functionally complete, visually incomplete | One tap marks a table-and-course card ready and the Ready strip restores the previous preparation state. Not fully complete. Remaining gaps: live theme switching, mobile layout, and Hebrew RTL were not visually verified; remake cards are not built; there is no audible chime; there is no wake lock; there is no 60-second offline heartbeat or manager alert; dish names are the stored snapshot and notes are not translated; the screen is a console tab, not a separate station tablet. Orange and red now follow the saved station timers, defaulting to 10 and 15 minutes. The 6-minute and 14-minute figures on the kitchen mockup are example card ages, not the threshold definition. |
| Bar | Functionally complete, visually incomplete | Drinks only, grouped by NOW, WITH STARTERS, and WITH MAINS, with the same ready tap and undo. Not fully complete. The same gaps as Kitchen apply. Bar timers are 4 and 7 minutes. Held drinks stay hidden until release. Drink timing labels depend on the timing stored when the order was sent. |
| Runners | Functionally complete, visually incomplete | Cash collection is implemented and tested: an open guest cash request is listed, and one tap records it with the existing staff cash payment. Undo is implemented and tested for pickups and service requests: the Done strip returns a served pickup to ready and reopens a completed service request. Cash payment undo is not supported, because payment void functionality does not currently exist. A dedicated Runners station tablet has not been implemented; the board is a tab in the manager console. Live theme switching, mobile responsiveness, and Hebrew RTL have not been visually verified. |
| Guest: Receipt and goodbye | Implemented for the demo-card thank-you card, visually incomplete | The card shows the amount, the demo-card method, the covered lines, and whether the table still has a balance. When others still owe, Back to the bill closes the card and leaves the shared bill. A provider receipt link, email, and remember-me are not built. Remember-me stays off with guest memory. The whole-table "needs clearing" handoff is not a new status in this pass. Not fully complete. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Hostess | Foundation | Map, waitlist, seat, and clear exist. Move is disabled. |
| Shift manager | Functionally complete for the five-tab console on existing operations, visually incomplete | Tables, Menu, Approvals, Stations, and Report are the shift-manager tabs. Tables shows the floor, and a table carries allergy, alcohol, quantity, and cash attention when those are already stored. Menu marks a dish available or unavailable with the existing branch setting. Approvals is the existing hold queue. Stations lists preparation stations, pauses and resumes them with the existing call, and opens Kitchen, Bar, and Runners. Report is the existing end-of-day report. Seating and conversations stay reachable from Tables. Remake pricing, guest complaints, four-state stock, the 3-minute push, late badges, failed-payment badges, edit/void/comp, and station heartbeats are not built. Not fully complete. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Admin: Menu and items | Foundation | Owner menu editing exists. Save-time translation into five languages is not built. |
| Admin: Stations and routing | Partial | Stations can be created and paused. Secret station links and a routing table are not built. |
| Admin: Staff accounts | Foundation | Owner and shift-manager accounts exist, plus the extra roles already in the product. |
| Admin: Tables and QR | Foundation | Tables, areas, and replaceable tokens exist. |
| Admin: Settings | Functionally complete, visually incomplete | Not fully complete. Owner and platform-admin settings are saved on the restaurant and the End-of-Day Report reads the saved timezone, shift hours, and end-of-day cutoff from that same document. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Admin: End-of-day report | Functionally complete, visually incomplete | Not fully complete. The report uses the settings above for the business day and for Morning and Dinner. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. |
| Order for a friend | Out of scope | V2 in the spec. |
| Tabit | Out of scope | GAIA will not integrate with Tabit. |

## Order for this phase

1. Runners. Done in this phase, with the limits below.
2. Receipt and goodbye. Demo-card thank-you card is in. Provider receipts are not.
3. Shift-manager Approvals tab on the existing approval calls. No new approval store. The queue is in. Remake pricing, complaints, and the push reminder are not.
4. Kitchen and Bar one-tap ready. The tap and the undo are in. The screens are not marked complete: visual verification and the station-tablet alerts are still open.
5. End-of-day report from payments that already exist. The all-day totals and cash count are in. The screen is not marked complete.
6. Admin settings that those screens read. The screen is functionally in and is not fully complete. Visual verification is still open. Some saved fields are stored only, as listed below.
7. Remaining guest gaps that block a flow. Drink timing is on My order. The confirmation banner, the service-request sheet, the shared bill, the payment-method step, and the demo-card receipt are functionally in and are not fully complete: visual verification is still open. The private-chat nudge is an outstanding specification gap. Missing Item and Return Dish are incomplete flows. Licensed card, wallets, Bit, a provider receipt, and table-clearing notifications stay unbuilt. The shift-manager five-tab console is in on existing operations and is not fully complete: visual verification is still open. Remake pricing, guest complaints, four-state stock, and the 3-minute push stay unbuilt.

## Admin settings and the End-of-Day Report

Neither screen is fully complete. Live theme switching, mobile layout, and Hebrew RTL have not been visually verified for Admin Settings or for the End-of-Day Report.

The report reads the restaurant document written by Settings:

- A saved timezone sets the business day, including the Jerusalem daylight-saving change. With no timezone saved, the report stays on UTC.
- Saved Morning and Dinner hours turn those report sections on. Missing or invalid hours leave them unavailable. No default clock times are invented.
- An empty end-of-day cutoff uses midnight in that timezone. A saved cutoff runs the day from that clock to the same clock on the next date.

Settings is the source of truth for station timers. The defaults are Kitchen 10 and 15 minutes, Bar 4 and 7, and Runners 2 and 5. Saved timers replace those defaults on Kitchen, Bar, and Runners. The kitchen mockup’s 6-minute orange and 14-minute red cards are example ages, not a second pair of thresholds.

Saved and active:

- Restaurant name, logo address, GAIA payments as the existing demo or none switch, cash on or off, and voice on or off.
- Staff language, added to the restaurant’s supported languages. It does not override the console language switcher for the current session.
- Station timers, shift hours, end-of-day cutoff, and timezone, as used above.
- The six guest request buttons. A button turned off is hidden and rejected by the server. Cash turned off is hidden and rejected the same way.

Stored only. Saving them does not start the related flow:

- Approval reminder minutes. There is no 3-minute push.
- Returning-guest memory. The guest memory flow is not built.
- Auto-open on scan. Tables still open from the hostess.

Specified, and not implemented:

- Gaia does not answer from the saved restaurant info.
- The logo is an address, not a file upload.
- Card, Apple Pay, Google Pay, and Bit are not separate switches. There is no terminal ID or business-number connection.
- VAT stays the specified 18%.
- Voice stays off until an owner turns it on for that restaurant.
- Tabit is omitted.

The report still has no records for refunds, voids, comps, remakes, closed seats, or out-of-stock times, so those lists stay empty. The download is a CSV.

## Drink timing

My order asks Now, With starters, or With mains when the cart contains a drink, and sends that one order-level choice. A food cart does not ask. This control is not fully complete: live theme switching, mobile layout, and Hebrew RTL were not visually verified.

## This phase, tests executed

- `npm run typecheck` — passed after Runners and the receipt card.
- `npm test --workspace manager-console -- --run` — 11 files, 47 tests, passed. Includes `runnerJobs.test.ts` and `navigationGuard.test.tsx`.
- `npm test --workspace guest-web -- --run src/GuestExperience.test.tsx` — 23 tests, passed. The demo-card test now also checks the receipt card.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test --test-name-pattern deduplicated functions/guestExperience.test.js"` — 1 test, passed. That covers the service-request payload used by Runners.

The voice-add instruction failure from the earlier broader functions run is unchanged and was not re-run as a suite.

Visual pass on the screens added in this phase: Runners, Approvals, the receipt card, and the allergy marks now use theme tokens (`--color-surface`, `--color-status-warning`, `--color-allergy`, `--color-on-allergy`) instead of fixed reds. Light and dark each define the allergy pair. Restaurant palettes still recolor surfaces, text, borders, and warning states. The allergy pair stays semantic so it remains readable on every palette.

Differences from the PDF mockups that remain:

- Runners and Approvals sit in the existing manager console. They are not separate station tablets with their own language menu, chime, or offline banner.
- Runners cash collection and undo for pickups and service requests are implemented and tested. Cash payment undo is not supported because a payment void does not exist. A dedicated Runners tablet is not built. Live theme switching, mobile layout, and Hebrew RTL were not visually verified. Tabit is out of scope.
- Approvals is a queue, not the floor-map tab bar in the mockup. Remake pricing, complaints, and the push reminder are absent.
- The receipt is a thank-you card for a demo payment. There is no provider receipt link to open.

Approvals screen:

- `npm run typecheck` — passed.
- `npm test --workspace manager-console -- --run` — 13 files, 50 tests, passed.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test --test-name-pattern allergy functions/phoneOrdering.test.js"` — 1 test, passed. A quantity of 4 stores `quantityApproval`, and a quantity of 3 does not.

Kitchen and Bar:

- `npm test --workspace manager-console -- --run src/stationTickets.test.ts src/navigationGuard.test.tsx` — 2 files, 11 tests, passed.
- `npm run typecheck --workspace manager-console` — passed.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/phoneFloor.test.js"` — 8 tests, passed. Includes one-tap ready, repeated ready, undo to the previous state, a rejected wrong undo, a held task, and a cook from another branch. The earlier payment tests in that file also passed.

End-of-day report:

- `node --test functions/endOfDayMath.test.js` — 4 tests, passed. VAT, shift boundaries, payment totals, and an empty day.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/endOfDayReport.test.js"` — 1 test, passed. Branch cash total, excluded prior-day and other-branch payments, empty day, missing shift hours, waiter and other-owner denial, and a cash count variance.
- `npm test --workspace manager-console -- --run src/endOfDayCsv.test.ts src/navigationGuard.test.tsx` — 2 files, 10 tests, passed.
- `npm run typecheck --workspace manager-console` — passed.

Admin settings:

- `node --test functions/endOfDayMath.test.js` — 5 tests, passed. Includes the 23-hour and 25-hour Jerusalem daylight-saving days, a 06:00 wall-clock morning on the spring-forward day, and a 04:00 cutoff.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/endOfDayReport.test.js"` — 1 test, passed. UTC fallback, saved Asia/Jerusalem morning and dinner, a payment just after local midnight, a 04:00 cutoff excluding that payment, and the earlier cash-count and authorization checks.
- `npm test --workspace @voice-iot-waiter/firebase-data -- --run src/gaiaSettings.test.ts` — 1 file, 2 tests, passed.
- `npm test --workspace manager-console -- --run src/stationTickets.test.ts src/runnerJobs.test.ts src/endOfDayCsv.test.ts src/navigationGuard.test.tsx` — 4 files, 15 tests, passed.
- `npm test --workspace guest-web -- --run src/GuestServiceScreen.test.tsx src/GuestExperience.test.tsx` — 2 files, 24 tests, passed.
- `npm run typecheck --workspace manager-console` — passed.
- `npm run typecheck --workspace @voice-iot-waiter/firebase-data` — passed.
- `npm run typecheck --workspace guest-web` — passed.
- `npm run test:security` — 44 tests, passed. The theme test also checks that an owner can save timezone, shift hours, timers, cash, and a cutoff, that an orange timer after the red timer is rejected, that a cutoff of 25:99 is rejected, and that a shift manager and another restaurant's owner cannot write those fields.

Timer decision: Settings is the definition. Kitchen defaults are 10 and 15 minutes, Bar 4 and 7, Runners 2 and 5. Saved restaurant timers replace those defaults. The kitchen mockup's 6-minute orange and 14-minute red cards are examples of ages, not a second pair of thresholds.

Drink timing on My order:

- `npm test --workspace guest-web -- --run src/GuestExperience.test.tsx` — 24 tests, passed. A food cart does not ask for timing. A drink cart offers Now, With starters, and With mains, and Confirm and send passes `WITH_MAINS`.
- `npm run typecheck --workspace guest-web` — passed.

The server already accepts one timing for the order. The guest control uses that. Live theme, mobile, and Hebrew RTL were not visually verified.

Bill lock states:

- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/phoneFloor.test.js"` — 9 tests, passed. Includes the cash hold, a second payment rejected, a parallel pair where only one hold wins, cancel releasing the hold, a selected-line hold, runner collection marking the line paid, a rejected card leaving the hold unchanged, and the earlier payment and kitchen tests.
- `npm test --workspace guest-web -- --run src/GuestExperience.test.tsx` — 25 tests, passed. Paid, reserved, and waiting lines are not selectable. An open line stays selectable. Cancel cash request calls the server.
- `npm run typecheck --workspace guest-web` — passed.

Live theme switching, mobile layout, and Hebrew RTL were not visually verified for the bill locks.

Bill locks, recorded from the tests above:

- A cash request locks the selected lines, or the whole remainder when nothing is selected.
- A second payment of that amount is rejected.
- Two cash requests racing for the same remainder: only one hold wins.
- Cancelling the request releases the lock.
- Collecting the request marks the lines paid.
- A rejected card attempt does not keep a new lock.
- On the guest bill, Paid, Reserved, and Waiting for runner are not selectable. An open line stays selectable. Cancel cash request calls the server.

Guest dish details:

Already present before this screen: dish cards, draft-cart modifier ids, notes, and the allergy flag, plus server checks that a selection respects each group's minimum and maximum. The card used an inline menu for options. There was no details sheet, and an unsent line could not be edited.

Changed: tapping a dish opens the sheet. + Add adds the dish immediately when nothing is required, and opens the sheet when a group requires a choice. Required single choices are buttons. Optional groups, including paid extras and zero-price removals, are checkboxes. The add button shows the dish price plus the selected extras, multiplied by the line quantity. A group cannot exceed its maximum, and an unavailable option cannot be selected. The allergy switch is saved on the draft line. While it is on, the guest can select one or more allergens from the existing menu labels. A shared dish sends the flag and those names with the existing shared submit so the server can still hold it. The kitchen note is stored on the cart line, up to the server's 500-character limit. For the table uses the existing shared-dish submit and is hidden when that service is not available. Ask Gaia opens the chat with a draft about that dish and does not send it. An unsent line can be edited, and its quantity and allergy flag stay as they were. A new add also leaves a short assistant line in the chat transcript. Order for a friend is not included.

Covered from the menu spec: open the sheet from a dish, required options, paid add-ons, free removals that exist as modifier options, the allergy toggle, the note, For the table, Ask Gaia, the configured total, and editing an unsent line. + Add still skips optional groups. The sheet does not add a quantity stepper; the menu card and My order already change quantity. The mockup's total is the price on the add button.

Tests that were executed:

- `npm test --workspace guest-web -- --run src/guestDishDetails.test.ts src/GuestExperience.test.tsx src/guestMenuBrowse.test.ts` — 3 files, 44 tests, passed. Includes opening and closing the sheet, a required choice, a paid extra, a free removal, a blocked extra past the group maximum, the configured price, saving the selected options and note, editing an unsent line without changing its quantity or allergy flag, Hebrew `dir=rtl` and Russian `dir=ltr`, a shared dish carrying the note and allergy flag, an out-of-stock sheet, and the existing allergy unflag on My order.
- `npm run typecheck --workspace guest-web` — passed.

Not visually verified. Theme switching, the mobile sheet, and Hebrew RTL were not checked in a browser. The sheet is not fully complete.

Gaps that remain:

- The guest menu is not a live stock subscription, so a dish that sells out while the sheet is open changes only when the menu is loaded again.
- The direct `addGuestOrderLine` path still does not store a note, an allergy flag, or the named allergens. The draft cart and the shared submit do.
- The chat line after an add is local text. It is not a model turn.
- Order for a friend stays out of scope.

Named allergens:

The dish-details mockup has an allergy switch and does not list allergen choices. The shift-manager approval mockup shows one example, "Allergy: Shakshuka (gluten)". The product already has a translated allergen list on the menu (`sesame`, `gluten`, `egg`, `milk`, `fish`, `soy`, `tree-nuts`, `nuts`, `peanut`, `peanuts`, `shellfish`, `celery`, `mustard`, `lupin`, `molluscs`, `sulphites`, `wheat`). The guest picks from that list. More than one is allowed, because the menu model is a list and the mockup's single name is an example. A flag with no named allergen still goes to the manager. Sending a known allergen turns the flag on, so naming an allergen cannot skip approval. An unknown id is rejected. Turning the flag off clears the names. The names are stored on the draft line, the order line, and the preparation task, including after approval and course release. Kitchen and Bar show them on the allergy strip of a released ticket. Held tasks stay off that board. The approval card shows `Allergy: Shakshuka (Gluten, Egg)`, with the same labels in Hebrew and Russian. Runners see the names on a ready pickup. The guest sees them on the unsent line and on the table allergy note. Menu allergen tags stay separate from the guest's declared concern.

`peanut` and `peanuts`, and `nuts` and `tree-nuts`, are both already in the label map. They were not merged into a new taxonomy. Russian uses the same word for some of those pairs.

Tests that were executed for the named allergens:

- `npm test --workspace guest-web -- --run src/guestDishDetails.test.ts src/GuestExperience.test.tsx src/GuestTableView.test.tsx` — 3 files, 46 tests, passed. Covers selecting gluten and egg, saving them on the cart with the allergy flag, showing them before send, Hebrew `dir=rtl` with גלוטן, and Russian `dir=ltr` with Глютен.
- `npm test --workspace manager-console -- --run src/stationTickets.test.ts src/approvalQueue.test.ts src/ApprovalsBoard.test.tsx src/runnerJobs.test.ts src/allergenNames.test.ts` — 5 files, 9 tests, passed. A held allergy task stays off the kitchen board. A released ticket and the approval card show gluten and egg. Hebrew and Russian labels resolve from the existing map.
- `node --test functions/guestAllergens.test.js functions/guestTableView.test.js` — 8 passed, 2 skipped because the Firestore emulator was not set. Named allergens force the flag, an empty flag stays flagged, an unknown id is rejected, and the guest's list stays separate from the dish's menu allergens.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/phoneOrdering.test.js"` — 3 tests, passed. The allergy order stores `["gluten", "egg"]` on the order line and the held task, stays held until the manager approves, and keeps the names after approval and course release.
- `npm run typecheck --workspace guest-web` — passed.
- `npm run typecheck --workspace manager-console` — passed.

The sheet is still not visually verified. Theme switching, the mobile sheet, and Hebrew RTL were not checked in a browser.

Guest table confirmation banner:

The mockup line is "Starters fire once ordering guests confirm (3/4)", with the Hebrew title "הראשונות יישלחו כשכל המזמינים יאשרו" and the note "גאיה תשאל את השולחן כשמוכנים לעיקרים". The count is guests who joined before starters fired, and among them only those with a server-accepted personal order. An unsent cart, a shared dish with no personal order, a cancelled order, and a guest who joined after starters fired do not raise the count. There is no separate non-ordering flag in the product, so a guest who is still choosing stays in the total. The banner stays pending, including at 2/2, until the server course phase is starters, mains, or dessert. Loading and a failed load do not show the kitchen sentence. The existing fire gate was not changed: a releasable starter still goes to the kitchen while another guest is choosing, and the banner then says the starters are being prepared with the real count.

Outstanding specification gap: once other ordering guests have confirmed, Gaia nudges anyone still choosing in their private chat. That nudge is not built. The spec does not give the message or how often it is sent, so it was not invented.

Tests that were executed:

- `node --test functions/guestTableView.test.js` — 6 passed, 2 skipped because the Firestore emulator was not set.
- `npx firebase emulators:exec --config firebase.security.json --only firestore --project demo-voice-iot-waiter "node --test functions/guestTableView.test.js"` — 8 tests, passed. Includes the confirmation count and the existing starter fire while another guest is still choosing.
- `npm test --workspace guest-web -- --run src/GuestTableView.test.tsx` — 1 file, 15 tests, passed. Includes the pending 1/2 banner, a full count that stays pending, the kitchen sentence only after the server phase, a hidden banner while loading and after a failed load, the mains prompt, and Hebrew and Russian copy.
- `npm run typecheck --workspace guest-web` — passed.

Live theme switching, mobile layout, and Hebrew RTL were not checked in a browser. The banner is not fully complete.

Guest service requests:

The initial sheet is in. It shows the button grid and My requests on one screen, with Back. Something else opens chat and does not create a request. A send that the server rejects shows the failure and does not mark the request sent. Incomplete flows: Missing Item and Return Dish still create the existing note requests. The spec sends those through chat so Gaia can offer a remake, and that remake behavior does not exist yet, so the path was not switched. Visually incomplete until browser verification of themes, mobile layout, and Hebrew RTL.

- `npm test --workspace guest-web -- --run src/GuestServiceScreen.test.tsx src/GuestTableView.test.tsx` — 2 files, 18 tests, passed. Includes Something else opening chat without a request, a rejected send staying unlisted, and the table banner tests above.
- `npm run typecheck --workspace guest-web` — passed again after the service sheet.

## Code review

Screen status did not change. Nothing in this review was marked visually complete. Live theme switching, mobile layout, and Hebrew RTL were not checked in a browser.

`docs/GAIA_CODE_REVIEW.md` records the audit. Functional corrections that landed in existing screens:

- Guest bill: a whole-bill cash or card payment that covers the open remainder now marks those lines paid. Paying a line-locked cash account by card closes the runner request. A partial reservation leaves the remaining units selectable. A failed bill refresh turns payment off until the next load succeeds.
- Guest table: a sent line's price includes its extras. A shared dish keeps the allergy flag, the named allergens, and the kitchen note.
- My order and chat: confirming in chat sends the drink timing chosen on My order. A kitchen note keeps that cart line separate from the same dish without the note.
- Floor: an allergy hold shows the named allergens. Cancelling the dish also cancels its priced extras.
- Menu station assignment: only an owner or platform admin can assign a station, and the assignment no longer stamps the station's branch onto the dish.

The guest table confirmation banner and the service-request sheet stay visually incomplete until browser verification of themes, mobile layout, and Hebrew RTL. The private-chat nudge is an outstanding specification gap. Missing Item and Return Dish are incomplete flows.

Guest bill, shared payment screen (spec pages 29–30):

The summary uses the server total, paid amount, and outstanding amount. Pay for others opens the existing line picker. Pay my share selects that guest's open personal lines and leaves shared dishes on the remainder. Pay remaining balance opens the payment-method step for the shared remainder. Cash, lock badges, cash cancel, and turning payment off after a failed refresh are unchanged. The mockup's "paid by" name and method are not shown, because a payment is not stored against one guest. Changing a shared split stays on the table view. Tabit is omitted. Visually incomplete until browser verification.

Guest Pay (spec pages 31–32):

The method step shows the amount, the lines it covers, and Back. Card opens the existing demo form only when checkout mode is demo card. Cash sends the existing runner request and is labeled with the amount. The bill's remainder cash button uses that same label and stays disabled when a bill refresh fails. No tip field was added. Apple Pay, Google Pay, Bit, a licensed provider page, and a manager alert on a failed payment are not built. Tabit is omitted. The displayed amount is the server charge already used for payment. An extra 18% VAT line was not calculated. Visually incomplete until browser verification.

Guest receipt (spec pages 34–35):

When others still owe, the thank-you card has Back to the bill, which closes the card. A provider receipt link and email are not built. Remember-me stays off because guest memory is out of scope. Marking the table "needs clearing" for Hostess and Runners was not added in this pass.

Tests that were executed for the bill, the payment step, and the receipt button:

- `npm test --workspace guest-web -- --run src/guestBillSummary.test.ts src/GuestExperience.test.tsx` — 2 files, 37 tests, passed. Includes the progress figures, Pay for others revealing the line picker, the method step for a selected dish and for the viewer's Hebrew share, a disabled runner-cash button after a failed refresh, and Back to the bill.
- `node --test functions/phoneOrdering.test.js --test-name-pattern "friend's bill"` — 1 passed, 3 skipped because the Firestore emulator was not set.
- `npm run typecheck --workspace guest-web` — passed.

Licensed payments, remake pricing, move table, station heartbeats, auto-open behavior, menu translation, and four-state stock stay later. They are specified.

Guest Bill, Guest Pay, and the receipt return stay visually incomplete until browser verification of themes, mobile layout, and Hebrew RTL. Provider receipts, email, guest memory, Apple Pay, Google Pay, Bit, a licensed provider page, and the table "needs clearing" handoff stay unbuilt.

Shift manager (spec pages 44–46):

The shift-manager console is Tables, Menu, Approvals, Stations, and Report. Tables is the existing floor. A table shows allergy, alcohol, quantity, or cash when a held task or an open cash request already stores that. It does not show remake, complaint, late, or failed-payment badges. Menu uses the existing available or unavailable branch setting. Approvals is the existing allergy, alcohol, and quantity queue. Stations lists preparation stations for this branch, pauses or resumes them through the existing station call, and opens the existing Kitchen, Bar, and Runners screens. Report is the existing end-of-day report. Seating and conversations stay available from Tables. Closing a table with a balance still requires the existing reason. Edit, void, and comp are not built. Not visually verified.

Tests that were executed:

- `npm test --workspace manager-console -- --run src/shiftManagerQueue.test.tsx src/FloorPanel.test.tsx src/navigationGuard.test.tsx` — 3 files, 12 tests, passed. Includes the five tabs, opening Kitchen from Stations, a pause call, Hebrew RTL, the floor attention labels, and the existing owner tab guard.
- `node --test functions/phoneFloor.test.js --test-name-pattern "floor alerts"` — 2 passed, 11 skipped because the Firestore emulator was not set. The alert test checks allergy, alcohol, quantity, and open cash, and ignores a task that is not a held primary line.
- `npm run typecheck --workspace manager-console` — passed.

The next screen is Admin: Menu and items. Save-time translation is not built. Four-state stock stays unbuilt.
