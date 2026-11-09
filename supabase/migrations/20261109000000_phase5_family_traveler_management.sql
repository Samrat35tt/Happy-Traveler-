-- ==============================================================================
-- Migration: 20261109000000_phase5_family_traveler_management.sql
-- Module: Phase 5 - User, Family & Traveler Management
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive
-- ==============================================================================

BEGIN;

-- ─── 1. USER PROFILES EXTENSIONS ──────────────────────────────────────────────
ALTER TABLE IF EXISTS public.profiles 
  ADD COLUMN IF NOT EXISTS account_status TEXT DEFAULT 'ACTIVE' 
    CHECK (account_status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'DELETION_REQUESTED', 'DELETED')),
  ADD COLUMN IF NOT EXISTS preferred_language TEXT DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS country_or_region TEXT,
  ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'UTC';

CREATE INDEX IF NOT EXISTS idx_profiles_account_status ON public.profiles(account_status);

-- ─── 2. FAMILIES MASTER TABLE ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.families (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    family_status TEXT DEFAULT 'ACTIVE' CHECK (family_status IN ('ACTIVE', 'ARCHIVED', 'DELETED')),
    default_preferences JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_families_owner ON public.families(owner_id);
CREATE INDEX IF NOT EXISTS idx_families_status ON public.families(family_status);

-- ─── 3. FAMILY MEMBERSHIPS (Sharing & Access Control) ────────────────────────
CREATE TABLE IF NOT EXISTS public.family_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role TEXT DEFAULT 'FAMILY_MEMBER' 
      CHECK (role IN ('FAMILY_OWNER', 'FAMILY_ADMIN', 'FAMILY_MEMBER', 'FAMILY_VIEWER')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    UNIQUE(family_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_family_memberships_user ON public.family_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_family_memberships_family ON public.family_memberships(family_id);

-- ─── 4. TRAVELERS TABLE (Privacy-Conscious Age Bands & Requirements) ─────────
CREATE TABLE IF NOT EXISTS public.travelers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('adult', 'child', 'infant', 'senior', 'ADULT', 'CHILD', 'INFANT', 'SENIOR')),
    display_name TEXT,
    age_band TEXT CHECK (age_band IN ('infant_0_2', 'toddler_2_4', 'child_4_12', 'teen_13_17', 'adult_18_64', 'senior_65_plus', 'unknown')),
    current_age INTEGER CHECK (current_age >= 0 AND current_age <= 120),
    birth_year_month TEXT, -- Privacy preserving approximate "YYYY-MM" for age-at-travel calculation
    relationship TEXT,
    accommodation_requirements JSONB DEFAULT '[]'::jsonb,
    accessibility_requirements JSONB DEFAULT '[]'::jsonb,
    status TEXT DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_travelers_family ON public.travelers(family_id);
CREATE INDEX IF NOT EXISTS idx_travelers_category ON public.travelers(category);

-- ─── 5. TRIPS TABLE EXTENSIONS (Family Linking & Budget) ─────────────────────
ALTER TABLE IF EXISTS public.trips
  ADD COLUMN IF NOT EXISTS family_id UUID REFERENCES public.families(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS traveler_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS budget_per_night NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS trip_preferences JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trips_family ON public.trips(family_id);

-- ─── 6. PRIVACY & CONSENT RECORDS ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    consent_type TEXT NOT NULL,
    granted BOOLEAN NOT NULL DEFAULT TRUE,
    policy_version TEXT DEFAULT '1.0',
    ip_address TEXT,
    granted_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_consents_user ON public.user_consents(user_id);
CREATE INDEX IF NOT EXISTS idx_user_consents_type ON public.user_consents(consent_type);

-- ─── 7. ACCOUNT DELETION REQUESTS (Privacy & GDPR/CCPA Compliance) ───────────
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    status TEXT DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'CANCELLED')),
    reason TEXT,
    requested_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    scheduled_for TIMESTAMPTZ NOT NULL DEFAULT (TIMEZONE('utc'::text, NOW()) + INTERVAL '30 DAYS'),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_deletion_requests_user ON public.account_deletion_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_deletion_requests_status ON public.account_deletion_requests(status);

-- ─── 8. ROW LEVEL SECURITY (RLS) POLICIES ───────────────────────────────────
ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.travelers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

-- Helper function: Check if current caller is a member of the given family
CREATE OR REPLACE FUNCTION public.is_family_member(f_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.family_memberships
    WHERE family_id = f_id AND user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.families
    WHERE id = f_id AND owner_id = auth.uid()
  ) OR public.is_admin();
$$;

-- Helper function: Check if current caller is an admin or owner of the given family
CREATE OR REPLACE FUNCTION public.is_family_admin_or_owner(f_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.family_memberships
    WHERE family_id = f_id AND user_id = auth.uid() AND role IN ('FAMILY_OWNER', 'FAMILY_ADMIN')
  ) OR EXISTS (
    SELECT 1 FROM public.families
    WHERE id = f_id AND owner_id = auth.uid()
  ) OR public.is_admin();
$$;

-- Families RLS Policies
DROP POLICY IF EXISTS "Users can view authorized families" ON public.families;
CREATE POLICY "Users can view authorized families"
ON public.families FOR SELECT
USING (public.is_family_member(id));

DROP POLICY IF EXISTS "Users can create their own families" ON public.families;
CREATE POLICY "Users can create their own families"
ON public.families FOR INSERT
WITH CHECK (auth.uid() = owner_id OR public.is_admin());

DROP POLICY IF EXISTS "Family owners/admins can update family" ON public.families;
CREATE POLICY "Family owners/admins can update family"
ON public.families FOR UPDATE
USING (public.is_family_admin_or_owner(id))
WITH CHECK (public.is_family_admin_or_owner(id));

DROP POLICY IF EXISTS "Family owners can delete family" ON public.families;
CREATE POLICY "Family owners can delete family"
ON public.families FOR DELETE
USING (owner_id = auth.uid() OR public.is_admin());

-- Family Memberships RLS Policies
DROP POLICY IF EXISTS "Users view memberships for their families" ON public.family_memberships;
CREATE POLICY "Users view memberships for their families"
ON public.family_memberships FOR SELECT
USING (user_id = auth.uid() OR public.is_family_member(family_id));

DROP POLICY IF EXISTS "Family admins/owners manage memberships" ON public.family_memberships;
CREATE POLICY "Family admins/owners manage memberships"
ON public.family_memberships FOR ALL
USING (public.is_family_admin_or_owner(family_id))
WITH CHECK (public.is_family_admin_or_owner(family_id));

-- Travelers RLS Policies
DROP POLICY IF EXISTS "Users can view travelers in their families" ON public.travelers;
CREATE POLICY "Users can view travelers in their families"
ON public.travelers FOR SELECT
USING (public.is_family_member(family_id));

DROP POLICY IF EXISTS "Family admins/owners can manage travelers" ON public.travelers;
CREATE POLICY "Family admins/owners can manage travelers"
ON public.travelers FOR ALL
USING (public.is_family_admin_or_owner(family_id))
WITH CHECK (public.is_family_admin_or_owner(family_id));

-- User Consents RLS Policies
DROP POLICY IF EXISTS "Users manage own consents" ON public.user_consents;
CREATE POLICY "Users manage own consents"
ON public.user_consents FOR ALL
USING (auth.uid() = user_id OR public.is_admin())
WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- Account Deletion Requests RLS Policies
DROP POLICY IF EXISTS "Users manage own deletion requests" ON public.account_deletion_requests;
CREATE POLICY "Users manage own deletion requests"
ON public.account_deletion_requests FOR ALL
USING (auth.uid() = user_id OR public.is_admin())
WITH CHECK (auth.uid() = user_id OR public.is_admin());

COMMIT;
