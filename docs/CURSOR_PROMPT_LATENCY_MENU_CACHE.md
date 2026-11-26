# Cursor Prompt — Review/Preserve the Voice IoT Waiter Latency Improvements

Use this prompt if you want Cursor to review or continue from this exact implementation without undoing it.

---

You are working on the Voice IoT Waiter Firebase project. The current source already contains a latency optimization pass. Your job is to REVIEW, PRESERVE, TEST, and only FIX issues if needed. Do not redesign the agent flow or remove safety/grounding behavior.

## Product goal

This is an interactive restaurant waiter and will later be voice-first. Normal menu questions should feel conversational and should not take 10–25 seconds. We want to preserve the current answer quality, canonical grounding, ordering safeguards, allergen safety, and human handoff rules while removing avoidable sequential work.

## Performance architecture that MUST remain

### 1. Menu catalog cache across agent turns

File: `functions/agent/menuCatalogCache.js`

The full canonical menu catalog is cached in the warm Cloud Functions process by `restaurantId + branchId`.

Expected behavior:

- Default full catalog TTL: 4 hours.
- Config override: `AGENT_MENU_CACHE_TTL_MS`.
- The agent must NOT execute the five menu Firestore queries on every guest message.
- A cache miss/cold start loads the catalog once.
- Following menu turns reuse the cached catalog.
- Concurrent turns for the same restaurant/branch should share one in-flight refresh rather than stampede Firestore.

### 2. Cross-instance event-driven invalidation

Files:
- `functions/agent/menuCatalogCache.js`
- `functions/index.js`

The following Firestore collections must invalidate the AI menu cache when they change:

- `menus`
- `menuCategories`
- `menuItems`
- `modifierGroups`
- `menuItemBranchSettings`

Static menu changes increment:

`agentMenuCatalogVersions/{restaurantId}`

Branch availability/settings changes increment:

`agentMenuBranchVersions/{restaurantId}__{branchId}`

Warm Functions instances check these tiny version documents at most once per short window (default 5 seconds via `AGENT_MENU_VERSION_CHECK_TTL_MS`). This is NOT a full menu read. It exists so a different serverless instance notices menu/availability changes without waiting four hours.

Do not replace this with process-memory-only invalidation because Cloud Functions instances do not share memory.

Important safety property: actual order mutations still revalidate canonical Firestore data in the transaction/application path. Even if a warm instance is briefly stale before the next version check, a sold-out dish must never be successfully added based only on cached data.

### 3. Server menu prefetch counts as completed retrieval

Files:
- `functions/agent/provider.js`
- `functions/agent/tools.js`

For a menu discovery question, the server already performs deterministic canonical prefetch before the model call.

The provider input marks it as:

`SERVER_PREFETCHED_CANONICAL_MENU`

The prompt must explicitly tell the model:

- this data is canonical;
- retrieval has already happened;
- evidence IDs are already registered;
- do NOT call `search_menu` again for the same question when the prefetch is sufficient;
- call `get_menu_item` only when exact missing detail is required, especially ingredients, allergens, modifiers, or exact ADD_ITEM validation.

Example desired path:

Guest: `איזה דגים יש לכם?`

Desired:

`cached deterministic menu lookup -> one Gemini response`

Avoid:

`Gemini -> search_menu -> Firestore -> Gemini -> final response`

Do not weaken grounding checks just to achieve fewer calls.

### 4. Gemini interactive failover budget

File: `functions/providers/agent/gemini.js`

The waiter must not wait 20 seconds for one overloaded Gemini model before trying a fallback.

Current defaults:

- preferred model timeout: 7000 ms via `AGENT_GEMINI_PRIMARY_TIMEOUT_MS`
- fallback model timeout: 9000 ms via `AGENT_GEMINI_FALLBACK_TIMEOUT_MS`
- model cooldown: 60000 ms via `AGENT_GEMINI_MODEL_COOLDOWN_MS`

Required behavior:

- no same-model sleep/retry on the interactive path;
- a transient timeout/429/500/503/high-demand type failure may move to the next configured model;
- a failed model goes on a short process-local cooldown;
- once a fallback succeeds, it is sticky for the rest of that single agent turn;
- subsequent turns in the same warm process should skip a model that just failed until cooldown expires;
- do not treat structured-output compatibility 400s as overload/cooldown failures; use the existing compatibility fallback instead.

