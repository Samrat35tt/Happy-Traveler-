export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  sanitizeReviewObservations,
  validateReviewSubmissionPayload,
} from '@/lib/reviews/canonical-mapping';
import type { ReviewSubmissionPayload } from '@/lib/reviews/types';

async function attachSignedMediaUrls(supabase: ReturnType<typeof createAdminClient>, mediaRows: any[]) {
  const result = [];
  for (const m of mediaRows || []) {
    if (m.is_private_document || m.scan_status !== 'clean') continue;
    let signedUrl: string | null = null;
    try {
      const { data } = await supabase.storage
        .from(m.storage_bucket || 'review-media')
        .createSignedUrl(m.storage_path, 3600);
      signedUrl = data?.signedUrl || null;
    } catch {}
    result.push({
      id: m.id,
      reviewId: m.review_id,
      userId: m.user_id,
      category: m.category,
      storageBucket: m.storage_bucket,
      storagePath: m.storage_path,
      originalFilename: m.original_filename,
      mimeType: m.mime_type,
      fileSizeBytes: m.file_size_bytes,
      scanStatus: m.scan_status,
      moderationStatus: m.moderation_status,
      isPrivateDocument: m.is_private_document,
      signedUrl,
      createdAt: m.created_at,
    });
  }
  return result;
}

