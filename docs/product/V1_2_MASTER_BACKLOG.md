# GAIA V1.2 master backlog

Each package inherits the user stories, dependencies, success/failure criteria and evidence of its [matrix](V1_2_REQUIREMENTS_MATRIX.md) IDs. The matrix freezes individual baseline status. Full-stack developer owns implementation, QA owns independent tests, designer owns rendered acceptance, PM owns business acceptance. Baseline: PARTIALLY_IMPLEMENTED unless indicated, QA and visual pending unless specified. Risk is the described gap until accepted. Estimates include testing; 200 remaining points, milestone at 100 independently accepted points. Each package counts once; cross-cutting checks never double count work.

| ID | Priority | Points | Requirements | Scope and acceptance risk | Evidence / initial exceptions |
|---|---|---:|---|---|---|
| A | P0 | 10 | R01–04,26,69 | Owner setup, tenant isolation, roles, invitation lifecycle, last owner, named audit, QR authority and first alcohol | QA FAILED owner list and waiter approval; rules, phoneFloor |
| B | P0 | 10 | R05–09,12 | Staff opening, read-only scan, identity, locale and retention | QA two phones passed, browser default FAILED; guestExperience |
| C | P0 | 10 | R17,25,28,53–54 | Per-line allergy attribution to guest and approver; reject held items with reason | stationTickets aggregates distinct disclosures |
| D | P0 | 15 | R19–24,27,30,32–33 | Independent submission, duplicate guard, staff cart isolation, quantity check and per-order timing across channels | QA FAILED mains held; phoneOrdering, StaffOrderEntry |
| E | P0 | 15 | R31,38–40 | Reviewable shared drafts, exact shares, payer attribution, locks and held-item exclusion | guestBillSummary excludes shared, phoneFloor selects held |
| F | P0 | 10 | R41,44–46,80 | Gated Demo Card, fail/retry, receipts and removal of obsolete actions | AdminSettings auto-open, FloorPanel terminal/tips; QA saw method step only |
| G | P0 | 15 | R42–43,47,57 | Atomic cash, compensating undo, settlement, visit-bound clear and reopen | RunnersBoard lacks cash correction; manual closure |
| H | P0 | 10 | R48,51–52,55–56 | Station identity, heartbeat, age, atomic Ready/Done and targeted recall | paired four modes; sequential calls and merged Ready history |
| I | P0 | 15 | R15,18,65–66 | Catalog editor, automatic localization, transactional stock and live availability | binary inventory, no save-time cache |
| J | P0 | 10 | R35–37 | Escalate complaints, prioritize remakes and audit pricing | remake flow MISSING |
| K | P0 | 15 | R58–60,63–64 | Seat/move, preserve tickets, edit/void/comp and close unpaid seat | seating move MISSING; phoneFloor whole-table exception |
| L | P0 | 10 | R75–78 | Cutoff-aware bounded reports, real-only metrics, reconciliation history and exception export | endOfDayMath empty adjustments |
| M | P0 | 10 | R13,74 | Grounding, idempotent retries, stale-state recovery, subscription cleanup | generated keys, suppressed projection failures |
| N | P1 | 10 | R10–11,14,16,34 | Chat shortcuts, voice, FAQ, dialog focus and repeat service | QA saw generic shortcut; guest chat, service-kind reuse |
| O | P1 | 10 | R29,49–50,61–62,67 | Station language/kiosk, routing, reminders and phone alerts | foreground notifications only |
| P | P1 | 10 | R68,70–73 | Owner floor/settings, themes, contrast, keyboard, responsive states across all surfaces | bronze contrast, partial exports; designer pending |
| Q | P1 | 15 | R01–78,80 | Build, lint and 46-scenario independent automation, visual and accessibility regression; QA owns automation | FAILED baseline TypeScript Element.click, six lint errors, four warnings; two browser passes, two failures |

R79 is excluded; active cleanup remains in F. Work package evidence updates below supersede baseline. No credit for compilation alone.

## Wave evidence — 2026-12-19, uncommitted

No package is independently accepted. PM re-review after 49–55 kept 0/100. Points below stay remaining until QA, visual, and PM acceptance.

| ID | Implementation evidence | Still open |
|---|---|---|
| E | Shared draft fields persist; bill exposes `sharedDraftsEnabled`; write-off reduces gross | Independent QA and visual of split/allocation |
| F | Demo Card remains gated; no card fields | Live-pilot exclusion already required |
| G | Clearing requires `clearingSessionId` | Cash undo and reopen acceptance |
| I | Four-state stock, save-time translation cache, guest category/dish caches | Owner translation retry and live catalog acceptance |
| J | Complaint, remake, remake pricing, unified approvals | Independent remake journey |
| K | `MOVE_TABLE`, void/comp/close unpaid seat | Independent seating and correction QA |
| N | Chat shortcuts visible without waiting for bill; voice default on | Live speech, mute, fallback |
| P | Join theme, 12-viewport visual recapture, localized menus, 320 Add reachability | Designer accepted guest suite; manager dark theme and desktop column remain P2 |
| C | Guest rejection reason on Table and Chat; rejected-only order stays visible | Independent QA retest of 58; Table still shows Choosing; Chat capture timing |
| D | Per-drink guest timing chips; typed chip labels no longer overwrite every drink | Spoken timing; Chat 390×844 clip; independent QA retest of 56–57 |
| G | Cash undo callable exists; scenario 49 passed | Runner Done-strip tap and visual |
| J | Remake pricing ONCE/TWICE/NONE; scenarios 51–53 passed | Rendered manager/station remake UI |
| K | Move table; scenarios 54–55 passed | Hostess visual; void/comp/close unpaid seat journeys |
| A | Staff invitations and owner/manager audit history screens exist | Independent QA, visual, and PM acceptance |
| Q | Independent 52/52 on `c073f41`; coordinator 49–55 7/7; isolated security 52/52 after staff-list rules | Full suite not independently re-run after timing/rejection changes |

50% milestone is not reached.

## Resume checkpoint 2026-12-19

The user removed the intermediate milestone. Continue to full scope without pausing. R09, R12, R22 and R69 improved; see updated requirement rows and execution state. No package is formally accepted. Targeted current-tree evidence only; prior suite results must not be added to current results.

## Five-P0 checkpoint 2026-12-21

Uncommitted local main implemented R12, R13, R17, R28 and R31. Independent QA and the required local suites passed. Those five rows are IMPLEMENTED_UNVERIFIED, not VERIFIED. Remaining P0 partial work is R38, R42, R57 and R74. No package is formally accepted.
