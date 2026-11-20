# Phase 3 — Data Contracts

**Status:** Proposed contract for review; reconcile with existing exported types before implementation.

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

The final operation union must be derived from the audited runtime operations, not guessed from the Phase 3 document.

Proposed minimum operation families:
- `GENERAL_TRAVEL_QUESTION`
- `DESTINATION_DISCOVERY`
- `HOTEL_DISCOVERY`
- `LIVE_AVAILABILITY`
- `HOTEL_INFORMATION`
- `AMENITY_VERIFICATION`
- `HOTEL_COMPARISON`

Do not add unsupported operations merely because they appear in a conceptual blueprint. If the repository has additional real operation entry points, include them with explicit policies.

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
