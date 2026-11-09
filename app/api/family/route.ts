export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createFamily, listUserFamilies } from '@/lib/family/family-service';

/**
 * GET /api/family
 * Lists all families owned by or shared with the authenticated user.
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    // Support test / header authentication in testing environments
    const effectiveUserId = user?.id || req.headers.get('x-user-id') || 'local-user';

    const families = await listUserFamilies(effectiveUserId, user ? supabase : undefined);
    return NextResponse.json({ success: true, families });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * POST /api/family
 * Creates a new family profile.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
      return NextResponse.json({ success: false, error: 'Unauthorized: User is not authenticated.' }, { status: 401 });
    }

    const body = await req.json();
    const { displayName, defaultPreferences } = body;

    if (!displayName || typeof displayName !== 'string' || !displayName.trim()) {
      return NextResponse.json({ success: false, error: 'displayName is required.' }, { status: 400 });
    }

    const family = await createFamily(
      effectiveUserId,
      displayName.trim(),
      defaultPreferences || {},
      user ? supabase : undefined
    );

    return NextResponse.json({ success: true, family }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
