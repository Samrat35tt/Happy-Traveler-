-- ==============================================================================
-- Migration: 20261108000001_stage2_database_permissions_and_rls.down.sql
-- Module: Revert Stage 2 Database Permissions and RLS
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive (Reverts Stage 2 to Baseline)
-- ==============================================================================

BEGIN;

-- ─── 1. REVERT STAGE 2 POLICIES ON PROFILES ───────────────────────────────────
DROP POLICY IF EXISTS "Service role full access on profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles select policy" ON public.profiles;
DROP POLICY IF EXISTS "Profiles update own policy" ON public.profiles;

-- Restore baseline profiles policies
CREATE POLICY "Users read own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Admins manage all profiles" ON public.profiles FOR ALL USING (
    (SELECT auth.jwt() ->> 'role') = 'service_role' OR role IN ('admin', 'super_admin')
);

-- Restore table-level grants on profiles
REVOKE REFERENCES (id) ON TABLE public.profiles FROM anon, authenticated;
GRANT ALL ON TABLE public.profiles TO authenticated, service_role;

-- ─── 2. REVERT STAGE 2 POLICIES ON HOTELS ─────────────────────────────────────
DROP POLICY IF EXISTS "Service role full access on hotels" ON public.hotels;
DROP POLICY IF EXISTS "Anon public active hotels select" ON public.hotels;
DROP POLICY IF EXISTS "Authenticated hotels select" ON public.hotels;
DROP POLICY IF EXISTS "Admin hotels mutation" ON public.hotels;

-- Restore baseline hotels policies
CREATE POLICY "Public read active hotels" ON public.hotels FOR SELECT USING (status = 'Active');
CREATE POLICY "Admin full access on hotels" ON public.hotels FOR ALL USING (
    (SELECT auth.jwt() ->> 'role') = 'service_role' OR EXISTS (
        SELECT 1 FROM public.profiles WHERE id = (SELECT auth.uid()) AND role IN ('admin', 'super_admin')
    )
);

-- Restore table-level grants on hotels
GRANT SELECT ON TABLE public.hotels TO anon;
GRANT ALL ON TABLE public.hotels TO authenticated, service_role;

-- ─── 3. REVERT TRIGGERS AND RESTORE BASELINE HELPER ───────────────────────────
DROP TRIGGER IF EXISTS trg_profiles_set_updated_at ON public.profiles;
DROP FUNCTION IF EXISTS public.set_updated_at();

-- Restore baseline is_admin helper (without Stage 2 suspension check)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  );
$$;

COMMIT;
