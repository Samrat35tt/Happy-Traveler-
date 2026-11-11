export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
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
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    const isAuthorized = await checkUserFamilyAccess(
      familyId,
      user.id,
      'VIEW',
      supabase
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
      user.id,
      { tripId, travelStartDate },
      supabase
    );

    return NextResponse.json({ success: true, context: contextPayload });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
