# GAIA UI/UX audit

Date: 2026-12-19. Uncommitted `feature/gaia-v1.2-product-completion` tree. Evidence is local Edge captures under `e2e/test-results/visual/`. This audit does not grant visual acceptance.

## Package checkpoint on 136027f

The guest UI now separates Review and Bill, displays locked items and localized submission failures, and shows privacy, approval and timing states. Chat includes quick replies and payment goodbyes. The manager floor includes a reason dialog for cash reversals. The [QA coverage report](../audit/GAIA_V1.2_QA_COVERAGE.md) records component checks. The captures below document the earlier visual review. New visual acceptance remains pending.

## What the earlier captures show

- 320 Hebrew chat shows Water, Napkins, Staff, and More.
- 360 English chat shows the same shortcuts on forest-gold dark.
- Join applies the restaurant palette before the guest enters.
- Manager Tables shows the seating map, Inside/Patio, table 12 Seated, waitlist, and floor list.
- After catalog caches, French menu chips read Entrées / Boissons and the dish reads Houmous. Dietary and sesame tags are localized.
- Arabic, Russian, and Spanish recaptures show localized category chips and dish names.

## Remaining visual gaps

- Independent designer accepted the 12-viewport guest recapture after the 320 Add fix and Spanish **₪** formatting. That acceptance is not VERIFIED.
- Manager header language control stays English while the visual language is Arabic; staff language coverage is Hebrew/English/Arabic in the spec, with Russian also present.
- Manager captures stay on the staff default light theme.
- Wide desktop guest menu is a narrow column on a large canvas; usable, not a dedicated tablet layout.
- Physical phones, tablets, QR print, and screen-reader review are unsigned. Spanish and French nav now show Charla and Discussion.

## Interaction notes

Chat shortcuts no longer wait for the bill. Voice is on unless the restaurant sets `voiceEnabled` to false. Hidden stock is omitted; sold-out items stay visible and non-addable. Allergy chips wrap on narrow menus.

## Out of scope for this audit

Order for a Friend, tips, Guest Memory, tax invoices, Tabit, and real card checkout.
