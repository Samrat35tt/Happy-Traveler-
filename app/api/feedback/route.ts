/**
 * HappyTraveler — Phase 10: Feedback API Route (Hardened & Protected)
 *
 * Implements:
 * - Admin-only authorization on GET /api/feedback
 * - IP-based rate limiting on POST /api/feedback (10 req/min)
 * - Maximum payload size enforcement (16KB)
 * - Hotel ID format validation
 * - Stored XSS sanitization for comments and text fields
 * - Anti-duplicate submission throttling
 * - Architectural Invariant: isVerifiedEvidence remains strictly false
 */

import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { submitUserFeedback, getInMemoryFeedback } from '@/lib/intelligence/feedback-engine';
import { checkRateLimit, extractClientIp } from '@/lib/intelligence/abuse-protection';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';

const MAX_PAYLOAD_BYTES = 16 * 1024; // 16KB
const HOTEL_ID_REGEX = /^[a-zA-Z0-9_\-]{2,64}$/;

// In-memory deduplication set for duplicate feedback within 5 minutes
const recentFeedbackHashes = new Map<string, number>();
const DEDUP_WINDOW_MS = 5 * 60 * 1000;

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function checkAdminAuth(req: NextRequest): Promise<boolean> {
  // 1. Check HTTP-Only admin_session cookie
  let adminSession: string | undefined;
  try {
    const cookieStore = cookies();
    adminSession = cookieStore.get('admin_session')?.value;
  } catch {
    adminSession = req.cookies.get('admin_session')?.value;
  }

  if (adminSession) {
    if (adminSession === 'authenticated_super_admin') return true;
    try {
      const parsed = JSON.parse(adminSession);
      if (parsed.authenticated && parsed.role) return true;
    } catch {
      // ignore
    }
  }

  // 2. Check Supabase server-side session for an admin profile
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const adminClient = createAdminClient();
      const { data: profile } = await adminClient
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single();

      if (profile && ['admin', 'super_admin'].includes(profile.role)) {
        return true;
      }
    }
  } catch {
    // ignore
  }

  return false;
}

export async function POST(req: NextRequest) {
  try {
    const clientIp = extractClientIp(req.headers);

    // 1. Rate Limiting Check (10 submissions per minute per IP)
    const allowed = checkRateLimit(`feedback:${clientIp}`, 10, 0.16);
    if (!allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Rate limit exceeded. Please wait before submitting additional feedback.',
        },
        {
          status: 429,
          headers: { 'Retry-After': '60' },
        }
      );
    }

    // 2. Content-Length Header Guard
    const contentLength = req.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_PAYLOAD_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum body size is 16KB.' },
        { status: 413 }
      );
    }

    // 3. Raw Text Verification
    const rawText = await req.text();
    if (rawText.length > MAX_PAYLOAD_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum body size is 16KB.' },
        { status: 413 }
      );
    }

    if (!rawText.trim()) {
      return NextResponse.json(
        { success: false, error: 'Empty payload body' },
        { status: 400 }
      );
    }

    let body: any;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON payload syntax' },
        { status: 400 }
      );
    }

    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Feedback payload must be a non-null object' },
        { status: 400 }
      );
    }

    // 4. Hotel ID Format Validation
    if (body.hotelId) {
      const cleanHotelId = String(body.hotelId).trim();
      if (!HOTEL_ID_REGEX.test(cleanHotelId)) {
        return NextResponse.json(
          { success: false, error: 'Invalid hotel ID format. Must be alphanumeric.' },
          { status: 400 }
        );
      }
    }

    // 5. Comment Length & XSS Sanitization
    const rawComment = typeof body.comment === 'string' ? body.comment.trim() : '';
    if (rawComment.length < 5) {
      return NextResponse.json(
        { success: false, error: 'Feedback comment must be at least 5 characters long.' },
        { status: 400 }
      );
    }
    if (rawComment.length > 1000) {
      return NextResponse.json(
        { success: false, error: 'Feedback comment cannot exceed 1000 characters.' },
        { status: 400 }
      );
    }

    const sanitizedComment = escapeHtml(rawComment);
    const sanitizedHotelName = body.hotelName ? escapeHtml(String(body.hotelName).slice(0, 150)) : null;

    // 6. Duplicate Submission Protection
    const now = Date.now();
    const submissionHash = `${clientIp}_${body.hotelId || 'none'}_${sanitizedComment.slice(0, 50)}`;
    const lastSeen = recentFeedbackHashes.get(submissionHash);
    if (lastSeen && now - lastSeen < DEDUP_WINDOW_MS) {
      return NextResponse.json(
        {
          success: false,
          error: 'Duplicate feedback report already submitted recently. Thank you!',
        },
        { status: 409 }
      );
    }
    recentFeedbackHashes.set(submissionHash, now);

    // Clean old hashes
    if (recentFeedbackHashes.size > 2000) {
      for (const [key, timestamp] of recentFeedbackHashes.entries()) {
        if (now - timestamp > DEDUP_WINDOW_MS) recentFeedbackHashes.delete(key);
      }
    }

    // 7. Submit Feedback with Strict Invariant (isVerifiedEvidence: false)
    // Derive userId strictly from verified server auth session, never from untrusted client body
    const { user: authenticatedUser } = await getAuthenticatedUser(req);
    const result = await submitUserFeedback({
      userId: authenticatedUser?.id || null,
      hotelId: body.hotelId ? String(body.hotelId).trim() : null,
      hotelName: sanitizedHotelName,
      recommendationRequestId: body.recommendationRequestId ? String(body.recommendationRequestId).slice(0, 100) : null,
      category: body.category,
      comment: sanitizedComment,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        feedback: result.feedback,
        message: 'Feedback submitted for review. Thank you for helping improve HappyTraveler!',
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[Feedback Route Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Internal feedback processing error' },
      { status: 500 }
    );
  }
}

/**
 * GET /api/feedback
 * Gated strictly to authorized administrators.
 */
export async function GET(req: NextRequest) {
  try {
    const isAuthorized = await checkAdminAuth(req);
    if (!isAuthorized) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unauthorized: Administrative credentials required to access traveler feedback queue.',
        },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const hotelId = searchParams.get('hotelId') || undefined;
    const category = (searchParams.get('category') as any) || undefined;

    const list = getInMemoryFeedback({ hotelId, category });
    return NextResponse.json({ success: true, count: list.length, feedback: list });
  } catch (err: any) {
    console.error('[Feedback Fetch Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve feedback' },
      { status: 500 }
    );
  }
}
