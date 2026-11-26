# Phase 2 — AI Waiter Engine, Hybrid RAG, and Grounding Safety

This release turns the existing conversation/handoff foundation into a real AI-provider-ready waiter engine. The design is intentionally fail-closed: the model may reason and recommend, but canonical restaurant/order truth is owned and revalidated by the backend.

## Trust model

The agent uses three distinct knowledge classes:

1. **CANONICAL — structured Firestore**
   - restaurant / branch / table operational state
   - menu, category, item, current price, branch availability
   - modifier groups/options and price deltas
   - ingredient/allergen records with explicit verification status
   - current order draft, line IDs, subtotal and status
2. **ADVISORY — Knowledge Base / Hybrid RAG**
   - FAQ, policy, dish story, service guide and general restaurant knowledge
   - Firestore lexical retrieval and optional OpenAI Vector Store semantic retrieval
   - never sufficient by itself for price, availability, modifiers, ingredients/allergens or order state
3. **SESSION — structured conversation memory**
   - recent public messages, manager-only internal instructions, guest preferences/allergies/dietary requirements and linked order context

## Seven non-negotiable anti-hallucination rules

### 1. Never invent operational/menu facts

The system prompt prohibits invented menu items, prices, ingredients, allergens, modifiers, availability, preparation time, order lines and IDs. Server-side grounding then requires evidence appropriate to the requested topic. Safety-critical/ingredient questions fail closed when the corresponding canonical verification status is not `VERIFIED`.

### 2. IDs, not names, for actions

Transactional actions use immutable `menuItemId`, `modifierOptionIds` and `lineId` values returned by tools. The model cannot ask the backend to add a dish by a free-form name.

### 3. The model never owns price/totals

`ADD_ITEM` contains no model-created price. Inside the Firestore transaction the server re-reads the menu item and modifier groups, snapshots canonical price/price deltas, calculates `lineTotal`, and recalculates the order subtotal.

### 4. Retrieve before answering

The base prompt no longer receives the entire menu. The model has a small restaurant/session envelope and must use tools:

- `search_menu`
- `get_menu_item`
- `get_order_draft`
- `get_restaurant_profile`
- `get_restaurant_operations`
- `get_conversation_memory`
- `search_knowledge`

The backend rejects fabricated evidence IDs. Factual questions cannot be grounded in model/session memory alone when restaurant evidence is required.

### 5. Recommendation is not a transaction

A recommendation/information turn may not mutate an order. Mutating actions require an explicit current **GUEST** message and its exact `authorizationMessageId`. Manager-resume turns cannot silently mutate or confirm an order.

### 6. Validate every action server-side

The transaction revalidates Restaurant → Branch → Table, operational ordering state, Menu → Category → Item ownership, branch assignment/availability, modifier ownership/availability/min/max/required choices, quantity, order line identity and order state.

AI item-level free-form kitchen instructions are deliberately disabled. Preparation removals/substitutions must be modeled as canonical modifier options; otherwise the agent requests human review.

### 7. Fail closed

Provider errors, grounding failures, unsupported price claims, unverified ingredient/allergen data, stale turns and server validation errors never produce a best-effort transaction. The system replies with a deterministic clarification/human-handoff result when it can still safely own the current turn.

## Hybrid RAG

`restaurantKnowledge` stores Owner/Admin-authored advisory entries. Entries can be global to the restaurant or branch-specific.

The **Knowledge Base / AI** screen allows:

- add/disable Knowledge Base entries
- choose `FIRESTORE`, `OPENAI_VECTOR`, or `HYBRID`
- configure low temperature (UI/rules enforce 0–0.3; default 0.1)
- configure model and maximum tool rounds
- request a vector sync without exposing the OpenAI key to the browser

A vector sync creates a separate snapshot file for each active branch containing restaurant-wide + that branch's entries. Files are attached to the restaurant vector store with `restaurantId` and `branchId` attributes. Retrieval uses both attributes as filters. RAG results are always returned as `ADVISORY` evidence.

