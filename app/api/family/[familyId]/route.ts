export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
import { getFamilyById, updateFamily } from '@/lib/family/family-service';

export async function GET(
  req: NextRequest,
  { params }: { params: { familyId: string } }
) {
  try {
    const familyId = params.familyId;
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const family = await getFamilyById(familyId, user.id, supabase);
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
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const body = await req.json();
    const success = await updateFamily(familyId, user.id, body, supabase);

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
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    // Soft delete / archive
    const success = await updateFamily(
      familyId,
      user.id,
      { familyStatus: 'ARCHIVED' },
      supabase
    );

    return NextResponse.json({ success });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
