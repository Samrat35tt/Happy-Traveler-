export * from './rag-engine';

import { evaluateHotelRAG } from './rag-engine';
import { HotelRecord, ParsedTripIntent, RecommendedHotel } from './types';

/**
 * Safely evaluates and ranks an array of hotel records via RAG.
 * Invariant: Accepts empty array `[]` cleanly and returns `[]`.
 * Never injects mock or fallback hotels.
 */
export function scoreHotelsRAG(
  hotels: HotelRecord[],
  intent: ParsedTripIntent
): RecommendedHotel[] {
  if (!Array.isArray(hotels) || hotels.length === 0) {
    return [];
  }
  return hotels
    .filter((h): h is HotelRecord => Boolean(h && typeof h === 'object'))
    .map(hotel => {
      const evaluation = evaluateHotelRAG(hotel, intent);
      return {
        ...hotel,
        matchScore: evaluation.matchScore,
        dataCompleteness: evaluation.dataCompleteness,
        dataConfidence: evaluation.dataConfidence,
        scoreBreakdown: evaluation.scoreBreakdown,
        claimProvenance: evaluation.claimProvenance,
        matchReasons: evaluation.matchReasons,
        isSynthetic: evaluation.evaluationDetail.isSynthetic,
        evaluationDetail: evaluation.evaluationDetail,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}
