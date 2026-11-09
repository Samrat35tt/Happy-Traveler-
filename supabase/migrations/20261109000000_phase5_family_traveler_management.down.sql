-- ==============================================================================
-- Rollback Migration: 20261109000000_phase5_family_traveler_management.down.sql
-- Module: Phase 5 - User, Family & Traveler Management
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Reversible Rollback Script
-- ==============================================================================

BEGIN;

-- Drop RLS Policies
DROP POLICY IF EXISTS "Users manage own deletion requests" ON public.account_deletion_requests;
DROP POLICY IF EXISTS "Users manage own consents" ON public.user_consents;
DROP POLICY IF EXISTS "Family admins/owners can manage travelers" ON public.travelers;
DROP POLICY IF EXISTS "Users can view travelers in their families" ON public.travelers;
DROP POLICY IF EXISTS "Family admins/owners manage memberships" ON public.family_memberships;
DROP POLICY IF EXISTS "Users view memberships for their families" ON public.family_memberships;
DROP POLICY IF EXISTS "Family owners can delete family" ON public.families;
DROP POLICY IF EXISTS "Family owners/admins can update family" ON public.families;
DROP POLICY IF EXISTS "Users can create their own families" ON public.families;
DROP POLICY IF EXISTS "Users can view authorized families" ON public.families;

-- Drop Helper Functions
DROP FUNCTION IF EXISTS public.is_family_admin_or_owner(UUID);
DROP FUNCTION IF EXISTS public.is_family_member(UUID);

-- Drop Tables in reverse dependency order
DROP TABLE IF EXISTS public.account_deletion_requests CASCADE;
DROP TABLE IF EXISTS public.user_consents CASCADE;
DROP TABLE IF EXISTS public.travelers CASCADE;
DROP TABLE IF EXISTS public.family_memberships CASCADE;
DROP TABLE IF EXISTS public.families CASCADE;

-- Revert Trips extensions
ALTER TABLE IF EXISTS public.trips
  DROP COLUMN IF EXISTS trip_preferences,
  DROP COLUMN IF EXISTS budget_per_night,
  DROP COLUMN IF EXISTS traveler_ids,
  DROP COLUMN IF EXISTS family_id;

-- Revert Profiles extensions
ALTER TABLE IF EXISTS public.profiles
  DROP COLUMN IF EXISTS timezone,
  DROP COLUMN IF EXISTS country_or_region,
  DROP COLUMN IF EXISTS preferred_language,
  DROP COLUMN IF EXISTS account_status;

COMMIT;
