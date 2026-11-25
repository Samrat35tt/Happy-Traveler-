import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyResearchAdminSession } from '@/lib/security/research-admin-session';

export interface ResearchAdminIdentity {
  userId: string | null;
  email: string;
}

/**
 * Accept either a real Supabase admin profile or the separately signed,
 * short-lived session issued by the existing root-admin login.
 * Never trust the legacy unsigned admin_session cookie.
 */
export async function requireResearchAdmin(): Promise<ResearchAdminIdentity | null> {
  try {
    const sessionClient = createClient();
    const { data: { user }, error: userError } = await sessionClient.auth.getUser();

    if (!userError && user) {
      const adminClient = createAdminClient();
      const { data: profile, error: profileError } = await adminClient
        .from('profiles')
        .select('role, is_suspended')
        .eq('id', user.id)
        .maybeSingle();

      if (!profileError && profile && profile.is_suspended !== true &&
          (profile.role === 'admin' || profile.role === 'super_admin')) {
        return { userId: user.id, email: user.email || 'unknown' };
      }
    }
  } catch {
    // Continue to the separately signed root-admin session.
  }

  try {
    const token = cookies().get('admin_research_session')?.value;
    const session = verifyResearchAdminSession(token);
    if (session) return { userId: null, email: session.email };
  } catch {
    // Fail closed when request cookies are unavailable.
  }

  return null;
}
