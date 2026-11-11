export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
import { updateTraveler, removeTraveler } from '@/lib/family/family-service';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { familyId: string; travelerId: string } }
) {
  try {
    const { travelerId } = params;
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const body = await req.json();
    const success = await updateTraveler(travelerId, user.id, body, supabase);

    return NextResponse.json({ success });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { familyId: string; travelerId: string } }
) {
  try {
    const { travelerId } = params;
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const success = await removeTraveler(travelerId, user.id, supabase);
    return NextResponse.json({ success });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
