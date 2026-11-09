/**
 * HappyTraveler — Evidence Assessment & Multi-Source Verification Engine
 * 
 * Responsibilities:
 * 1. Assesses multiple sources for the same hotel attribute.
 * 2. Compares source authority, observation dates, and claim values.
 * 3. Detects contradictions and raises CONFLICT instead of silently favoring a weak source.
 * 4. Computes decoupled TrustMetadata:
 *    - Evidence quality
 *    - Source authority
 *    - Verification status
 *    - Data completeness
 *    - Data confidence
 *    - Freshness status
 *    - Conflict status
 */

import {
  EvidenceRecord,
  TrustMetadata,
  SOURCE_AUTHORITY_WEIGHTS,
} from './types';
import { evaluateEvidenceAgainstPolicy, getVerificationPolicy } from './policy-engine';
import { conflictResolutionEngine } from './conflict-resolution';
import { assessFreshness } from './freshness-engine';

export interface MultiSourceAssessmentResult {
  attributeKey: string;
  hotelId: string;
  finalStatus: 'VERIFIED' | 'UNVERIFIED' | 'CONFLICT' | 'REJECTED';
  winningEvidence?: EvidenceRecord;
  competingEvidence: EvidenceRecord[];
  isContradictionDetected: boolean;
  conflictReason?: string;
  trustMetadata: TrustMetadata;
  notes: string[];
}

/**
 * Assesses evidence items for a single hotel attribute across multiple sources.
 */
