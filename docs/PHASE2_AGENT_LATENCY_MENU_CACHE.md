# Phase 2 — Agent Latency: Menu Cache + Gemini Failover

## Goal

Keep the waiter behavior and grounding quality while removing avoidable work from every guest message.

## What changed

### 1. Canonical menu catalog is cached across turns

`functions/agent/menuCatalogCache.js` keeps the fully materialized restaurant/branch catalog in the warm Cloud Functions process.

Default behavior:

- Full menu cache TTL: **4 hours** (`AGENT_MENU_CACHE_TTL_MS` can override it).
- Cross-instance version check: at most once every **5 seconds** per warm Functions instance (`AGENT_MENU_VERSION_CHECK_TTL_MS` can override it).
- The agent no longer runs the five canonical menu queries on every guest message.

The first menu lookup in a warm process is a cache `MISS`; following turns are `HIT` until the menu changes or the TTL expires.

### 2. Event-driven invalidation

Firestore write triggers bump tiny version documents when a manager changes:

- `menus`
- `menuCategories`
- `menuItems`
- `modifierGroups`
- `menuItemBranchSettings`

Static menu edits bump `agentMenuCatalogVersions/{restaurantId}`.
Branch availability/preparation setting edits bump `agentMenuBranchVersions/{restaurantId}__{branchId}`.

The version documents contain metadata only. They are not menu snapshots and are not exposed to the browser.

This means a sold-out / availability change causes a refresh instead of waiting for the four-hour TTL. A different warm Cloud Functions instance can be stale only until its short version-check window expires. Actual order mutations still revalidate canonical Firestore state server-side, so a stale cache can never authorize a sold-out item.

### 3. Prefetched menu evidence now counts as retrieval

For menu discovery questions the server already performs deterministic canonical prefetch before Gemini runs. The prompt now marks this as:

`SERVER_PREFETCHED_CANONICAL_MENU`

Gemini is explicitly told **not to call `search_menu` again** when the prefetched evidence already answers the question. It may still call `get_menu_item` when exact ingredient/allergen/modifier detail is required.

This can turn a simple question such as “איזה דגים יש לכם?” from:

`Gemini -> search_menu -> Firestore -> Gemini`

into:

`cached deterministic menu lookup -> one Gemini response`

while keeping the same canonical evidence and safety checks.

### 4. Faster Gemini failover

The interactive agent no longer waits up to 20 seconds on one overloaded model.

Defaults:

- preferred model timeout: **7 seconds** (`AGENT_GEMINI_PRIMARY_TIMEOUT_MS`)
- fallback model timeout: **9 seconds** (`AGENT_GEMINI_FALLBACK_TIMEOUT_MS`)
- transient-failure cooldown: **60 seconds** (`AGENT_GEMINI_MODEL_COOLDOWN_MS`)

When a model times out / returns a transient overload condition:

1. it is put on a short process-local cooldown;
2. the next configured model is tried;
3. the successful fallback becomes sticky for the remainder of the current agent turn;
4. following turns in the same warm Functions process avoid immediately retrying a model that just failed.

No same-model sleep/retry was added.

## Agent Debug additions

The Manager Console now records/displays:

- `Menu cache: hit / miss / refresh`
- menu cache age
- model fallback count
- cooldown skip count

Existing metrics remain:

- provider call count
- provider latency
- tool rounds
- recovery attempts
- tool trace
- structured-output compatibility fallback

## Safety preserved

These performance changes do **not** weaken canonical order validation.

- `ADD_ITEM` still requires exact canonical item detail.
- final mutation application still re-reads/revalidates Firestore in the transaction path.
- allergen/dietary safety remains fail-closed when canonical safety data is incomplete.
- prices and totals are still calculated server-side.

## Local validation

After copying your existing local `.env` and `functions/.secret.local` into this source tree:

```bash
npm ci
npm run test:functions
```

Expected Functions tests in this version:

```text
55 passed
0 failed
```

Then run the local stack as before:

```bash
npm run emulators:conversation
```

In another terminal, once:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run seed:firestore
```

Then Manager Console and Device Simulator.

### Recommended latency tests

Send the same menu discovery question twice, for example:

```text
איזה דגים יש לכם?
```

On the first relevant turn expect `Menu cache: miss` (or refresh). On subsequent turns expect `Menu cache: hit`.

Also watch:

- provider call count — simple menu discovery should ideally be 1 when Gemini accepts the combined structured-output path;
- tool trace — the prefetch can appear, but a redundant second `search_menu` model tool call should disappear;
- provider latency — a slow preferred model should fail over around the configured interactive timeout rather than consuming ~20 seconds before fallback.

## Deployment note

The five new Firestore invalidation triggers are Cloud Functions. Local emulators run them without Blaze. Production use requires deploying Functions as usual when the Firebase project is ready for that.
