# Visual acceptance report

Date: 2026-12-19. Build: uncommitted `feature/gaia-v1.2-product-completion`.

**Status: ACCEPTED for the 12-viewport guest recapture.** Independent designer review of the 12:13–12:14 suite granted visual acceptance of those guest screens. This is not requirement VERIFIED status, and it is not the 50% milestone.

## Suite

`$env:PW_CHANNEL='msedge'; npm run test:visual` — **12 passed, 0 failed** after the short-phone layout fix. Captures: `e2e/test-results/visual/`.

## Coordinator observations

- 320 Hebrew chat: Water / Napkins / Staff / More visible; composer and mic reachable.
- 320 Hebrew menu: hummus card, **+ הוספה**, and cart bar fully visible.
- 430 French menu: Entrées / Boissons, Houmous, Végan / Végétarien / Sésame.
- 375 Arabic menu: RTL, المقبلات / مشروبات, حمص, localized tags.
- 390 Russian menu: Закуски / Напитки, Хумус.
- 412 Spanish menu: Entrantes / Bebidas, Hummus, **32,00 ₪**.
- 1024 English manager: seating map, table 12 Seated 1/4, waitlist, floor list, five tabs.

## Designer acceptance

Independent review opened the required PNGs and confirmed:

- 320 Add **+ הוספה** sits fully above the cart bar **ההזמנה ריקה / לסיכום**.
- 320 chat shortcuts remain visible.
- 360 Add and cart stay clear.
- Arabic RTL and localized names hold.
- Spanish prices show **₪**, not ILS.

## Remaining P2 / unsigned

- Manager captures stay on the staff default light theme and English chrome; they do not prove dark-theme staff parity.
- Wide desktop guest menu remains a centered phone column.
- Physical devices, screen reader, live speech, printed QR, and full owner/station visual coverage remain unsigned.

Spanish and French nav recaptures now show **Charla** and **Discussion**.

Do not treat this file as VERIFIED or as the 50% milestone.
