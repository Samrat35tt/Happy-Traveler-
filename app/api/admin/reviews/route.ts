export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireResearchAdmin } from '@/lib/hotels/research-admin-auth';

export async function GET(req: NextRequest) {
  const identity = await requireResearchAdmin();
  if (!identity) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const params = req.nextUrl.searchParams;
    const status = params.get('status');
    const hotelId = params.get('hotelId');
    const userId = params.get('userId');
    const dateFrom = params.get('dateFrom');
    const dateTo = params.get('dateTo');
    const limit = Math.min(Math.max(Number(params.get('limit') || 50), 1), 100);

    const supabase = createAdminClient();
    let query = supabase
      .from('hotel_reviews')
      .select(
        '*, hotels(id, name, destination, accessibility, kitchen_type, laundry_type, pool_features, room_setup, connecting_rooms_status, infant_care_status, kids_club_age_range), profiles(full_name, email), hotel_review_observations(*), hotel_review_media(*), hotel_review_moderation_history(*)'
      )
      .order('updated_at', { ascending: false })
      .limit(limit);

    if (status && status !== 'ALL') query = query.eq('status', status);
    if (hotelId) query = query.eq('hotel_id', hotelId);
    if (userId) query = query.eq('user_id', userId);
    if (dateFrom) query = query.gte('created_at', dateFrom);
    if (dateTo) query = query.lte('created_at', dateTo);

    const { data, error } = await query;
    if (error) {
      console.error('[admin/reviews GET]', error.message);
      return NextResponse.json({ success: false, error: 'Unable to load review moderation queue.' }, { status: 500 });
    }

    const reviews = await Promise.all(
      (data || []).map(async (r: any) => {
        const mediaWithUrls = await Promise.all(
          (r.hotel_review_media || []).map(async (m: any) => {
            let signedUrl: string | null = null;
            try {
              const { data: s } = await supabase.storage
                .from(m.storage_bucket || 'review-media')
                .createSignedUrl(m.storage_path, 3600);
              signedUrl = s?.signedUrl || null;
            } catch {}
            return {
              id: m.id,
              reviewId: m.review_id,
              userId: m.user_id,
              category: m.category,
              originalFilename: m.original_filename,
              mimeType: m.mime_type,
              fileSizeBytes: m.file_size_bytes,
              scanStatus: m.scan_status,
              moderationStatus: m.moderation_status,
              isPrivateDocument: m.is_private_document,
              signedUrl,
              createdAt: m.created_at,
            };
          })
        );

        return {
          id: r.id,
          hotelId: r.hotel_id,
          hotelName: r.hotels?.name || r.suggested_hotel_name || null,
          hotelDestination: r.hotels?.destination || r.suggested_destination || null,
          hotelSnapshot: r.hotels || null,
          suggestedHotelName: r.suggested_hotel_name,
          suggestedDestination: r.suggested_destination,
          userId: r.user_id,
          reviewerName: r.profiles?.full_name || r.profiles?.email || 'Traveler',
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
          syncError: r.sync_error,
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
            verificationNotes: o.verification_notes,
          })),
          media: mediaWithUrls,
          moderationHistory: (r.hotel_review_moderation_history || []).map((h: any) => ({
            id: h.id,
            action: h.action,
            priorStatus: h.prior_status,
            newStatus: h.new_status,
            moderatorEmail: h.moderator_email,
            rationale: h.rationale,
            createdAt: h.created_at,
          })),
        };
      })
    );

    return NextResponse.json({ success: true, reviews }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[admin/reviews GET]', err);
    return NextResponse.json({ success: false, error: 'Failed to load admin reviews.' }, { status: 500 });
  }
}
