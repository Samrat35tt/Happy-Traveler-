/**
 * HappyTraveler — Phase 2: Understanding & Context Layer
 * Module 04: Context Resolver Engine
 *
 * Master orchestrator unifying semantic understanding, decomposition, intent classification,
 * entity extraction, context merging, and requirement lifecycle management into an authoritative
 * CanonicalConversationContext.
 */

import {
  CanonicalConversationContext,
  ExtractedRequirementItem,
  ReadinessEvaluation,
} from '../types';
import { analyzeSemanticUnderstanding } from '../understanding/semantic-understanding';
import { decomposeUserMessage } from '../understanding/information-decomposer';
import { classifyConversationIntent } from '../understanding/intent-classifier';
import { extractTripEntities } from '../extraction/entity-extractor';
import { extractRequirementsFromMessage } from '../extraction/requirement-extractor';
import { mergeContextEntities } from './context-merger';
import { mergeRequirementsWithLifecycle, removeRequirementWithTombstone } from '../requirements/requirement-lifecycle';

export function isNewTripReset(message: string): boolean {
  const lower = (message || '').toLowerCase();
  return (
    /\b(?:start\s+(?:a\s+)?(?:completely\s+)?new\s+trip|completely\s+new\s+trip|new\s+trip\s+from\s+scratch|reset\s+(?:the\s+|my\s+)?trip|start\s+over)\b/i.test(lower) ||
    /\bno\s+previous\s+(?:accommodation\s+)?(?:preferences|requirements|context)\b/i.test(lower)
  );
}

export function sliceHistoryAfterLastReset<T extends { text?: string; content?: string; sender?: string; role?: string }>(
  history: T[] = []
): T[] {
  if (!Array.isArray(history) || history.length === 0) return [];
  let lastResetIdx = -1;
  for (let i = 0; i < history.length; i++) {
    const msg = history[i];
    const isUser = msg.sender === 'user' || msg.role === 'user';
    const text = msg.text || msg.content || '';
    if (isUser && isNewTripReset(text)) {
      lastResetIdx = i;
    }
  }
  return lastResetIdx >= 0 ? history.slice(lastResetIdx) : history;
}

