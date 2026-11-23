export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import fs from 'fs';
import path from 'path';

interface DiskFamilyMember {
  id: string;
  user_id: string;
  name: string;
  relationship: string;
  age: number;
  category?: string;
  ageBand?: string;
  accommodationRequirements?: string[];
  accessibilityRequirements?: string[];
  created_at: string;
}

function getDiskStorePath(): string {
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'user-family-members.json');
}

function loadDiskFamilyMembers(userId: string): DiskFamilyMember[] {
  try {
    const filePath = getDiskStorePath();
    if (fs.existsSync(filePath)) {
      const all: Record<string, DiskFamilyMember[]> = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(all[userId]) ? all[userId] : [];
    }
  } catch (e) {}
  return [];
}

function saveDiskFamilyMembers(userId: string, members: DiskFamilyMember[]): void {
  try {
    const filePath = getDiskStorePath();
    let all: Record<string, DiskFamilyMember[]> = {};
    if (fs.existsSync(filePath)) {
      try {
        all = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
      } catch (e) {}
    }
    all[userId] = members;
    fs.writeFileSync(filePath, JSON.stringify(all, null, 2), 'utf8');
  } catch (e) {}
}

/**
 * GET /api/user/family-members
 * Retrieves all family members for the authenticated user.
 */
export async function GET(req: NextRequest) {
  try {
    const { user, supabase } = await getAuthenticatedUser(req);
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

    const diskMembers = loadDiskFamilyMembers(user.id);

    // Use the service-role client only after authenticating the user above.
    // These tables intentionally have no client-facing RLS policies.
    try {
      const adminClient = createAdminClient();
      const { data: dbMembers, error: dbErr } = adminClient ? await adminClient
        .from('family_members')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }) : { data: null, error: null };

      if (!dbErr && Array.isArray(dbMembers) && dbMembers.length > 0) {
        // Merge with disk metadata if present
        const merged = dbMembers.map((dbM: any) => {
          const match = diskMembers.find((d) => d.id === dbM.id || d.name === dbM.name);
          return {
            id: dbM.id,
            user_id: user.id,
            name: dbM.name,
            relationship: dbM.relationship,
            age: dbM.age,
            category: match?.category || (dbM.age < 2 ? 'INFANT' : dbM.age < 18 ? 'CHILD' : 'ADULT'),
            ageBand: match?.ageBand || (dbM.age < 2 ? 'infant_0_2' : dbM.age < 13 ? 'child_4_12' : 'teen_13_17'),
            accommodationRequirements: match?.accommodationRequirements || [],
            accessibilityRequirements: match?.accessibilityRequirements || [],
            created_at: dbM.created_at,
          };
        });
        saveDiskFamilyMembers(user.id, merged);
        return NextResponse.json({ success: true, familyMembers: merged });
      }
    } catch (e) {
      console.warn('[API/USER/FAMILY-MEMBERS GET DB query warning]:', e);
    }

    // Return disk members if DB had 0 rows or errored
    return NextResponse.json({ success: true, familyMembers: diskMembers });
  } catch (err: any) {
    console.error('[API/USER/FAMILY-MEMBERS GET Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve family members.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/user/family-members
 * Adds a new family member for the authenticated user.
 */
export async function POST(req: NextRequest) {
  try {
    const { user, supabase } = await getAuthenticatedUser(req);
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
    if (!name || typeof name !== 'string' || !name.trim()) {
      return NextResponse.json(
        { success: false, error: 'Member name is required.' },
        { status: 400 }
      );
    }

    const parsedAge = typeof age === 'number' ? age : parseInt(age, 10);
    const validAge = !isNaN(parsedAge) && parsedAge >= 0 && parsedAge <= 120 ? parsedAge : 5;
    const cleanRel = typeof relationship === 'string' && relationship.trim() ? relationship.trim() : 'child';

    const newMemberId = body.id && typeof body.id === 'string' && !body.id.startsWith('member-')
      ? body.id
      : `mem-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    const newMember: DiskFamilyMember = {
      id: newMemberId,
      user_id: user.id,
      name: name.trim(),
      relationship: cleanRel,
      age: validAge,
      category: category || (validAge < 2 ? 'INFANT' : validAge < 18 ? 'CHILD' : 'ADULT'),
      ageBand: ageBand || (validAge < 2 ? 'infant_0_2' : validAge < 13 ? 'child_4_12' : 'teen_13_17'),
      accommodationRequirements: Array.isArray(accommodationRequirements) ? accommodationRequirements : [],
      accessibilityRequirements: Array.isArray(accessibilityRequirements) ? accessibilityRequirements : [],
      created_at: new Date().toISOString(),
    };

    // 1. Try DB insert
    try {
      const adminClient = createAdminClient();
      if (adminClient) {
        const { data: inserted, error: insErr } = await adminClient
          .from('family_members')
          .insert({
            user_id: user.id,
            name: newMember.name,
            relationship: newMember.relationship,
            age: newMember.age,
          })
          .select()
          .single();

        if (!insErr && inserted?.id) {
          newMember.id = inserted.id;
        }
      }
    } catch (dbErr) {
      console.warn('[API/USER/FAMILY-MEMBERS POST DB warning]:', dbErr);
    }

    // 2. Persist to disk store
    const existing = loadDiskFamilyMembers(user.id);
    const updated = [...existing.filter((m) => m.id !== newMember.id && m.name !== newMember.name), newMember];
    saveDiskFamilyMembers(user.id, updated);

    return NextResponse.json({
      success: true,
      familyMember: newMember,
      familyMembers: updated,
    });
  } catch (err: any) {
    console.error('[API/USER/FAMILY-MEMBERS POST Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to add family member.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/user/family-members
 * Deletes a family member for the authenticated user.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { user, supabase } = await getAuthenticatedUser(req);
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

    const url = new URL(req.url);
    const id = url.searchParams.get('id');
    const name = url.searchParams.get('name');

    if (!id && !name) {
      return NextResponse.json(
        { success: false, error: 'Member id or name is required.' },
        { status: 400 }
      );
    }

    // 1. Delete from DB if UUID
    if (id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      try {
        const adminClient = createAdminClient();
        if (adminClient) await adminClient
          .from('family_members')
          .delete()
          .eq('id', id)
          .eq('user_id', user.id);
      } catch (dbErr) {
        console.warn('[API/USER/FAMILY-MEMBERS DELETE DB warning]:', dbErr);
      }
    }

    // 2. Update disk store
    const existing = loadDiskFamilyMembers(user.id);
    const updated = existing.filter((m) => {
      if (id && m.id === id) return false;
      if (name && m.name === name) return false;
      return true;
    });
    saveDiskFamilyMembers(user.id, updated);

    return NextResponse.json({
      success: true,
      message: 'Family member removed successfully.',
      familyMembers: updated,
    });
  } catch (err: any) {
    console.error('[API/USER/FAMILY-MEMBERS DELETE Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to remove family member.' },
      { status: 500 }
    );
  }
}
