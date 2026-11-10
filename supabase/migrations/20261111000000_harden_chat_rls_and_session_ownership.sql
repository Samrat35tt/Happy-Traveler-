-- ==============================================================================
-- HappyTraveler — Migration: Harden Chat RLS and Session Ownership
-- File: supabase/migrations/20261111000000_harden_chat_rls_and_session_ownership.sql
-- Description:
--   Ensures chat messages can ONLY be inserted or accessed in chat sessions
--   strictly owned by the authenticated user (or an administrator).
--   Prevents cross-user conversation injection or unauthorized session referencing.
-- ==============================================================================

BEGIN;

-- 1. Drop existing permissive chat_messages policy
DROP POLICY IF EXISTS "Users can manage only their own chat messages" ON public.chat_messages;

-- 2. Create hardened policy enforcing both user_id matching AND session ownership
CREATE POLICY "Users can manage only their own chat messages"
ON public.chat_messages FOR ALL
USING (
  ((auth.uid() = user_id) AND EXISTS (
    SELECT 1 FROM public.chat_sessions WHERE id = chat_messages.session_id AND user_id = auth.uid()
  )) OR public.is_admin()
)
WITH CHECK (
  ((auth.uid() = user_id) AND EXISTS (
    SELECT 1 FROM public.chat_sessions WHERE id = chat_messages.session_id AND user_id = auth.uid()
  )) OR public.is_admin()
);

COMMIT;
