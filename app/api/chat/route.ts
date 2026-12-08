import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { runHappyTravelerEngine, recordHotelQueryHit } from '@/lib/engine/decision-engine';
import { createAdminClient } from '@/lib/supabase/admin';
import { consumeChatRateLimit } from '@/lib/intelligence/chat-rate-limit';
import { isIpBlacklisted, blacklistIp } from '@/lib/security/ip-jail';
import { inspectSecurityThreat } from '@/lib/engine/security-guard';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { buildTravelerUnderstanding, buildPersonalizationContext } from '@/lib/intelligence';
import { shouldIgnoreSavedFamilyContext, isNewTripReset, sliceHistoryAfterLastReset } from '@/lib/conversation-intelligence/context/context-resolver';
import { generateCanonicalRequestHash } from '@/lib/engine/chat-canonical-hash';
import {
  resolveConversationTurn,
  ensureCanonicalContext,
  adaptContextToCanonicalState,
} from '@/lib/conversation-intelligence';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  let isBengali = false;
  let idempotencyKey = '';
  let fencingToken = 1;
  let leaseToken = '';
  let isLeaseAcquired = false;
  let supabaseAdmin: ReturnType<typeof createAdminClient> | null = null;
  let userId: string | null = null;
  let currentStateVersion: number | null = null;
  let currentCanonicalState: any = null;
  let finalStateVersion: number | null = null;

  try {
    // 1. Identify Client IP & User Anchor
    // Vercel supplies these client-IP headers at the trusted edge. Never derive
    // a pre-authentication rate-limit identity from a caller-controlled auth token.
    const realIp = req.headers.get('x-real-ip');
    const forwardedFor = req.headers.get('x-forwarded-for');
    const clientIp = (realIp || forwardedFor?.split(',')[0] || '127.0.0.1').trim();
    const rateLimitIdentifier = clientIp;

    // 2. Automated IP Blacklist Check
    const blacklistStatus = isIpBlacklisted(clientIp);
    if (blacklistStatus.blacklisted) {
      return NextResponse.json(
        {
          success: false,
          error: `Security Warning: Your IP address is temporarily blocked due to excessive unacceptable activity. Remaining time: ${blacklistStatus.remainingMinutes} minute(s).`,
          reason: blacklistStatus.reason,
        },
        { status: 403 }
      );
    }

    // 3. Atomic distributed sliding-window rate limit (30 requests / rolling 10 seconds).
    // Hash the identifier before storing it; raw IPs or authorization material never enter the table.
    const rateLimitKey = crypto.createHash('sha256').update(rateLimitIdentifier).digest('hex');
    let rateStatus: Awaited<ReturnType<typeof consumeChatRateLimit>>;
    try {
      rateStatus = await consumeChatRateLimit(rateLimitKey);
    } catch (rateLimitError) {
      console.error('[Chat Rate Limit Store Error]:', rateLimitError);
      return NextResponse.json(
        {
          success: false,
          error: 'The service is temporarily unavailable while security checks are being verified. Please try again shortly.',
          code: 'RATE_LIMIT_STORE_UNAVAILABLE',
        },
        { status: 503, headers: { 'Retry-After': '5' } }
      );
    }

    if (!rateStatus.allowed) {
      const waitSeconds = Math.max(1, Math.ceil(rateStatus.resetInMs / 1000));

      return NextResponse.json(
        {
          success: false,
          error: `Rate limit exceeded. You can perform up to 30 queries per 10 seconds. Please wait ${waitSeconds} second(s).`,
          retryAfterSeconds: waitSeconds,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(waitSeconds),
            'X-RateLimit-Limit': '30',
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(rateStatus.resetInMs),
          },
        }
      );
    }

    // 4. Parse Request Payload
    const body = await req.json();
    const {
      message,
      familyMembers,
      conversationHistory,
      destination,
      homeLocation,
      travelStyle,
      canonicalState,
      userPreferences,
      savedHotels,
      upcomingTrips,
    } = body;
    if (canonicalState && typeof canonicalState === 'object') {
      currentCanonicalState = canonicalState;
    }

    const trimmedMessage = typeof message === 'string' ? message.trim() : '';
    isBengali = /[\u0980-\u09FF]/.test(trimmedMessage);

    // Handle empty or whitespace message gracefully
    if (!trimmedMessage) {
      return NextResponse.json({
        success: true,
        data: {
          reply: isBengali ? 'আমি আছি! আমি আপনাকে কীভাবে সাহায্য করতে পারি?' : "I'm here! What would you like help with?",
          recommendedHotels: [],
          followUpSuggestions: isBengali
            ? ['পারিবারিক হোটেল খুঁজুন', 'গন্তব্যের পরামর্শ']
            : ['Find family resorts in Orlando', 'Explore San Diego beach hotels', 'Traveling with a baby'],
          parsedIntent: {
            destination: null,
            kidsAges: [],
            requiresInfantCare: false,
            requiresConnectingRooms: false,
            keyAmenities: [],
            summaryOfIntent: '',
            preferredCategory: null,
          },
          classification: 'EMPTY_OR_MEANINGLESS',
          decision: 'NO_ACTION',
        },
      });
    }

    // 5. Adversarial Threat & Prompt Injection Inspection
    const threatCheck = inspectSecurityThreat(trimmedMessage);
    if (!threatCheck.isSafe) {
      blacklistIp(clientIp, `Malicious security exploit attempt: ${threatCheck.threatType}`, 60);

      return NextResponse.json(
        {
          success: false,
          error: isBengali
            ? 'নিরাপত্তা নীতি লঙ্ঘন! আপনার প্রেরিত মেসেজে ক্ষতিকর বা অননুমোদিত কোড/প্রম্পট চিহ্নিত হয়েছে।'
            : 'Security policy violation: Harmful or unauthorized code/prompt injection pattern detected.',
          securityViolation: true,
        },
        { status: 403 }
      );
    }

    // 6. Identity Resolution: Strict Authenticated User Only (Guest Flow Prohibited)
    const { user: authenticatedUser, supabase: userSupabase } = await getAuthenticatedUser(req);

    if (!authenticatedUser?.id) {
      return NextResponse.json(
        {
          success: false,
          error: isBengali
            ? 'অননুমোদিত অ্যাক্সেস! চ্যাট ব্যবহার করতে অনুগ্রহ করে লগইন বা রেজিস্ট্রেশন করুন।'
            : 'Unauthorized: Authentication required. Please log in or register to use HappyTraveler.',
        },
        { status: 401 }
      );
    }

    userId = authenticatedUser.id;
    if (await isUserSuspended(authenticatedUser.id)) {
      return NextResponse.json(
        {
          success: false,
          error: isBengali
            ? 'আপনার অ্যাকাউন্ট স্থগিত করা হয়েছে। অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।'
            : 'This account is suspended. Please connect to support.',
          isSuspended: true,
        },
        { status: 403 }
      );
    }

    // 7. Parse & Validate Session & Message UUIDs
    const sessionId = (typeof body.sessionId === 'string' && UUID_REGEX.test(body.sessionId))
      ? body.sessionId
      : crypto.randomUUID();

    idempotencyKey = (typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim())
      ? body.idempotencyKey.trim()
      : crypto.randomUUID();

    const userMessageId = (typeof body.userMessageId === 'string' && UUID_REGEX.test(body.userMessageId))
      ? body.userMessageId
      : crypto.randomUUID();

    const assistantMessageId = (typeof body.assistantMessageId === 'string' && UUID_REGEX.test(body.assistantMessageId))
      ? body.assistantMessageId
      : crypto.randomUUID();

    // 8. Traveler Understanding & Personalization Context
    // Explicit user opt-out or an active new-trip reset takes precedence over saved family profile/preferences.
    const explicitOptOutThisTurn = shouldIgnoreSavedFamilyContext(trimmedMessage) || isNewTripReset(trimmedMessage);
    const ignoreSavedFamilyContext = explicitOptOutThisTurn || Boolean(currentCanonicalState?.suppress_saved_profile);
    if (explicitOptOutThisTurn) currentCanonicalState = null;
    const effectiveHistory = sliceHistoryAfterLastReset(Array.isArray(conversationHistory) ? conversationHistory : []);
    let resolvedFamilyMembers = ignoreSavedFamilyContext ? [] : (Array.isArray(familyMembers) ? familyMembers : []);
    let resolvedTravelStyle = travelStyle;
    let resolvedHomeLocation = homeLocation;
    let resolvedUserPreferences = ignoreSavedFamilyContext ? undefined : userPreferences;
    let personalizationContext: any = undefined;

    if (authenticatedUser?.id && !ignoreSavedFamilyContext) {
      try {
        const travelerUnderstanding = await buildTravelerUnderstanding(authenticatedUser.id, userSupabase);
        if (travelerUnderstanding) {
          if (resolvedFamilyMembers.length === 0 && travelerUnderstanding.familyContext.travelers.length > 0) {
            resolvedFamilyMembers = travelerUnderstanding.familyContext.travelers.map((m: any) => ({
              id: m.id,
              name: m.name,
              relationship: m.relationship,
              category: m.category,
              age: m.age ?? undefined,
              accommodationRequirements: m.accommodationRequirements,
              accessibilityRequirements: m.accessibilityRequirements,
            }));
          }
          if (!resolvedTravelStyle && travelerUnderstanding.primaryTraveler.travelStyle.value) {
            resolvedTravelStyle = travelerUnderstanding.primaryTraveler.travelStyle.value;
          }
          if (!resolvedHomeLocation && travelerUnderstanding.primaryTraveler.homeLocation) {
            resolvedHomeLocation = travelerUnderstanding.primaryTraveler.homeLocation;
          }
          if (!resolvedUserPreferences) {
            const rfPrefs = travelerUnderstanding.familyContext.reusableFamilyPreferences;
            const accReqs = travelerUnderstanding.primaryTraveler.accessibilityRequirements?.value || [];
            resolvedUserPreferences = {
              kitchenPreference: rfPrefs.kitchen?.value !== 'none' ? rfPrefs.kitchen?.value : undefined,
              laundryPreference: rfPrefs.laundry?.value !== 'none' ? rfPrefs.laundry?.value : undefined,
              requiresKidsClub: rfPrefs.kidsClub?.isMandatory ? true : undefined,
              requiresInfantCare: rfPrefs.infantCare?.isMandatory ? true : undefined,
              requiresConnectingRooms: rfPrefs.connectingRooms?.isMandatory ? true : undefined,
              requiresPool: rfPrefs.swimmingPool?.isMandatory ? true : undefined,
              accessibilityNeeds: accReqs.length > 0 ? accReqs : undefined,
              prefLevels: {
                kitchen: rfPrefs.kitchen?.isMandatory ? 'MANDATORY' : undefined,
                laundry: rfPrefs.laundry?.isMandatory ? 'MANDATORY' : undefined,
                kidsClub: rfPrefs.kidsClub?.isMandatory ? 'MANDATORY' : undefined,
                infantCare: rfPrefs.infantCare?.isMandatory ? 'MANDATORY' : undefined,
                connectingRooms: rfPrefs.connectingRooms?.isMandatory ? 'MANDATORY' : undefined,
                pool: rfPrefs.swimmingPool?.isMandatory ? 'MANDATORY' : undefined,
              },
            };
          }

          personalizationContext = await buildPersonalizationContext({
            travelerUnderstanding,
            currentTripMessage: threatCheck.sanitizedMessage || trimmedMessage,
            currentTripRequirements: {
              destination: typeof destination === 'string' ? destination : undefined,
            },
          });
        }
      } catch (persErr) {
        console.warn('[Chat Personalization Context Build Note]:', persErr);
      }
    }

    // 9. Server-Generated Canonical Request Hash
    const canonicalRequestHash = generateCanonicalRequestHash({
      message: threatCheck.sanitizedMessage || trimmedMessage,
      destination: typeof destination === 'string' ? destination : undefined,
      travelStyle: resolvedTravelStyle,
      familyMembers: resolvedFamilyMembers,
    });

    // 10. Database Lease Acquisition & Turn Idempotency
    supabaseAdmin = createAdminClient();
    const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

    if (!isPlaceholder && supabaseAdmin) {
      const defaultTitle = typeof body.sessionTitle === 'string' && body.sessionTitle.trim()
        ? body.sessionTitle.trim()
        : (typeof destination === 'string' && destination.trim() ? `${destination.trim()} Trip Discussion` : 'Family Trip Discussion');

      const { data: leaseData, error: leaseErr } = await supabaseAdmin.rpc('acquire_chat_turn_lease', {
        p_session_id: sessionId,
        p_user_id: userId,
        p_guest_id: null,
        p_idempotency_key: idempotencyKey,
        p_request_hash: canonicalRequestHash,
        p_lease_duration_ms: 30000,
        p_hard_deadline_ms: 120000,
        p_default_title: defaultTitle,
      });

      if (leaseErr) {
        console.warn('[Chat Lease RPC Note]:', leaseErr.message);
        const isConflict = leaseErr.code === '409' || (typeof leaseErr.message === 'string' && leaseErr.message.includes('CONFLICT'));
        if (isConflict) {
          return NextResponse.json(
            {
              success: false,
              error: 'Turn is currently being processed by another active worker. Please wait.',
              code: 'CONCURRENT_CONFLICT',
            },
            { status: 409 }
          );
        }
      } else if (leaseData) {
        // Idempotency: Replay completed turn without re-running engine
        if (leaseData.status === 'COMPLETED_REPLAY') {
          const replayResponse = NextResponse.json({
            success: true,
            data: leaseData.response_payload,
            sessionId,
            idempotencyKey,
            stateVersion: leaseData.state_version ?? 0,
            replayed: true,
            rateLimit: {
              remaining: Math.max(0, 30 - rateStatus.count),
              limit: 30,
              windowSeconds: 10,
            },
          });
          return replayResponse;
        }

        if (leaseData.status === 'IN_FLIGHT') {
          return NextResponse.json(
            { success: false, error: 'Turn is currently being processed by another active worker. Please wait.' },
            { status: 409 }
          );
        }

        if (leaseData.status === 'ERROR') {
          const errMsg = leaseData.error || 'Failed to acquire lease';
          const status = errMsg.includes('MISMATCHED_REQUEST_HASH') ? 400
            : errMsg.includes('UNAUTHORIZED') ? 403
            : errMsg.includes('MIGRATING') ? 409
            : 400;
          return NextResponse.json({ success: false, error: errMsg }, { status });
        }

        if (leaseData.status === 'LEASE_ACQUIRED') {
          fencingToken = leaseData.fencing_token;
          leaseToken = leaseData.lease_token;
          isLeaseAcquired = true;
          currentStateVersion = typeof leaseData.state_version === 'number' ? leaseData.state_version : 0;
          // An explicit fresh-context instruction must not inherit stale canonical state from a reused session.
          currentCanonicalState = ignoreSavedFamilyContext ? null : (leaseData.canonical_state || canonicalState || null);
        }

        if (leaseData.status === 'LEASE_ACQUISITION_FAILED' && !leaseErr) {
          console.warn('[Chat Lease Note]: Database lease could not be established; falling back to in-memory processing.');
        }
      }
    }

    // 10b. Authoritative Phase 2: Understanding & Context Layer
    const messageToProcess = threatCheck.sanitizedMessage || trimmedMessage;
    const existingPhase2Context = ensureCanonicalContext(currentCanonicalState, sessionId);
    const resolvedTurnContext = resolveConversationTurn({
      conversationId: sessionId,
      turnId: idempotencyKey,
      userMessage: messageToProcess,
      existingContext: existingPhase2Context,
      conversationHistory: effectiveHistory,
      sourceMessageId: userMessageId,
    });
    const authoritativeCanonicalState = adaptContextToCanonicalState(resolvedTurnContext);

    // 11. Execute Decision Engine with Authoritative Canonical State
    const result = await runHappyTravelerEngine(messageToProcess, {
      familyMembers: resolvedFamilyMembers,
      homeLocation: resolvedHomeLocation,
      travelStyle: resolvedTravelStyle,
      conversationHistory: effectiveHistory,
      destination: resolvedTurnContext.context.destination?.value || (typeof destination === 'string' ? destination : undefined),
      personalizationContext,
      userId: authenticatedUser?.id,
      canonicalState: authoritativeCanonicalState,
      sessionId,
      userPreferences: resolvedUserPreferences,
      savedHotels,
      upcomingTrips,
    });

    // Clean markdown asterisks
    if (result && typeof result.reply === 'string') {
      result.reply = result.reply.replace(/\*\*/g, '');
    }

    // Safe environment-gated conversation diagnostics (PART 15)
    if (process.env.DEBUG_CONVERSATION_INTELLIGENCE === 'true') {
      const activeCount = Object.keys(authoritativeCanonicalState?.active_requirements || {}).length;
      const removedCount = Object.keys(authoritativeCanonicalState?.removed_requirements || {}).length;
      console.log(JSON.stringify({
        tag: '[TurnDiagnostics]',
        session_id: sessionId,
        turn_id: idempotencyKey,
        input_classification: result.classification,
        is_search_authorized: Boolean(result.recommendedHotels && result.recommendedHotels.length > 0),
        hotel_retrieval_triggered: Boolean(result.recommendedHotels && result.recommendedHotels.length > 0),
        active_requirements_count: activeCount,
        removed_requirements_count: removedCount,
      }));
    }

    // 12. Atomic Server-Side Persistence: Commit Turn
    if (isLeaseAcquired && supabaseAdmin) {
      const commitTitle = typeof body.sessionTitle === 'string' && body.sessionTitle.trim()
        ? body.sessionTitle.trim()
        : (result.parsedIntent?.destination ? `${result.parsedIntent.destination} Trip Discussion` : 'Family Trip Discussion');

      const { data: commitResult, error: commitErr } = await supabaseAdmin.rpc('commit_chat_turn', {
        p_session_id: sessionId,
        p_idempotency_key: idempotencyKey,
        p_fencing_token: fencingToken,
        p_lease_token: leaseToken,
        p_user_id: userId,
        p_guest_id: null,
        p_user_message: {
          id: userMessageId,
          content: trimmedMessage,
          created_at: new Date().toISOString(),
        },
        p_assistant_message: {
          id: assistantMessageId,
          content: result.reply,
          hotels_payload: {
            horizontalHotels: result.recommendedHotels || [],
            potentialMatches: result.potentialMatches || [],
            phase6Output: result.phase6Output || result.parsedIntent || null,
            phase7Response: result.classification || null,
            responseType: result.responseType || result.decision || 'GENERAL_MESSAGE',
            comparison: result.comparison || null,
            noMatchDetails: result.noMatchDetails || null,
            canonicalState: result.canonicalState || authoritativeCanonicalState,
            parsedIntent: result.parsedIntent || null,
          },
          created_at: new Date().toISOString(),
        },
        p_response_data: result,
        p_session_title: commitTitle,
        p_canonical_state: result.canonicalState || authoritativeCanonicalState,
        p_expected_state_version: currentStateVersion,
      });

      if (commitErr || commitResult?.status === 'ERROR') {
        const errorDetail = commitErr?.message || commitResult?.error || 'COMMIT_FAILED';
        console.error('[Chat Turn Commit Error]:', errorDetail);
        const isConflict = errorDetail.includes('CONFLICT') || errorDetail.includes('FENCING') || errorDetail.includes('LEASE') || errorDetail.includes('STATE_VERSION');
        return NextResponse.json(
          {
            success: false,
            error: `Failed to commit conversation turn: ${errorDetail}`,
            code: errorDetail,
          },
          { status: isConflict ? 409 : 500 }
        );
      }

      if (typeof commitResult?.state_version === 'number') {
        finalStateVersion = commitResult.state_version;
      } else {
        const errDetail = commitResult?.error || 'PERSISTENCE_STATE_VERSION_MISSING';
        console.error('[Chat Turn Commit Error]: Missing state_version after commit:', errDetail);
        return NextResponse.json(
          {
            success: false,
            error: `Failed to confirm state version after turn commit: ${errDetail}`,
            code: 'PERSISTENCE_STATE_VERSION_MISSING',
          },
          { status: 500 }
        );
      }
    }

    // 13. Query Hit Analytics
    try {
      if (Array.isArray(result.recommendedHotels)) {
        for (const rh of result.recommendedHotels) {
          if (rh.id) recordHotelQueryHit(rh.id);
        }
      }

      if (!isPlaceholder && supabaseAdmin) {
        const destinationTerm = result.parsedIntent?.destination || (typeof destination === 'string' ? destination : 'Orlando, FL');
        const resultsCount = Array.isArray(result.recommendedHotels) ? result.recommendedHotels.length : 0;
        const verifiedUserId = authenticatedUser?.id || null;

        Promise.resolve(
          supabaseAdmin.from('search_queries').insert({
            query_text: trimmedMessage,
            destination: destinationTerm,
            results_count: resultsCount,
            user_id: verifiedUserId,
            session_id: sessionId,
          })
        )
          .then(async () => {
            if (Array.isArray(result.recommendedHotels)) {
              for (const rh of result.recommendedHotels) {
                if (!rh.id) continue;
                await supabaseAdmin!.rpc('increment_hotel_queries_count', { hotel_id: rh.id });
              }
            }
          })
          .catch((err: any) => console.warn('[Analytics query logging note]:', err));
      }
    } catch (logErr) {
      console.warn('[Analytics execution note]:', logErr);
    }

    // 14. Structured Response
    const response = NextResponse.json({
      success: true,
      data: result,
      sessionId,
      userMessageId,
      assistantMessageId,
      idempotencyKey,
      stateVersion: finalStateVersion ?? (currentStateVersion !== null ? currentStateVersion + 1 : undefined),
      rateLimit: {
        remaining: Math.max(0, 30 - rateStatus.count),
        limit: 30,
        windowSeconds: 10,
      },
    });

    return response;
  } catch (error: any) {
    console.error('[Secure Chat API Error]:', error);

    // Record failure in database if lease was acquired
    if (isLeaseAcquired && supabaseAdmin && idempotencyKey && leaseToken) {
      try {
        await supabaseAdmin.rpc('record_chat_turn_failure', {
          p_idempotency_key: idempotencyKey,
          p_fencing_token: fencingToken,
          p_lease_token: leaseToken,
          p_error_message: error.message || 'Server execution error',
        });
      } catch (recErr) {
        console.warn('[Failure Record Note]:', recErr);
      }
    }

    return NextResponse.json(
      {
        success: false,
        error: isBengali
          ? 'একটি সাময়িক কারিগরি সমস্যার কারণে অনুরোধটি সম্পন্ন করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
          : 'A temporary technical issue occurred while processing your request. Please try again shortly.',
      },
      { status: 500 }
    );
  }
}
