# Dietary tags reference

Stored on Firestore `menuItems/{id}.dietaryTags: string[]`.

## Vocabulary (use these exact strings)

- `fish` — fin fish / seafood mains (salmon, tuna, דניס)
- `pescatarian` — optional companion to `fish` when useful for filters
- `meat` — beef, lamb, burgers, steaks
- `chicken` — poultry / schnitzel when you want a separate lane
- `vegetarian` — no meat/fish (may include dairy/eggs)
- `vegan` — plant-only; also include `vegetarian`
- `dairy` — dairy-forward dishes when the guest asks חלבי
- `gluten-free` — allergen/diet claim only when verified
- `service-request` — floor service items under category `בקשת שירות` (price 0; not food)

## Pairing with categories

Prefer Hebrew (or EN) category names that match the lane:

- דגים / Fish (often under עיקריות or פסטות with `fish` tags)  
- בשר / Meat  
- פסטות / Pasta  
- עיקריות / Mains  
- תוספות / Sides  
- ילדים / Kids  
- טבעוני / Vegan  
- יין ואלכוהול / Wine & alcohol (separate categories: מבעבעים, יינות, רוזה, אפריטיף, וודקה, ג'ין, בירות, קוקטיילים, …)  
- קינוחים / Desserts  
- פיצות / Pizza  
- סלטים / Salads  
- מנות פתיחה / Starters  
- בקשת שירות / Service request (`dietaryTags: ["service-request"]`, `price: 0`) 

Ranking uses **both** `dietaryTags` and category/name/ingredients. Tags win for preference answers like `צמחוני` / `דגים`.

## Anti-patterns

- Do not tag salmon `vegetarian`.
- Do not tag shrimp/seafood `meat` for guest lane filtering (even when a garnish has pancetta) — `בשרי` must stay beef/lamb/poultry-style mains.
- Do not rely on “פילה” alone to mean fish.
- Do not leave demo items with empty `dietaryTags` if they are used in pilot conversations.

## Apply / seed

```bash
# Patch existing emulator (or confirmed live) menuItems
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run apply:dietary-tags

# Fresh bootstrap also seeds tagged demo dishes (fish / meat / pasta / starters)
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run seed:firestore
```