export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams;
    const scope = params.get('scope') || 'published';
    const hotelId = params.get('hotelId');
    const limit = Math.min(Math.max(Number(params.get('limit') || 30), 1), 100);

    const supabase = createAdminClient();

    if (scope === 'mine') {
      const { user } = await getAuthenticatedUser(req);
      if (!user?.id) {
        return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
      }
      if (await isUserSuspended(user.id)) {
        return NextResponse.json({ success: false, error: 'Account is suspended.' }, { status: 403 });
      }

      const { data, error } = await supabase
        .from('hotel_reviews')
        .select('*, hotels(id, name, destination), hotel_review_observations(*), hotel_review_media(*)')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })
        .limit(limit);

      if (error) {
        console.error('[reviews GET mine]', error.message);
        return NextResponse.json({ success: false, error: 'Unable to load your reviews.' }, { status: 500 });
      }

      const reviews = await Promise.all(
        (data || []).map(async (r: any) => ({
          id: r.id,
          hotelId: r.hotel_id,
          hotelName: r.hotels?.name || r.suggested_hotel_name || null,
          hotelDestination: r.hotels?.destination || r.suggested_destination || null,
          suggestedHotelName: r.suggested_hotel_name,
          suggestedDestination: r.suggested_destination,
          userId: r.user_id,
          travelType: r.travel_type,
          adultsCount: r.adults_count,
          childrenCount: r.children_count,
          childrenAgeGroups: r.children_age_groups || [],
          checkInDate: r.check_in_date,
          checkOutDate: r.check_out_date,
          roomType: r.room_type,
          bookingPlatform: r.booking_platform,
          overallRating: r.overall_rating,
          cleanlinessRating: r.cleanliness_rating,
          comfortRating: r.comfort_rating,
          staffRating: r.staff_rating,
          valueRating: r.value_rating,
          locationRating: r.location_rating,
          likedText: r.liked_text,
          improvementText: r.improvement_text,
          wouldRecommend: r.would_recommend,
          status: r.status,
          stayVerificationStatus: r.stay_verification_status,
          syncStatus: r.sync_status,
          submittedAt: r.submitted_at,
          publishedAt: r.published_at,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          observations: (r.hotel_review_observations || []).map((o: any) => ({
            id: o.id,
            reviewId: o.review_id,
            hotelId: o.hotel_id,
            domain: o.domain,
            attributeKey: o.attribute_key,
            answer: o.answer,
            comment: o.comment,
            verificationStatus: o.verification_status,
          })),
          media: await attachSignedMediaUrls(supabase, r.hotel_review_media || []),
        }))
      );

      return NextResponse.json({ success: true, reviews }, { headers: { 'Cache-Control': 'no-store' } });
    }

    // Published reviews query
    let query = supabase
      .from('hotel_reviews')
      .select('*, hotels(id, name, destination), profiles(full_name), hotel_review_observations(*), hotel_review_media(*)')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(limit);

    if (hotelId) {
      query = query.eq('hotel_id', hotelId);
    }

    const { data, error } = await query;
    if (error) {
      console.error('[reviews GET published]', error.message);
      return NextResponse.json({ success: false, error: 'Unable to load reviews.' }, { status: 500 });
    }

    const reviews = await Promise.all(
      (data || []).map(async (r: any) => {
        const approvedMedia = (r.hotel_review_media || []).filter(
          (m: any) => m.moderation_status === 'approved' && !m.is_private_document && m.scan_status === 'clean'
        );
        return {
          id: r.id,
          hotelId: r.hotel_id,
          hotelName: r.hotels?.name || r.suggested_hotel_name || null,
          hotelDestination: r.hotels?.destination || r.suggested_destination || null,
          userId: r.user_id,
          reviewerName: r.profiles?.full_name || 'Verified Traveler',
          travelType: r.travel_type,
          adultsCount: r.adults_count,
          childrenCount: r.children_count,
          childrenAgeGroups: r.children_age_groups || [],
          checkInDate: r.check_in_date,
          checkOutDate: r.check_out_date,
          roomType: r.room_type,
          overallRating: r.overall_rating,
          cleanlinessRating: r.cleanliness_rating,
          comfortRating: r.comfort_rating,
          staffRating: r.staff_rating,
          valueRating: r.value_rating,
          locationRating: r.location_rating,
          likedText: r.liked_text,
          improvementText: r.improvement_text,
          wouldRecommend: r.would_recommend,
          status: r.status,
          stayVerificationStatus: r.stay_verification_status,
          publishedAt: r.published_at,
          createdAt: r.created_at,
          observations: (r.hotel_review_observations || []).map((o: any) => ({
            id: o.id,
            reviewId: o.review_id,
            hotelId: o.hotel_id,
            domain: o.domain,
            attributeKey: o.attribute_key,
            answer: o.answer,
            comment: o.comment,
            verificationStatus: o.verification_status,
          })),
          media: await attachSignedMediaUrls(supabase, approvedMedia),
        };
      })
    );

    return NextResponse.json({ success: true, reviews }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    console.error('[reviews GET]', err);
    return NextResponse.json({ success: false, error: 'Failed to load reviews.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Authentication required to submit a review.' }, { status: 401 });
    }
    if (await isUserSuspended(user.id)) {
      return NextResponse.json({ success: false, error: 'Account is suspended.' }, { status: 403 });
    }

    const body = (await req.json()) as ReviewSubmissionPayload;
    const validation = validateReviewSubmissionPayload(body);
    if (!validation.valid) {
      return NextResponse.json({ success: false, error: validation.errors[0], details: validation.errors }, { status: 400 });
    }

    const supabase = createAdminClient();

    // Verify hotelId exists when provided (never auto-create or modify hotels)
    if (body.hotelId) {
      const { data: existingHotel, error: hotelErr } = await supabase
        .from('hotels')
        .select('id')
        .eq('id', body.hotelId)
        .maybeSingle();

      if (hotelErr || !existingHotel) {
        return NextResponse.json({ success: false, error: 'Selected hotel does not exist in catalog.' }, { status: 400 });
      }
    }

    const now = new Date().toISOString();
    const targetStatus = body.submitMode === 'submit' ? 'pending_review' : 'draft';
    const cleanObservations = sanitizeReviewObservations(body.observations || []);

    const rowPayload = {
      hotel_id: body.hotelId || null,
      suggested_hotel_name: body.hotelId ? null : (body.suggestedHotelName?.trim() || null),
      suggested_destination: body.hotelId ? null : (body.suggestedDestination?.trim() || null),
      user_id: user.id,
      travel_type: body.travelType,
      adults_count: body.adultsCount,
      children_count: body.childrenCount || 0,
      children_age_groups: Array.isArray(body.childrenAgeGroups) ? body.childrenAgeGroups : [],
      check_in_date: body.checkInDate,
      check_out_date: body.checkOutDate,
      room_type: body.roomType?.trim() || null,
      booking_platform: body.bookingPlatform?.trim() || null,
      overall_rating: body.overallRating,
      cleanliness_rating: body.cleanlinessRating ?? null,
      comfort_rating: body.comfortRating ?? null,
      staff_rating: body.staffRating ?? null,
      value_rating: body.valueRating ?? null,
      location_rating: body.locationRating ?? null,
      liked_text: (body.likedText || '').trim() || 'Draft stay notes',
      improvement_text: body.improvementText?.trim() || null,
      would_recommend: Boolean(body.wouldRecommend),
      status: targetStatus,
      submitted_at: body.submitMode === 'submit' ? now : null,
      updated_at: now,
    };

    let reviewId = body.reviewId || null;

    if (reviewId) {
      const { data: ownedReview } = await supabase
        .from('hotel_reviews')
        .select('id, user_id, status')
        .eq('id', reviewId)
        .maybeSingle();

      if (!ownedReview) {
        return NextResponse.json({ success: false, error: 'Draft review not found.' }, { status: 404 });
      }
      if (ownedReview.user_id !== user.id) {
        return NextResponse.json({ success: false, error: 'Forbidden: you do not own this review.' }, { status: 403 });
      }
      if (ownedReview.status !== 'draft') {
        return NextResponse.json({ success: false, error: 'Submitted reviews cannot be edited directly.' }, { status: 409 });
      }

      const { error: updErr } = await supabase
        .from('hotel_reviews')
        .update(rowPayload)
        .eq('id', reviewId)
        .eq('user_id', user.id);

      if (updErr) {
        if (updErr.code === '23505') {
          return NextResponse.json({ success: false, error: 'A review for this hotel and stay dates already exists.' }, { status: 409 });
        }
        return NextResponse.json({ success: false, error: 'Failed to update review draft.' }, { status: 500 });
      }
    } else {
      const { data: inserted, error: insErr } = await supabase
        .from('hotel_reviews')
        .insert(rowPayload)
        .select('id')
        .single();

      if (insErr) {
        if (insErr.code === '23505') {
          return NextResponse.json({ success: false, error: 'Duplicate review: you have already submitted a review for this hotel and stay dates.' }, { status: 409 });
        }
        console.error('[reviews POST insert]', insErr.message);
        return NextResponse.json({ success: false, error: 'Unable to save review.' }, { status: 500 });
      }
      reviewId = inserted.id;
    }

    // Replace draft observations cleanly
    await supabase.from('hotel_review_observations').delete().eq('review_id', reviewId);
    if (cleanObservations.length > 0) {
      const obsRows = cleanObservations.map((o) => ({
        review_id: reviewId,
        hotel_id: body.hotelId || null,
        domain: o.domain,
        attribute_key: o.attributeKey,
        answer: o.answer,
        comment: o.comment || null,
        verification_status: 'unverified',
      }));
      const { error: obsErr } = await supabase.from('hotel_review_observations').insert(obsRows);
      if (obsErr) {
        console.error('[reviews POST observations]', obsErr.message);
        return NextResponse.json({ success: false, error: 'Failed to save review observations.' }, { status: 500 });
      }
    }

    if (body.submitMode === 'submit' && body.consents) {
      await supabase.from('hotel_review_consents').upsert(
        {
          review_id: reviewId,
          user_id: user.id,
          confirmed_own_experience: body.consents.confirmedOwnExperience,
          consent_public_review: body.consents.consentPublicReview,
          consent_public_media: body.consents.consentPublicMedia,
          accepted_guidelines: body.consents.acceptedGuidelines,
          consented_at: now,
        },
        { onConflict: 'review_id' }
      );

      await supabase.from('hotel_review_moderation_history').insert({
        review_id: reviewId,
        action: 'SUBMIT',
        prior_status: 'draft',
        new_status: 'pending_review',
        moderator_id: user.id,
        moderator_email: user.email || 'traveler',
        rationale: 'Traveler submitted review for moderation.',
      });
    }

    return NextResponse.json({
      success: true,
      reviewId,
      status: targetStatus,
    });
  } catch (err: any) {
    console.error('[reviews POST]', err);
    return NextResponse.json({ success: false, error: 'Failed to process review submission.' }, { status: 500 });
  }
}
