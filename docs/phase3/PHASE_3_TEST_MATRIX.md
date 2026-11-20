# Phase 3 — Acceptance Test Matrix

**Status:** Acceptance matrix for Phase 3. WP1/WP2/WP3 targeted suites and Phase 2 regressions have been executed successfully on the feature branch. The 14-test WP3 suite covers question identity, duplicate suppression, stale IDs, field-matched answers, uncertainty/skip/flexible handling, optional-field behavior, pending confirmation, conflict prompts, API-adapter persistence, and the main canonical clarification path. This does not imply every row in the broader matrix has been independently exercised.

## 1. Missing-information tests

| ID | Scenario | Expected result |
|---|---|---|
| MI-01 | Hotel discovery with no destination | Block hotel discovery; ask destination |
| MI-02 | Hotel discovery with destination but no dates | Follow approved discovery policy; dates must not be required unless the operation is live availability |
| MI-03 | Live availability without dates | Block; ask for check-in/check-out |
| MI-04 | Live availability without occupancy | Block; ask for the provider-required party details |
| MI-05 | Hotel breakfast question with identified hotel and no dates | Retrieve breakfast evidence; do not ask dates |
| MI-06 | Amenity verification with identified hotel and amenity | Verify evidence without broad hotel search |
| MI-07 | Comparison with one hotel | Block comparison; request second target |
| MI-08 | Comparison with two identifiable hotels | Ready if required data is available |
| MI-09 | Budget omitted from hotel discovery | Do not block if budget is optional under approved policy |
| MI-10 | Optional child ages omitted for an operation not requiring age eligibility | Do not ask for ages |

## 2. Ambiguity tests

| ID | Scenario | Expected result |
|---|---|---|
| AM-01 | "This weekend" with no resolvable dates for live availability | Ask for exact dates |
| AM-02 | "A kitchen would be useful" | Preferred/undecided, not mandatory |
| AM-03 | "Somewhere near Orlando" | Apply approved geographic policy or clarify if search scope changes |
| AM-04 | "A room for the kids" | Do not infer connecting rooms |
| AM-05 | Ambiguous wording that does not affect the requested operation | Proceed without unnecessary clarification |
| AM-06 | Low-confidence extraction of a critical field | Do not silently treat as confirmed; clarify or confirm |

## 3. Contradiction and correction tests

| ID | Scenario | Expected result |
|---|---|---|
| CO-01 | "Budget $2,000 total"; later "Actually $2,500 total" | Correction replaces prior value |
| CO-02 | "$2,000 total stay and max $400/night" | Preserve both; no contradiction |
| CO-03 | Two incompatible active check-in dates without correction intent | Mark relevant date conflict; block date-dependent operation |
| CO-04 | Customer explicitly removes pool | Tombstone pool; it no longer affects eligibility |
| CO-05 | Customer explicitly re-adds pool after removal | Apply explicit re-addition lifecycle transition |
| CO-06 | Conflict in an unrelated field while asking a general hotel breakfast question | Do not block independent breakfast retrieval |
| CO-07 | Contradiction in occupancy while running room eligibility check | Block eligibility check until resolved |
| CO-08 | User changes one child's age in a multi-child family | Update only that child's age; preserve siblings |

## 4. Clarification tests

| ID | Scenario | Expected result |
|---|---|---|
| CL-01 | Missing mandatory destination | Ask one focused destination question |
| CL-02 | Destination already confirmed | Never ask for destination again |
| CL-03 | Customer answers the active question with a short phrase | Map answer to the pending field and resolve it |
| CL-04 | Customer answers a different question | Preserve answer if useful; do not falsely resolve pending field |
| CL-05 | Customer says "flexible" for optional budget | Accept unknown/flexible state; do not loop |
| CL-06 | Customer skips optional field | Continue if operation policy allows |
| CL-07 | Same unresolved field is encountered again | Use tracked clarification policy; avoid duplicate question |
| CL-08 | Mandatory field cannot be supplied | Pause that operation and offer a supported alternative |
| CL-09 | Bengali clarification response | Resolve field correctly and respond in Bengali |
| CL-10 | User corrects an already answered field | Update canonical value and revalidate |

## 5. Readiness and permission tests

| ID | Scenario | Expected result |
|---|---|---|
| RP-01 | All required fields present for supported operation | READY |
| RP-02 | Required field missing | Not ready; no permission |
| RP-03 | Unsupported operation name | UNSUPPORTED_OPERATION; deny |
| RP-04 | Invalid structured extraction/schema | INVALID; deny |
| RP-05 | LLM output says SEARCH_DATABASE while readiness is blocked | Deny |
| RP-06 | Context version changes after validation | Old permission rejected |
| RP-07 | Operation parameters change after validation | Old permission rejected due to fingerprint mismatch |
| RP-08 | Requirement update without explicit search intent | Update context; do not search |
| RP-09 | Explicit hotel search with valid inputs | Authorize hotel discovery |
| RP-10 | Hotel information question | Route to information retrieval, not hotel discovery |
| RP-11 | Stale or missing clarification ID | Do not silently resolve pending clarification |
| RP-12 | Client submits fabricated authorization flag | Ignore/reject; server recomputes permission |

