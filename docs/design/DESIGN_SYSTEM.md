# GAIA design system

Local V1.2 candidate. Tokens live in `packages/i18n/src/palettes.ts` and guest/manager CSS. Default palette is `gaia-bronze`. Owners choose one of 17 presets; there is no custom color editor.

## Palettes

`gaia-bronze`, `navy-champagne`, `mocha-luxury`, `forest-gold`, `burgundy-elegance`, `black-silver`, `sage-sand`, `midnight-plum`, `terracotta-caramel`, `petrol-copper`, `midnight-pearl`, `olive-limestone`, `aubergine-rose`, `cobalt-porcelain`, `noir-bronze`, `blue-mist`, `champagne-blush`.

Each palette exposes light and dark tokens for page, surface, primary, text, border, status, allergy, focus, and disabled states. Guest and manager shells set `data-theme` and `data-palette` on `html`.

## Type and layout

- Display: Fraunces / Rubik. Body: Rubik.
- Guest is mobile-first. Visual coverage uses 320×568 through 430×932 phones and 768–1920 staff widths.
- Hebrew and Arabic are RTL. English, Russian, Spanish, and French are LTR.
- Touch targets are chips, steppers, and bottom bars. Allergy tags use a dedicated allergy color plus text, not color alone.

## Guest chrome

Join, Chat, Menu, Table, and Bill share the restaurant name, table label, language, theme, and mute/voice controls. Chat shortcuts are Water, Napkins, Staff, and More when those services are enabled. Menu chips show cached category names in the guest language; kitchen tickets keep the Hebrew dish name.

## Staff chrome

Shift manager home is the seating map plus floor list. Tabs: Tables, Menu, Approvals, Stations, Report. Stations are Kitchen, Bar, Runners, and Hostess. Language switcher covers Hebrew, English, Russian, and Arabic on the manager header.

## Status color

Free, Seated, Paying, Needs clearing, and Needs attention appear as labeled legend items with distinct dots. Allergy holds stay high-contrast and named.
