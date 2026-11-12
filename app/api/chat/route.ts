import { NextRequest, NextResponse } from 'next/server';
import { runHappyTravelerEngine, recordHotelQueryHit } from '@/lib/engine/decision-engine';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkRateLimit } from '@/lib/rate-limiter';
import { isIpBlacklisted, blacklistIp } from '@/lib/security/ip-jail';
import { inspectSecurityThreat } from '@/lib/engine/security-guard';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
import { buildTravelerUnderstanding, buildPersonalizationContext } from '@/lib/intelligence';

export async function POST(req: NextRequest) {
  let isBengali = false;
  try {
    // 1. Identify Client IP & User Anchor
    const forwardedFor = req.headers.get('x-forwarded-for');
    const clientIp = forwardedFor ? forwardedFor.split(',')[0].trim() : '127.0.0.1';
    const authHeader = req.headers.get('authorization') || '';
    const rateLimitIdentifier = authHeader.length > 20 ? authHeader.slice(-20) : clientIp;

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

    // 3. Strict Rate Limiting (Exactly 30 queries per 10 seconds)
    const rateStatus = checkRateLimit(rateLimitIdentifier, {
      windowMs: 10000, // 10 seconds
      maxRequests: 30, // 30 queries
    });

    if (!rateStatus.allowed) {
      const waitSeconds = Math.ceil(rateStatus.resetInMs / 1000);

      // If user aggressively exceeds limit, put IP in 30-minute jail
      if (rateStatus.count >= 35) {
        blacklistIp(clientIp, 'Exceeded 35 queries in 10 seconds (DoS flood attempt)', 30);
      }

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
    const { message, familyMembers, conversationHistory, destination, homeLocation, travelStyle } = body;

    const trimmedMessage = typeof message === 'string' ? message.trim() : '';
    isBengali = /[\u0980-\u09FF]/.test(trimmedMessage);

    // Handle empty or whitespace message gracefully (Section 7: Empty and Meaningless Input)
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
      // Auto-blacklist IP for 60 minutes on malicious exploit attempt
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

    // 6. Identity Resolution & Traveler Understanding
    const { user: authenticatedUser, supabase: userSupabase } = await getAuthenticatedUser(req);
    let resolvedFamilyMembers = Array.isArray(familyMembers) ? familyMembers : [];
    let resolvedTravelStyle = travelStyle;
    let resolvedHomeLocation = homeLocation;
    let personalizationContext: any = undefined;

    if (authenticatedUser?.id) {
      try {
        const travelerUnderstanding = await buildTravelerUnderstanding(authenticatedUser.id, userSupabase);
        if (travelerUnderstanding) {
          if (resolvedFamilyMembers.length === 0 && travelerUnderstanding.familyContext.travelers.length > 0) {
            resolvedFamilyMembers = travelerUnderstanding.familyContext.travelers.map(m => ({
              id: m.id,
              name: m.name,
              relationship: m.relationship,
              age: m.age ?? undefined,
            }));
          }
          if (!resolvedTravelStyle && travelerUnderstanding.primaryTraveler.travelStyle.value) {
            resolvedTravelStyle = travelerUnderstanding.primaryTraveler.travelStyle.value;
          }
          if (!resolvedHomeLocation && travelerUnderstanding.primaryTraveler.homeLocation) {
            resolvedHomeLocation = travelerUnderstanding.primaryTraveler.homeLocation;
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

    // 7. Execute Decision Engine with Full Conversational Context
    const messageToProcess = threatCheck.sanitizedMessage || trimmedMessage;
    const result = await runHappyTravelerEngine(messageToProcess, {
      familyMembers: resolvedFamilyMembers,
      homeLocation: resolvedHomeLocation,
      travelStyle: resolvedTravelStyle,
      conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
      destination: typeof destination === 'string' ? destination : undefined,
      personalizationContext,
      userId: authenticatedUser?.id,
    });

    // 8. Real-Time Analytics & Search Query Logging to Supabase
    try {
      const supabase = createAdminClient();
      const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

      // Update in-memory hit counters immediately
      if (Array.isArray(result.recommendedHotels)) {
        for (const rh of result.recommendedHotels) {
          if (rh.id) recordHotelQueryHit(rh.id);
        }
      }

      if (!isPlaceholder && supabase) {
        const destinationTerm = result.parsedIntent?.destination || (typeof destination === 'string' ? destination : 'Orlando, FL');
        const resultsCount = Array.isArray(result.recommendedHotels) ? result.recommendedHotels.length : 0;
        const verifiedUserId = authenticatedUser?.id || null;

        // Async non-blocking write to Supabase
        Promise.resolve(
          supabase.from('search_queries').insert({
            query_text: trimmedMessage,
            destination: destinationTerm,
            results_count: resultsCount,
            user_id: verifiedUserId,
            session_id: body.sessionId || null,
          })
        )
          .then(async () => {
            if (Array.isArray(result.recommendedHotels)) {
              for (const rh of result.recommendedHotels) {
                if (!rh.id) continue;
                await supabase.rpc('increment_hotel_queries_count', { hotel_id: rh.id });
              }
            }
          })
          .catch((err: any) => console.warn('[Analytics query logging note]:', err));
      }
    } catch (logErr) {
      console.warn('[Analytics execution note]:', logErr);
    }

    // Ensure zero markdown asterisks/stars (**) in AI output
    if (result && typeof result.reply === 'string') {
      result.reply = result.reply.replace(/\*\*/g, '');
    }

    return NextResponse.json({
      success: true,
      data: result,
      rateLimit: {
        remaining: Math.max(0, 30 - rateStatus.count),
        limit: 30,
        windowSeconds: 10,
      },
    });
  } catch (error: any) {
    // Zero technical leakage: Never reveal database or internal errors to client!
    console.error('[Secure Chat API Error]:', error);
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
