# V1.2 QA strategy

Use the [requirements matrix](../product/V1_2_REQUIREMENTS_MATRIX.md) as the acceptance contract. Scenario numbers identify journeys, not entire R rows. A green slice does not certify a requirement.

- Prioritize wrong-tenant access, unsafe allergy release, incorrect course timing, duplicate money/orders and leakage between visits. Require negative cases and authoritative state after each action.
- Use separate authenticated clients against real local Functions for concurrency and permissions. Use Admin only for synthetic setup, observations and scoped cleanup. Verify user-visible journeys separately in Edge.
- Cover language/direction, keyboard operation and overflow on the [viewport sample](../../e2e/viewports.ts); designer review and physical-device checks complement, not replace, assertions.
- Record first failure and rerun result separately. Distinguish preflight/teardown, harness mismatches and actual product failures. An aborted or incomplete run is not green.
- Gate a pilot on repeatable P0 evidence on one build, reconciled cash and demo reports, no tenant or privacy regressions, and signed-off [manual checks](MANUAL_QA_CHECKLIST.md). Keep all external services and real money out of this suite.
