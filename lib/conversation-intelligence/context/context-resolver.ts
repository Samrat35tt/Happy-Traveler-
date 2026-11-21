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

  const currentVersion = existingContext?.state_version ?? 0;
  const nextVersion = currentVersion + 1;

  // 1. Semantic Understanding (Module 01)
  const semantic = analyzeSemanticUnderstanding(userMessage, conversationHistory);

  // 2. Information Decomposer (Module 02)
  const decomposed = decomposeUserMessage(userMessage);

  // 3. Intent Classifier (Module 03)
  const intentResult = classifyConversationIntent(userMessage, {
    history: conversationHistory,
    hasExistingContext: Boolean(existingContext?.context.destination?.value),
  });

  // 4. Entity Extraction (Module 05A)
  const freshEntities = extractTripEntities(userMessage, sourceMessageId);

  // 5. Requirement Extraction (Module 05B)
  const freshRequirements = extractRequirementsFromMessage(userMessage, sourceMessageId);

  // 6. Context Merging (Module 04)
  const existingEntities = existingContext?.context || {};
  const mergedEntities = mergeContextEntities(existingEntities, freshEntities, sourceMessageId, userMessage);

  // 7. Requirement Lifecycle & Tombstones (Module 06)
  const existingActive = existingContext?.requirements?.filter(r => r.status !== 'REMOVED') || [];
  const existingRemoved = existingContext?.requirements?.filter(r => r.status === 'REMOVED') || [];

  // Check if user explicitly asked to remove/forget any requirement (e.g. "Actually, forget the kitchen")
  let updatedRequirementsResult = mergeRequirementsWithLifecycle(
    existingActive,
    existingRemoved,
    freshRequirements,
    sourceMessageId
  );

  const lower = userMessage.toLowerCase();
  if (/\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|do\s+not\s+need|drop)\s+(?:(?:a|an|the)\s+)?(?:full\s+|small\s+)?kitchen\b/i.test(lower)) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'kitchen',
      sourceMessageId
    );
  }
  if (/\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|do\s+not\s+need|drop)\s+(?:(?:a|an|the)\s+)?(?:swimming\s+)?pool\b/i.test(lower)) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'pool',
      sourceMessageId
    );
  }
  if (/\b(?:forget|remove|don'?t\s+need|no\s+longer\s+need|do\s+not\s+need|drop)\s+(?:(?:a|an|the)\s+)?parking\b/i.test(lower)) {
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

  if (/\b(?:do\s+not\s+add|don't\s+add|dont\s+add|forget|remove|don't\s+need|do\s+not\s+need|no\s+longer\s+need|not\s+needed|not\s+required|drop|avoid|without)\b.{0,45}\b(?:kids?\s*club|children'?s\s*club)\b/i.test(lower)) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'kids_club',
      sourceMessageId
    );
  }
  if (/\b(?:do\s+not\s+add|don't\s+add|dont\s+add|forget|remove|don't\s+need|do\s+not\s+need|no\s+longer\s+need|not\s+needed|not\s+required|drop|avoid|without)\b.{0,45}\b(?:supervised\s+)?infant\s*care\b/i.test(lower)) {
    updatedRequirementsResult = removeRequirementWithTombstone(
      updatedRequirementsResult.activeRequirements,
      updatedRequirementsResult.removedRequirements,
      'infant_care',
      sourceMessageId
    );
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
    clarifications: existingContext?.clarifications || {},
  };
}
