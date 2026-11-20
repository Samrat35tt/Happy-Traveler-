# Phase 3 — Implementation Plan & Progress Control

**Status:** Planning only  
**Implementation has not started.**

## 1. Branch and baseline

- Repository: `Samrat35tt/Happy-Traveler-`
- Planning branch: `planning/phase3-validation-decision-blueprint`
- Planning branch base: Phase 2 branch commit `fd7f7bfbbbbe4c320767e97c7e844cfcce2ef944`
- Phase 2 PR: #4 (open; not merged at audit time)
- No changes to `main`.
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
**Likely files:** canonical-state clarification manager, decision/clarification integration, tests.

Tasks:
- Track question ID, target field, reason, attempt and state version.
- Link a short answer to the active pending question.
- Resolve only when the response maps to the field.
- Use a deterministic fallback question.
- Avoid asking for optional information as mandatory.
- Preserve Phase 4's future ability to implement broader recovery.

Exit gate: CL test group passes; no duplicate question or false resolution.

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

No test should be described as passing unless its command has actually been run and its output inspected.

## 5. Progress tracker

| Work package | Status | Evidence / exit condition |
|---|---|---|
| WP0 — Baseline audit | In progress | Source map started; remaining operation and dispatch audit |
| WP1 — Operation registry/contracts | Not started | Approved operation inventory and contract tests |
| WP2 — Missing/ambiguity/conflict | Not started | MI, AM, CO suites pass |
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
