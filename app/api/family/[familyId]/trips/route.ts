export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
import { checkUserFamilyAccess, createFamilyTrip, listTrips } from '@/lib/family/family-service';

/**
 * GET /api/family/[familyId]/trips
 * List all trips linked to this family.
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

    const trips = await listTrips(user.id, familyId, supabase);
    return NextResponse.json({ success: true, trips });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * POST /api/family/[familyId]/trips
 * Create a new trip linked to this family.
 */
export async function POST(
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
      'MEMBER',
      supabase
    );

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Cannot create trip for this family.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { title, destination, startDate, endDate, travelerIds, budgetPerNight, tripPreferences, status } = body;

    const newTrip = await createFamilyTrip(
      user.id,
      {
        familyId,
        title,
        destination,
        startDate,
        endDate,
        travelerIds,
        budgetPerNight,
        tripPreferences,
        status,
      },
      supabase
    );

    return NextResponse.json({ success: true, trip: newTrip }, { status: 201 });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 400;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
