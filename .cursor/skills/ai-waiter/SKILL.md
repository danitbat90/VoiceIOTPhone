---
name: ai-waiter
description: >-
  Guides Voice IoT Waiter agent work: free-tier Gemini flash-lite, local
  short-circuits, menu dietaryTags/categories, offline eval matrix, and
  grounded recovery without timeout loops. Use when changing waiter
  conversation flows, menu search/ranking, short-circuits, dietary tags,
  Gemini agent provider, evidence recovery, or guest-facing Hebrew/English
  order/recommend turns.
---

# AI Waiter (Firebase)

## Non-negotiables

- Free-tier chat model stays **`gemini-3.5-flash-lite`**. Do not switch to paid models for “better” quality.
- Prefer **server short-circuits** over calling Gemini for greetings, check-ins, open order, soft “something tasty”, preference lanes, and prefetched menu listings.
- Never invent dishes. Listings must come from canonical menu evidence.
- On Gemini timeout: fail fast (no second full timeout), then local conversational / honest unverified-fact reply — not a stuck “temporary problem” loop mid-order.
- Every restaurant doc keeps `restaurantId`; update `firestore.rules` + security tests with access changes.

## Menu categories via tags

Identify lanes with **`menuItems.dietaryTags`** + menu **category name**, not name substring hacks.

Canonical English tags (lowercase):

| Lane | Tags |
|---|---|
| Fish | `fish`, optionally `pescatarian` |
| Meat | `meat` |
| Vegetarian | `vegetarian` |
| Vegan | `vegan`, `vegetarian` |
| Dairy | `dairy`, `vegetarian` |

Examples: salmon → `["fish"]`; hummus → `["vegan","vegetarian"]`; cream pasta → `["vegetarian"]`; steak → `["meat"]`.

Search/ranking lives in `functions/agent/menuSearch.js`. Directed queries (`מנת דג`, `צמחוני`) must hard-filter to the named lane. Do not expand fish synonyms to bare `פילה`/`fillet` (beef fillet false positives). Short tokens must be whole-word matches (`מנת` must not hit `מנות`).

When seeding or editing demo menu items, always set accurate `dietaryTags`. See [dietary-tags.md](dietary-tags.md).

## Short-circuit order (Gemini path)

In `functions/providers/agent/gemini.js` / `functions/agent/provider.js`:

1. Social greeting / check-in  
2. Open order start  
3. Undirected recommendation preference ask  
4. Prefetch + server-complete (modifier, direct add, menu discovery listing, KB, order review)  
5. Only then call Gemini  

Add offline phrasing to `functions/agent/conversationEvalMatrix.test.js` before burning emulator/Gemini quota.

## Key paths

| Area | Path |
|---|---|
| Menu rank / lanes | `functions/agent/menuSearch.js` |
| Short-circuits / recovery | `functions/agent/evidenceRecovery.js`, `safety.js` |
| Modifiers | `functions/agent/modifierFollowUp.js` |
| Tool prefetch | `functions/agent/tools.js` |
| Gemini agent | `functions/providers/agent/gemini.js` |
| Eval matrix | `functions/agent/conversationEvalMatrix.test.js` |
| Seed AI + menu | `scripts/seed-firestore.mjs` |
| Free-tier docs | `docs/PHASE2_GEMINI_FREE_TIER.md` |

## Verification

```bash
npm run test:functions
# After conversation changes, also:
npm run typecheck && npm run test:contracts
```

Emulator guest chats are for residual hard paths only (modifiers, KB, real ADD_ITEM). Common HE/EN phrases must pass the offline matrix.
