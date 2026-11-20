# Phase 3 — Implementation Plan & Progress Control

**Status:** WP0–WP3 implemented on the Phase 3 feature branch; GitHub validation is green. No merge or production deployment has been performed.

WP0 source audit, WP1 operation registry, WP2 change classification/lifecycle safeguards, and WP3 intelligent clarification management are implemented. The latest validated Phase 3 branch commit is `fb7e3f62302f905efd8afe721310e01a5c80cb16`. WP1/WP2/WP3 targeted tests, Phase 2 context regressions, ESLint, strict TypeScript, Next.js production build, full regression/quality suites, and real browser automation all pass. Regression work also preserved the Phase 2 numeric budget contract, corrected duration replacement and currency rounding, normalized month casing, and added Bengali per-night budget extraction coverage.

WP3 adds stable clarification question IDs, operation/turn metadata, field-matched response resolution, stale-question protection, duplicate-question suppression, one rephrased retry after uncertainty/low confidence, safe abandonment for skip/flexible responses, and context-aware prompts for pending confirmations and conflicts. Clarification records now survive the Phase 2 context resolver and canonical-state adapter, and the Phase 2 API path invokes the manager rather than bypassing it. The WP3 targeted suite contains 14 tests.

## 1. Branch and baseline

- Repository: `Samrat35tt/Happy-Traveler-`
- Planning branch: `planning/phase3-validation-decision-blueprint`
- Planning branch base: Phase 2 branch commit `fd7f7bfbbbbe4c320767e97c7e844cfcce2ef944`
- Phase 2 PR #4 remains open; Phase 2 follow-up PR #5 contains later budget/duration fixes.
- Phase 3 branch is currently two commits behind `main`; sync PR #6 was closed unmerged after GitHub reported conflicts across overlapping Phase 2 / Phase 3 files. Those changes require deliberate file-level reconciliation.
- No Phase 3 runtime changes have been merged into `main`.
- No production deployment as part of this planning branch.

## 2. Work package sequence

### WP0 — Baseline and integration audit
**Purpose:** Confirm the exact main request path and avoid parallel implementations.

Inspect:
- `app/api/chat/route.ts`
- `lib/conversation-intelligence/index.ts`
- `lib/conversation-intelligence/context/context-resolver.ts`
- `lib/engine/canonical-state/canonical-state-engine.ts`
- `lib/engine/canonical-state/readiness-evaluator.ts`
- `lib/engine/canonical-state/clarification-manager.ts`
- `lib/engine/canonical-state/change-classifier.ts`
- `lib/engine/clarification-engine.ts`
- `lib/engine/orchestrator.ts`
- `lib/engine/search-authorizer.ts`
- `lib/engine/decision-engine.ts`
- Matching and retrieval interfaces used by hotel discovery and live availability.

Deliverables:
- Current call graph.
- Supported operation inventory.
- Reuse/modify/retire map for each existing validator.
- List of policy decisions requiring product input.

Exit gate: no duplicate validator is introduced; every existing decision point has an owner.

### WP1 — Unified operation registry and validation contract
**Likely files:** canonical-state types, operation policy module, validation result types.

Tasks:
- Enumerate real supported operations.
- Define mandatory/recommended/irrelevant fields per operation.
- Define typed validation statuses and issue codes.
- Bind validation to canonical state version.
- Add unsupported-operation result and fail-closed default.

Exit gate: contract and policy tests pass; no runtime routing changes until approved.

### WP2 — Missing information, ambiguity and contradiction
**Likely files:** canonical-state change classifier, lifecycle engine, validation modules, tests.

Tasks:
- Reuse extraction signals and provenance.
- Distinguish correction, compatible constraints, uncertainty and true conflict.
- Scope conflicts to the requested operation.
- Ensure schema-invalid or low-confidence critical values cannot pass as confirmed.
- Remove duplicate hard-coded rules where generic lifecycle handling already exists.

Exit gate: MI, AM and CO test groups pass.

### WP3 — Clarification manager
**Status:** Implemented and validated on the Phase 3 branch.

Files:
- `lib/engine/canonical-state/clarification-manager.ts`
- `lib/engine/canonical-state/readiness-evaluator.ts`
- `lib/engine/canonical-state/canonical-state-engine.ts`
- `lib/engine/decision-engine.ts`
- `lib/conversation-intelligence/types.ts`
- `lib/conversation-intelligence/context/context-resolver.ts`
- `lib/conversation-intelligence/index.ts`
- `scripts/test-phase3-clarification-manager.ts`

