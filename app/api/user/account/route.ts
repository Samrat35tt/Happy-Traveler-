export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
import {
  getUserProfile,
  updateUserProfile,
} from '@/lib/family/family-service';
import {
  requestUserAccountDeletion,
  cancelUserAccountDeletion,
  getActiveDeletionRequest,
} from '@/lib/family/deletion-service';

/**
 * GET /api/user/account
 * Returns the current authenticated user's profile and account status,
 * including any active 30-day deletion request details.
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
    const activeDeletion = getActiveDeletionRequest(user.id);

    const baseProfile = profile || {
      id: user.id,
      email: user.email || null,
      displayName: user.user_metadata?.name || user.user_metadata?.full_name || null,
      accountStatus: activeDeletion ? 'DELETION_REQUESTED' : 'ACTIVE',
      preferredLanguage: 'en',
      countryRegion: null,
      timezone: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (activeDeletion) {
      baseProfile.accountStatus = 'DELETION_REQUESTED';
    }

    return NextResponse.json({
      success: true,
      profile: baseProfile,
      deletionRequest: activeDeletion,
    });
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
 * POST /api/user/account
 * Allows actions like cancelling an active deletion request.
 */
export async function POST(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { action } = body;

    if (action === 'cancel_deletion') {
      const result = await cancelUserAccountDeletion(user.id, 'USER');
      return NextResponse.json({
        success: result.success,
        message: result.message,
        accountStatus: 'ACTIVE',
      });
    }

    return NextResponse.json(
      { success: false, error: `Invalid action: ${action}` },
      { status: 400 }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * DELETE /api/user/account
 * Initiates an account deletion request with a 30-day grace period.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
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

    const deletionRequest = await requestUserAccountDeletion(
      user.id,
      reason,
      user.email,
      user.user_metadata?.full_name || user.user_metadata?.name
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
