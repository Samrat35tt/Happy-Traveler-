# HappyTraveler Phase 3 — Validation & Decision Intelligence

**Status:** Planning baseline  
**Branch baseline:** `fix/phase2-context-and-search-authorization` at `fd7f7bfbbbbe4c320767e97c7e844cfcce2ef944`  
**Scope:** Planning and architecture only. No runtime behavior is changed by this document.

## 1. Objective

Build one reliable validation and decision path that evaluates a customer request against the authoritative canonical conversation state and decides whether to clarify, update context, answer directly, retrieve information, search, compare, verify, or pause.

The LLM may interpret language and draft a clarification. Deterministic TypeScript must determine completeness, conflicts, readiness, and permission to execute.

## 2. Repository audit — observed current implementation

The following is based on source inspection of the Phase 2 branch. It is not a claim that all runtime scenarios have passed.

### Existing relevant modules

| Responsibility | Existing source | Observed role |
|---|---|---|
| Semantic understanding and decomposition | `lib/conversation-intelligence/understanding/*` | Semantic analysis, decomposition, intent classification |
| Entity and requirement extraction | `lib/conversation-intelligence/extraction/*` | Extracts trip entities and requirements |
| Context merging and lifecycle | `lib/conversation-intelligence/context/*`, `requirements/requirement-lifecycle.ts` | Merges context and tracks requirement state |
| Canonical lifecycle | `lib/engine/canonical-state/lifecycle-engine.ts` | Deterministic requirement transitions and conflict state |
| Change classification | `lib/engine/canonical-state/change-classifier.ts` | Detects additions, corrections, removals, ambiguity signals and conflicts |
| Operation readiness | `lib/engine/canonical-state/readiness-evaluator.ts` | Readiness by `TravelOperation` |
| Clarification tracking | `lib/engine/canonical-state/clarification-manager.ts` | Tracks per-field questions, responses and abandonment |
| Canonical turn facade | `lib/engine/canonical-state/canonical-state-engine.ts` | Applies changes, evaluates readiness and records clarifications |
| Missing-information evaluation | `lib/engine/clarification-engine.ts` | Evaluates missing information for structured travel intent |
| Legacy orchestration and authorization | `lib/engine/orchestrator.ts`, `lib/engine/search-authorizer.ts` | Extracts requirements, evaluates missing information, chooses next action and authorizes hotel search |
| Main decision flow | `lib/engine/decision-engine.ts` | Coordinates current canonical state, orchestration and hotel search |
| API entry point | `app/api/chat/route.ts` | Resolves conversation context, adapts it to canonical state, calls decision engine and persists turn |

### Critical integration finding

The chat route currently calls `resolveConversationTurn()` and then `adaptContextToCanonicalState()`. That adapter returns a state with `schema_version: 1`.

In `runHappyTravelerEngine()`, a canonical state with `active_requirements` and `schema_version` is treated as already processed. In that branch the engine reads `activeCanonicalState.readiness` and does not call `processCanonicalConversationTurn()`.

This means the main chat path can bypass the canonical-state engine's `evaluateOperationReadiness()` and clarification tracking. The adapter currently maps the Phase 2 context resolver's readiness into the canonical state. The two readiness implementations therefore do not necessarily agree.

**Phase 3 must resolve this integration boundary before adding new validation logic.** There must be one authoritative turn-processing path, not two validators that can disagree.

### Other issues to address

1. `readiness-evaluator.ts` returns `READY` in its default branch. Unknown operations must fail closed.
2. The readiness evaluator blocks an operation when any active requirement is conflicted. Conflict blocking should be scoped to fields relevant to the requested operation, unless a global conflict policy is explicitly justified.
3. `HOTEL_DISCOVERY` currently requires destination but treats adults as recommended. The actual search/matching/occupancy contracts must be audited before deciding whether party composition is mandatory.
4. `LIVE_AVAILABILITY` requires destination, dates and adults. Child count, ages, room configuration and provider-specific requirements need an explicit policy decision.
5. `HOTEL_INFORMATION` / amenity evidence retrieval are handled separately in the decision engine and are not represented in the current `TravelOperation` union. The operation registry must cover the actual operations routed by the application.
6. `clarification-manager.ts` tracks questions by field and abandons after repeated attempts, but Phase 3 must verify duplicate-question behavior, response-to-field matching, and whether a clarification was actually resolved.
7. `clarification-engine.ts` and `search-authorizer.ts` form a second missing-information and authorization path. The decision engine also uses classifier authorization for the final search gate. Their overlapping rules must be reconciled.
8. The legacy orchestrator performs schema validation, but the caller's behavior when `validation.isValid` is false must be verified. Invalid structured output must never authorize execution.
9. Current Phase 2 tests already cover canonical readiness and clarification behavior, but Phase 3 needs explicit end-to-end tests proving the main API path uses the same rules.
10. The chat route already has turn idempotency, leases and state versioning. Phase 3 should reuse these controls and ensure authorization is bound to the state version used during validation.

