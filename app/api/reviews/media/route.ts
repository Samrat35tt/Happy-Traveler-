export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { validateAndScanMediaBuffer } from '@/lib/reviews/media-validator';
import type { ReviewMediaCategory } from '@/lib/reviews/types';

export async function POST(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Authentication required to upload media.' }, { status: 401 });
    }
    if (await isUserSuspended(user.id)) {
      return NextResponse.json({ success: false, error: 'Account is suspended.' }, { status: 403 });
    }

    const formData = await req.formData();
    const file = formData.get('file');
    const reviewId = String(formData.get('reviewId') || '').trim();
    const category = String(formData.get('category') || 'hotel') as ReviewMediaCategory;
    const isPrivateDocument = String(formData.get('isPrivateDocument') || 'false') === 'true';

    if (!reviewId || !(file instanceof File)) {
      return NextResponse.json({ success: false, error: 'reviewId and file are required.' }, { status: 400 });
    }

    const supabase = createAdminClient();
    const { data: ownedReview, error: revErr } = await supabase
      .from('hotel_reviews')
      .select('id, user_id, status')
      .eq('id', reviewId)
      .maybeSingle();

    if (revErr || !ownedReview) {
      return NextResponse.json({ success: false, error: 'Target review not found.' }, { status: 404 });
    }
    if (ownedReview.user_id !== user.id) {
      return NextResponse.json({ success: false, error: 'Forbidden: you do not own this review.' }, { status: 403 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const scanResult = await validateAndScanMediaBuffer({
      buffer,
      mimeType: file.type,
      filename: file.name,
      category,
    });

    if (!scanResult.valid) {
      return NextResponse.json({ success: false, error: scanResult.error || 'Invalid file.' }, { status: 400 });
    }

    const storagePath = `${user.id}/${reviewId}/${crypto.randomUUID()}_${scanResult.sanitizedFilename}`;

    const { error: uploadErr } = await supabase.storage
      .from('review-media')
      .upload(storagePath, buffer, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadErr) {
      console.error('[reviews/media POST upload]', uploadErr.message);
      return NextResponse.json({ success: false, error: 'Failed to store media securely.' }, { status: 500 });
    }

    const { data: mediaRow, error: dbErr } = await supabase
      .from('hotel_review_media')
      .insert({
        review_id: reviewId,
        user_id: user.id,
        category,
        storage_bucket: 'review-media',
        storage_path: storagePath,
        original_filename: scanResult.sanitizedFilename,
        mime_type: file.type,
        file_size_bytes: buffer.length,
        scan_status: scanResult.scanStatus,
        moderation_status: 'pending',
        is_private_document: isPrivateDocument,
      })
      .select('*')
      .single();

    if (dbErr) {
      await supabase.storage.from('review-media').remove([storagePath]).catch(() => {});
      return NextResponse.json({ success: false, error: 'Failed to record media metadata.' }, { status: 500 });
    }

    const { data: signed } = await supabase.storage
      .from('review-media')
      .createSignedUrl(storagePath, 3600);

    return NextResponse.json({
      success: true,
      media: {
        id: mediaRow.id,
        reviewId: mediaRow.review_id,
        category: mediaRow.category,
        originalFilename: mediaRow.original_filename,
        mimeType: mediaRow.mime_type,
        fileSizeBytes: mediaRow.file_size_bytes,
        moderationStatus: mediaRow.moderation_status,
        signedUrl: signed?.signedUrl || null,
      },
    });
  } catch (err) {
    console.error('[reviews/media POST]', err);
    return NextResponse.json({ success: false, error: 'Media upload failed.' }, { status: 500 });
  }
}
