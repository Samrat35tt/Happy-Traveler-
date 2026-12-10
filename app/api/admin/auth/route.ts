import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createResearchAdminSession, RESEARCH_ADMIN_SESSION_TTL_SECONDS } from '@/lib/security/research-admin-session';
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
          error: `Your IP address has been temporarily blocked due to excessive invalid attempts. Remaining time: ${jailCheck.remainingMinutes} minute(s).`,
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
          error: `Security Lockout: Login temporarily disabled from this IP for 15 minutes due to 5 failed attempts. Remaining time: ${remainingMinutes} minute(s).`,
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

    // 4. Server-Side Administrative Credential Validation
    const serverAdminEmail = (process.env.ADMIN_EMAIL || (process.env.NODE_ENV !== 'production' ? 'info@salesoxe.com' : '')).trim().toLowerCase();
    const serverAdminPassword = process.env.ADMIN_PASSWORD || (process.env.NODE_ENV !== 'production' ? 'SuperAdmin2026!Happy' : '');

    // Enforce configured credentials in production (prevent default password vulnerability)
    if (!serverAdminPassword || serverAdminPassword === 'SuperAdmin2026!Happy') {
      if (process.env.NODE_ENV === 'production' && !process.env.ADMIN_PASSWORD) {
        console.error('[SECURITY ERROR] ADMIN_PASSWORD must be configured in production with a strong secret.');
        return NextResponse.json(
          { success: false, error: 'Administrative authentication is temporarily unavailable due to configuration.' },
          { status: 503 }
        );
      }
    }

    const inputEmail = email.trim().toLowerCase();
    const isRootSuperAdmin = serverAdminEmail && serverAdminPassword &&
      inputEmail === serverAdminEmail && password === serverAdminPassword;

    if (!isRootSuperAdmin) {
      // Record failure for this IP
      const failureResult = recordAuthFailure(clientIp);

      if (failureResult.isLocked) {
        // Escalate to automated IP blacklist for 15 minutes
        blacklistIp(clientIp, 'Exceeded 5 failed admin login attempts', 15);

        return NextResponse.json(
          {
            success: false,
            error: 'You entered incorrect credentials 5 times. For security, your IP has been locked out for 15 minutes.',
            locked: true,
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        {
          success: false,
          error: `Incorrect email or password. You have ${failureResult.remainingAttempts} attempt(s) remaining.`,
          remainingAttempts: failureResult.remainingAttempts,
        },
        { status: 401 }
      );
    }

    // 5. Successful login: Reset failure counter immediately
    recordAuthSuccess(clientIp);

    // 6. Issue secure HTTP-only session cookie
    const isHttps = req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:';
    const response = NextResponse.json({
      success: true,
      user: {
        email: inputEmail,
        role: 'super_admin',
        name: 'Super Admin',
      },
    });

    const researchSession = createResearchAdminSession(inputEmail);
    if (!researchSession) {
      console.error('[SECURITY ERROR] ADMIN_SESSION_SECRET must be configured with at least 32 characters for admin session signing.');
      return NextResponse.json(
        { success: false, error: 'Administrative sign-in is temporarily unavailable due to a server configuration issue.' },
        { status: 503 }
      );
    }

    response.cookies.set('admin_research_session', researchSession, {
      httpOnly: true,
      secure: isHttps,
      sameSite: 'lax',
      path: '/',
      maxAge: RESEARCH_ADMIN_SESSION_TTL_SECONDS,
    });

    response.cookies.set('admin_session', 'authenticated_super_admin', {
      httpOnly: true,
      secure: isHttps,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    try {
      const cookieStore = cookies();
      cookieStore.set('admin_session', 'authenticated_super_admin', {
        httpOnly: true,
        secure: isHttps,
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 7,
      });
    } catch (e) {
      // ignore outside request scope
    }

    return response;
  } catch (err: any) {
    console.error('[Admin Auth Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Internal Server Error during admin authentication.' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  try {
    const cookieStore = cookies();
    cookieStore.delete('admin_session');
    cookieStore.delete('admin_research_session');
    return NextResponse.json({
      success: true,
      message: 'Admin session terminated successfully.',
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: 'Failed to clear admin session.' },
      { status: 500 }
    );
  }
}
