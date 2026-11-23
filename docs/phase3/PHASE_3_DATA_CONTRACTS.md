# Phase 3 — Data Contracts

**Status:** WP1 implemented in code on the Phase 3 planning branch. The registry is authoritative for operation support and readiness policy; execution permission remains a later work package.

## 1. Source of truth

Use `CanonicalConversationState` from `lib/engine/canonical-state/types.ts` as the authoritative state passed to validation. Do not introduce a second budget, date, traveler or requirement representation.

Use the existing requirement priority and provenance values:
- `MUST_HAVE`
- `PREFERRED`
- `INFORMATIONAL`
- `UNDECIDED`
- `EXPLICIT`
- `INFERRED`
- `UNKNOWN`

Use the existing requirement lifecycle and tombstones. Removed requirements must not be treated as active inputs.

## 2. Operation identity

The implemented TravelOperation union and OPERATION_REGISTRY are derived from the audited chat dispatch:
- GENERAL_TRAVEL_QUESTION — supported answer-only operation.
- DESTINATION_DISCOVERY — supported destination discovery.
- HOTEL_DISCOVERY — supported catalog retrieval; destination mandatory, adult count recommended.
- HOTEL_INFORMATION — supported non-search answer path; no catalog/live retrieval.
- HOTEL_COMPARISON — supported comparison; at least two distinct identifiable targets required.
- LIVE_AVAILABILITY — explicitly unsupported; no provider dispatch exists in the audited path.

Amenity verification is not a separate operation because no distinct user-facing dispatch was found. Comparison attribute follow-up remains within the comparison operation family until a separate operation contract is warranted by a distinct service boundary.

Source of truth: lib/engine/canonical-state/operation-registry.ts. Unknown operation strings are also unsupported.

## 3. Validation request

```ts
interface ValidationRequest {
  conversationId: string;
  turnId: string;
  stateVersion: number;
  userMessage: string;
  intent: {
    type: string;
    confidence: number;
    source: 'classifier' | 'conversation_context';
  };
  operation: SupportedOperation;
  canonicalState: CanonicalConversationState;
  extractedSignals: ClassifiedSignal[];
  pendingClarification?: {
    field: RequirementField;
    questionId: string;
    stateVersion: number;
  } | null;
}
```

Notes:
- `canonicalState` must be the state snapshot after applying this turn's accepted changes.
- `stateVersion` must match the state snapshot.
- The request is server-created. The client must not be able to submit an authorization decision.

## 4. Validation issue

```ts
type ValidationIssueKind =
  | 'MISSING_REQUIRED'
  | 'AMBIGUOUS'
  | 'CONTRADICTION'
  | 'UNSUPPORTED_OPERATION'
  | 'INVALID_VALUE'
  | 'LOW_CONFIDENCE';

interface ValidationIssue {
  id: string;
  kind: ValidationIssueKind;
  field?: RequirementField;
  message: string;
  blocksOperation: boolean;
  reasonCode: string;
  evidence?: {
    sourceMessageId?: string | null;
    existingValue?: unknown;
    candidateValue?: unknown;
  };
}
```

## 5. Validation result

```ts
type ReadinessStatus =
  | 'READY'
  | 'NEEDS_CLARIFICATION'
  | 'INSUFFICIENT_INPUT'
  | 'CONFLICTED'
  | 'UNSUPPORTED_OPERATION'
  | 'INVALID';

interface OperationValidationResult {
  operation: SupportedOperation;
  stateVersion: number;
  status: ReadinessStatus;
  mandatoryMissing: RequirementField[];
  recommendedMissing: RequirementField[];
  relevantConflicts: RequirementField[];
  issues: ValidationIssue[];
  canProceed: boolean;
}
```

The existing `OperationReadinessResult` may be extended or adapted instead of replaced. Keep compatibility where required, but avoid maintaining two semantically different readiness results.

## 6. Clarification contract

```ts
interface ClarificationRequest {
  questionId: string;
  field: RequirementField;
  reasonCode: string;
  question: string;
  options?: string[];
  required: true;
  basedOnStateVersion: number;
  attempt: number;
}

interface ClarificationDecision {
  shouldAsk: boolean;
  clarification?: ClarificationRequest;
  fallbackAction?: 'PROCEED_WITHOUT_OPTIONAL_FIELD' | 'PAUSE' | 'HANDOFF';
}
```

Clarification generation can use an LLM for phrasing, but the field, reason, required/optional status and decision to ask must come from deterministic validation output.

## 7. Decision contract

```ts
type DecisionAction =
  | 'ASK_CLARIFICATION'
  | 'CONFIRM_INTERPRETATION'
  | 'UPDATE_CONTEXT'
  | 'HANDLE_CORRECTION'
  | 'ANSWER_DIRECTLY'
  | 'SEARCH_DATABASE'
  | 'RETRIEVE_INFORMATION'
  | 'VERIFY_REQUIREMENT'
  | 'COMPARE_RESULTS'
  | 'HANDOFF_OR_PAUSE';

interface DecisionResult {
  action: DecisionAction;
  operation: SupportedOperation | null;
  reasonCode: string;
  explanation: string;
  validation: OperationValidationResult;
}
```

The decision result describes what should happen. It does not itself authorize execution.

## 8. Execution permission contract

```ts
interface ExecutionPermission {
  authorized: boolean;
  operation: SupportedOperation;
  conversationId: string;
  stateVersion: number;
  requestFingerprint: string;
  policyVersion: string;
  issuedAt: string;
  expiresAt: string;
  reasonCode: string;
  deniedReasons: string[];
}
```

Rules:
- Construct this object only in trusted server-side code.
- Never accept it from the browser or from an LLM response.
- Bind it to the operation, conversation, exact state version and normalized operation input.
- Re-check the state version immediately before dispatch.
- If the state changed, deny and revalidate.
- For synchronous in-process dispatch, an internal typed object may be sufficient. If permissions cross a queue or process boundary, use a server-verifiable signed or persisted authorization record.
- This contract is not a substitute for user consent where a future operation (such as booking or payment) requires explicit confirmation.

## 9. Error handling

- Missing required information: `INSUFFICIENT_INPUT`.
- Blocking ambiguity: `NEEDS_CLARIFICATION`.
- Relevant unresolved conflict: `CONFLICTED`.
- Unknown operation: `UNSUPPORTED_OPERATION` and deny.
- Invalid structured extraction or schema: `INVALID` and deny.
- Stale state version: deny and revalidate.
- Optional missing information: remain eligible if operation policy allows it; do not ask as a blocker.

## 10. Compatibility requirement

Before changing exported types, search all imports and callers. Add adapters only at a clearly defined boundary. Do not duplicate canonical state in `conversation-intelligence/types.ts` and `canonical-state/types.ts`.


## 10.1 WP1 implementation notes

- TravelOperation now reflects the audited operation families and includes HOTEL_INFORMATION.
- ReadinessStatus includes UNSUPPORTED_OPERATION.
- OPERATION_REGISTRY owns supported status, execution kind, mandatory fields, recommended fields and operation-relevant conflict fields.
- evaluateOperationReadiness() now consults the registry, scopes conflicts to relevant fields and denies unknown/unsupported operations.
- Hotel catalog discovery does not require dates or occupancy; adult count remains recommended. Supplied party and matching constraints remain handled downstream by matching/eligibility logic.
- Live availability is unsupported regardless of whether destination/dates/occupancy are present.
- Contract tests are in scripts/test-phase3-operation-registry.ts and are registered first in npm test.

**Verification status:** files were committed and fetched back from GitHub. The test script has been added but has not been executed in this environment; no test-pass claim is made.
