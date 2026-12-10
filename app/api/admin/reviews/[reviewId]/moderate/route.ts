export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireResearchAdmin } from '@/lib/hotels/research-admin-auth';
import { syncVerifiedReviewObservationsToEvidence } from '@/lib/reviews/verification-sync';

export async function POST(
  req: NextRequest,
  context: { params: { reviewId: string } }
) {
  const identity = await requireResearchAdmin();
  if (!identity) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { reviewId } = context.params;
    const body = await req.json();
    const {
      action,
      rationale,
      observationDecisions,
      mediaDecisions,
      stayVerificationStatus,
      syncVerifiedObservations,
    } = body as {
      action: 'APPROVE' | 'PUBLISH' | 'REJECT' | 'FLAG' | 'REQUEST_EVIDENCE' | 'MODERATE_OBSERVATIONS' | 'RETRY_SYNC';
      rationale: string;
      observationDecisions?: Array<{ observationId: string; status: 'verified' | 'disputed' | 'rejected' | 'unverified'; notes?: string }>;
      mediaDecisions?: Array<{ mediaId: string; status: 'approved' | 'rejected' }>;
      stayVerificationStatus?: 'unverified' | 'pending' | 'verified' | 'rejected';
      syncVerifiedObservations?: boolean;
    };

    if (!action || !rationale || !rationale.trim()) {
      return NextResponse.json({ success: false, error: 'Moderation action and rationale are required.' }, { status: 400 });
    }

    const supabase = createAdminClient();
    const { data: review, error: revErr } = await supabase
      .from('hotel_reviews')
      .select('id, hotel_id, status, stay_verification_status')
      .eq('id', reviewId)
      .maybeSingle();

    if (revErr || !review) {
      return NextResponse.json({ success: false, error: 'Review not found.' }, { status: 404 });
    }

    const now = new Date().toISOString();

    // 1. Apply individual field-level observation decisions (independent of review publication)
    if (Array.isArray(observationDecisions)) {
      for (const dec of observationDecisions) {
        if (!dec.observationId || !['verified', 'disputed', 'rejected', 'unverified'].includes(dec.status)) continue;
        await supabase
          .from('hotel_review_observations')
          .update({
            verification_status: dec.status,
            verified_by: identity.userId,
            verified_at: dec.status === 'unverified' ? null : now,
            verification_notes: dec.notes?.trim() || null,
            updated_at: now,
          })
          .eq('id', dec.observationId)
          .eq('review_id', reviewId);
      }
    }

    // 2. Apply media moderation decisions
    if (Array.isArray(mediaDecisions)) {
      for (const mDec of mediaDecisions) {
        if (!mDec.mediaId || !['approved', 'rejected'].includes(mDec.status)) continue;
        await supabase
          .from('hotel_review_media')
          .update({ moderation_status: mDec.status })
          .eq('id', mDec.mediaId)
          .eq('review_id', reviewId);
      }
    }

    // 3. Apply review lifecycle status transition
    let nextStatus = review.status;
    if (action === 'APPROVE') nextStatus = 'approved';
    else if (action === 'PUBLISH') nextStatus = 'published';
    else if (action === 'REJECT') nextStatus = 'rejected';
    else if (action === 'FLAG') nextStatus = 'flagged';
    else if (action === 'REQUEST_EVIDENCE') nextStatus = 'pending_review';

    const updatePayload: Record<string, any> = {
      status: nextStatus,
      updated_at: now,
    };
    if (action === 'PUBLISH') updatePayload.published_at = now;
    if (stayVerificationStatus) updatePayload.stay_verification_status = stayVerificationStatus;

    const { error: updErr } = await supabase
      .from('hotel_reviews')
      .update(updatePayload)
      .eq('id', reviewId);

    if (updErr) {
      return NextResponse.json({ success: false, error: 'Failed to update review status.' }, { status: 500 });
    }

    await supabase.from('hotel_review_moderation_history').insert({
      review_id: reviewId,
      action: action === 'MODERATE_OBSERVATIONS' ? 'VERIFY_OBSERVATION' : action === 'RETRY_SYNC' ? 'SYNC_TO_EVIDENCE' : action,
      prior_status: review.status,
      new_status: nextStatus,
      moderator_id: identity.userId,
      moderator_email: identity.email,
      rationale: rationale.trim(),
    });

    // 4. Controlled synchronization of ONLY admin-verified observations into hotel_evidence / verifications
    let syncResult = null;
    if ((syncVerifiedObservations || action === 'RETRY_SYNC') && review.hotel_id) {
      syncResult = await syncVerifiedReviewObservationsToEvidence({
        supabase,
        reviewId,
        hotelId: review.hotel_id,
        moderatorId: identity.userId,
        moderatorEmail: identity.email,
        rationale: rationale.trim(),
      });
    }

    return NextResponse.json({
      success: true,
      reviewId,
      status: nextStatus,
      syncResult,
    });
  } catch (err) {
    console.error('[admin/reviews/moderate POST]', err);
    return NextResponse.json({ success: false, error: 'Failed to moderate review.' }, { status: 500 });
  }
}
