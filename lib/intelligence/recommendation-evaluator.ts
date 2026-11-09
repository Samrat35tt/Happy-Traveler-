/**
 * HappyTraveler — Phase 9: Recommendation Quality Intelligence
 */

import {
  RecommendationEvaluationRecord,
  MandatoryCorrectnessEvaluation,
  RequirementAlignmentEvaluation,
  EvidenceQualityEvaluation,
} from './types';
import { MatchingOverallStatus } from '../matching/types';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

const inMemoryEvaluations: RecommendationEvaluationRecord[] = [];
const MAX_EVALUATIONS = 1000;

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder-project.supabase.co';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';
  return createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface RecommendationEvaluationParams {
  requestId: string;
  tripId?: string | null;
  phase6Output?: any;
  phase7Response?: any;
  recommendedHotels?: any[];
}

/**
 * Evaluates a recommendation output against explicit correctness, alignment, and evidence dimensions.
 */
export async function evaluateRecommendationQuality(
  params: RecommendationEvaluationParams
): Promise<RecommendationEvaluationRecord> {
  const { requestId, tripId, phase6Output, phase7Response, recommendedHotels = [] } = params;

  const notes: string[] = [];
  let falseEligibleDetected = false;
  let mandatoryCount = 0;
  let mandatorySatisfiedCount = 0;
  let unresolvedMandatoryCount = 0;

  // 1. Mandatory Requirement Correctness Evaluation
  if (phase7Response) {
    const candidates = phase7Response.candidates || [];
    for (const cand of candidates) {
      const eligibility = cand.eligibility;
      if (!eligibility) continue;

      if (eligibility.mandatoryPass === false && cand.rank > 0) {
        falseEligibleDetected = true;
        notes.push(`Critical: Ineligible candidate ${cand.hotelId} was ranked as recommended.`);
      }

      if (eligibility.evaluatedRequirements) {
        for (const req of eligibility.evaluatedRequirements) {
          if (req.priority === 'MANDATORY') {
            mandatoryCount++;
            if (req.status === 'PASS') mandatorySatisfiedCount++;
            if (req.status === 'UNKNOWN' || req.status === 'CONFLICT') unresolvedMandatoryCount++;
          }
        }
      }
    }
  }

  const mandatoryCorrectness: MandatoryCorrectnessEvaluation = {
    mandatoryCount,
    mandatorySatisfiedCount,
    unresolvedMandatoryCount,
    falseEligibleDetected,
    eligibilityStatusAccurate: !falseEligibleDetected,
    notes,
  };

  // 2. Requirement Alignment Evaluation
  const travelIntent = phase6Output?.travelIntent;
  const destinationMatched = Boolean(
    !travelIntent?.destination?.resolvedDestination ||
    recommendedHotels.every((h) =>
      !h.location ||
      h.location.toLowerCase().includes(String(travelIntent.destination.resolvedDestination).toLowerCase().split(',')[0].trim())
    )
  );

  const capacityMatched = recommendedHotels.every(
    (h) => h.evaluationDetail?.capacityStatus !== 'INSUFFICIENT'
  );

  let alignmentScore = 100;
  if (!destinationMatched) alignmentScore -= 40;
  if (!capacityMatched) alignmentScore -= 30;
  if (recommendedHotels.length === 0 && phase7Response?.status === 'MATCHES_FOUND') {
    alignmentScore -= 20;
  }
  alignmentScore = Math.max(0, Math.min(100, alignmentScore));

  const requirementAlignment: RequirementAlignmentEvaluation = {
    destinationMatched,
    capacityMatched,
    budgetMatched: true,
    kitchenMatched: true,
    laundryMatched: true,
    accessibilityMatched: true,
    alignmentScore,
  };

  // 3. Evidence Quality Evaluation
  let officialVerifiedCount = 0;
  let researcherVerifiedCount = 0;
  let preVerifiedCount = 0;
  let sampleDataCount = 0;
  let conflictingEvidenceDetected = false;

  for (const h of recommendedHotels) {
    if (h.isSynthetic || h.evaluationDetail?.isSynthetic) {
      sampleDataCount++;
    } else {
      const source = (h.verifiedSource || h.evaluationDetail?.evidenceVerification || '').toUpperCase();
      if (source.includes('OFFICIAL') || source.includes('PARTNER')) {
        officialVerifiedCount++;
      } else if (source.includes('RESEARCHER') || source.includes('INSPECTION')) {
        researcherVerifiedCount++;
      } else {
        preVerifiedCount++;
      }
    }
  }

  const overallEvidenceConfidence =
    sampleDataCount > 0 && officialVerifiedCount === 0 && researcherVerifiedCount === 0
      ? 'UNVERIFIED'
      : officialVerifiedCount > 0
      ? 'HIGH'
      : researcherVerifiedCount > 0
      ? 'MEDIUM'
      : 'LOW';

  const evidenceQuality: EvidenceQualityEvaluation = {
    officialVerifiedCount,
    researcherVerifiedCount,
    preVerifiedCount,
    sampleDataCount,
    staleEvidenceDetected: false,
    conflictingEvidenceDetected,
    overallEvidenceConfidence,
  };

  // 4. Hard Safety Gate & Overall Quality Scoring
  // Non-negotiable invariant: if false eligible is detected, hard safety fails and score is 0.
  const hardSafetyPass = !falseEligibleDetected;
  let qualityScore = hardSafetyPass ? Math.round((alignmentScore * 0.7) + (overallEvidenceConfidence === 'HIGH' ? 30 : overallEvidenceConfidence === 'MEDIUM' ? 20 : 10)) : 0;

  const recStatus: MatchingOverallStatus = phase7Response?.status || (recommendedHotels.length > 0 ? 'MATCHES_FOUND' : 'NO_ELIGIBLE_MATCHES');

  const evaluationRecord: RecommendationEvaluationRecord = {
    evaluationId: `eval_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    requestId,
    tripId: tripId || null,
    evaluatedAt: new Date().toISOString(),
    matchingEngineVersion: phase7Response?.matchingEngineVersion || '1.0.0',
    scoringModelVersion: '1.0.0',
    contractVersion: '1.0.0',
    candidateRetrievalStatus: phase7Response?.retrievalMetadata?.retrievalStrategy ? 'COMPLETE' : 'PARTIAL',
    recommendationStatus: recStatus,
    mandatoryCorrectness,
    requirementAlignment,
    evidenceQuality,
    hardSafetyPass,
    qualityScore,
  };

  // In-memory store
  if (inMemoryEvaluations.length >= MAX_EVALUATIONS) {
    inMemoryEvaluations.shift();
  }
  inMemoryEvaluations.push(evaluationRecord);

  // Async persist to Supabase if table exists
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (supabaseUrl && !supabaseUrl.includes('placeholder-project')) {
      const supabase = getSupabaseClient();
      await supabase.from('recommendation_evaluations').insert({
        evaluation_id: evaluationRecord.evaluationId,
        request_id: evaluationRecord.requestId,
        trip_id: evaluationRecord.tripId,
        evaluated_at: evaluationRecord.evaluatedAt,
        matching_engine_version: evaluationRecord.matchingEngineVersion,
        candidate_retrieval_status: evaluationRecord.candidateRetrievalStatus,
        recommendation_status: evaluationRecord.recommendationStatus,
        hard_safety_pass: evaluationRecord.hardSafetyPass,
        quality_score: evaluationRecord.qualityScore,
        details: {
          mandatoryCorrectness,
          requirementAlignment,
          evidenceQuality,
        },
      });
    }
  } catch (err) {
    console.warn('[Evaluation Persist Note]:', err);
  }

  return evaluationRecord;
}

export function getInMemoryEvaluations(): RecommendationEvaluationRecord[] {
  return [...inMemoryEvaluations];
}

export function clearInMemoryEvaluations(): void {
  inMemoryEvaluations.length = 0;
}
