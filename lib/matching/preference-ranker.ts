/**
 * lib/matching/preference-ranker.ts
 *
 * HappyTraveler Phase 7: Preference-Based Scoring & Ranking Engine (§12, §15)
 *
 * Invariants:
 * 1. Only ELIGIBLE candidates enter primary recommendation ranking.
 * 2. Mandatory constraints can NEVER be overridden by high hotel rating or preference bonuses.
 * 3. Configurable, versioned scoring components on a normalized 0 - 100 scale.
 * 4. Missing data does NOT create artificial zeros or artificial maximums.
 * 5. Deterministic tie-breaking (§15.1):
 *    (1) Final preference score
 *    (2) Family suitability score
 *    (3) Data confidence
 *    (4) Budget suitability
 *    (5) Star/review rating
 *    (6) Canonical hotel ID
 * 6. Result diversity control without overriding user category preference.
 */

import { HotelRecord } from '../engine/types';
import {
  MatchingInputRequirements,
  HotelEligibilityEvaluation,
  HotelScoringResult,
  ScoreComponentBreakdown,
  SCORING_MODEL_VERSION,
  MatchingEngineConfig,
} from './types';
import { ResolvedHotelEvidence } from './evidence-resolver';
import { evaluateBudgetClassificationDetails } from './deterministic-eligibility';

export const DEFAULT_MATCHING_CONFIG: MatchingEngineConfig = {
  scoringWeights: {
    destinationRelevance: 0.15,
    accommodationSuitability: 0.20,
    familyPreferenceAlignment: 0.25,
    budgetSuitability: 0.15,
    verifiedAmenityAlignment: 0.10,
    travelerExperience: 0.05,
    dataConfidence: 0.10,
  },
  bonusPoints: {
    categoryMatch: 5,
  },
  retrievalLimits: {
    standardLimit: 50,
    expandedMandatoryLimit: 120,
  },
  diversityEnabled: true,
  maxRecommendedResults: 3,
  maxNeedsVerificationResults: 5,
};

/**
 * Calculates normalized scoring components and composite score for an eligible or candidate hotel.
 */