export function shouldIgnoreSavedFamilyContext(message: string): boolean {
  const lower = (message || '').toLowerCase();
  return isNewTripReset(message) ||
    /\b(?:do not|don't|dont)\s+(?:use|import|reuse|carry\s+over)\b[^.!?]{0,140}\b(?:previous|prior|saved|existing)\b[^.!?]{0,120}\b(?:requirements?|context|preferences)\b/i.test(lower) ||
    /\bignore\s+(?:my\s+)?(?:previous|prior|saved|existing)\s+(?:conversation\s+)?(?:requirements|context|family\s+preferences)\b/i.test(lower) ||
    /\b(?:do not|don't|dont)\s+use\s+(?:any\s+)?(?:previous|saved|existing)\s+family\s+preferences\b/i.test(lower);
}

export function explicitlyExcludesChildren(message: string): boolean {
  const lower = (message || '').toLowerCase();
  return shouldIgnoreSavedFamilyContext(message) ||
    /\b(?:no\s+(?:kids?|children)|zero\s+(?:kids?|children)|0\s*(?:kids?|children)|(?:kids?|children)\s*[:=]\s*0|just\s+(?:the\s+)?adults?|without\s+(?:kids?|children)|only\s+adults?|just\s+(?:my\s+)?partner\s+and\s+(?:me|i)|just\s+(?:the\s+)?two\s+of\s+us)\b/i.test(lower);
}

export interface ResolveTurnInput {
  conversationId: string;
  turnId: string;
  userMessage: string;
  existingContext?: CanonicalConversationContext | null;
  conversationHistory?: Array<{ role: string; content: string }>;
  sourceMessageId?: string | null;
}

export function resolveConversationTurn(input: ResolveTurnInput): CanonicalConversationContext {
  const {
    conversationId,
    turnId,
    userMessage,
    existingContext,
    conversationHistory = [],
    sourceMessageId = null,
  } = input;

  const isTripReset = isNewTripReset(userMessage);
  const effectiveExisting = isTripReset ? null : existingContext;

  const currentVersion = effectiveExisting?.state_version ?? 0;
  const nextVersion = currentVersion + 1;

  // 1. Semantic Understanding (Module 01)
  const semantic = analyzeSemanticUnderstanding(userMessage, isTripReset ? [] : conversationHistory);

  // 2. Information Decomposer (Module 02)
  const decomposed = decomposeUserMessage(userMessage);

  // 3. Intent Classifier (Module 03)
  const intentResult = classifyConversationIntent(userMessage, {
    history: isTripReset ? [] : conversationHistory,
    hasExistingContext: Boolean(effectiveExisting?.context.destination?.value),
  });

  // 4. Entity Extraction (Module 05A)
  const freshEntities = extractTripEntities(userMessage, sourceMessageId);

  // 5. Requirement Extraction (Module 05B)
  const freshRequirements = extractRequirementsFromMessage(userMessage, sourceMessageId);

  // 6. Context Merging (Module 04)
  const existingEntities = effectiveExisting?.context || {};
  const mergedEntities = mergeContextEntities(existingEntities, freshEntities, sourceMessageId, userMessage);

  // 7. Requirement Lifecycle & Tombstones (Module 06)
  const existingActive = effectiveExisting?.requirements?.filter(r => r.status !== 'REMOVED') || [];
  const existingRemoved = effectiveExisting?.requirements?.filter(r => r.status === 'REMOVED') || [];

  // Check if user explicitly asked to remove/forget any requirement (e.g. "Actually, forget the kitchen")
  let updatedRequirementsResult = mergeRequirementsWithLifecycle(
    existingActive,
    existingRemoved,
    freshRequirements,
    sourceMessageId
  );

  const lower = userMessage.toLowerCase();
  const raw = userMessage;

  // Kitchen removal
  if (
    /\b(?:have\s+no|no)\s+(?:full\s+|small\s+)?kitchen\b/i.test(lower) ||
    /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don't\s+add|do\s+not\s+include|don't\s+include)\s+(?:a\s+|an\s+|the\s+)?(?:full\s+|cooking\s+)?(?:kitchen|cooking(?: facilities)?|kitchenette)\b/i.test(lower) ||
    /\bkitchen\b[^.!?]{0,65}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|no\s+longer\s+required|no\s+longer\s+needed|not\s+needed|not\s+required|not\s+necessary)\b/i.test(lower) ||
    /(?:কিচেন|রান্নাঘর)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'kitchen',
      sourceMessageId
    );
  }

  // Pool removal
  if (
    /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:swimming\s+)?pool\b/i.test(lower) ||
    /\b(?:a\s+|an\s+|the\s+)?(?:swimming\s+)?pool\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
    /(?:সুইমিং\s*পুল|পুল)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'pool',
      sourceMessageId
    );
  }

  // Parking removal
  if (
    /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:free\s+)?parking\b/i.test(lower) ||
    /\b(?:a\s+|an\s+|the\s+)?parking\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
    /(?:পার্কিং)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'parking',
      sourceMessageId
    );
  }
  if (/\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|do\s+not\s+need|drop)\s+(?:(?:a|an|the)\s+)?(?:complimentary\s+|free\s+)?breakfast\b/i.test(lower)) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'breakfast',
      sourceMessageId
    );
  }

  // Breakfast removal
  if (
    /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:free\s+|complimentary\s+)?breakfast\b/i.test(lower) ||
    /\b(?:a\s+|an\s+|the\s+)?breakfast\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
    /(?:ব্রেকফাস্ট|নাস্তা)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'breakfast',
      sourceMessageId
    );
  }

  // Laundry removal
  if (
    /\b(?:have\s+no|no)\s+(?:kitchen\s*(?:,|and|or)\s*)?(?:in[- ]suite\s+|guest\s+)?(?:laundry|washer|dryer)\b/i.test(lower) ||
    /\b(?:do\s+not|don't)\s+(?:add|include)\b[^.!?]{0,100}\blaundry\b/i.test(lower) ||
    /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:in[- ]suite\s+|guest\s+)?(?:laundry|washer|dryer)\b/i.test(lower) ||
    /\b(?:laundry|washer|dryer)\b[^.!?]{0,65}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|no\s+longer\s+required|no\s+longer\s+needed|not\s+needed|not\s+required|not\s+necessary)\b/i.test(lower) ||
    /(?:লন্ড্রি|লন্ড্রী)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'laundry',
      sourceMessageId
    );
  }

  // Connecting rooms removal
  if (
    /\b(?:have\s+no|no)\s+(?:connecting|adjoining)\s*rooms?\b/i.test(lower) ||
    /\b(?:forget|remove|don'?t\s+need|do\s+not\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add|do\s+not\s+include|don'?t\s+include)\s+(?:a\s+|an\s+|the\s+)?(?:connecting|adjoining)\s*rooms?\b/i.test(lower) ||
    /\b(?:connecting|adjoining)\s*rooms?\b[^.!?]{0,50}\b(?:(?:is|are)\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+required|not\s+needed|not\s+necessary|no\s+longer\s+required|no\s+longer\s+needed)\b/i.test(lower)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'connecting_rooms',
      sourceMessageId
    );
  }

  // Kids club removal
  if (
    /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add)\s+(?:a\s+|an\s+|the\s+)?kids?\s*club\b/i.test(lower) ||
    /\bkids?\s*club\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
    /(?:কিডস\s*ক্লাব)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'kids_club',
      sourceMessageId
    );
  }

  // Infant care removal (kept separate from crib unless both are explicitly mentioned)
  const removesInfantCare =
    /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add)\s+(?:a\s+|an\s+|the\s+)?(?:infant\s*care|baby\s*gear|babysitt(?:ing|er)|nursery|daycare)\b/i.test(lower) ||
    /\b(?:infant\s*care|baby\s*gear)\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
    /(?:শিশু\s*যত্ন)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);
  const removesCrib =
    /\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|drop|without|no\s+need\s+for|not\s+needed|not\s+required|do\s+not\s+add|don'?t\s+add)\s+(?:a\s+|an\s+|the\s+)?(?:crib|pack\s*['n-]\s*play|baby\s*bed)\b/i.test(lower) ||
    /\b(?:crib|pack\s*['n-]\s*play)\s+(?:is\s+)?(?:no\s+longer\s+required|not\s+needed|not\s+required)\b/i.test(lower) ||
    /(?:ক্রিব|দোলনা)\s*(?:আর\s*)?(?:লাগবে\s*না|দরকার\s*নেই|চাই\s*না)/.test(raw);

  if (removesInfantCare) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'infant_care',
      sourceMessageId
    );
  }
  if (removesCrib) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'crib',
      sourceMessageId
    );
  }

  // Shuttle removal
  if (
    /\b(?:forget|remove|don'?t\s+need|do\s+not\s+need|no\s+longer\s+need|drop|without|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?(?:airport\s+|park\s+)?shuttle\b/i.test(lower) ||
    /\bshuttle\b[^.!?]{0,45}\b(?:is\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+needed|not\s+required)\b/i.test(lower)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'shuttle',
      sourceMessageId
    );
  }

  // Babysitting removal
  if (
    /\b(?:forget|remove|don'?t\s+need|do\s+not\s+need|no\s+longer\s+need|drop|without|not\s+needed|not\s+required)\s+(?:a\s+|an\s+|the\s+)?babysitt(?:ing|er)\b/i.test(lower) ||
    /\bbabysitt(?:ing|er)\b[^.!?]{0,45}\b(?:is\s+)?(?:not\s+(?:a\s+)?requirements?|not\s+needed|not\s+required)\b/i.test(lower)
  ) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'babysitting',
      sourceMessageId
    );
  }

  // Explicit exclusion of all accommodation/amenity preferences ("no kitchen, laundry, or other accommodation requirements")
  const excludesAccommodationPrefs =
    /\b(?:have\s+no|no)\b[^.!?]{0,80}\b(?:other\s+)?accommodation\s+(?:requirements?|preferences?)\b/i.test(lower);
  if (excludesAccommodationPrefs) {
    for (const f of ['kitchen', 'laundry', 'pool', 'connecting_rooms', 'parking', 'breakfast']) {
      updatedRequirementsResult = removeRequirementWithTombstone(
        updatedRequirementsResult.activeRequirements,
        updatedRequirementsResult.removedRequirements,
        f,
        sourceMessageId
      );
    }
  }

  // "Make all accessibility requirements mandatory" -> upgrade all active accessibility fields
  if (/\b(?:make\s+all\s+accessibility|accessibility\s+requirements?\s+(?:are\s+)?mandatory|keep\s+wheelchair\s+accessibility\s+mandatory)\b/i.test(lower)) {
    const accFields = new Set(['wheelchair_access', 'step_free_access', 'accessible_bathroom', 'roll_in_shower', 'elevator_access', 'accessible_room', 'accessibility']);
    updatedRequirementsResult = {
      ...updatedRequirementsResult,
      activeRequirements: updatedRequirementsResult.activeRequirements.map(r =>
        accFields.has(r.field) ? { ...r, classification: 'MUST_HAVE', status: 'CONFIRMED' } : r
      ),
    };
  }

  // Bulk amenity/requirement reset ("don't care about amenities", "ignore all requirements", "remove all preferences")
  if (
    /\b(?:don'?t\s+care\s+about\s+amenities|no\s+amenity\s+preferences|remove\s+all\s+(?:amenities|preferences|requirements)|clear\s+all\s+(?:amenities|preferences|requirements)|ignore\s+all\s+requirements)\b/i.test(lower)
  ) {
    const amenityFields = updatedRequirementsResult.activeRequirements
      .filter(r => !['destination', 'adults_count', 'children_count', 'kids_ages', 'budget', 'stay_duration', 'dates'].includes(r.field))
      .map(r => r.field);
    for (const f of amenityFields) {
      updatedRequirementsResult = removeRequirementWithTombstone(
        updatedRequirementsResult.activeRequirements,
        updatedRequirementsResult.removedRequirements,
        f,
        sourceMessageId
      );
    }
  }

  // "Now I only need <X>" / "only need <X>" narrows accommodation/amenity preferences to freshRequirements
  if (/\b(?:now\s+i\s+only\s+need|i\s+only\s+need|only\s+require)\b/i.test(lower) && freshRequirements.length > 0) {
    const keepFields = new Set(freshRequirements.map(r => r.field));
    const fieldsToDrop = updatedRequirementsResult.activeRequirements
      .filter(r => ['kitchen', 'pool', 'laundry', 'breakfast', 'parking', 'kids_club', 'connecting_rooms', 'shuttle'].includes(r.field) && !keepFields.has(r.field))
      .map(r => r.field);
    for (const f of fieldsToDrop) {
      updatedRequirementsResult = removeRequirementWithTombstone(
        updatedRequirementsResult.activeRequirements,
        updatedRequirementsResult.removedRequirements,
        f,
        sourceMessageId
      );
    }
  }

  // 8. Readiness Evaluation
  const missingMandatory: string[] = [];
  const conflicts: string[] = [];

  if (!mergedEntities.destination?.value) {
    missingMandatory.push('destination');
  }

  // Check for conflicts
  if (mergedEntities.travel_dates?.value.is_contradictory) {
    conflicts.push('Check-out date precedes check-in date');
  }
  let readinessStatus: ReadinessEvaluation['status'] = 'READY';
  let canProceed = true;

  if (missingMandatory.includes('destination')) {
    readinessStatus = 'INSUFFICIENT_INPUT';
    canProceed = false;
  }

  // Combine changes
  const allChanges = [...mergedEntities.changes];
  if (freshRequirements.length > 0) {
    allChanges.push('REQUIREMENTS_ADDED');
  }

  // Build combined history
  const combinedHistory = [
    ...(existingContext?.lifecycle_history || []),
    ...mergedEntities.historyEntries,
    ...updatedRequirementsResult.historyEntries,
  ];

  return {
    conversation_id: conversationId,
    turn_id: turnId,
    state_version: nextVersion,
    intent: {
      primary: intentResult.primary,
      secondary: intentResult.secondary,
      confidence: intentResult.confidence,
    },
    context: {
      destination: mergedEntities.destination,
      travel_dates: mergedEntities.travel_dates,
      stay_duration: mergedEntities.stay_duration,
      travelers: mergedEntities.travelers,
      budget: mergedEntities.budget,
      nightly_budget: mergedEntities.nightly_budget,
      trip_type: mergedEntities.trip_type,
    },
    requirements: [
      ...updatedRequirementsResult.activeRequirements,
      ...updatedRequirementsResult.removedRequirements,
    ],
    decomposed,
    context_changes: allChanges,
    readiness: {
      status: readinessStatus,
      missing_mandatory: missingMandatory,
      conflicts,
      can_proceed_to_search: canProceed,
      clarification_needed: missingMandatory.includes('destination')
        ? {
            field: 'destination',
            suggested_question: semantic.isBengali
              ? 'আপনি কোন শহর বা গন্তব্যে ভ্রমণের পরিকল্পনা করছেন?'
              : 'Which destination city are you planning to visit?',
            reason: 'Destination is a mandatory prerequisite before searching verified hotel inventory.',
          }
        : undefined,
    },
    lifecycle_history: combinedHistory,
    clarifications: effectiveExisting?.clarifications || {},
    suppress_saved_profile: Boolean(
      isTripReset ||
      excludesAccommodationPrefs ||
      shouldIgnoreSavedFamilyContext(userMessage) ||
      effectiveExisting?.suppress_saved_profile
    ),
  };
}
