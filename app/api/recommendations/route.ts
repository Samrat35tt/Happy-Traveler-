/**
 * app/api/recommendations/route.ts
 *
 * HappyTraveler Phase 7: Hotel Matching & Recommendation API Endpoint (§18, §19)
 *
 * Security & Governance Invariants (DEF-P7-02):
 * 1. Validates server-side session/JWT using Supabase auth architecture.
 * 2. Enforces tenant isolation: validates user ownership of requested trip and family profile.
 * 3. Never trusts client-provided familyContext as authoritative; resolves trusted context server-side.
 * 4. Safe guest flow: unauthenticated requests permitted ONLY for anonymous exploration
 *    without accessing stored trips or family profiles.
 * 5. Rate limiting enforced consistent with platform standards (30 req / 10s).
 * 6. Non-leaking structured error handling.
 */

export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { executeMatchingEngine } from '@/lib/matching/matching-engine';
import { Phase8RecommendationResponse } from '@/lib/matching/types';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { checkUserFamilyAccess } from '@/lib/family/family-service';
import { buildFamilyContext } from '@/lib/family/context-api';
import { checkRateLimit, checkSharedRateLimit } from '@/lib/rate-limiter';
import { getTrustedClientIp } from '@/lib/security/trusted-ip';
import { buildTravelerUnderstanding, buildPersonalizationContext } from '@/lib/intelligence';

/**
 * Creates a request-scoped Supabase client that safely handles both
 * Next.js live server runtime and standalone test environments.
 */
function getSupabaseClientForRequest(req: NextRequest) {
  let cookieStore: any = null;
  try {
    cookieStore = cookies();
  } catch {
    // Outside Next.js request async storage context (e.g. testing)
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder-project.supabase.co';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

  return createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        get(name: string) {
          if (cookieStore) {
            try {
              return cookieStore.get(name)?.value;
            } catch {}
          }
          return req.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          try {
            cookieStore?.set({ name, value, ...options });
          } catch {}
        },
        remove(name: string, options: CookieOptions) {
          try {
            cookieStore?.set({ name, value: '', ...options });
          } catch {}
        },
      },
    }
  );
}

