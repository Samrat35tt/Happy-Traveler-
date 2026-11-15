-- ==============================================================================
-- Rollback Migration: 20261115000000_phase1_database_security_and_conversation_persistence.down.sql
-- Module: Database Security, Permissions, and Server-Side Conversation Persistence
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Reversible Rollback
-- ==============================================================================

BEGIN;

-- 1. Drop Functions
DROP FUNCTION IF EXISTS public.prune_expired_chat_records(INTERVAL, INTERVAL);
DROP FUNCTION IF EXISTS public.renew_chat_turn_lease(UUID, TEXT, INTEGER, UUID, UUID, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.renew_chat_turn_lease(TEXT, INTEGER, UUID, UUID, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.renew_chat_turn_lease(TEXT, INTEGER, UUID, INTEGER, UUID, TEXT);
DROP FUNCTION IF EXISTS public.migrate_guest_session(UUID, TEXT, UUID);
DROP FUNCTION IF EXISTS public.record_chat_turn_failure(TEXT, INTEGER, UUID, TEXT, UUID, TEXT);
DROP FUNCTION IF EXISTS public.record_chat_turn_failure(TEXT, INTEGER, UUID, TEXT);
DROP FUNCTION IF EXISTS public.commit_chat_turn(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT);
DROP FUNCTION IF EXISTS public.acquire_chat_turn_lease(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT);

-- 2. Drop Private Orchestration Table & Associated Indexes
DROP TABLE IF EXISTS public.chat_turn_idempotency CASCADE;

-- 3. Restore chat_messages and chat_sessions Constraints & Policies
DROP POLICY IF EXISTS "Users can read own chat messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can read own chat sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Users can update own chat sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Users can delete own chat sessions" ON public.chat_sessions;

-- Restore baseline permissive policies
CREATE POLICY "Users can manage only their own chat sessions"
ON public.chat_sessions FOR ALL
TO authenticated
USING (((SELECT auth.uid()) = user_id) OR public.is_admin())
WITH CHECK (((SELECT auth.uid()) = user_id) OR public.is_admin());

CREATE POLICY "Users can manage only their own chat messages"
ON public.chat_messages FOR ALL
TO authenticated
USING (
  (((SELECT auth.uid()) = user_id) AND EXISTS (
    SELECT 1 FROM public.chat_sessions cs
    WHERE cs.id = chat_messages.session_id AND cs.user_id = (SELECT auth.uid())
  )) OR public.is_admin()
)
WITH CHECK (
  (((SELECT auth.uid()) = user_id) AND EXISTS (
    SELECT 1 FROM public.chat_sessions cs
    WHERE cs.id = chat_messages.session_id AND cs.user_id = (SELECT auth.uid())
  )) OR public.is_admin()
);

-- Restore grants
GRANT ALL ON TABLE public.chat_sessions TO authenticated, service_role;
GRANT ALL ON TABLE public.chat_messages TO authenticated, service_role;

-- Drop guest constraints and columns
ALTER TABLE IF EXISTS public.chat_messages DROP CONSTRAINT IF EXISTS chk_chat_messages_owner;
ALTER TABLE IF EXISTS public.chat_sessions DROP CONSTRAINT IF EXISTS chk_chat_sessions_owner;

DROP INDEX IF EXISTS public.idx_chat_messages_guest_id;
DROP INDEX IF EXISTS public.idx_chat_sessions_guest_id;

ALTER TABLE IF EXISTS public.chat_messages DROP COLUMN IF EXISTS guest_id;
ALTER TABLE IF EXISTS public.chat_sessions DROP COLUMN IF EXISTS guest_id;
ALTER TABLE IF EXISTS public.chat_sessions DROP COLUMN IF EXISTS is_migrating;
ALTER TABLE IF EXISTS public.chat_sessions DROP COLUMN IF EXISTS migrated_at;

COMMIT;
