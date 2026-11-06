import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { checkAuthAttemptAllowed, recordAuthFailure, recordAuthSuccess } from '@/lib/security/auth-limiter';
import { isIpBlacklisted, blacklistIp } from '@/lib/security/ip-jail';

export async function POST(req: NextRequest) {
  try {
    // 1. Client IP Resolution
    const forwardedFor = req.headers.get('x-forwarded-for');
    const clientIp = forwardedFor ? forwardedFor.split(',')[0].trim() : '127.0.0.1';

    // 2. Check if IP is permanently or temporarily blacklisted
    const jailCheck = isIpBlacklisted(clientIp);
    if (jailCheck.blacklisted) {
      return NextResponse.json(
        {
          success: false,
          error: `অতিরিক্ত অবৈধ প্রচেষ্টার কারণে আপনার IP ঠিকানাটি সাময়িকভাবে ব্লক করা হয়েছে। অবশিষ্ট সময়: ${jailCheck.remainingMinutes} মিনিট।`,
        },
        { status: 403 }
      );
    }

    // 3. Brute Force Protection: Check if IP is currently locked (5 max attempts)
    const authStatus = checkAuthAttemptAllowed(clientIp);
    if (!authStatus.allowed) {
      const remainingMinutes = Math.ceil(authStatus.lockedRemainingSeconds / 60);
      return NextResponse.json(
        {
          success: false,
          error: `নিরাপত্তা লকআউট: ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে এই IP থেকে লগইন সাময়িকভাবে ১৫ মিনিটের জন্য বন্ধ রাখা হয়েছে। অবশিষ্ট সময়: ${remainingMinutes} মিনিট।`,
          lockedRemainingSeconds: authStatus.lockedRemainingSeconds,
        },
        { status: 429 }
      );
    }

    const { email, password } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    // 4. Server-Side Hardcoded / Env Validation
    const serverAdminEmail = (process.env.ADMIN_EMAIL || 'admin@happytraveler.com').trim().toLowerCase();
    const serverAdminPassword = process.env.ADMIN_PASSWORD || 'SuperAdmin2026!Happy';

    const inputEmail = email.trim().toLowerCase();
    const isRootSuperAdmin = inputEmail === serverAdminEmail && password === serverAdminPassword;

    if (!isRootSuperAdmin) {
      // Record failure for this IP
      const failureResult = recordAuthFailure(clientIp);

      if (failureResult.isLocked) {
        // Escalate to automated IP blacklist for 15 minutes
        blacklistIp(clientIp, 'Exceeded 5 failed admin login attempts', 15);

        return NextResponse.json(
          {
            success: false,
            error: 'আপনি ৫ বার ভুল তথ্য দিয়েছেন! নিরাপত্তার স্বার্থে আপনার IP ১৫ মিনিটের জন্য লকআউট করা হলো।',
            locked: true,
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          error: `ভুল ইমেইল বা পাসওয়ার্ড। আপনার আর ${failureResult.remainingAttempts} বার চেষ্টা করার সুযোগ আছে।`,
          remainingAttempts: failureResult.remainingAttempts,
        },
        { status: 401 }
      );
    }

    // 5. Successful login: Reset failure counter immediately
    recordAuthSuccess(clientIp);

    // 6. Issue secure HTTP-only session cookie
    const cookieStore = cookies();
    cookieStore.set('admin_session', 'authenticated_super_admin', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    return NextResponse.json({
      success: true,
      user: {
        email: inputEmail,
        role: 'super_admin',
        name: 'Super Admin',
      },
    });
  } catch (err: any) {
    console.error('[Admin Auth Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Internal Server Error during admin authentication.' },
      { status: 500 }
    );
  }
}
