/**
-- ==============================================================================
-- lib/operations/admin-auth.ts
-- Phase 11: Server-Side Administrative Authorization Helper
-- ==============================================================================
*/

import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export async function checkAdminAuth(req: NextRequest): Promise<boolean> {
  // 1. Check HTTP-Only admin_session cookie
  let adminSession: string | undefined;
  try {
    const cookieStore = cookies();
    adminSession = cookieStore.get('admin_session')?.value;
  } catch {
    adminSession = req.cookies.get('admin_session')?.value;
  }

  if (adminSession) {
    if (adminSession === 'authenticated_super_admin') return true;
    try {
      const parsed = JSON.parse(adminSession);
      if (parsed.authenticated && (parsed.role === 'admin' || parsed.role === 'super_admin')) {
        return true;
      }
    } catch {
      // ignore parse error
    }
  }

  // 2. Check Supabase server-side session for an admin profile
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const adminClient = createAdminClient();
      const { data: profile } = await adminClient
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single();
      if (profile && (profile.role === 'admin' || profile.role === 'super_admin')) {
        return true;
      }
    }
  } catch {
    // ignore supabase error
  }

  // 3. Check for Bearer Service Role Key in internal service-to-service calls
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && token === process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return true;
    }
  }

  return false;
}
