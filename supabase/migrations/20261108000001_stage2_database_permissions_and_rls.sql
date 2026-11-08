-- ==============================================================================
-- Migration: 20261108000001_stage2_database_permissions_and_rls.sql
-- Module: Stage 2 — Database Permissions and RLS
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive
-- ==============================================================================

BEGIN;

-- ─── 1. SERVER-CONTROLLED TIMESTAMP TRIGGER ──────────────────────────────────
-- Sets updated_at server-side to prevent client-forged timestamps
-- Uses pg_temp in search_path to strictly isolate temporary objects
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    NEW.updated_at = clock_timestamp();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_set_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_set_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ─── 2. PARAMETERLESS ADMIN SELF-CHECK HELPER ────────────────────────────────
-- Secure SECURITY DEFINER helper with strict fixed search_path (pg_catalog first, pg_temp)
-- Avoids infinite RLS recursion by using SECURITY DEFINER
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles 
    WHERE id = auth.uid() 
      AND role IN ('admin', 'super_admin')
      AND is_suspended = FALSE
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- ─── 3. PROFILES TABLE PERMISSIONS & COMPREHENSIVE RLS AUDIT CLEANUP ─────────
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Revoke dangerous broad table-level mutations
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;

-- Grant SELECT to authenticated and service_role
GRANT SELECT ON TABLE public.profiles TO authenticated, service_role;

-- Grant REFERENCES on id to allow foreign key verification from child tables (e.g. search_queries)
GRANT REFERENCES (id) ON TABLE public.profiles TO anon, authenticated;

-- Grant column-level UPDATE strictly on approved non-privileged fields
-- updated_at, role, is_suspended, email, id are strictly omitted
GRANT UPDATE (
    full_name,
    phone,
    location,
    avatar_url,
    travel_style
) ON TABLE public.profiles TO authenticated;

-- Service role retains full administrative access
GRANT ALL ON TABLE public.profiles TO service_role;

-- Drop ALL audited legacy and variant policies on profiles to prevent permissive OR leaks
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
DROP POLICY IF EXISTS "Admins manage all profiles" ON public.profiles;
DROP POLICY IF EXISTS "Users can read own profile or Admins read all" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile or Admins update all" ON public.profiles;
DROP POLICY IF EXISTS "Profiles select own or admin" ON public.profiles;
DROP POLICY IF EXISTS "Profiles update self non-privileged" ON public.profiles;
DROP POLICY IF EXISTS "Profiles select policy" ON public.profiles;
DROP POLICY IF EXISTS "Profiles update own policy" ON public.profiles;
DROP POLICY IF EXISTS "Service role full access on profiles" ON public.profiles;

-- RLS Policy A: Service-role full access bypass
CREATE POLICY "Service role full access on profiles"
ON public.profiles FOR ALL
TO service_role
USING (TRUE)
WITH CHECK (TRUE);

-- RLS Policy B: Active users read own profile; Active admins read all profiles
-- Suspended users cannot read profiles
CREATE POLICY "Profiles select policy"
ON public.profiles FOR SELECT
TO authenticated
USING (
  (id = auth.uid() AND is_suspended = FALSE) OR public.is_admin()
);

-- RLS Policy C: Active users update own non-privileged profile fields
-- Suspended users cannot update profiles
CREATE POLICY "Profiles update own policy"
ON public.profiles FOR UPDATE
TO authenticated
USING (
  id = auth.uid() AND is_suspended = FALSE
)
WITH CHECK (
  id = auth.uid() AND is_suspended = FALSE
);

-- ─── 4. HOTELS TABLE PERMISSIONS & COMPREHENSIVE RLS AUDIT CLEANUP ───────────
ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;

-- Revoke all permissions from public and anon
REVOKE ALL ON TABLE public.hotels FROM PUBLIC, anon;

-- Anonymous users get strictly read-only access (Mutations denied by SQL grant)
GRANT SELECT ON TABLE public.hotels TO anon;

-- Authenticated users get minimum SQL privileges, strictly gated by RLS policies below
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hotels TO authenticated;

-- Service role retains full administrative access
GRANT ALL ON TABLE public.hotels TO service_role;

-- Drop ALL audited legacy and variant policies on hotels to prevent permissive OR leaks
DROP POLICY IF EXISTS "Public read active hotels" ON public.hotels;
DROP POLICY IF EXISTS "Admin full access on hotels" ON public.hotels;
DROP POLICY IF EXISTS "Anyone can view active hotels" ON public.hotels;
DROP POLICY IF EXISTS "Admins have full control over hotels" ON public.hotels;
DROP POLICY IF EXISTS "Anon public active hotels select" ON public.hotels;
DROP POLICY IF EXISTS "Authenticated hotels select" ON public.hotels;
DROP POLICY IF EXISTS "Admin hotels mutation" ON public.hotels;
DROP POLICY IF EXISTS "Service role full access on hotels" ON public.hotels;

-- RLS Policy 1: Service-role full access
CREATE POLICY "Service role full access on hotels"
ON public.hotels FOR ALL
TO service_role
USING (TRUE)
WITH CHECK (TRUE);

-- RLS Policy 2: Anonymous Public Read - Zero function calls, strictly active hotels
CREATE POLICY "Anon public active hotels select"
ON public.hotels FOR SELECT
TO anon
USING (status = 'Active');

-- RLS Policy 3: Authenticated Read - Active hotels OR verified active admin
CREATE POLICY "Authenticated hotels select"
ON public.hotels FOR SELECT
TO authenticated
USING (
  status = 'Active' OR public.is_admin()
);

-- RLS Policy 4: Authenticated Admin Mutation - Active admins only
CREATE POLICY "Admin hotels mutation"
ON public.hotels FOR ALL
TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

COMMIT;