export function scoreHotelPreferences(
  hotel: HotelRecord,
  requirements: MatchingInputRequirements,
  eligibility: HotelEligibilityEvaluation,
  evidence?: ResolvedHotelEvidence,
  config: MatchingEngineConfig = DEFAULT_MATCHING_CONFIG
): HotelScoringResult {
  const weights = config.scoringWeights;

  // 1. Destination Relevance (0 - 100)
  let destScore = 70;
  let destExplanation = 'Matches destination region.';
  const searchDest = (requirements.destination.resolvedDestination || '').toLowerCase();
  const hotelDest = (hotel.destination || hotel.location || '').toLowerCase();
  if (searchDest && hotelDest.includes(searchDest)) {
    destScore = 100;
    destExplanation = `Direct match for destination: ${hotel.destination || hotel.location}.`;
  }
  const destinationRelevance: ScoreComponentBreakdown = {
    componentName: 'destinationRelevance',
    rawScore: destScore,
    normalizedScore: destScore,
    weight: weights.destinationRelevance,
    weightedScore: destScore * weights.destinationRelevance,
    isAvailable: true,
    explanation: destExplanation,
  };

  // 2. Accommodation Suitability (0 - 100)
  let accScore = 80;
  let accExplanation = 'Room configuration meets basic occupancy.';
  const preferredCat = requirements.accommodation?.preferredCategory;
  if (preferredCat && preferredCat !== 'All') {
    if (hotel.category && hotel.category.toLowerCase() === preferredCat.toLowerCase()) {
      accScore = 100;
      accExplanation = `Matches preferred accommodation category: ${hotel.category}.`;
    } else {
      accScore = 75;
      accExplanation = `Alternative category (${hotel.category}) provides required accommodation.`;
    }
  }
  const accommodationSuitability: ScoreComponentBreakdown = {
    componentName: 'accommodationSuitability',
    rawScore: accScore,
    normalizedScore: accScore,
    weight: weights.accommodationSuitability,
    weightedScore: accScore * weights.accommodationSuitability,
    isAvailable: true,
    explanation: accExplanation,
  };

  // 3. Family Preference Alignment (0 - 100)
  let famScore = 70;
  let famExplanation = 'Standard family facilities supported.';
  const passedCount = eligibility.mandatoryPassed.length + eligibility.preferencesPassed.length;
  const unknownCount = eligibility.mandatoryUnknown.length + eligibility.preferencesUnknown.length;
  const failedPrefCount = eligibility.preferencesFailed.length;

  famScore = Math.max(30, Math.min(100, 70 + (passedCount * 8) - (failedPrefCount * 10) - (unknownCount * 5)));
  famExplanation = `${passedCount} family requirements verified, ${failedPrefCount} preferred unmet.`;

  // Apply personalization bonuses if active
  const persCtx = requirements.personalizationContext;
  if (persCtx?.personalizationActive) {
    let persBonus = 0;
    const bonusReasons: string[] = [];

    // Check travel style alignment
    if (persCtx.activePreferences.travelStyle) {
      const style = persCtx.activePreferences.travelStyle.toLowerCase();
      const desc = ((hotel.name || '') + ' ' + (hotel.category || '')).toLowerCase();
      if (desc.includes(style) || (style.includes('family') && hotel.kids_club_age_range)) {
        persBonus += 5;
        bonusReasons.push(`Aligned with ${persCtx.activePreferences.travelStyle} travel style.`);
      }
    }

    // Check specific child age alignment
    const ageBands = persCtx.effectiveOccupancy.ageBands;
    if (ageBands && ageBands.infants > 0 && hotel.infant_care_status?.toLowerCase().includes('available')) {
      persBonus += 5;
      bonusReasons.push('Verified infant care matches family infant.');
    }
    if (ageBands && (ageBands.children > 0 || ageBands.toddlers > 0) && hotel.kids_club_age_range) {
      persBonus += 5;
      bonusReasons.push(`Kids club (${hotel.kids_club_age_range}) matches children's age band.`);
    }

    if (persBonus > 0) {
      famScore = Math.min(100, famScore + persBonus);
      famExplanation += ` ${bonusReasons.join(' ')}`;
    }
  }

  const familyPreferenceAlignment: ScoreComponentBreakdown = {
    componentName: 'familyPreferenceAlignment',
    rawScore: famScore,
    normalizedScore: famScore,
    weight: weights.familyPreferenceAlignment,
    weightedScore: famScore * weights.familyPreferenceAlignment,
    isAvailable: true,
    explanation: famExplanation,
  };

  // 4. Budget Suitability (0 - 100)
  let budScore = 80;
  let budExplanation = 'Pricing is within acceptable range or unconstrained.';
  const maxBudget = requirements.budget?.maxBudgetPerNight;
  const userCurrency = requirements.budget?.currency || 'USD';

  if (maxBudget && maxBudget > 0) {
    const budgetDetails = evaluateBudgetClassificationDetails(hotel, maxBudget, userCurrency);

    if (budgetDetails.classification === 'PRICE_UNKNOWN' || budgetDetails.classification === 'NOT_COMPARABLE') {
      budScore = 60; // Unknown or unconverted currency receives neutral score, not artificial 0 or 100
      budExplanation = budgetDetails.reason;
    } else if (budgetDetails.classification === 'WITHIN_BUDGET') {
      const cmpPrice = budgetDetails.convertedPrice ?? budgetDetails.rawPrice ?? maxBudget;
      const savingsRatio = Math.max(0, (maxBudget - cmpPrice) / maxBudget);
      budScore = Math.min(100, 85 + Math.round(savingsRatio * 15));
      budExplanation = budgetDetails.reason;
    } else {
      const cmpPrice = budgetDetails.convertedPrice ?? budgetDetails.rawPrice ?? maxBudget;
      const overRatio = Math.max(0, (cmpPrice - maxBudget) / maxBudget);
      budScore = Math.max(20, Math.round(80 - (overRatio * 50)));
      budExplanation = budgetDetails.reason;
    }
  }
  const budgetSuitability: ScoreComponentBreakdown = {
    componentName: 'budgetSuitability',
    rawScore: budScore,
    normalizedScore: budScore,
    weight: weights.budgetSuitability,
    weightedScore: budScore * weights.budgetSuitability,
    isAvailable: Boolean(maxBudget && maxBudget > 0),
    explanation: budExplanation,
  };

  // 5. Verified Amenity Alignment (0 - 100)
  let amenScore = 70;
  let amenExplanation = 'Basic amenities available.';
  const preferredAmenities = requirements.preferredAmenities || [];
  if (preferredAmenities.length > 0) {
    const hotelAmenities = (hotel.amenities || []).map(a => a.toLowerCase());
    let matchedAmenitiesCount = 0;
    for (const pref of preferredAmenities) {
      const cleanPref = pref.toLowerCase();
      if (hotelAmenities.some(a => a.includes(cleanPref))) {
        matchedAmenitiesCount++;
      }
    }
    const matchRatio = matchedAmenitiesCount / preferredAmenities.length;
    amenScore = Math.round(matchRatio * 100);
    amenExplanation = `Matches ${matchedAmenitiesCount} of ${preferredAmenities.length} requested amenities.`;
  }
  const verifiedAmenityAlignment: ScoreComponentBreakdown = {
    componentName: 'verifiedAmenityAlignment',
    rawScore: amenScore,
    normalizedScore: amenScore,
    weight: weights.verifiedAmenityAlignment,
    weightedScore: amenScore * weights.verifiedAmenityAlignment,
    isAvailable: preferredAmenities.length > 0,
    explanation: amenExplanation,
  };

  // 6. Traveler Experience (0 - 100)
  // Rating: 4.0 -> 80, 4.5 -> 90, 5.0 -> 100
  const rating = Number(hotel.rating) || 4.0;
  const normalizedRatingScore = Math.min(100, Math.max(40, Math.round((rating / 5.0) * 100)));
  const travelerExperience: ScoreComponentBreakdown = {
    componentName: 'travelerExperience',
    rawScore: normalizedRatingScore,
    normalizedScore: normalizedRatingScore,
    weight: weights.travelerExperience,
    weightedScore: normalizedRatingScore * weights.travelerExperience,
    isAvailable: Boolean(hotel.rating),
    explanation: `Catalog rating of ${rating.toFixed(1)}/5.0 based on ${hotel.review_count || 'documented'} reviews.`,
  };

  // 7. Data Confidence (0 - 100)
  const confidenceRatio = evidence?.dataQuality?.dataConfidence ?? 0.8;
  const dataConfidenceScore = Math.round(confidenceRatio * 100);
  const dataConfidence: ScoreComponentBreakdown = {
    componentName: 'dataConfidence',
    rawScore: dataConfidenceScore,
    normalizedScore: dataConfidenceScore,
    weight: weights.dataConfidence,
    weightedScore: dataConfidenceScore * weights.dataConfidence,
    isAvailable: true,
    explanation: `Evidence verification confidence: ${(confidenceRatio * 100).toFixed(0)}%.`,
  };

  // Calculate weighted composite score
  const componentsList = [
    destinationRelevance,
    accommodationSuitability,
    familyPreferenceAlignment,
    budgetSuitability,
    verifiedAmenityAlignment,
    travelerExperience,
    dataConfidence,
  ];

  let totalWeighted = 0;
  let totalAvailableWeight = 0;
  for (const comp of componentsList) {
    totalWeighted += comp.weightedScore;
    totalAvailableWeight += comp.weight;
  }

  let finalScore = totalAvailableWeight > 0 ? Math.round(totalWeighted / totalAvailableWeight) : 70;

  // Add preference bonus points (e.g. category preference)
  let bonusPoints = 0;
  if (preferredCat && preferredCat !== 'All' && hotel.category && hotel.category.toLowerCase() === preferredCat.toLowerCase()) {
    bonusPoints += config.bonusPoints.categoryMatch;
    finalScore = Math.min(99, finalScore + bonusPoints);
  }

  return {
    hotelId: hotel.id,
    finalScore,
    scoringModelVersion: SCORING_MODEL_VERSION,
    components: {
      destinationRelevance,
      accommodationSuitability,
      familyPreferenceAlignment,
      budgetSuitability,
      verifiedAmenityAlignment,
      travelerExperience,
      dataConfidence,
    },
    bonusPoints,
    penaltyPoints: 0,
  };
}

