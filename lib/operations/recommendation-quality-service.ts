/**
-- ==============================================================================
-- lib/operations/recommendation-quality-service.ts
-- Phase 11: Module 4 — Recommendation Quality & Search Relevance Tracking
-- ==============================================================================
*/

import { getInMemoryEvaluations } from '@/lib/intelligence/recommendation-evaluator';
import { getInMemoryEvents } from '@/lib/intelligence/analytics-engine';
import { RecommendationQualityMetrics, MetricConfidenceStatus } from './types';

export const EVALUATION_THRESHOLD_REQUIRED = 10;

/**
 * Audit recommendation quality and search relevance
 * Strictly enforces INSUFFICIENT_DATA guard when evaluation sample < 10 (DEF-P10-04)
 */
export function getRecommendationQualityMetrics(windowDays = 30): RecommendationQualityMetrics {
  const evaluations = getInMemoryEvaluations();
  const events = getInMemoryEvents();

  const totalEvaluations = evaluations.length;
  const hasSufficientData = totalEvaluations >= EVALUATION_THRESHOLD_REQUIRED;
  const status: MetricConfidenceStatus = hasSufficientData ? 'CALCULATED' : 'INSUFFICIENT_DATA';

  let hardSafetyPassRate: number | null = null;
  let averageQualityScore: number | null = null;
  let zeroResultRatePercent: number | null = null;
  let clarificationTriggerRatePercent: number | null = null;

  if (hasSufficientData) {
    const safetyPassedCount = evaluations.filter((e) => e.hardSafetyPass).length;
    hardSafetyPassRate = Math.round((safetyPassedCount / totalEvaluations) * 10000) / 100;

    const totalScore = evaluations.reduce((acc, curr) => acc + (curr.qualityScore || 0), 0);
    averageQualityScore = Math.round((totalScore / totalEvaluations) * 100) / 100;

    const totalSearches = events.filter((e) => e.eventName === 'TRAVEL_SEARCH_STARTED').length;
    const emptyResults = events.filter((e) => e.eventName === 'RECOMMENDATION_RESULTS_EMPTY').length;
    zeroResultRatePercent = totalSearches > 0 ? Math.round((emptyResults / totalSearches) * 10000) / 100 : 0;

    const clarifications = events.filter((e) => e.eventName === 'CLARIFICATION_REQUESTED').length;
    clarificationTriggerRatePercent = totalSearches > 0 ? Math.round((clarifications / totalSearches) * 10000) / 100 : 0;
  }

  return {
    totalEvaluations,
    hardSafetyPassRate,
    hardSafetyStatus: status,
    averageQualityScore,
    averageQualityStatus: status,
    zeroResultRatePercent,
    zeroResultStatus: status,
    clarificationTriggerRatePercent,
    clarificationStatus: status,
    evaluationThresholdRequired: EVALUATION_THRESHOLD_REQUIRED,
    windowDays,
  };
}