export function assessMultiSourceEvidence(
  hotelId: string,
  attributeKey: string,
  evidenceItems: EvidenceRecord[],
  totalEvaluatedCriteria: number = 10,
  knownCriteriaCount: number = 7
): MultiSourceAssessmentResult {
  const notes: string[] = [];
  const policy = getVerificationPolicy(attributeKey);

  if (!evidenceItems || evidenceItems.length === 0) {
    return {
      attributeKey,
      hotelId,
      finalStatus: 'UNVERIFIED',
      competingEvidence: [],
      isContradictionDetected: false,
      trustMetadata: {
        evidenceQuality: 0,
        sourceAuthority: 0,
        verificationStatus: 'UNVERIFIED',
        dataCompleteness: knownCriteriaCount / Math.max(1, totalEvaluatedCriteria),
        dataConfidence: 0.20,
        freshnessStatus: 'UNKNOWN',
        daysSinceVerified: -1,
        conflictCount: 0,
      },
      notes: ['No evidence records available for attribute.'],
    };
  }

  // 1. Evaluate each evidence item against attribute policy
  const policyCompliantItems: EvidenceRecord[] = [];
  for (const item of evidenceItems) {
    const policyResult = evaluateEvidenceAgainstPolicy(item);
    if (policyResult.isPolicySatisfied) {
      policyCompliantItems.push(item);
    } else {
      notes.push(`Evidence ${item.id} (${item.sourceType}) failed policy: ${policyResult.failureReasons.join('; ')}`);
    }
  }

  // 2. Multi-source Contradiction Check
  // Check if distinct sources claim incompatible values
  const distinctValues = new Set<string>();
  for (const item of evidenceItems) {
    distinctValues.add(JSON.stringify(item.claimValue));
  }

  let isContradictionDetected = false;
  let conflictReason: string | undefined = undefined;

  if (distinctValues.size > 1) {
    // We have different claim values. Let's see if one is an official source and another is a weak source
    // or if they are legitimately in contradiction
    const officialItems = evidenceItems.filter(
      e => e.sourceType === 'official_website' || e.sourceType === 'official_policy_page'
    );
    const travelerItems = evidenceItems.filter(e => e.sourceType === 'traveler_experience');

    // If traveler claims positive guarantee but official does not, traveler CANNOT override official policy
    if (officialItems.length > 0 && travelerItems.length > 0) {
      const officialVal = JSON.stringify(officialItems[0].claimValue);
      const travelerVal = JSON.stringify(travelerItems[0].claimValue);
      if (officialVal !== travelerVal) {
        isContradictionDetected = true;
        conflictReason = `Discrepancy detected: Official source states '${officialVal}' while traveler observation reported '${travelerVal}'. Official policy prevails, but conflict logged for inspection.`;
        notes.push(conflictReason);
      }
    } else if (policyCompliantItems.length > 1) {
      // Multiple compliant sources disagree
      isContradictionDetected = true;
      conflictReason = `Direct contradiction: Multiple sources report differing values: ${Array.from(distinctValues).join(' vs ')}`;
      notes.push(conflictReason);
    }
  }

  // If a hard contradiction between compliant sources exists, raise CONFLICT
  if (isContradictionDetected && policyCompliantItems.length > 1) {
    const conflictRecord = conflictResolutionEngine.registerConflict(
      hotelId,
      attributeKey,
      policyCompliantItems,
      conflictReason || 'Unresolved contradictory claims from multiple sources'
    );

    return {
      attributeKey,
      hotelId,
      finalStatus: 'CONFLICT',
      competingEvidence: evidenceItems,
      isContradictionDetected: true,
      conflictReason: conflictRecord.conflictReason,
      trustMetadata: {
        evidenceQuality: 50,
        sourceAuthority: Math.max(...evidenceItems.map(e => e.sourceAuthority || 0)),
        verificationStatus: 'CONFLICT',
        dataCompleteness: knownCriteriaCount / Math.max(1, totalEvaluatedCriteria),
        dataConfidence: 0.30, // Penalize confidence due to active conflict
        freshnessStatus: 'CURRENT',
        daysSinceVerified: 0,
        conflictCount: 1,
      },
      notes,
    };
  }

  // 3. Select Highest Authority & Most Recent Compliant Item
  if (policyCompliantItems.length === 0) {
    return {
      attributeKey,
      hotelId,
      finalStatus: 'UNVERIFIED',
      competingEvidence: evidenceItems,
      isContradictionDetected: false,
      trustMetadata: {
        evidenceQuality: 30,
        sourceAuthority: Math.max(...evidenceItems.map(e => e.sourceAuthority || 0)),
        verificationStatus: 'UNVERIFIED',
        dataCompleteness: knownCriteriaCount / Math.max(1, totalEvaluatedCriteria),
        dataConfidence: 0.40,
        freshnessStatus: 'CURRENT',
        daysSinceVerified: 0,
        conflictCount: 0,
      },
      notes: [...notes, 'No evidence records met the strict verification policy.'],
    };
  }

  // Sort by authority DESC, then observation date DESC
  policyCompliantItems.sort((a, b) => {
    const authDiff = (b.sourceAuthority || 0) - (a.sourceAuthority || 0);
    if (authDiff !== 0) return authDiff;
    return new Date(b.observationDate).getTime() - new Date(a.observationDate).getTime();
  });

  const winningEvidence = policyCompliantItems[0];
  const freshness = assessFreshness(attributeKey, winningEvidence.observationDate);

  // If the winning evidence is expired, it cannot be verified
  const finalStatus = freshness.isStaleOrExpired ? 'UNVERIFIED' : 'VERIFIED';
  if (freshness.isStaleOrExpired) {
    notes.push(`Winning evidence is ${freshness.status} (Age: ${freshness.ageDays} days). Marked UNVERIFIED pending reverification.`);
  }

  return {
    attributeKey,
    hotelId,
    finalStatus,
    winningEvidence,
    competingEvidence: evidenceItems,
    isContradictionDetected: false,
    trustMetadata: {
      evidenceQuality: Math.min(100, winningEvidence.sourceAuthority + 5),
      sourceAuthority: winningEvidence.sourceAuthority,
      verificationStatus: finalStatus,
      dataCompleteness: knownCriteriaCount / Math.max(1, totalEvaluatedCriteria),
      dataConfidence: freshness.isStaleOrExpired ? 0.45 : 0.90,
      freshnessStatus: freshness.status,
      daysSinceVerified: freshness.ageDays,
      conflictCount: 0,
    },
    notes,
  };
}
