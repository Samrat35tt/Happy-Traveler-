export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
import {
  getUserProfile,
  updateUserProfile,
  requestAccountDeletion,
} from '@/lib/family/family-service';

/**
 * GET /api/user/account
 * Returns the current authenticated user's profile and account status.
 */
export async function GET(req: NextRequest) {
  try {
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    const profile = await getUserProfile(user.id, supabase);

    if (!profile) {
      // If profile does not exist yet, return minimal record
      return NextResponse.json({
        success: true,
        profile: {
          id: user.id,
          email: user.email || null,
          displayName: user.user_metadata?.name || null,
          accountStatus: 'ACTIVE',
          preferredLanguage: 'en',
          countryRegion: null,
          timezone: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }

    return NextResponse.json({ success: true, profile });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * PATCH /api/user/account
 * Updates the user's profile details.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { displayName, avatarUrl, preferredLanguage, countryRegion, timezone } = body;

    const updated = await updateUserProfile(
      user.id,
      {
        fullName: displayName,
        avatarUrl,
        preferredLanguage,
        countryOrRegion: countryRegion,
        timezone,
      },
      supabase
    );

    return NextResponse.json({ success: true, profile: updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * DELETE /api/user/account
 * Initiates an account deletion request with a 30-day grace period (§13).
 */
export async function DELETE(req: NextRequest) {
  try {
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    let reason: string | undefined;
    try {
      const body = await req.json();
      reason = body.reason;
    } catch {
      // Body is optional
    }

    const deletionRequest = await requestAccountDeletion(
      user.id,
      reason,
      supabase
    );

    return NextResponse.json({
      success: true,
      message: 'Account deletion request submitted. An account will enter grace period for 30 days before purge.',
      deletionRequest,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