## 3. Target architecture

Every customer turn should follow this sequence:

1. **Resolve authoritative state** — load the canonical conversation state and version.
2. **Interpret input** — reuse Phase 2 semantic understanding, intent and extraction outputs.
3. **Apply context changes** — corrections, additions and removals update only affected fields.
4. **Detect validation issues** — identify missing fields, ambiguity and contradictions.
5. **Resolve action requirements** — determine which fields are mandatory, recommended or irrelevant for the requested operation.
6. **Evaluate readiness** — return a typed status for that operation.
7. **Select the next action** — clarify, update, answer, retrieve, search, compare, verify or pause.
8. **Authorize execution** — deterministic server-side gate checks operation, intent, readiness, state version and policy.
9. **Dispatch** — only the authorized operation is passed to the relevant specialist engine.
10. **Persist** — store updated canonical state, clarification status and decision record.

### Responsibility boundaries

- **LLM / semantic layer:** Interpret natural language, extract candidate meaning, and draft natural clarification language.
- **Canonical state layer:** Own confirmed values, provenance, priority, lifecycle, removals and version.
- **Validation layer:** Deterministically evaluate missing information, ambiguity and conflicts.
- **Decision layer:** Select one next action using validation output and customer intent.
- **Permission gate:** Independently authorize or block the specific operation.
- **Specialist engines:** Execute only the operation they own; they do not reinterpret permission.

## 4. Five Phase 3 work packages

### WP3.1 — Missing-information detection
Create one operation requirement registry. It defines mandatory, recommended and irrelevant fields for each supported operation. Reuse the existing canonical state and entity types.

### WP3.2 — Ambiguity and contradiction detection
Normalize and classify ambiguity/conflict signals. Distinguish a correction from a genuine conflict. Do not mark compatible constraints as contradictory (for example, a total-stay budget and a separate nightly ceiling).

### WP3.3 — Intelligent clarification
Generate a focused question only for a blocking issue. Use deterministic question templates as fallback. Track the target field, reason, question ID and state version. Never ask for an optional field as though it were mandatory.

### WP3.4 — Action-specific readiness
Evaluate readiness separately for every operation. Hotel discovery, live availability, hotel information retrieval, amenity verification and comparison must not share one blanket completeness rule.

### WP3.5 — Execution permission gate
Authorize only supported operations with valid intent, current state version, complete required inputs and no relevant unresolved conflicts. Unknown operations and invalid model output must be denied.

## 5. Required design decisions before implementation

These decisions must be resolved in the planning review:

- Exact operation inventory from all current chat routes and specialist-engine entry points.
- Required occupancy data for broad hotel discovery versus live availability.
- Whether child ages are required for any specific eligibility operation.
- Whether dates are optional for catalog discovery and mandatory only for live availability.
- How named-hotel information retrieval and amenity verification are represented.
- Which conflicts block which operations.
- Whether inferred values may satisfy any operation requirement (default: no for critical fields unless explicitly policy-approved).
- How the active clarification is linked to a customer's short answer.
- How a permission is invalidated after a context change.
- How failed schema validation affects the decision (default: block).

## 6. Non-goals

Phase 3 does not rebuild Phase 2 extraction, redesign hotel matching, implement Phase 4's full conversation progress/recovery system, or implement Phase 5's new specialist orchestration. It provides the validation and authorization boundary those later phases can use.

## 7. Definition of done

- One authoritative validation path is used by the production chat route.
- Every supported operation has explicit readiness rules.
- Unknown operations fail closed.
- Corrections are not mistaken for contradictions.
- Relevant conflicts block execution; unrelated conflicts do not unnecessarily block independent questions.
- Clarifications are targeted, tracked and not repeated blindly.
- A stale state version cannot use an old authorization.
- Model-generated output cannot authorize an operation.
- Unit, integration and end-to-end acceptance tests pass.
- Existing Phase 2 regression tests remain green.
- No production deployment occurs until explicit release approval.


## 2.1 WP0 — Detailed dispatch audit (source inspection)

