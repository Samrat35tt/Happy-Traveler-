import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export interface ResearchAdminIdentity {
  userId: string;
}

/** Research APIs accept only a verified Supabase session and an active admin profile. */
export async function requireResearchAdmin(): Promise<ResearchAdminIdentity | null> {
  try {
    const sessionClient = createClient();
    const { data: { user }, error: userError } = await sessionClient.auth.getUser();
    if (userError || !user) return null;

    const adminClient = createAdminClient();
    const { data: profile, error: profileError } = await adminClient
      .from('profiles')
      .select('role, is_suspended')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError || !profile || profile.is_suspended === true) return null;
    if (profile.role !== 'admin' && profile.role !== 'super_admin') return null;
    return { userId: user.id };
  } catch {
    return null;
  }
}
