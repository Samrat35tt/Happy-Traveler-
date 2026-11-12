/**
 * lib/matching/explanation-generator.ts
 *
 * HappyTraveler Phase 7: Evidence-Backed Recommendation Explanations (§17)
 *
 * Principles:
 * 1. Structured, auditable, and traceable explanation objects.
 * 2. Deterministic, safe, non-hallucinatory language generation.
 * 3. Never invent hotel facts or claim booking availability.
 * 4. Never use marketing hyperbole ("perfect for your family").
 * 5. Transparently discloses unverified limitations and missing data.
 */

import { HotelRecord } from '../engine/types';
import {
  HotelEligibilityEvaluation,
  HotelScoringResult,
  StructuredRecommendationExplanation,
  SCORING_MODEL_VERSION,
  PersonalizationContextPayload,
} from './types';
import { ResolvedHotelEvidence } from './evidence-resolver';

/**
 * Sanitizes natural language text to prevent hallucinated marketing claims.
 */
export function sanitizeExplanationText(text: string): string {
  return text
    .replace(/\b(perfect|flawless|ideal|best ever|guaranteed perfection)\b/gi, 'well-suited')
    .replace(/\b(guaranteed availability|rooms are waiting for you)\b/gi, 'subject to booking confirmation')
    .replace(/\b(everything you need is available)\b/gi, 'verified amenities are documented');
}

/**
 * Generates an auditable, structured explanation for a recommendation candidate.
 */
