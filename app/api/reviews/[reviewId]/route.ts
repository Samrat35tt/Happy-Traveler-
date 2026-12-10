export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export async function PATCH(
  req: NextRequest,
  context: { params: { reviewId: string } }
) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }
    if (await isUserSuspended(user.id)) {
      return NextResponse.json({ success: false, error: 'Account is suspended.' }, { status: 403 });
    }

    const { reviewId } = context.params;
    const body = await req.json();
    const supabase = createAdminClient();

    const { data: existing, error: fetchErr } = await supabase
      .from('hotel_reviews')
      .select('id, user_id, status')
      .eq('id', reviewId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ success: false, error: 'Review not found.' }, { status: 404 });
    }
    if (existing.user_id !== user.id) {
      return NextResponse.json({ success: false, error: 'Forbidden: cannot modify another user review.' }, { status: 403 });
    }

    // Users can only withdraw their own review; they cannot alter verification or publish status.
    if (body.action === 'withdraw') {
      const { error: updErr } = await supabase
        .from('hotel_reviews')
        .update({ status: 'withdrawn', updated_at: new Date().toISOString() })
        .eq('id', reviewId)
        .eq('user_id', user.id);

      if (updErr) {
        return NextResponse.json({ success: false, error: 'Failed to withdraw review.' }, { status: 500 });
      }

      await supabase.from('hotel_review_moderation_history').insert({
        review_id: reviewId,
        action: 'WITHDRAW',
        prior_status: existing.status,
        new_status: 'withdrawn',
        moderator_id: user.id,
        moderator_email: user.email || 'traveler',
        rationale: 'Traveler withdrew their review.',
      });

      return NextResponse.json({ success: true, status: 'withdrawn' });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    console.error('[reviews/[reviewId] PATCH]', err);
    return NextResponse.json({ success: false, error: 'Failed to update review.' }, { status: 500 });
  }
}
