/**
 * app/api/recommendations/route.ts
 *
 * HappyTraveler Phase 7: Hotel Matching & Recommendation API Endpoint (§18, §19)
 *
 * Consumes:
 * - Phase 6 Structured Travel Requirements OR legacy ParsedTripIntent
 * - Optional Family Profile Context
 *
 * Returns:
 * - Versioned Phase 8 Recommendation Response Contract
 */

import { NextRequest, NextResponse } from 'next/server';
import { executeMatchingEngine } from '@/lib/matching/matching-engine';
import { Phase8RecommendationResponse } from '@/lib/matching/types';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { phase6Output, legacyIntent, familyContext, config, skipCache } = body;

    const requestId = req.headers.get('x-request-id') || `REQ-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    const response: Phase8RecommendationResponse = await executeMatchingEngine({
      phase6Output,
      legacyIntent,
      familyContext,
      requestId,
      config,
      skipCache: Boolean(skipCache),
    });

    return NextResponse.json(response, {
      status: 200,
      headers: {
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
        'X-Matching-Engine-Version': response.matchingEngineVersion,
        'X-Scoring-Model-Version': response.scoringModelVersion,
      },
    });
  } catch (err: any) {
    console.error('[API/RECOMMENDATIONS] Unhandled matching error:', err);
    return NextResponse.json(
      {
        contractVersion: '1.0.0',
        matchingEngineVersion: '1.0.0',
        scoringModelVersion: '1.0.0',
        requestId: `ERR-${Date.now()}`,
        evaluationTimestamp: new Date().toISOString(),
        overallStatus: 'MATCHING_FAILED',
        statusMessage: 'An unexpected internal error occurred while processing recommendations.',
        retrievalMetadata: {
          totalCatalogCandidates: 0,
          candidatesRetrieved: 0,
          candidatesDeduplicated: 0,
          candidatesExcludedByFilter: 0,
          retrievalStrategy: 'STRUCTURED_SQL',
          searchScope: 'None',
          isTruncated: false,
          retrievalStatus: 'INCOMPLETE',
          retrievalLatencyMs: 0,
          retrievalErrors: [err.message || 'Unknown server error'],
        },
        results: {
          eligibleRecommendations: [],
          needsVerification: [],
          ineligibleCandidatesCount: 0,
        },
        telemetry: {
          candidateRetrievalLatencyMs: 0,
          eligibilityEvaluationLatencyMs: 0,
          scoringLatencyMs: 0,
          explanationGenerationLatencyMs: 0,
          totalLatencyMs: 0,
          candidatesEvaluatedCount: 0,
          eligibleCount: 0,
          needsVerificationCount: 0,
          ineligibleCount: 0,
        },
      },
      { status: 500 }
    );
  }
}
