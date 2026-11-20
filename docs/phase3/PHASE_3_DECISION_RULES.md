# Phase 3 — Validation, Decision and Authorization Rules

**Status:** Proposed policy. Operation-specific details marked "audit required" must be confirmed against actual specialist-engine contracts before coding.

## 1. General rules

1. Explicit customer information outranks inferred information.
2. Unknown information remains unknown.
3. A correction replaces the relevant previous value; it is not automatically a contradiction.
4. A removal creates/retains a tombstone and removes the requirement from active matching.
5. A preferred or informational field must not be treated as mandatory.
6. Missing optional information does not block an operation.
7. Readiness is evaluated for the requested operation, not for the entire conversation.
8. An unrelated conflict must not block an operation that does not depend on that field.
9. Invalid or untrusted model output cannot authorize execution.
10. Unknown operations fail closed.
11. A context update alone is not a new search request.
12. An authorization is valid only for the state version and operation for which it was issued.

## 2. Proposed operation requirement registry

This is the starting policy table, subject to audit of current retrieval APIs and matching engine behavior.

| Operation | Mandatory | Optional / recommended | Notes |
|---|---|---|---|
| General travel question | No trip fields | Relevant context if available | Answer without hotel search |
| Destination discovery | No resolved destination | Traveler interests, party context | Destination is what the user wants help discovering |
| Hotel discovery | Resolved destination + explicit search intent | Dates, budget and party details are optional for broad candidate retrieval; supplied party composition activates room-capacity eligibility checks | Catalog retrieval queries destination/status only. Unknown documented capacity must remain UNKNOWN / needs-verification, never assumed suitable |
| Live availability | UNSUPPORTED in the audited chat path | None until a provider adapter/dispatch and its contract exist | The type/readiness enum exists, but no live provider dispatch was found; fail closed rather than authorize a nonexistent capability |
| Hotel information | Identifiable hotel/property + user question for current answer path | Dates only when answer is date-dependent | Current inspected branch generates a non-search response; no distinct evidence-provider dispatch was found, so do not claim verified evidence retrieval |
| Amenity verification | No distinct user-facing dispatch identified | — | RAG/evidence structures exist, but Phase 3 must not advertise a separate verification operation until a real entry point is wired |
| Hotel comparison | At least two identifiable targets | User-specified comparison criteria | Compare only known targets and grounded facts |

### Audit-required decisions

- Confirm whether hotel discovery can safely run without adult/child counts.
- Confirm whether child count and ages are required by any provider or room eligibility operation.
- Confirm whether current "hotel information" and "amenity verification" code paths are distinct operations or one evidence retrieval operation.
- Confirm if there are other supported operations hidden behind decision-engine branches.

## 3. Missing-information policy

For each operation:
- Evaluate only its registered mandatory fields.
- Report recommended fields separately.
- Do not ask for dates for a hotel amenity question unless the requested evidence is date-dependent.
- Do not ask for a budget when the customer asks a factual hotel question.
- Do not ask for child ages unless the operation requires age-based eligibility.
- Never infer a missing critical field from a profile preference without an explicit policy that allows inferred values for that operation.

## 4. Ambiguity policy

Ambiguity exists when a value has multiple materially different interpretations and the difference affects the operation.

Examples:
- "This weekend" without a resolvable date/time context: clarify if dates are required.
- "Somewhere near Orlando" when exact geographic coverage changes hotel search: clarify or use a clearly labelled radius policy.
- "A kitchen would be useful": classify as preferred/undecided, not MUST_HAVE.
- "A room for the kids": do not assume connecting rooms or a kids' club.

Do not ask clarification for harmless ambiguity that does not affect the next action.

## 5. Contradiction policy

Distinguish:
- **Correction:** "Actually, make the budget $2,500 total." Replace the prior budget.
- **Compatible constraints:** "$2,000 total stay, with a maximum of $400 per night." Keep both constraints.
- **True conflict:** two incompatible active values for the same field with no correction intent or precedence.
- **Uncertain statement:** "Maybe a pool." Keep as undecided/preferred; do not create a hard conflict.

Conflict resolution must be deterministic where explicit correction language establishes intent. Otherwise ask a focused question.

## 6. Clarification policy

- Ask only for blocking missing or ambiguous information.
- Ask one focused question at a time unless a small group of tightly related fields can be collected more naturally together.
- Reuse confirmed values; never ask again for known information.
- Tie each question to a field and a question ID.
- A response resolves the clarification only if it can be reliably mapped to that field.
- "I don't know", "flexible" or "skip" should be accepted when policy permits; optional information can remain unknown.
- If a mandatory value cannot be supplied, explain the limitation and offer a safe alternative operation.
- Phase 3 must not silently downgrade a MUST_HAVE requirement to PREFERRED to make the search pass.

Phase 4 will own the broader progress/no-progress and recovery policy. Phase 3 should expose structured clarification state that Phase 4 can use.

## 7. Execution permission policy

Permission is granted only if all applicable conditions are true:
- The operation is recognized and supported.
- The customer's current intent authorizes that operation.
- The operation-specific readiness result is READY.
- No relevant unresolved ambiguity or contradiction exists.
- Required values are valid and sufficiently trusted.
- The validation state version equals the current canonical state version.
- The operation input fingerprint matches the validated request.
- Any additional consent/confirmation required for that operation has been obtained.

Permission is denied if any check fails. Do not rely solely on an LLM-generated `nextAction`, a UI banner, or a client-provided flag.

## 8. Search-specific rule

A customer changing a budget, traveler age, date, amenity or requirement does not automatically authorize a new hotel search. The system updates context and waits for an explicit search request unless the existing product behavior explicitly defines an authorized continuation.

## 9. Decision precedence

Apply this order:
1. Security / unsupported request handling.
2. Resolve pending clarification response, if one exists.
3. Apply explicit corrections and removals to canonical state.
4. Determine the requested operation.
5. Validate schema and values.
6. Detect relevant contradictions and ambiguities.
7. Evaluate operation-specific missing fields.
8. If blocked, ask clarification or offer a safe alternative.
9. If ready, evaluate explicit intent and operation policy.
10. Issue permission and dispatch.
11. Persist state and decision outcome.

## 10. Fail-closed rules

- Unknown operation: deny.
- Schema validation failure: deny.
- Missing required field: deny.
- Relevant unresolved conflict: deny.
- Stale state version: deny and revalidate.
- Missing permission for an action requiring explicit consent: deny.


## 2.1 Confirmed audit policy (WP0)

- Broad hotel catalog retrieval requires a resolved destination and explicit search intent. Dates and occupancy are not blanket prerequisites in the current catalog query.
- When party composition is supplied, the current orchestration maps total guests to a minimum room-capacity constraint. A property with undocumented capacity must remain unknown / needs-verification.
- Child ages are carried through structured intent but are not a blanket prerequisite for catalog discovery. Require them only for an operation whose actual eligibility/provider contract depends on age.
- Live availability is not supported by the audited chat dispatch. Until a provider adapter and its request contract exist, the operation must return unsupported/deny, not READY.
- Hotel information currently routes to a generated non-search response. The inspected path did not call a distinct evidence retriever; do not represent it as verified evidence retrieval.
- Comparison has its own dispatch branch before the hotel discovery gate. It requires its own readiness and permission decision, including at least two identifiable comparison targets.
- Invalid Phase 6 schema output must block downstream intent use and dispatch. A recorded validation flag alone is insufficient.