Do not make the agent less intelligent by globally switching every request to a weaker model unless measurements prove that is necessary.

### 5. Debug visibility

Files:
- `functions/agent/result.js`
- `packages/firebase-data/src/types.ts`
- `packages/firebase-data/src/conversations.ts`
- `apps/manager-console/src/ConversationsPanel.tsx`

Agent Debug should continue to expose:

- provider call count
- provider latency
- tool rounds
- recovery attempts
- tool trace
- combined structured-output compatibility fallback
- model fallback count
- model cooldown skips
- menu catalog cache status: `UNUSED | HIT | MISS | REFRESH | WAITED_FOR_REFRESH`
- menu catalog cache age

Do not remove these fields. They are required to diagnose real latency.

## Safety / behavior constraints that MUST NOT regress

- Never expose API keys in `VITE_*`, browser code, Firestore, or UI.
- Local Gemini key remains in `functions/.secret.local` only.
- Production secrets remain Firebase secrets.
- Unknown/invented model mutation tools must remain recoverable and must NOT automatically hand off to a human.
- There are no callable mutation tools such as `add_item`, `add_item_to_order`, etc.; mutations are returned in final `AgentTurnResult.actions`.
- `ADD_ITEM` still requires exact canonical item detail and explicit guest authorization.
- Prices/totals remain server-calculated.
- Missing non-safety information should not automatically trigger human takeover.
- Allergen/dietary safety remains fail-closed when canonical safety data is incomplete.
- Explicit request for a human still hands off.
- Production behavior must remain separate from local emulator wiring.

## Tests / validation

First run:

```bash
npm run test:functions
```

Expected in this version:

`55 passed, 0 failed`

Do not remove the menu-cache tests in:

`functions/agent/menuCatalogCache.test.js`

Then run a clean dependency install if needed and typecheck:

```bash
npm ci
npm run typecheck
```

There are three pre-existing Firebase TypeScript update-payload typing errors in the uploaded baseline around:

- `packages/firebase-data/src/management.ts`
- `packages/firebase-data/src/menuOrders.ts`
- `packages/firebase-data/src/serviceRequests.ts`

Do not confuse those baseline issues with this latency change. If you fix them, keep the fix minimal and behavior-preserving.

## Manual local validation

Use the existing emulator setup:

Terminal A:

```bash
npm run emulators:conversation
```

Terminal B, once:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run seed:firestore
```

Then run Manager Console and Device Simulator using the current `.env` emulator flag.

Test several guest turns:

1. `איזה דגים יש לכם?`
2. Repeat the same or another simple category question.
3. `מה אתה ממליץ?`
4. `אני רוצה את הסלמון`
5. Continue through required modifier selection and explicit confirmation.
6. Mark a dish unavailable in Manager Console/Firestore and verify it disappears after invalidation rather than waiting four hours.
7. Ask an allergen-safety question and verify strict safety behavior remains.

For every turn, inspect Agent Debug.

Acceptance targets:

- first menu turn can show `Menu cache: miss`;
- later turns should normally show `Menu cache: hit`;
- simple category questions should avoid a redundant model-initiated `search_menu` round when server prefetch already contains the answer;
- provider call count for simple menu questions should ideally be 1 when the current Gemini model supports the combined tools + structured-output path;
- a slow/overloaded preferred model should no longer consume about 20 seconds before fallback;
- normal menu questions must stay AI-active and not request human takeover;
- ordering and allergen safety must still fail closed when canonical data is insufficient.

## Important: do not make broad changes yet

Do not:

- rewrite the whole agent architecture;
- remove grounding tools;
- remove transaction revalidation;
- preload the entire raw menu into every model prompt regardless of intent;
- add a vector database for the menu;
- add Redis solely for this pilot cache;
- move API keys to frontend env vars;
- deploy anything automatically.

If you identify another latency source, report it with measured timing and propose the smallest safe change before implementing a larger redesign.

At the end, report:

1. exact files changed;
2. tests run and results;
3. whether menu cache HIT/MISS behavior works;
4. whether menu invalidation works after a sold-out change;
5. average/median latency for at least 5 simple menu turns;
6. provider call count and tool rounds for each test turn;
7. any remaining 10+ second path and the exact reason it is still slow.
