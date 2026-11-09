export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { buildFamilyContext } from '@/lib/family/context-api';
import { checkUserFamilyAccess } from '@/lib/family/family-service';

/**
 * GET /api/family/[familyId]/context
 * Returns privacy-minimized structured family context for downstream engines (RAG, Orchestration, Matching).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { familyId: string } }
) {
  try {
    const { familyId } = params;
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id') || 'local-user';

    const isAuthorized = await checkUserFamilyAccess(
      familyId,
      effectiveUserId,
      'VIEW',
      user ? supabase : undefined
    );

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: You do not have access to this family.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const tripId = searchParams.get('tripId') || undefined;
    const travelStartDate = searchParams.get('travelStartDate') || undefined;

    const contextPayload = await buildFamilyContext(
      familyId,
      effectiveUserId,
      { tripId, travelStartDate },
      user ? supabase : undefined
    );

    return NextResponse.json({ success: true, context: contextPayload });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