Implemented:
- Track stable question ID, target field, operation, attempt count, and last asked turn.
- Link responses to the currently pending field; reject stale question IDs and unrelated-field answers.
- Resolve only when a matching explicit signal is supported by the operation readiness result.
- Use deterministic, context-aware prompts for missing, low-confidence, and conflicted values.
- Suppress duplicate questions; permit one rephrased retry after uncertainty/low confidence; abandon after the configured attempt limit.
- Treat skip/flexible responses as an explicit choice to stop asking, with a safe next step.
- Apply skip/uncertainty to the latest pending question only.
- Do not ask for recommended/optional fields as mandatory.
- Preserve clarification records through Phase 2 context reconstruction, API turn resolution, canonical adaptation, and persistence.
- Invoke the manager on the main API decision path even when Phase 2 has already applied requirement transitions.

Validation: 14 targeted WP3 tests pass, alongside WP1/WP2 tests, Phase 2 regressions, strict TypeScript, lint, production build, full regression/quality suite, and browser automation.

Exit gate: passed for the implemented CL scenarios; remaining matrix items continue to be tracked as acceptance coverage rather than assumed complete.

### WP4 — Action-specific readiness
**Likely files:** readiness evaluator, operation registry, canonical-state engine, tests.

Tasks:
- Evaluate every supported operation separately.
- Confirm actual provider and matching-engine parameter requirements.
- Separate broad discovery from live availability.
- Add information retrieval, amenity verification and comparison policies if supported.
- Remove fail-open default.
- Ensure unrelated conflicts do not block independent operations.

Exit gate: all operation readiness tests pass.

### WP5 — Single execution permission gate
**Likely files:** authorization module, decision engine, chat route, tests.

Tasks:
- Establish one authoritative permission decision.
- Remove/reconcile duplicate search authorization paths.
- Require explicit user intent for hotel search.
- Validate schema, operation readiness, conflict status and state version.
- Bind permission to normalized operation input.
- Re-check state version immediately before dispatch.
- Ensure the client and LLM cannot manufacture permission.
- Persist the decision reason and dispatch outcome.

Exit gate: RP tests pass; negative tests prove no unauthorized specialist call occurs.

### WP6 — Integration, regression and acceptance
Tasks:
- Wire the single validation flow into `app/api/chat/route.ts`.
- Ensure decision engine does not bypass validation for schema-versioned state.
- Keep review UI and backend authorization aligned.
- Run all Phase 2 tests and the Phase 3 test matrix.
- Record exact commands, outputs and commit SHA.

Exit gate: all required suites pass and review finds no duplicate/competing authorization source.

## 3. File-level strategy

Do not create a parallel `src/engines/conversation-intelligence` tree without first reconciling the existing `lib/conversation-intelligence` and `lib/engine/canonical-state` modules.

Preferred strategy:
- Reuse Phase 2 canonical state and lifecycle.
- Consolidate validation around one facade.
- Keep domain operation policies separate from natural-language generation.
- Keep permission enforcement close to the actual specialist-engine dispatch.
- Retire or adapt older validators only after call sites are migrated and regression tests prove parity.

## 4. Change management rules

For every work package:
1. State the objective and acceptance tests.
2. Identify exact files and callers.
3. Make the smallest coherent code change.
4. Run targeted tests.
5. Run strict TypeScript and relevant Phase 2 regressions.
6. Review diff for duplicated logic and unintended behavior.
7. Update this progress file with commit SHA and test evidence.
8. Do not begin the next work package until the current gate passes.

No test should be described as passing unless its command has actually been run and its output inspected. The shared CI workflow now includes `planning/**` branches, so Phase 3 pushes receive the full lint, strict TypeScript, Next.js build, regression and browser automation gate. The connector currently does not expose push-triggered workflow run details; commit status alone has not confirmed those results.

## 5. Progress tracker