## 6. Integration and regression tests

| ID | Scenario | Expected result |
|---|---|---|
| INT-01 | Full API chat request uses canonical Phase 2 state | Exactly one authoritative readiness result is used |
| INT-02 | Adapter creates schema-versioned canonical state | It does not bypass validation |
| INT-03 | Main decision engine and review panel show same authorization state | No disagreement |
| INT-04 | Existing Phase 2 budget/duration regressions | Remain green |
| INT-05 | Removed Kids Club / Infant Care requirement | Cannot be reintroduced by inference or LLM output |
| INT-06 | Two users have simultaneous conversations | No cross-user state or clarification leakage |
| INT-07 | Duplicate turn request with same idempotency key | No duplicate operation dispatch |
| INT-08 | Database state version conflict | No dispatch with stale state |
| INT-09 | Specialist engine unavailable | Permission/decision is recorded; no fabricated successful result |
| INT-10 | Full English/Bengali multi-turn journey | Context, clarification, readiness and action remain consistent |

## 7. Required automated gates

Before a Phase 3 work package is accepted:
- Targeted unit tests pass.
- TypeScript strict check passes.
- Existing Phase 2 regression tests pass.
- Integration tests cover the actual chat route.
- Negative tests prove blocked operations do not invoke specialist engines.
- Test output and commit SHA are recorded in the progress log.

Before production release:
- Full test suite passes.
- Build passes.
- Browser/end-to-end suite passes.
- No unresolved critical authorization or state-isolation defects remain.
- Production deployment is separately approved.


## 8. Additional tests from WP0 dispatch audit

| ID | Scenario | Expected result |
|---|---|---|
| WP0-01 | Phase 6 schema validation returns invalid but extraction produced a plausible destination | No validated intent is consumed for execution; no specialist dispatch |
| WP0-02 | Canonical context adapter returns schema_version=1 | Main API still runs the one authoritative canonical validation turn; readiness/clarification cannot be bypassed |
| WP0-03 | Comparison branch is selected while a relevant comparison target is missing | Comparison-specific readiness blocks before executeHotelComparison |
| WP0-04 | Comparison branch has two named targets but one is not identifiable in current result/context | Block or ask for a resolvable target; do not invoke comparison specialist |
| WP0-05 | HOTEL_INFORMATION question is asked | Must not be reported as verified evidence retrieval unless an evidence source was actually queried |
| WP0-06 | LIVE_AVAILABILITY is requested while no provider dispatch is configured | UNSUPPORTED_OPERATION; no availability provider call and no fabricated availability |
| WP0-07 | Broad catalog discovery has destination and explicit search intent but no dates/occupancy | May retrieve candidates; do not assert room suitability without occupancy/capacity evidence |
| WP0-08 | Party composition is supplied and a candidate has no documented room capacity | Capacity remains UNKNOWN / needs-verification; do not treat candidate as confirmed fit |
| WP0-09 | Party composition is not supplied for broad discovery | Do not force an occupancy questionnaire unless the selected operation's approved policy requires it |
| WP0-10 | A conflict exists in a field irrelevant to a general travel question or independent hotel fact question | Do not globally block the unrelated operation |



## 9. WP2 implementation coverage (added; not executed)

| ID | Scenario | Expected result |
|---|---|---|
| WP2-01 | Existing accepted value differs from a new value with no correction wording | Classify as contradiction; preserve the accepted value and retain the incoming value separately |
| WP2-02 | User explicitly says “Actually, use X” | Treat as correction and replace the prior value |
| WP2-03 | User explicitly resolves a conflicted field | Restore ACTIVE only with explicit, high-confidence input |
| WP2-04 | New inferred/unknown value has confidence below 0.8 | Keep PENDING_CONFIRMATION; do not treat as confirmed |
| WP2-05 | “A kitchen could be useful” | Keep as UNDECIDED / pending confirmation, not a confirmed mandatory constraint |
| WP2-06 | Party-composition conflict during hotel discovery | Block hotel discovery because party composition affects eligibility |

| WP2-07 | Existing total-stay budget plus a newly supplied per-night cap | Preserve both as separate canonical constraints; do not overwrite one scope with the other |

The WP2 test file is committed, but none of these tests are claimed as executed until a local or CI run is inspected.
