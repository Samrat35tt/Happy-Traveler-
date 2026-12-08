/**
 * HappyTraveler — Phase 3: Validation & Decision Intelligence
 * Module 09: Meaning & Completeness Validator
 *
 * Evaluates whether an incoming customer message is intelligible,
 * whether its intent is clear (directly or via canonical context),
 * and which mandatory fields are missing for the intended operation.
 */

import { InputCategory, Phase6Intent } from '../types';
import { CanonicalConversationState } from './types';
import { getActiveRequirementForField } from './lifecycle-engine';

export interface MeaningValidationInput {
  userMessage: string;
  category: InputCategory;
  intent: Phase6Intent;
  canonicalState?: CanonicalConversationState | null;
  hasContext?: boolean;
}

export interface MeaningValidationResult {
  meaningful: boolean;
  intent_clear: boolean;
  context_can_resolve: boolean;
  missing_information: string[];
  reason: string;
}

function isGibberishOrEmpty(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return true;
  // Pure punctuation / symbols / emojis with no alphanumeric or Bengali/Devanagari characters
  if (!/[a-zA-Z0-9\u0980-\u09FF\u0900-\u097F]/.test(trimmed)) return true;
  // Repeated single character noise (e.g. "aaaaaaa", "?????", "asdfasdf" without spaces when short)
  if (/^(.)\1{4,}$/.test(trimmed)) return true;
  return false;
}

export function validateMeaningAndCompleteness(
  input: MeaningValidationInput
): MeaningValidationResult {
  const { userMessage, category, intent, canonicalState, hasContext = false } = input;
  const trimmed = (userMessage || '').trim();

  if (isGibberishOrEmpty(trimmed) || category === 'EMPTY_OR_MEANINGLESS') {
    return {
      meaningful: false,
      intent_clear: false,
      context_can_resolve: false,
      missing_information: ['clear_request'],
      reason: 'Customer message is empty or lacks intelligible content.',
    };
  }

  const destActive = canonicalState ? getActiveRequirementForField(canonicalState, 'destination') : undefined;
  const hasDestination = Boolean(destActive?.value);
  const contextCanResolve = Boolean(hasContext || hasDestination);

  if (category === 'UNCLEAR_INTENT' && !contextCanResolve) {
    return {
      meaningful: true,
      intent_clear: false,
      context_can_resolve: false,
      missing_information: ['travel_goal'],
      reason: 'Customer intent is unclear and no prior conversation context resolves it.',
    };
  }

  const missing: string[] = [];
  const searchIntents: Set<Phase6Intent> = new Set([
    'NEW_TRAVEL_SEARCH',
    'FOLLOW_UP_SEARCH',
  ]);
  if ((searchIntents.has(intent) || category === 'HOTEL_SEARCH') && !hasDestination) {
    missing.push('destination');
  }

  return {
    meaningful: true,
    intent_clear: category !== 'UNCLEAR_INTENT' || contextCanResolve,
    context_can_resolve: contextCanResolve,
    missing_information: missing,
    reason:
      missing.length > 0
        ? `Missing required information: ${missing.join(', ')}.`
        : 'Message is meaningful and intent is clear.',
  };
}
