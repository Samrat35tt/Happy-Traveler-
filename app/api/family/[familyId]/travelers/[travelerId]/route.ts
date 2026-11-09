export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { updateTraveler, removeTraveler } from '@/lib/family/family-service';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { familyId: string; travelerId: string } }
) {
  try {
    const { travelerId } = params;
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const body = await req.json();
    const success = await updateTraveler(travelerId, effectiveUserId, body, user ? supabase : undefined);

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
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
      return NextResponse.json({ success: false, error: 'Unauthorized.' }, { status: 401 });
    }

    const success = await removeTraveler(travelerId, effectiveUserId, user ? supabase : undefined);
    return NextResponse.json({ success });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
