-- ==============================================================================
-- HappyTraveler — Migration Down: Revert Harden Chat RLS and Session Ownership
-- File: supabase/migrations/20261111000000_harden_chat_rls_and_session_ownership.down.sql
-- ==============================================================================

BEGIN;

DROP POLICY IF EXISTS "Users can manage only their own chat messages" ON public.chat_messages;

CREATE POLICY "Users can manage only their own chat messages" 
ON public.chat_messages FOR ALL 
USING (auth.uid() = user_id OR public.is_admin())
WITH CHECK (auth.uid() = user_id OR public.is_admin());

COMMIT;
