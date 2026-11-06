import { NextRequest, NextResponse } from 'next/server';
import { runHappyTravelerEngine } from '@/lib/engine/decision-engine';
import { checkRateLimit } from '@/lib/rate-limiter';

export async function POST(req: NextRequest) {
  try {
    // 1. Identify User/IP for Rate Limiting
    const forwardedFor = req.headers.get('x-forwarded-for');
    const clientIp = forwardedFor ? forwardedFor.split(',')[0].trim() : '127.0.0.1';
    const authHeader = req.headers.get('authorization') || '';
    const rateLimitIdentifier = authHeader.length > 20 ? authHeader.slice(-20) : clientIp;

    // 2. Strict Rate Limiting: 30 queries per 10 seconds
    const rateStatus = checkRateLimit(rateLimitIdentifier, {
      windowMs: 10000, // 10 seconds
      maxRequests: 30, // 30 queries
    });

    if (!rateStatus.allowed) {
      const waitSeconds = Math.ceil(rateStatus.resetInMs / 1000);
      return NextResponse.json(
        {
          success: false,
          error: `রেট লিমিট অতিক্রান্ত হয়েছে! আপনি ১০ সেকেন্ডে সর্বোচ্চ ৩০টি কোয়েরি করতে পারবেন। অনুগ্রহ করে ${waitSeconds} সেকেন্ড অপেক্ষা করুন।`,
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

    // 3. Parse Request Payload
    const body = await req.json();
    const { message, familyMembers, destination, homeLocation, travelStyle } = body;

    if (!message || typeof message !== 'string' || !message.trim()) {
      return NextResponse.json(
        { success: false, error: 'মেসেজ ফিল্ড বাধ্যতামূলক।' },
        { status: 400 }
      );
    }

    // 4. Run Decision Engine (OpenAI + Deterministic Database Filter)
    const result = await runHappyTravelerEngine(message.trim(), {
      familyMembers: Array.isArray(familyMembers) ? familyMembers : [],
      homeLocation,
      travelStyle,
    });

    return NextResponse.json({
      success: true,
      data: result,
      rateLimit: {
        remaining: 30 - rateStatus.count,
        limit: 30,
        windowSeconds: 10,
      },
    });
  } catch (error: any) {
    console.error('[Chat API Error]:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'একটি অভ্যন্তরীণ ত্রুটি ঘটেছে। দয়া করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      },
      { status: 500 }
    );
  }
}
