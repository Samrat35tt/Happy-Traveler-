export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getFamilyById, updateFamily } from '@/lib/family/family-service';

export async function GET(
  req: NextRequest,
  { params }: { params: { familyId: string } }
) {
  try {
    const familyId = params.familyId;
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id') || 'local-user';

    const family = await getFamilyById(familyId, effectiveUserId, user ? supabase : undefined);
    if (!family) {
      return NextResponse.json({ success: false, error: 'Family not found.' }, { status: 404 });
    }

    return NextResponse.json({ success: true, family });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { familyId: string } }
) {
  try {
    const familyId = params.familyId;
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const body = await req.json();
    const success = await updateFamily(familyId, effectiveUserId, body, user ? supabase : undefined);

    return NextResponse.json({ success });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { familyId: string } }
) {
  try {
    const familyId = params.familyId;
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    // Soft delete / archive
    const success = await updateFamily(
      familyId,
      effectiveUserId,
      { familyStatus: 'ARCHIVED' },
      user ? supabase : undefined
    );

    return NextResponse.json({ success });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