## Menu verification status

Each menu item has:

- `ingredientDataStatus`: `UNKNOWN | PARTIAL | VERIFIED`
- `allergenDataStatus`: `UNKNOWN | PARTIAL | VERIFIED`

An empty allergen list is not treated as proof of “allergen free” unless `allergenDataStatus == VERIFIED`. Likewise, exact ingredient answers require verified ingredient data. These statuses are editable from the Menu UI so pilot staff can explicitly review data quality.

For safety-critical allergen questions and exact verified ingredient questions, the backend replaces free-form model wording with a deterministic disclosure composed directly from the retrieved canonical fields. This prevents a grounded model from citing the right item while accidentally verbalizing a different allergen or ingredient. Unsupported minute estimates and monetary amounts are also rejected when they do not match retrieved canonical evidence.

## Order review and confirmation

The AI confirmation path is intentionally two-step:

1. non-empty `DRAFT` → `REQUEST_ORDER_CONFIRMATION` → `PENDING_CONFIRMATION`
2. a later explicit guest confirmation with current order evidence → `CONFIRM_ORDER` → `CONFIRMED`

If the guest changes order content while it is `PENDING_CONFIRMATION`, the backend automatically returns it to `DRAFT`; a fresh review is required. After `CONFIRMED`, the conversational agent cannot edit the order.

## Human handoff / resume

Human takeover remains compatible with the AI engine:

- `AI_ACTIVE` → manager takes over → `HUMAN_ACTIVE`
- public manager replies are visible to the guest
- `internalNotes` are hidden from the device and are fed to the agent as manager instructions
- Resume creates a **new** `MANAGER_RESUME` run anchored to the latest public message/control revision
- old runs become `SUPERSEDED` and cannot write late replies
- manager-resume turns may converse but may not mutate/confirm orders

## Provenance and Agent Debug

Each grounded assistant message carries public-safe evidence metadata. `agentRuns` records include:

- provider/model
- response ID
- configured temperature
- tool rounds
- tool trace (tool names + evidence IDs)
- grounding status
- cited evidence with `CANONICAL / ADVISORY / SESSION` trust
- action count
- safety intervention / error

The Manager Conversations screen exposes this in **AGENT DEBUG** for pilot investigation.

## OpenAI provider boundary

The provider uses the Responses API through server-side HTTPS. It sends:

- strict function tools
- `parallel_tool_calls: false`
- low configured temperature
- `store: false`
- strict final JSON schema for `AgentTurnResult`

No OpenAI credential is present in browser code or Firestore. Cloud Functions bind `OPENAI_API_KEY` as a Firebase Secret.

## Enable the provider

Set the Firebase secret and deploy Functions:

```bash
npx firebase functions:secrets:set OPENAI_API_KEY --project voiceiotwaiter
npm run deploy:functions
```

Then, in Manager Console → **Knowledge Base / AI**:

1. review the model and keep temperature low (default 0.1)
2. choose a knowledge mode (`FIRESTORE` is the safest first test)
3. enable AI for the restaurant
4. optionally add Knowledge Base entries and run **Sync Vector RAG** before selecting `HYBRID`/`OPENAI_VECTOR`

## Pilot test matrix

At minimum test these before voice:

- simple menu question and price
- recommendation without accidental order mutation
- explicit add, required modifier clarification, remove and quantity change
- unsupported/free-form preparation change → human handoff
- menu/branch unavailable
- allergen question with `UNKNOWN/PARTIAL` → human handoff
- allergen question with `VERIFIED` canonical data
- fabricated/unsupported price claim blocked
- order review → pending confirmation → explicit confirmation
- order change after pending confirmation → back to draft
- manager takeover, internal note, reply, resume
- stale/superseded AI completion cannot overwrite newer turn
- FAQ/policy from Firestore KB
- branch-scoped vector RAG with no cross-branch result
- OpenAI/provider failure → deterministic fail-closed response

Voice should be added only after this text test matrix is stable; it can reuse the same Agent Gateway and action contracts.
