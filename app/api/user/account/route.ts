export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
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
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    const profile = await getUserProfile(effectiveUserId, user ? supabase : undefined);

    if (!profile) {
      // If profile does not exist yet, return minimal record
      return NextResponse.json({
        success: true,
        profile: {
          id: effectiveUserId,
          email: user?.email || null,
          displayName: user?.user_metadata?.name || null,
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
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { displayName, avatarUrl, preferredLanguage, countryRegion, timezone } = body;

    const updated = await updateUserProfile(
      effectiveUserId,
      {
        fullName: displayName,
        avatarUrl,
        preferredLanguage,
        countryOrRegion: countryRegion,
        timezone,
      },
      user ? supabase : undefined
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
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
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
      effectiveUserId,
      reason,
      user ? supabase : undefined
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