/**
 * Deterministically ranks candidates with robust tie-breaking (§15.1)
 * and optional diversity preservation (§15.3).
 */
export function rankCandidates<T extends {
  hotel: HotelRecord;
  eligibility: HotelEligibilityEvaluation;
  scoring: HotelScoringResult;
  evidence?: any;
}>(
  candidates: T[],
  options: {
    diversityEnabled?: boolean;
    preferredCategory?: string | null;
  } = {}
): T[] {
  // Deterministic comparator based on tie-breaking hierarchy:
  // 1. Final score descending
  // 2. Family suitability score descending
  // 3. Data confidence descending
  // 4. Budget suitability score descending
  // 5. Rating descending
  // 6. Stable hotel ID ascending (lexicographical)
  const sorted = [...candidates].sort((a, b) => {
    if (b.scoring.finalScore !== a.scoring.finalScore) {
      return b.scoring.finalScore - a.scoring.finalScore;
    }
    const famDiff = b.scoring.components.familyPreferenceAlignment.normalizedScore -
                    a.scoring.components.familyPreferenceAlignment.normalizedScore;
    if (famDiff !== 0) return famDiff;

    const confDiff = b.scoring.components.dataConfidence.normalizedScore -
                     a.scoring.components.dataConfidence.normalizedScore;
    if (confDiff !== 0) return confDiff;

    const budDiff = b.scoring.components.budgetSuitability.normalizedScore -
                    a.scoring.components.budgetSuitability.normalizedScore;
    if (budDiff !== 0) return budDiff;

    const rateDiff = (Number(b.hotel.rating) || 0) - (Number(a.hotel.rating) || 0);
    if (rateDiff !== 0) return rateDiff;

    return (a.hotel.id || '').localeCompare(b.hotel.id || '');
  });

  // Diversity control: If diversity is enabled and no explicit category restriction exists,
  // ensure top candidates do not monopolize a single property type when other suitable categories exist.
  if (options.diversityEnabled && (!options.preferredCategory || options.preferredCategory === 'All') && sorted.length > 3) {
    const diversified: typeof sorted = [];
    const seenCategories = new Set<string>();

    // First pass: Pick top candidate from distinct categories
    for (const item of sorted) {
      const cat = (item.hotel.category || 'Hotel').toLowerCase();
      if (!seenCategories.has(cat)) {
        seenCategories.add(cat);
        diversified.push(item);
      }
      if (diversified.length >= 3) break;
    }

    // Second pass: Fill remaining slots with remaining highest scoring candidates
    for (const item of sorted) {
      if (!diversified.includes(item)) {
        diversified.push(item);
      }
    }
    return diversified;
  }

  return sorted;
}