| Work package | Status | Evidence / exit condition |
|---|---|---|
| WP0 — Baseline audit | Complete (source inspection) | Call graph, operation inventory, occupancy/date contract findings, integration defects and file-level reuse/modify/retire map documented below; no tests run |
| WP1 — Operation registry/contracts | Implemented; tests added, not executed | Registry, fail-closed readiness, operation-scoped conflicts and contract test file committed; execution evidence pending |
| WP2 — Missing/ambiguity/conflict | Implemented; partial CI pass; regression rerun in progress | 11/11 WP2 tests passed; 10/10 WP1 tests passed; ESLint, `tsc --noEmit` and Next.js build passed. Phase 2 regression exposed two defects: `7 nights, not 5` was treated as a contradiction, and parsed-intent nightly average was not rounded to cents. Duration correction, currency rounding, and month-name normalization fixes are committed; dedicated duration test added; full post-fix CI rerun pending |
| WP3 — Clarification | Not started | CL suite passes |
| WP4 — Readiness | Not started | Every supported operation has explicit policy |
| WP5 — Permission gate | Not started | RP negative authorization tests pass |
| WP6 — Integration/acceptance | Not started | Full regression and API-path acceptance pass |

## 6. Release policy

- Planning documentation commits are not runtime implementation.
- Phase 3 implementation must remain on a dedicated feature branch.
- Do not merge Phase 2 PR #4 as part of Phase 3 planning.
- Do not deploy to production during planning or work-package development.
- Production rollout requires a separate explicit approval after all acceptance gates pass.


## 7. WP0 audit result — source-level dispatch inventory

**WP0 status: COMPLETE (source inspection only).** This is not test execution or runtime verification.

### Main chat call graph

    app/api/chat/route.ts
      -> ensureCanonicalContext / resolveConversationTurn / adaptContextToCanonicalState
      -> runHappyTravelerEngine
           -> schema-versioned-state branch skips processCanonicalConversationTurn
           -> understandTravelRequirements
                -> evaluateMissingInformation
                -> evaluateSearchAuthorization
                -> validateTravelRequirementOutput
           -> classifyUserMessage (pre-classification and merged-intent classification)
           -> operation branches:
                -> RESULT_COMPARISON: executeHotelComparison
                -> comparison attribute follow-up: executeComparisonAttributeFollowUp
                -> HOTEL_INFORMATION: generateNonSearchResponse (no distinct evidence-provider dispatch found)
                -> missing destination: clarification response
                -> classifier isSearchAuthorized=false: context/requirement summary
                -> classifier isSearchAuthorized=true:
                     -> retrieveHotelsFromDatabase
                     -> evaluateHotelRAG per candidate
                     -> deterministic eligibility filter and rank
                     -> synthesizePersonalizedReply
                     -> executeMatchingEngine (secondary Phase 7 integration)
      -> commit_chat_turn with response, canonical state and expected state version

### Operation inventory actually evidenced in the audited chat path

| Operation / behavior | Current entry point | Current behavior and Phase 3 implication |
|---|---|---|
| General travel / conversational answer | decision-engine.ts classifier fast paths | No hotel catalog retrieval; use answer-only policy |
| Destination discovery | input-classifier.ts destination discovery branch; orchestrator next-action mapping | No destination required because discovering a destination is the requested outcome |
| Hotel catalog discovery | decision-engine.ts final classification.isSearchAuthorized gate | Calls retrieveHotelsFromDatabase by destination/status, then RAG eligibility and ranking |
| Hotel information | decision-engine.ts HOTEL_INFORMATION branch | Returns generateNonSearchResponse; no separate provider/evidence retriever dispatch was identified |
| Hotel comparison | decision-engine.ts RESULT_COMPARISON branch -> executeHotelComparison | Dedicated comparison function; validate at least two identifiable targets and relevant evidence |
| Comparison attribute follow-up | decision-engine.ts -> executeComparisonAttributeFollowUp | Separate named-results follow-up path; do not classify as broad hotel discovery |
| Live availability | TravelOperation + readiness evaluator only | No live availability/provider dispatch identified in the audited route/decision-engine path. Treat as unsupported at runtime until a real entry point is found |
| Amenity verification | Hotel information / RAG evidence structures exist | No separate user-facing dispatch identified; model as evidence retrieval only if a real evidence operation is added or located |

### Confirmed integration and authorization defects

