/**
 * HappyTraveler — Phase 3: Validation & Decision Intelligence
 * Module 10: Ambiguity & Contradiction Detector
 *
 * Identifies unclear expectations (e.g., "somewhere nice" without concrete
 * criteria), unspecified budget scope, missing kids ages for age-restricted
 * facilities, and contradictory values in canonical state or current turn.
 */

import { ParsedTripIntent } from '../types';
import { CanonicalConversationState } from './types';

export interface AmbiguityDetectionInput {
  userMessage: string;
  parsedIntent: ParsedTripIntent;
  canonicalState?: CanonicalConversationState | null;
}

export interface AmbiguityDetectionResult {
  ambiguous: boolean;
  ambiguity_reasons: string[];
  conflicts: string[];
  requires_confirmation: boolean;
}

export function detectAmbiguityAndContradictions(
  input: AmbiguityDetectionInput
): AmbiguityDetectionResult {
  const { userMessage, parsedIntent, canonicalState } = input;
  const lower = (userMessage || '').toLowerCase();
  const ambiguityReasons: string[] = [];
  const conflicts: string[] = [];

  // 1. Canonical state conflicts (e.g., CONFLICTED requirements or contradictory dates)
  if (canonicalState?.active_requirements) {
    for (const req of Object.values(canonicalState.active_requirements)) {
      if (req.status === 'CONFLICTED') {
        conflicts.push(
          `Conflicting values recorded for ${req.field.replace(/_/g, ' ')}.`
        );
      }
    }
  }
  if (canonicalState?.clarifications) {
    const datesClar = canonicalState.clarifications['dates'];
    if (datesClar && /precedes|contradict/i.test(datesClar.reason || datesClar.previous_question || '')) {
      conflicts.push('Check-out date precedes check-in date.');
    }
  }

  // 2. Same-turn contradictory budget scopes without correction phrasing
  const hasPerNight = /\b(?:per\s*night|\/night|nightly)\b/i.test(lower);
  const hasTotalStay = /\b(?:total\s*(?:stay|trip|budget)|entire\s*(?:stay|trip))\b/i.test(lower);
  const hasCorrectionWord = /\b(?:actually|instead|not\s+per\s+night|not\s+total|switch|change|make\s+it)\b/i.test(lower);
  if (hasPerNight && hasTotalStay && !hasCorrectionWord) {
    conflicts.push('Both per-night and total-stay budget scopes were stated without clarifying which applies.');
  }

  // 3. Unspecified budget scope when a numeric budget is provided
  if (
    typeof parsedIntent.budgetAmount === 'number' &&
    parsedIntent.budgetAmount > 0 &&
    parsedIntent.budgetScope === 'UNSPECIFIED' &&
    !parsedIntent.maxBudgetPerNight &&
    !parsedIntent.totalStayBudget
  ) {
    ambiguityReasons.push(
      'Budget amount provided without specifying whether it is per night or for the entire stay.'
    );
  }

  // 4. Vague subjective expectations ("somewhere nice for the kids") without concrete criteria
  const hasVagueQuality = /\b(?:somewhere\s+nice|nice\s+place|good\s+for\s+(?:the\s+)?kids|kid[- ]?friendly|family[- ]?friendly)\b/i.test(lower);
  const hasConcreteAmenity = Boolean(
    parsedIntent.requiresPool ||
      parsedIntent.requiresKitchen ||
      parsedIntent.requiresLaundry ||
      parsedIntent.requiresConnectingRooms ||
      parsedIntent.requiresKidsClub ||
      parsedIntent.requiresInfantCare ||
      parsedIntent.requiresCrib ||
      parsedIntent.requiresWheelchairRoutes ||
      parsedIntent.requiresStepFreeAreas ||
      parsedIntent.requiresAccessibleBathroom
  );
  if (hasVagueQuality && !hasConcreteAmenity && (parsedIntent.keyAmenities?.length || 0) === 0) {
    ambiguityReasons.push(
      'Subjective family suitability requested ("nice" / "kid-friendly") without concrete amenity criteria.'
    );
  }

  // 5. Age-restricted child facility requested without kids ages
  if (
    (parsedIntent.requiresKidsClub || parsedIntent.requiresInfantCare) &&
    (parsedIntent.childrenCount || 0) > 0 &&
    (!parsedIntent.kidsAges || parsedIntent.kidsAges.length === 0)
  ) {
    ambiguityReasons.push(
      'Age-restricted children facility requested without specifying children ages.'
    );
  }

  // Only require confirmation when a budget scope is ambiguous on a search or conflicts exist
  const requiresConfirmation =
    conflicts.length > 0 ||
    (ambiguityReasons.length > 0 &&
      typeof parsedIntent.budgetAmount === 'number' &&
      parsedIntent.budgetScope === 'UNSPECIFIED');

  return {
    ambiguous: ambiguityReasons.length > 0,
    ambiguity_reasons: ambiguityReasons,
    conflicts,
    requires_confirmation: requiresConfirmation,
  };
}