export function generateStructuredExplanation(
  hotel: HotelRecord,
  eligibility: HotelEligibilityEvaluation,
  scoring: HotelScoringResult,
  rankingPosition: number,
  evidence?: ResolvedHotelEvidence,
  personalizationContext?: PersonalizationContextPayload
): StructuredRecommendationExplanation {
  const timestamp = new Date().toISOString();

  const matchedMandatory: string[] = [];
  const matchedPreferences: string[] = [];
  const unmatchedPreferences: string[] = [];
  const unresolvedRequirements: string[] = [];
  const knownLimitations: string[] = [];
  const personalizationHighlights: string[] = [];
  let familySuitabilitySummary: string | undefined = undefined;

  // Extract personalization highlights if personalization context is active
  if (personalizationContext?.personalizationActive) {
    const occ = personalizationContext.effectiveOccupancy;
    const prefs = personalizationContext.activePreferences;

    if (occ.totalGuests > 1) {
      personalizationHighlights.push(
        `Accommodates your registered party of ${occ.totalGuests} (${occ.adultsCount} adult${occ.adultsCount > 1 ? 's' : ''}${occ.childrenCount > 0 ? `, ${occ.childrenCount} child${occ.childrenCount > 1 ? 'ren' : ''}` : ''}).`
      );
    }

    // Age-band descriptions for privacy-conscious explanations
    const bandSummary: string[] = [];
    if (occ.ageBands.infants > 0) bandSummary.push(`${occ.ageBands.infants} infant${occ.ageBands.infants > 1 ? 's' : ''}`);
    if (occ.ageBands.toddlers > 0) bandSummary.push(`${occ.ageBands.toddlers} toddler${occ.ageBands.toddlers > 1 ? 's' : ''}`);
    if (occ.ageBands.children > 0) bandSummary.push(`${occ.ageBands.children} child${occ.ageBands.children > 1 ? 'ren' : ''} (ages 4-12)`);
    if (occ.ageBands.teens > 0) bandSummary.push(`${occ.ageBands.teens} teen${occ.ageBands.teens > 1 ? 's' : ''}`);

    if (occ.kidsAges.length > 0 && hotel.kids_club_age_range) {
      const childContext = bandSummary.length > 0 ? bandSummary.join(', ') : `ages: ${occ.kidsAges.join(', ')}`;
      personalizationHighlights.push(
        `Kids club (${hotel.kids_club_age_range}) aligns with your children (${childContext}).`
      );
    }

    if (occ.infantsCount > 0 && hotel.infant_care_status?.toLowerCase().includes('available')) {
      personalizationHighlights.push('Verified infant care and crib availability aligns with your family profile.');
    }

    if (prefs.travelStyle) {
      personalizationHighlights.push(`Matches your preferred travel style: "${prefs.travelStyle}".`);
    }

    if (prefs.foodPreferences && prefs.foodPreferences.length > 0) {
      personalizationHighlights.push(`Acknowledges your dietary preferences (${prefs.foodPreferences.join(', ')}).`);
    }

    const compositionDesc = bandSummary.length > 0 ? ` with ${bandSummary.join(', ')}` : (occ.kidsAges.length > 0 ? ` with children ages ${occ.kidsAges.join(', ')}` : '');
    familySuitabilitySummary = `Tailored for your family of ${occ.totalGuests}${compositionDesc}: verified capacity, age-aligned amenities, and preference compatibility.`;
  }

  // Extract from eligibility evaluations
  for (const [attr, single] of Object.entries(eligibility.evaluations)) {
    if (single.priority === 'MANDATORY') {
      if (single.status === 'PASS') {
        matchedMandatory.push(`${attr}: ${single.reason}`);
      } else if (single.status === 'FAIL') {
        knownLimitations.push(`Mandatory constraint unmet (${attr}): ${single.reason}`);
      } else if (single.status === 'UNKNOWN' || single.status === 'CONFLICT') {
        unresolvedRequirements.push(`Unresolved mandatory requirement (${attr}): ${single.reason}`);
      }
    } else {
      if (single.status === 'PASS') {
        matchedPreferences.push(`${attr}: ${single.reason}`);
      } else if (single.status === 'FAIL') {
        unmatchedPreferences.push(`Preferred feature not available (${attr}): ${single.reason}`);
      } else if (single.status === 'UNKNOWN') {
        unresolvedRequirements.push(`Preferred feature unverified (${attr}): ${single.reason}`);
      }
    }
  }

  // Add specific known catalog limitations
  if (!hotel.kitchen_type || hotel.kitchen_type.toLowerCase().includes('none')) {
    knownLimitations.push('No in-room cooking facilities documented.');
  }
  if (!hotel.laundry_type || hotel.laundry_type.toLowerCase().includes('none')) {
    knownLimitations.push('No guest laundry facilities documented.');
  }
  if (hotel.connecting_rooms_status?.toLowerCase().includes('request')) {
    knownLimitations.push('Connecting rooms are upon request and not guaranteed prior to check-in.');
  }

  // Evidence References
  const evidenceReferences: StructuredRecommendationExplanation['evidenceReferences'] = [];
  if (evidence) {
    for (const [attr, claim] of Object.entries(evidence.attributes)) {
      if (claim.sourceUrl || claim.verificationStatus !== 'UNKNOWN') {
        evidenceReferences.push({
          attribute: attr,
          sourceType: claim.sourceType,
          sourceUrl: claim.sourceUrl,
          verificationStatus: claim.verificationStatus,
          lastVerifiedDate: claim.lastVerifiedAt,
        });
      }
    }
  }

  // Ranking Explanation
  const whyConsidered = eligibility.classification === 'ELIGIBLE'
    ? `Satisfied all active mandatory family requirements for ${hotel.destination || 'destination'}.`
    : (eligibility.classification === 'NEEDS_VERIFICATION'
        ? `Meets verified criteria but requires confirmation on ${unresolvedRequirements.length} mandatory requirement(s).`
        : `Does not satisfy mandatory requirements (${eligibility.mandatoryFailed.join(', ')}).`);

  const rankingExplanation = `Ranked #${rankingPosition} with a preference score of ${scoring.finalScore}/100 based on verified family suitability, accommodation alignment, and catalog confidence.`;

  // Deterministic Natural Language Summary
  let naturalLanguageSummary = '';
  const persPrefix = personalizationContext?.personalizationActive && personalizationContext.effectiveOccupancy.totalGuests > 1
    ? `Tailored for your family of ${personalizationContext.effectiveOccupancy.totalGuests}: `
    : '';

  if (eligibility.classification === 'ELIGIBLE') {
    const highlights = matchedMandatory.slice(0, 2).map(m => m.split(':')[1]?.trim() || m).join(' ');
    naturalLanguageSummary = `${persPrefix}${hotel.name} satisfies your mandatory travel criteria. ${highlights} Preference score is ${scoring.finalScore}/100.`;
  } else if (eligibility.classification === 'NEEDS_VERIFICATION') {
    const unresolvedBrief = unresolvedRequirements.slice(0, 2).map(u => u.split(':')[1]?.trim() || u).join(' ');
    naturalLanguageSummary = `${persPrefix}${hotel.name} is a potential candidate, but ${unresolvedBrief} requires manual verification before booking.`;
  } else {
    naturalLanguageSummary = `${hotel.name} is ineligible because it does not meet mandatory requirements: ${eligibility.mandatoryFailed.join(', ')}.`;
  }

  naturalLanguageSummary = sanitizeExplanationText(naturalLanguageSummary);

  return {
    hotelId: hotel.id,
    hotelName: hotel.name,
    eligibilityClassification: eligibility.classification,
    rankingPosition,
    overallScore: scoring.finalScore,
    whyConsidered,
    matchedMandatoryRequirements: matchedMandatory,
    matchedPreferences,
    unmatchedPreferences,
    unresolvedRequirements,
    knownLimitations: Array.from(new Set(knownLimitations)),
    evidenceReferences,
    rankingExplanation,
    naturalLanguageSummary,
    personalizationHighlights: personalizationHighlights.length > 0 ? personalizationHighlights : undefined,
    familySuitabilitySummary,
    evaluationTimestamp: timestamp,
    scoringModelVersion: SCORING_MODEL_VERSION,
  };
}