1. **Canonical readiness bypass:** the API adapter in lib/conversation-intelligence/index.ts stamps schema_version: 1; runHappyTravelerEngine() sees this and skips processCanonicalConversationTurn(). Therefore the main API path does not invoke canonical readiness evaluation or clarification-manager updates for that turn.
2. **Three overlapping authorization/readiness authorities:** context resolver readiness is adapted into canonical state; evaluateMissingInformation() and evaluateSearchAuthorization() run inside orchestration; final inventory dispatch uses classifyUserMessage(...).isSearchAuthorized. These results are not enforced as one shared decision object.
3. **Schema validation is advisory:** understandTravelRequirements() returns isValid and validationErrors, but still constructs and returns parsedIntent; runHappyTravelerEngine() consumes orchestration.parsedIntent and does not gate dispatch on orchestration.isValid.
4. **Fail-open unknown operation:** readiness-evaluator.ts returns READY in its default branch.
5. **Global conflict block:** readiness currently blocks on any conflicted active requirement, even if unrelated to the requested operation.
6. **Hotel information policy mismatch:** search-authorizer.ts describes evidence retrieval, but the inspected HOTEL_INFORMATION branch in decision-engine.ts returns a generated non-search response; no distinct evidence dispatch was found there.
7. **Comparison bypasses operation readiness:** comparison branches execute before the final hotel-search authorization gate. They must receive their own operation-specific readiness and permission check.
8. **Secondary matching engine:** executeMatchingEngine() is invoked after legacy retrieval/eligibility and reply synthesis, and its errors are caught as a warning. It is not the sole source of the displayed hotel result in this path.

### Occupancy, age and dates policy evidence

- evaluateMissingInformation() marks family composition as useful-but-optional and dates as optional for broad catalog search.
- orchestrator.ts maps supplied party composition into totalGuests, minRoomCapacity and hasMandatoryCapacity; the Phase 6 intent therefore turns supplied occupancy into a capacity criterion in the current mapping.
- hotel-retriever.ts retrieves candidates using destination and active status; it does not query live rates or filter by guest ages/occupancy in the SQL query.
- decision-engine.ts evaluates each candidate with evaluateHotelRAG(hotel, parsedIntent); mandatory capacity can therefore affect eligibility after retrieval.
- kidsAges are present in ParsedTripIntent and structured extraction, but no evidence in the inspected catalog retrieval contract makes child ages a prerequisite for broad discovery.
- Dates are represented in the intent and canonical state, but the inspected hotel catalog query does not use check-in/check-out dates to fetch live inventory.

**Policy consequence:** broad hotel discovery can proceed without dates or occupancy when explicit search intent and destination are present. If the customer supplies party composition, capacity becomes a relevant eligibility constraint; if capacity is not documented, the result must remain unknown/needs-verification rather than assumed suitable. Child ages should be mandatory only for a specific age-dependent operation or requirement, not as a blanket discovery gate. Live availability remains unsupported until a provider dispatch is identified.

### File-level reuse / modify / retire map

| File | Phase 3 action |
|---|---|
| app/api/chat/route.ts | MODIFY: pass authoritative operation intent/state version through one validation result; enforce final server-side permission immediately before specialist dispatch; preserve lease/idempotency/commit behavior |
| lib/conversation-intelligence/index.ts | ADAPT: keep extraction/context adaptation, but remove its readiness result as a competing authority; adapter must not mark state as fully processed in a way that bypasses canonical turn processing |
| lib/engine/canonical-state/canonical-state-engine.ts | REUSE / MODIFY: authoritative canonical turn facade; accept explicit requested operation and comparison targets; return a complete validation decision |
| lib/engine/canonical-state/readiness-evaluator.ts | MODIFY: operation policies, relevant-field conflict scope, unsupported default deny |
| lib/engine/canonical-state/clarification-manager.ts | REUSE / MODIFY: connect active question to short answer and actual field resolution; preserve question/state version |
| lib/engine/canonical-state/change-classifier.ts + lifecycle-engine.ts | REUSE / MODIFY: corrections, additions, removals, conflict semantics; no parallel conflict model |
| lib/engine/clarification-engine.ts | ADAPT then RETIRE from authorization ownership: retain only extraction/missing-info compatibility during migration; one readiness policy owns blocking |
| lib/engine/orchestrator.ts | MODIFY: retain semantic extraction; invalid schema must stop validated intent from reaching execution; remove its independent permission authority |
| lib/engine/search-authorizer.ts | ADAPT then RETIRE from final permission ownership: preserve classification helpers only if needed; final permission moves to one gate |
| lib/engine/input-classifier.ts | REUSE as intent signal only; classifier output is not sufficient execution permission |
| lib/engine/decision-engine.ts | MODIFY: all specialist branches (catalog, comparison, information/evidence) must consume the same operation decision; remove bypass branches |
| lib/engine/hotel-retriever.ts | REUSE: candidate retrieval only; do not add conversational validation here |
| lib/engine/rag-engine.ts | REUSE: deterministic evidence/eligibility evaluation; maintain PASS/FAIL/UNKNOWN distinction |
| lib/matching/matching-engine.ts and lib/matching/candidate-retrieval.ts | REUSE as specialist matching pipeline; ensure it cannot be called without upstream permission |
| lib/engine/types.ts + lib/engine/canonical-state/types.ts | MODIFY: align actual supported operation contracts and canonical field mapping; do not advertise live availability as supported without provider integration |
| Existing tests under lib/**/__tests__ and route tests | EXTEND: add main API integration and negative dispatch tests; exact test file names to be mapped during WP1 implementation setup |

