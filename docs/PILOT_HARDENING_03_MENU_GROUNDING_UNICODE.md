# Pilot hardening 03: menu grounding and Unicode output guard

Observed real-conversation defect:
- Hebrew guest asks: `איזה דגים יש לכם בתפריט?`
- Model reply included an unrelated Israeli salad.
- Model reply also contained Thai-script characters next to the canonical `Herb salmon` name.

Fixes:
1. Menu ranking ignores interrogative/glue stopwords such as Hebrew `יש`, preventing accidental substring matches such as `יש` inside `ישראלי`.
2. Hebrew/Russian menu discovery no longer relies on JavaScript ASCII `\\b` word boundaries.
3. Broad menu-listing replies are rendered from canonical `menu:` evidence after retrieval, so the model cannot add an unrelated dish to the final guest-visible list.
4. Canonical menu names are preserved verbatim. Provider instructions explicitly prohibit translating/transliterating/respelling canonical item names.
5. Guest-visible replies are normalized to Unicode NFC and bidi control characters are removed.
6. A script guard detects unexpected foreign-script tokens. Canonical foreign-script menu names remain allowed when they appear verbatim in retrieved canonical evidence.
7. If script contamination occurs in a broad menu listing, the server recovers deterministically from canonical menu evidence without another LLM call. For other replies it fails closed with an AI-active clarification rather than exposing corrupted text.

Regression coverage includes:
- fish query ranks Herb salmon but not `סלט ישראלי קצוץ`;
- generic Hebrew menu discovery;
- listing-vs-detail classification;
- Thai contamination (`มางท`) in a Hebrew menu answer;
- unrelated salad hallucinated by the model even without script contamination;
- canonical Thai dish names allowed when actually present in Firestore evidence;
- bidi control removal;
- all prior named-order/reference/safety tests remain green in runnable suites.
