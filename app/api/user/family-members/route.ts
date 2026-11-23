export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';

function unavailableStorage() {
  return NextResponse.json(
    { success: false, error: 'Durable storage is unavailable. Please try again shortly.' },
    { status: 503 }
  );
}

function normalizeMember(row: any) {
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    relationship: row.relationship,
    age: row.age,
    category: row.category || (row.age < 2 ? 'INFANT' : row.age < 18 ? 'CHILD' : 'ADULT'),
    ageBand: row.age_band || (row.age < 2 ? 'infant_0_2' : row.age < 13 ? 'child_4_12' : row.age < 18 ? 'teen_13_17' : 'adult_18_plus'),
    accommodationRequirements: Array.isArray(row.accommodation_requirements) ? row.accommodation_requirements : [],
    accessibilityRequirements: Array.isArray(row.accessibility_requirements) ? row.accessibility_requirements : [],
    created_at: row.created_at,
  };
}

async function fetchFamilyMembers(admin: any, userId: string) {
  const { data, error } = await admin
    .from('family_members')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return (data || []).map(normalizeMember);
}

/** GET /api/user/family-members */
export async function GET(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    if (await isUserSuspended(user.id)) {
      return NextResponse.json(
        { success: false, error: 'This account is suspended. Please connect to support.', isSuspended: true },
        { status: 403 }
      );
    }

    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return unavailableStorage();
    const admin = createAdminClient();
    const familyMembers = await fetchFamilyMembers(admin, user.id);
    return NextResponse.json({ success: true, familyMembers });
  } catch (err: any) {
    console.error('[API/USER/FAMILY-MEMBERS GET Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve family members from durable storage.' },
      { status: 500 }
    );
  }
}

/** POST /api/user/family-members */
export async function POST(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    if (await isUserSuspended(user.id)) {
      return NextResponse.json(
        { success: false, error: 'This account is suspended. Please connect to support.', isSuspended: true },
        { status: 403 }
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Malformed request: JSON payload is invalid.' },
        { status: 400 }
      );
    }

    const { name, relationship, age, category, ageBand, accommodationRequirements, accessibilityRequirements } = body || {};
    if (typeof name !== 'string' || !name.trim()) {
      return NextResponse.json(
        { success: false, error: 'Member name is required.' },
        { status: 400 }
      );
    }

    const parsedAge = typeof age === 'number' ? age : Number.parseInt(age, 10);
    if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120) {
      return NextResponse.json(
        { success: false, error: 'A valid age between 0 and 120 is required.' },
        { status: 400 }
      );
    }
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return unavailableStorage();

    const safeCategory = typeof category === 'string' && category.trim()
      ? category.trim()
      : parsedAge < 2 ? 'INFANT' : parsedAge < 18 ? 'CHILD' : 'ADULT';
    const safeAgeBand = typeof ageBand === 'string' && ageBand.trim()
      ? ageBand.trim()
      : parsedAge < 2 ? 'infant_0_2' : parsedAge < 13 ? 'child_4_12' : parsedAge < 18 ? 'teen_13_17' : 'adult_18_plus';
    const safeAccommodation = Array.isArray(accommodationRequirements)
      ? accommodationRequirements.filter((item: unknown) => typeof item === 'string')
      : [];
    const safeAccessibility = Array.isArray(accessibilityRequirements)
      ? accessibilityRequirements.filter((item: unknown) => typeof item === 'string')
      : [];

    const admin = createAdminClient();
    const { data, error } = await admin
      .from('family_members')
      .insert({
        user_id: user.id,
        name: name.trim(),
        relationship: typeof relationship === 'string' && relationship.trim() ? relationship.trim() : 'child',
        age: parsedAge,
        category: safeCategory,
        age_band: safeAgeBand,
        accommodation_requirements: safeAccommodation,
        accessibility_requirements: safeAccessibility,
      })
      .select('*')
      .single();

    if (error || !data) {
      console.error('[API/USER/FAMILY-MEMBERS POST DB error]:', error);
      return NextResponse.json(
        { success: false, error: 'Unable to save family member to durable storage.' },
        { status: 500 }
      );
    }

    const familyMember = normalizeMember(data);
    const familyMembers = await fetchFamilyMembers(admin, user.id);
    return NextResponse.json({ success: true, familyMember, familyMembers }, { status: 201 });
  } catch (err: any) {
    console.error('[API/USER/FAMILY-MEMBERS POST Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to add family member.' },
      { status: 500 }
    );
  }
}

/** DELETE /api/user/family-members */
export async function DELETE(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    if (await isUserSuspended(user.id)) {
      return NextResponse.json(
        { success: false, error: 'This account is suspended. Please connect to support.', isSuspended: true },
        { status: 403 }
      );
    }

    const id = req.nextUrl.searchParams.get('id');
    const name = req.nextUrl.searchParams.get('name');
    if (!id && !name) {
      return NextResponse.json(
        { success: false, error: 'Member id or name is required.' },
        { status: 400 }
      );
    }
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return unavailableStorage();

    const admin = createAdminClient();
    let query = admin.from('family_members').delete().eq('user_id', user.id);
    if (id) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        return NextResponse.json({ success: false, error: 'Member id must be a valid database ID.' }, { status: 400 });
      }
      query = query.eq('id', id);
    } else {
      query = query.eq('name', name);
    }

    const { error } = await query;
    if (error) {
      console.error('[API/USER/FAMILY-MEMBERS DELETE DB error]:', error);
      return NextResponse.json(
        { success: false, error: 'Unable to remove family member from durable storage.' },
        { status: 500 }
      );
    }

    const familyMembers = await fetchFamilyMembers(admin, user.id);
    return NextResponse.json({
      success: true,
      message: 'Family member removed successfully.',
      familyMembers,
    });
  } catch (err: any) {
    console.error('[API/USER/FAMILY-MEMBERS DELETE Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to remove family member.' },
      { status: 500 }
    );
  }
}