### Remaining explicit product/architecture decision

The repository declares LIVE_AVAILABILITY but the inspected chat path contains no live provider adapter or dispatch. Before WP1, decide whether Phase 3 should (a) model it as UNSUPPORTED_OPERATION until implemented, or (b) include a separately scoped provider integration project. The recommended Phase 3 choice is (a), so validation does not falsely authorize a capability that does not exist.



## 8. WP1 implementation record

**Status:** Code and contract tests committed on planning/phase3-validation-decision-blueprint.

Implemented:
- lib/engine/canonical-state/operation-registry.ts — authoritative policy map for six audited operation families.
- lib/engine/canonical-state/types.ts — operation union includes HOTEL_INFORMATION; readiness supports UNSUPPORTED_OPERATION; readiness result can preserve unknown operation names for denial/audit.
- lib/engine/canonical-state/readiness-evaluator.ts — registry-driven required/recommended fields, operation-scoped conflict detection, unsupported/unknown fail-closed behavior.
- scripts/test-phase3-operation-registry.ts — registry, unknown operation, live-availability denial, destination requirement, optional occupancy/date behavior, scoped conflicts and comparison target checks.
- package.json — runs the new Phase 3 contract tests first in npm test.

Not changed in WP1:
- Main API dispatch integration and final permission issuance (WP4/WP5).
- Clarification state wiring.
- Production deployment.

**Verification:** GitHub file writes succeeded and the updated files were fetched back. Tests have not been executed; this work package is not marked test-passing until CI or a local test run confirms it.


## 9. WP2 implementation record

**Status:** Code and targeted tests committed on the Phase 3 planning branch. Tests have not been executed in this environment.

Implemented:
- `change-classifier.ts`: differing values are no longer automatically treated as corrections. Explicit correction language (for example, “actually”, “instead”, “change”, “I meant”, or “from X to Y”) permits replacement; otherwise the incoming value is classified as a contradiction.
- `lifecycle-engine.ts`: conflicts preserve the previously accepted value and store the incoming incompatible value separately as `conflicting_value`; conflict resolution requires explicit, high-confidence input.
- `lifecycle-engine.ts`: new or corrected values below 0.8 confidence remain `PENDING_CONFIRMATION` instead of becoming active.
- `change-classifier.ts`: tentative kitchen language such as “could be useful” is marked UNKNOWN / low-confidence and UNDECIDED, so it does not silently become a confirmed must-have.
- `operation-registry.ts`: party-composition conflicts are relevant to hotel discovery readiness.
- `scripts/test-phase3-change-classification.ts`: covers contradiction preservation, explicit correction, correction after conflict, tentative optional information and low-confidence lifecycle behavior.
- `package.json`: runs the new targeted tests before the other Phase 3 / Phase 2 test scripts.

Known limitation retained for later integration: the current budget domain model has one primary `budget` field. Distinct total-stay and per-night scopes are classified as compatible additions, but complete dual-scope mapping into downstream matching is deferred to the data-contract / integration work rather than silently overwriting one value.

**Verification:** GitHub writes and fetch-back verification are the available evidence. A dedicated `.github/workflows/phase3-validation.yml` workflow has now been added to run WP2 classification tests, WP1 registry tests, Phase 2 context regressions, and `tsc --noEmit` on pushes to this planning branch and PRs targeting `main`. The workflow has been committed, but its run result is not yet available; no test is claimed to pass. The WP2 code commit inspected was `6407fcb2b60fa41fb2c819880a42128a644461c5`; the progress and acceptance-matrix updates followed it. At the latest verification checkpoint, branch head was `19815703d12eb4b85ee07034d40cf4c630ecdbba`. The Vercel status check reports `failure` with `build-rate-limit`; GitHub Actions returned no workflow runs for the inspected commit. Neither result contains test output, so no test is claimed to pass. WP2 exit gate remains open until targeted tests, strict TypeScript and Phase 2 regression suites are executed.
