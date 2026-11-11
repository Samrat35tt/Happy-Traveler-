-- ==============================================================================
-- Migration: 20261112010000_cross_user_isolation_rls_hardening.sql
-- Purpose:   Enforce strict per-user RLS ownership isolation on all user-owned
--            tables (saved_hotels, trips, family_members, chat_sessions,
--            chat_messages, profiles, search_queries) and add composite indexes.
-- Safety:    Non-destructive DDL only (ALTER POLICY, CREATE INDEX IF NOT EXISTS,
--            REVOKE FROM anon). Preserves all existing rows.
-- ==============================================================================

BEGIN;

-- 1. Enforce strict owner-only RLS on saved_hotels (TO authenticated only, no cross-user OR is_admin() bypass,
--    and validate trip_id ownership if provided)
ALTER TABLE public.saved_hotels ENABLE ROW LEVEL SECURITY;

ALTER POLICY "Users can manage only their saved hotels"
  ON public.saved_hotels
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (
      trip_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.trips t
        WHERE t.id = trip_id
          AND t.user_id = (SELECT auth.uid())
      )
    )
  );

-- 2. Enforce strict owner-only RLS on trips (TO authenticated only)
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;

ALTER POLICY "Users can manage only their own trips"
  ON public.trips
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- 3. Enforce strict owner-only RLS on family_members (TO authenticated only)
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;

ALTER POLICY "Users access own family members only"
  ON public.family_members
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- 4. Enforce strict owner-only RLS on chat_sessions (TO authenticated only)
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;

ALTER POLICY "Users can manage only their own chat sessions"
  ON public.chat_sessions
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- 5. Enforce strict owner + session ownership RLS on chat_messages (TO authenticated only)
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

ALTER POLICY "Users can manage only their own chat messages"
  ON public.chat_messages
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.chat_sessions cs
      WHERE cs.id = chat_messages.session_id
        AND cs.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.chat_sessions cs
      WHERE cs.id = chat_messages.session_id
        AND cs.user_id = (SELECT auth.uid())
    )
  );

-- 6. Tighten profiles INSERT policy to authenticated role with InitPlan optimization
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER POLICY "Service role or signup can insert profile"
  ON public.profiles
  TO authenticated
  WITH CHECK (((SELECT auth.uid()) = id) OR public.is_admin());

-- 7. Prevent user_id spoofing on search_queries INSERT policies
ALTER TABLE public.search_queries ENABLE ROW LEVEL SECURITY;

ALTER POLICY "Users can insert search queries"
  ON public.search_queries
  TO anon, authenticated
  WITH CHECK ((user_id IS NULL) OR (user_id = (SELECT auth.uid())));

ALTER POLICY "Anyone can log search queries"
  ON public.search_queries
  TO anon, authenticated, service_role
  WITH CHECK ((user_id IS NULL) OR (user_id = (SELECT auth.uid())) OR ((auth.jwt() ->> 'role') = 'service_role'));

-- 8. Revoke direct table privileges from anon on strictly private user-owned tables
REVOKE ALL ON TABLE public.saved_hotels FROM anon;
REVOKE ALL ON TABLE public.trips FROM anon;
REVOKE ALL ON TABLE public.family_members FROM anon;
REVOKE ALL ON TABLE public.chat_sessions FROM anon;
REVOKE ALL ON TABLE public.chat_messages FROM anon;
REVOKE ALL ON TABLE public.profiles FROM anon;

-- 9. Performance & ownership-scoped composite indexes
CREATE INDEX IF NOT EXISTS idx_saved_hotels_user_created
  ON public.saved_hotels (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trips_user_start
  ON public.trips (user_id, start_date);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_updated
  ON public.chat_sessions (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session_created
  ON public.chat_messages (session_id, created_at ASC);

COMMIT;