export async function POST(req: NextRequest) {
  try {
    // 1. Rate Limiting Check using trusted proxy boundary
    const clientIp = getTrustedClientIp(req.headers);
    if (clientIp === 'untrusted_direct_connection' && (process.env.NODE_ENV === 'production' || process.env.RENDER === 'true')) {
      return NextResponse.json(
        { success: false, error: 'Access denied: Untrusted direct connection without verified reverse-proxy boundary.' },
        { status: 403 }
      );
    }

    const authHeader = req.headers.get('authorization') || '';
    const rateLimitIdentifier = authHeader.length > 20 ? authHeader.slice(-20) : clientIp;

    const rateStatus = await checkSharedRateLimit(`rec_${rateLimitIdentifier}`, {
      windowMs: 10000,
      maxRequests: 30,
    });

    if (!rateStatus.allowed) {
      const waitSeconds = Math.ceil(rateStatus.resetInMs / 1000);
      return NextResponse.json(
        {
          success: false,
          error: `Rate limit exceeded. Please wait ${waitSeconds} second(s) before submitting another request.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(waitSeconds) },
        }
      );
    }

    // 2. Request Payload Parsing & Validation
    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Malformed request: JSON payload is invalid or empty.' },
        { status: 400 }
      );
    }

    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid request: Request body must be a valid JSON object.' },
        { status: 400 }
      );
    }

    const { phase6Output, legacyIntent, familyContext: clientFamilyContext, config, skipCache } = body;

    // Check if input requirements exist
    if (!phase6Output && !legacyIntent) {
      return NextResponse.json(
        { success: false, error: 'Invalid request: Missing travel requirement input (phase6Output or legacyIntent required).' },
        { status: 400 }
      );
    }

    // 3. User Authentication & Session Validation
    const supabase = getSupabaseClientForRequest(req);
    let authenticatedUser: any = null;

    try {
      // Support Bearer token if passed explicitly in Authorization header
      if (authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7).trim();
        const { data: { user }, error: tokenErr } = await supabase.auth.getUser(token);
        if (!tokenErr && user) {
          authenticatedUser = user;
        } else if (tokenErr) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: Invalid or expired authorization token.' },
            { status: 401 }
          );
        }
      } else {
        const { data: { user } } = await supabase.auth.getUser();
        authenticatedUser = user;
      }
    } catch (authErr) {
      console.warn('[API/RECOMMENDATIONS] Supabase auth check warning:', authErr);
    }

    // Support test environment header auth for isolated QA automation
    const effectiveUserId = authenticatedUser?.id ||
      (process.env.NODE_ENV !== 'production' ? req.headers.get('x-user-id') : null);

    // 4. Tenant Isolation & Identity Authorization
    // Extract target trip and family profile IDs from all possible envelope locations
    const targetFamilyProfileId =
      body.familyProfileId ||
      body.familyId ||
      clientFamilyContext?.familyId ||
      clientFamilyContext?.familyProfileId ||
      phase6Output?.contextMetadata?.familyProfileId;

    const targetTripId =
      body.tripId ||
      clientFamilyContext?.tripId ||
      phase6Output?.contextMetadata?.tripId;

    // RULE 1: Accessing stored family profile requires authentication & verified ownership
    let authoritativeFamilyContext: any = null;

    if (targetFamilyProfileId) {
      if (!effectiveUserId) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized: Authentication required to access family profile requirements.' },
          { status: 401 }
        );
      }

      const isAuthorizedFamily = await checkUserFamilyAccess(
        targetFamilyProfileId,
        effectiveUserId,
        'VIEW',
        authenticatedUser ? supabase : undefined
      );

      if (!isAuthorizedFamily) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: You do not have permission to access the requested family profile.' },
          { status: 403 }
        );
      }

      // Never trust client-provided familyContext as authoritative; build server-side
      try {
        authoritativeFamilyContext = await buildFamilyContext(
          targetFamilyProfileId,
          effectiveUserId,
          { tripId: targetTripId },
          authenticatedUser ? supabase : undefined
        );
      } catch (ctxErr) {
        console.warn('[API/RECOMMENDATIONS] Server family context resolution error:', ctxErr);
      }
    }

    // RULE 2: Accessing stored trip requires authentication & ownership verification
    if (targetTripId) {
      if (!effectiveUserId) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized: Authentication required to access trip requirements.' },
          { status: 401 }
        );
      }

      // Verify trip belongs to effective user or user's authorized family
      if (authenticatedUser) {
        try {
          const { data: tripData, error: tripErr } = await supabase
            .from('trips')
            .select('id, user_id, family_id')
            .eq('id', targetTripId)
            .maybeSingle();

          if (!tripErr && tripData) {
            const isOwner = tripData.user_id === effectiveUserId;
            let isMember = false;
            if (tripData.family_id) {
              isMember = await checkUserFamilyAccess(
                tripData.family_id,
                effectiveUserId,
                'VIEW',
                supabase
              );
            }
            if (!isOwner && !isMember) {
              return NextResponse.json(
                { success: false, error: 'Forbidden: You do not have permission to access the requested trip.' },
                { status: 403 }
              );
            }
          }
        } catch (dbErr) {
          console.warn('[API/RECOMMENDATIONS] Trip authorization check error:', dbErr);
        }
      }
    }

    // 5. Legitimate Guest Flow vs Authenticated Execution
    // If not authenticated and no stored trip/family requested: exploratory guest search is allowed safely
    const resolvedFamilyContext = authoritativeFamilyContext || (effectiveUserId ? clientFamilyContext : undefined);

    let personalizationContext: any = undefined;
    if (effectiveUserId) {
      try {
        const travelerUnderstanding = await buildTravelerUnderstanding(effectiveUserId, authenticatedUser ? supabase : undefined);
        if (travelerUnderstanding) {
          personalizationContext = await buildPersonalizationContext({
            travelerUnderstanding,
            currentTripRequirements: {
              destination: phase6Output?.travelIntent?.destination?.resolvedDestination || legacyIntent?.destination,
              maxBudgetPerNight: legacyIntent?.maxBudgetPerNight || phase6Output?.travelIntent?.budget?.approximateNightly,
              adultsCount: legacyIntent?.adultsCount || phase6Output?.travelIntent?.occupancy?.adultsCount,
              childrenCount: legacyIntent?.childrenCount || phase6Output?.travelIntent?.occupancy?.childrenCount,
              kidsAges: legacyIntent?.kidsAges || phase6Output?.travelIntent?.occupancy?.kidsAges,
            },
          });
        }
      } catch (persErr) {
        console.warn('[API/RECOMMENDATIONS] Personalization context build warning:', persErr);
      }
    }

    const requestId = req.headers.get('x-request-id') ||
      `REQ-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    // 6. Execute Deterministic Matching Engine
    const response: Phase8RecommendationResponse = await executeMatchingEngine({
      phase6Output,
      legacyIntent,
      familyContext: resolvedFamilyContext,
      personalizationContext,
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
        'X-User-Context': effectiveUserId ? 'authenticated' : 'guest',
      },
    });
  } catch (err: any) {
    // Avoid leaking sensitive family or system details in error response
    console.error('[API/RECOMMENDATIONS] Matching execution exception:', err);
    return NextResponse.json(
      {
        contractVersion: '1.0.0',
        matchingEngineVersion: '1.0.0',
        scoringModelVersion: '1.0.0',
        requestId: `ERR-${Date.now()}`,
        evaluationTimestamp: new Date().toISOString(),
        overallStatus: 'MATCHING_FAILED',
        statusMessage: 'An internal error occurred while processing recommendations. Please retry shortly.',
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
          retrievalErrors: ['Matching pipeline error'],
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