The audited main request path is:

    app/api/chat/route.ts
      -> ensureCanonicalContext / resolveConversationTurn / adaptContextToCanonicalState
      -> runHappyTravelerEngine
           -> schema-versioned canonical state skips processCanonicalConversationTurn
           -> understandTravelRequirements
                -> evaluateMissingInformation
                -> evaluateSearchAuthorization
                -> validateTravelRequirementOutput (records validity; does not stop intent construction)
           -> classifyUserMessage
           -> operation branches:
                -> RESULT_COMPARISON -> executeHotelComparison
                -> comparison attribute follow-up -> executeComparisonAttributeFollowUp
                -> HOTEL_INFORMATION -> generateNonSearchResponse (no evidence-provider dispatch identified)
                -> missing destination -> clarification
                -> not search-authorized -> requirement summary/context response
                -> search-authorized -> retrieveHotelsFromDatabase
                     -> evaluateHotelRAG per candidate
                     -> mandatory eligibility filter and rank
                     -> synthesizePersonalizedReply
                     -> executeMatchingEngine (secondary Phase 7 integration)
      -> commit_chat_turn

### Operation support actually found

| Operation | Evidence in current path | Phase 3 treatment |
|---|---|---|
| General travel/conversation | Decision-engine fast paths | Answer-only |
| Destination discovery | Classifier + orchestrator next-action mapping | Supported without a resolved destination |
| Hotel catalog discovery | Final classifier authorization -> retrieveHotelsFromDatabase -> RAG eligibility | Supported; destination required; dates/occupancy not blanket prerequisites |
| Hotel information | HOTEL_INFORMATION branch returns generateNonSearchResponse | Current answer path; distinct evidence retrieval not found |
| Hotel comparison | executeHotelComparison branch | Supported specialist operation; own target/evidence readiness |
| Comparison attribute follow-up | executeComparisonAttributeFollowUp | Supported follow-up path; not broad discovery |
| Live availability | Enum and readiness case only | No provider dispatch identified; deny as unsupported until integrated |
| Amenity verification | Evidence and RAG data structures | No separate user-facing operation dispatch identified |

### Readiness and permission defects confirmed

- The context adapter emits schema_version: 1; the decision engine interprets that as a completed canonical turn and skips processCanonicalConversationTurn(). This bypasses canonical readiness evaluation and clarification tracking on the main API path.
- The system has overlapping readiness/authorization signals: adapted context readiness, evaluateMissingInformation(), evaluateSearchAuthorization(), and final classification.isSearchAuthorized. The final catalog dispatch is not guarded by one unified result.
- Schema validation is recorded as isValid / validationErrors, but the orchestrator still returns a reconciled parsed intent and the decision engine does not deny dispatch when isValid === false.
- Comparison dispatch happens before the final catalog search gate, so it needs a dedicated permission check rather than inheriting the catalog check.
- The readiness evaluator blocks on any conflict, including unrelated fields, and returns READY for unknown operations in its default branch.
- The hotel information authorizer describes evidence retrieval, while the inspected decision-engine branch generates a non-search response; no separate evidence retriever is called there.

### Occupancy / dates / ages

The structured missing-information evaluator marks family composition as optional and dates as optional for broad hotel search. The catalog retriever queries by destination and active status; it does not apply guest ages, occupancy or stay dates as SQL retrieval constraints. When party composition is supplied, the orchestrator maps total guests to minRoomCapacity and sets hasMandatoryCapacity; the decision engine then evaluates each candidate's documented room capacity through evaluateHotelRAG. Therefore, missing occupancy does not block broad catalog discovery, but supplied occupancy can become a hard property eligibility condition. Child ages are carried in the intent but were not found to be a blanket prerequisite for catalog retrieval. Dates are not used by the inspected catalog query and no live-rate lookup was identified.

### File-level change ownership

- Reuse canonical lifecycle, change classification, clarification manager and state types; consolidate their use through the canonical turn facade.
- Modify the API route, context adapter, canonical-state facade/readiness evaluator, orchestrator, decision engine and aligned type contracts to enforce one server-owned decision.
- Keep the input classifier as an intent signal, not as permission.
- Retain the hotel retriever as candidate retrieval only and RAG as deterministic eligibility/evidence evaluation.
- Keep the matching engine as a specialist pipeline but require upstream permission before calling it.
- Migrate and then retire the overlapping missing-information/search-authorizer blocking roles; do not create another validator.
- Do not treat live availability as supported until a provider dispatch and parameter contract exist.

Source files inspected include app/api/chat/route.ts, lib/conversation-intelligence/index.ts, lib/engine/decision-engine.ts, lib/engine/orchestrator.ts, lib/engine/clarification-engine.ts, lib/engine/search-authorizer.ts, lib/engine/canonical-state/types.ts, lib/engine/canonical-state/canonical-state-engine.ts, lib/engine/canonical-state/readiness-evaluator.ts, lib/engine/canonical-state/lifecycle-engine.ts, lib/engine/input-classifier.ts, lib/engine/types.ts, lib/engine/hotel-retriever.ts, lib/engine/rag-engine.ts, and lib/matching/matching-engine.ts.

