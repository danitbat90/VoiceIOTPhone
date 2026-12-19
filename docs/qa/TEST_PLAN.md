# V1.2 test plan

[Traceability source](../product/V1_2_REQUIREMENTS_MATRIX.md) · [Commands](AUTOMATION_GUIDE.md) · [Execution, not just inventory](TEST_EXECUTION_REPORT.md)

- **01–04** R05–08, R42, R47: authorized opening, closed preview, concurrent openings, distinct diners, capacity and rejoin. Serve, collect, close and clear. [Ordering](../../e2e/tests/ordering.spec.ts) and [payment](../../e2e/tests/payment.spec.ts).
- **05–09** R20–24: drinks alone, Now, With Starters, With Mains, later round. Assert HELD after unrelated guest, round and course become Ready; release on the matching course only. Eligible food routes independently.
- **10–14** R16–20, R25, R28, R32–33: edit price/quantity/modifiers before sending; hold all components for named, free-text and unspecified allergy cases. Check rejection, attribution, disclosure scope and staff entry replay.
- **15–18, 29–31** R26–28, R34, R48, R51, R55–57, R74: service deduplication, cancellation, recall, Ready and Served undo, offline recovery, revoked station and approval thresholds. [Floor](../../e2e/tests/floor.spec.ts).
- **19–27** R39–42, R44–45: no card inputs; success, cancel, decline, interrupted POST, retry and disabled methods. Check amounts, reservations, repeat collection and competing settlement/cancellation.
- **28, 32–35** R07–09, R19, R71: refresh, saved draft, palette and HE/EN/AR language persistence on the same browser. [Resilience](../../e2e/tests/resilience.spec.ts).
- **36–38, 41** R05, R08, R20, R40, R47, R74–77: clear and reopen, prior session denied writes, no inherited data, cash vs demo amounts, included VAT, counted cash and replay keys.
- **39–40, 42** R01, R20, R74: deny foreign branch, restaurant and unjoined session; delay POST until disabled submit and no premature write are observed.
- **43–46** R10–13, R19–20, R38, R42, R44, R47: stubbed chat draft; real voice-tool calls for explicit and ambiguous transcripts; two diners, two stations, split demo/cash, clear.
- **49** R43: runner collects cash, `recordStaffPayment` `{ action: "UNDO_CASH", sessionId, paymentId }` restores outstanding, and a second undo does not reverse twice. [Corrections](../../e2e/tests/corrections.spec.ts).
- **50** R31 R38: guest bill `sharedDraftsEnabled`; shared draft allocation ALL/SUBSET; integer shares sum exactly; allocation locks after a share is reserved.
- **51–53** R35–37: guest `requestGuestComplaint` or staff `requestRemake`, then manager `priceRemake` ONCE / TWICE / NONE with a required reason; conflicting reprice rejected.
- **54–55** R58 R60: `seatWaitlistParty` `{ action: "MOVE_TABLE", sessionId, fromTableId, toTableId }` keeps the same session, bill and orders; occupied destination is rejected.
- **56** R21–23: rendered mixed cart with Lemonade and Tea. Confirm stays blocked until each drink has its own timing. After send, Lemonade `NOW` is bar `PENDING` and Tea `WITH_MAINS` is bar `HELD`. [Timing/rejection](../../e2e/tests/timing-rejection.spec.ts).
- **57** R22: with two drinks still needing a choice, typing the visible chip label `With mains` must not write `WITH_MAINS` onto every current drink or unblock Confirm.
- **58** R25 R28: rendered allergy hold, manager reject with a short reason, then Table and Chat show that reason. If the isolated menu has no other available starter, the guest is told to ask staff and is not offered an invented dish.

[Visual](../../e2e/tests/visual.spec.ts) and [accessibility](../../e2e/tests/accessibility.spec.ts) each exercise 320×568, 360×800, 375×812, 390×844, 412×915, 430×932, 768×1024, 1024×768, 1280×800, 1366×768, 1440×900 and 1920×1080. Each size samples one locale, preset and mode. Check rendered join/chat/menu, keyboard focus, accessible names, language, direction, 24 CSS px navigation targets, selected tab and horizontal overflow. Manager capture at tablet/desktop widths. These are not pixel diffs, all locale combinations, or WCAG certification.
