export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { addTravelerToFamily, getFamilyById } from '@/lib/family/family-service';

/**
 * GET /api/family/[familyId]/travelers
 * Lists travelers in the family.
 */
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

    return NextResponse.json({ success: true, travelers: family.travelers || [] });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}

/**
 * POST /api/family/[familyId]/travelers
 * Adds a new traveler to the family.
 */
export async function POST(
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
    const { category, displayName, currentAge, birthYearMonth, relationship, accommodationRequirements, accessibilityRequirements } = body;

    if (!category) {
      return NextResponse.json({ success: false, error: 'Traveler category is required.' }, { status: 400 });
    }

    const traveler = await addTravelerToFamily(
      familyId,
      effectiveUserId,
      {
        category,
        displayName,
        currentAge,
        birthYearMonth,
        relationship,
        accommodationRequirements,
        accessibilityRequirements,
      },
      user ? supabase : undefined
    );

    return NextResponse.json({ success: true, traveler }, { status: 201 });
  } catch (err: any) {
    const status = err.message?.includes('Unauthorized') ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
