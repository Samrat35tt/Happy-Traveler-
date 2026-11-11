-- ==============================================================================
-- Down Migration: 20261112010000_cross_user_isolation_rls_hardening.down.sql
-- Purpose: Reverts RLS policies and composite indexes added in forward migration.
-- ==============================================================================

BEGIN;

DROP INDEX IF EXISTS public.idx_saved_hotels_user_created;
DROP INDEX IF EXISTS public.idx_trips_user_start;
DROP INDEX IF EXISTS public.idx_chat_sessions_user_updated;
DROP INDEX IF EXISTS public.idx_chat_messages_session_created;

ALTER POLICY "Users can manage only their saved hotels"
  ON public.saved_hotels
  TO public
  USING (((SELECT auth.uid()) = user_id) OR public.is_admin())
  WITH CHECK (((SELECT auth.uid()) = user_id) OR public.is_admin());

ALTER POLICY "Users can manage only their own trips"
  ON public.trips
  TO public
  USING (((SELECT auth.uid()) = user_id) OR public.is_admin())
  WITH CHECK (((SELECT auth.uid()) = user_id) OR public.is_admin());

ALTER POLICY "Users access own family members only"
  ON public.family_members
  TO public
  USING (((SELECT auth.uid()) = user_id) OR public.is_admin())
  WITH CHECK (((SELECT auth.uid()) = user_id) OR public.is_admin());

ALTER POLICY "Users can manage only their own chat sessions"
  ON public.chat_sessions
  TO public
  USING (((SELECT auth.uid()) = user_id) OR public.is_admin())
  WITH CHECK (((SELECT auth.uid()) = user_id) OR public.is_admin());

ALTER POLICY "Users can manage only their own chat messages"
  ON public.chat_messages
  TO public
  USING (
    (((SELECT auth.uid()) = user_id) AND EXISTS (
      SELECT 1 FROM public.chat_sessions cs
      WHERE cs.id = chat_messages.session_id
        AND cs.user_id = (SELECT auth.uid())
    )) OR public.is_admin()
  )
  WITH CHECK (
    (((SELECT auth.uid()) = user_id) AND EXISTS (
      SELECT 1 FROM public.chat_sessions cs
      WHERE cs.id = chat_messages.session_id
        AND cs.user_id = (SELECT auth.uid())
    )) OR public.is_admin()
  );

COMMIT;
