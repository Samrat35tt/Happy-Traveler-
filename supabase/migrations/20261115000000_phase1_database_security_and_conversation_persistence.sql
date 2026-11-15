-- ==============================================================================
-- Migration: 20261115000000_phase1_database_security_and_conversation_persistence.sql
-- Module: Database Security, Permissions, and Server-Side Conversation Persistence
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Hardened
-- ==============================================================================

BEGIN;

-- ─── 1. CHAT SESSIONS & CHAT MESSAGES SCHEMA ADJUSTMENTS ──────────────────────
-- Allow guest sessions by dropping NOT NULL on user_id and adding guest_id
ALTER TABLE IF EXISTS public.chat_sessions ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE IF EXISTS public.chat_sessions ADD COLUMN IF NOT EXISTS guest_id TEXT;
ALTER TABLE IF EXISTS public.chat_sessions ADD COLUMN IF NOT EXISTS is_migrating BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.chat_sessions ADD COLUMN IF NOT EXISTS migrated_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.chat_messages ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE IF EXISTS public.chat_messages ADD COLUMN IF NOT EXISTS guest_id TEXT;

-- Enforce strict mutual exclusivity: user_id OR guest_id must be populated
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_chat_sessions_owner'
  ) THEN
    ALTER TABLE public.chat_sessions ADD CONSTRAINT chk_chat_sessions_owner
      CHECK ((user_id IS NOT NULL AND guest_id IS NULL) OR (user_id IS NULL AND guest_id IS NOT NULL));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_chat_messages_owner'
  ) THEN
    ALTER TABLE public.chat_messages ADD CONSTRAINT chk_chat_messages_owner
      CHECK ((user_id IS NOT NULL AND guest_id IS NULL) OR (user_id IS NULL AND guest_id IS NOT NULL));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_chat_sessions_guest_id ON public.chat_sessions(guest_id) WHERE guest_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_messages_guest_id ON public.chat_messages(guest_id) WHERE guest_id IS NOT NULL;

-- ─── 2. PRIVATE ORCHESTRATION TABLE: CHAT TURN IDEMPOTENCY ───────────────────
CREATE TABLE IF NOT EXISTS public.chat_turn_idempotency (
    idempotency_key TEXT PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    guest_id TEXT,
    request_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PROCESSING', 'COMPLETED', 'FAILED')),
    fencing_token INTEGER NOT NULL DEFAULT 1,
    lease_token UUID NOT NULL DEFAULT gen_random_uuid(),
    lease_expires_at TIMESTAMPTZ NOT NULL,
    hard_deadline_at TIMESTAMPTZ NOT NULL,
    response_payload JSONB,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
    CONSTRAINT chk_turn_owner CHECK ((user_id IS NOT NULL AND guest_id IS NULL) OR (user_id IS NULL AND guest_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_turn_idempotency_session ON public.chat_turn_idempotency(session_id);
CREATE INDEX IF NOT EXISTS idx_turn_idempotency_status_lease ON public.chat_turn_idempotency(status, lease_expires_at);

-- ─── 3. STRICT DATABASE PERMISSIONS HARDENING ────────────────────────────────
-- chat_messages: authenticated SELECT only, anon NO privileges, server writes only
REVOKE ALL ON TABLE public.chat_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.chat_messages TO authenticated;
GRANT ALL ON TABLE public.chat_messages TO service_role;

-- chat_sessions: authenticated SELECT, DELETE, and UPDATE(title, updated_at) only
-- anon NO privileges, session creation server-side only
REVOKE ALL ON TABLE public.chat_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.chat_sessions TO authenticated;
GRANT UPDATE (title, updated_at) ON TABLE public.chat_sessions TO authenticated;
GRANT ALL ON TABLE public.chat_sessions TO service_role;

-- chat_turn_idempotency: private orchestration table, no direct browser access
REVOKE ALL ON TABLE public.chat_turn_idempotency FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.chat_turn_idempotency TO service_role;

-- ─── 4. ROW LEVEL SECURITY POLICIES ──────────────────────────────────────────
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_turn_idempotency ENABLE ROW LEVEL SECURITY;

-- chat_messages policies: SELECT only for authenticated owner
DROP POLICY IF EXISTS "Users can manage only their own chat messages" ON public.chat_messages;
DROP POLICY IF EXISTS "Users can read own chat messages" ON public.chat_messages;
CREATE POLICY "Users can read own chat messages"
  ON public.chat_messages
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.chat_sessions cs
      WHERE cs.id = chat_messages.session_id
        AND cs.user_id = (SELECT auth.uid())
    )
  );

-- chat_sessions policies: SELECT, UPDATE (rename), DELETE for authenticated owner
DROP POLICY IF EXISTS "Users can manage only their own chat sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Users can read own chat sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Users can update own chat sessions" ON public.chat_sessions;
DROP POLICY IF EXISTS "Users can delete own chat sessions" ON public.chat_sessions;

CREATE POLICY "Users can read own chat sessions"
  ON public.chat_sessions
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own chat sessions"
  ON public.chat_sessions
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can delete own chat sessions"
  ON public.chat_sessions
  FOR DELETE
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ─── 5. RPC: ACQUIRE CHAT TURN LEASE ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.acquire_chat_turn_lease(
  p_session_id UUID,
  p_user_id UUID,
  p_guest_id TEXT,
  p_idempotency_key TEXT,
  p_request_hash TEXT,
  p_lease_duration_ms INTEGER DEFAULT 30000,
  p_hard_deadline_ms INTEGER DEFAULT 120000,
  p_default_title TEXT DEFAULT 'Family Trip Discussion'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session RECORD;
  v_idem RECORD;
  v_fencing_token INTEGER;
  v_lease_token UUID;
  v_lease_duration INTERVAL;
  v_hard_deadline INTERVAL;
  v_now TIMESTAMPTZ;
BEGIN
  v_now := TIMEZONE('utc'::text, NOW());
  v_lease_duration := (p_lease_duration_ms || ' milliseconds')::INTERVAL;
  v_hard_deadline := (p_hard_deadline_ms || ' milliseconds')::INTERVAL;

  -- 1. Identity validation: exactly one identity must be provided
  IF (p_user_id IS NULL AND p_guest_id IS NULL) OR (p_user_id IS NOT NULL AND p_guest_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_IDENTITY: Must provide either user_id or guest_id');
  END IF;

  IF p_session_id IS NULL OR p_idempotency_key IS NULL OR p_request_hash IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISSING_PARAMETERS: session_id, idempotency_key, and request_hash are required');
  END IF;

  -- 2. Verify or create session atomically
  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR SHARE;
  IF NOT FOUND THEN
    INSERT INTO public.chat_sessions (id, user_id, guest_id, title, created_at, updated_at)
    VALUES (p_session_id, p_user_id, p_guest_id, COALESCE(p_default_title, 'Family Trip Discussion'), v_now, v_now);
  ELSE
    -- Verify session ownership
    IF p_user_id IS NOT NULL THEN
      IF v_session.user_id IS DISTINCT FROM p_user_id THEN
        RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
      END IF;
    ELSE
      -- Guest turn
      IF v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED');
      END IF;
      IF v_session.guest_id IS DISTINCT FROM p_guest_id THEN
        RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
      END IF;
    END IF;
  END IF;

  -- 3. Check idempotency record
  SELECT * INTO v_idem FROM public.chat_turn_idempotency WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF FOUND THEN
    -- Check session alignment
    IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_KEY_REUSED_ACROSS_SESSIONS');
    END IF;

    -- Check identity alignment
    IF (p_user_id IS NOT NULL AND v_idem.user_id IS DISTINCT FROM p_user_id) OR
       (p_guest_id IS NOT NULL AND v_idem.guest_id IS DISTINCT FROM p_guest_id) THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_KEY_IDENTITY_MISMATCH');
    END IF;

    -- Canonical request hash verification
    IF v_idem.request_hash IS DISTINCT FROM p_request_hash THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISMATCHED_REQUEST_HASH: Idempotency key already used with different request payload');
    END IF;

    -- If completed, return cached response for replay
    IF v_idem.status = 'COMPLETED' THEN
      RETURN jsonb_build_object(
        'status', 'COMPLETED_REPLAY',
        'fencing_token', v_idem.fencing_token,
        'response_payload', v_idem.response_payload
      );
    END IF;

    -- If processing, check lease expiration
    IF v_idem.status = 'PROCESSING' THEN
      IF v_now < v_idem.lease_expires_at THEN
        RETURN jsonb_build_object('status', 'IN_FLIGHT', 'error', 'Turn is currently being processed by active worker');
      END IF;
      -- Lease expired -> reclaim lease by bumping fencing token
      v_fencing_token := v_idem.fencing_token + 1;
      v_lease_token := gen_random_uuid();
      UPDATE public.chat_turn_idempotency
      SET fencing_token = v_fencing_token,
          lease_token = v_lease_token,
          lease_expires_at = v_now + v_lease_duration,
          updated_at = v_now
      WHERE idempotency_key = p_idempotency_key;

      RETURN jsonb_build_object(
        'status', 'LEASE_ACQUIRED',
        'fencing_token', v_fencing_token,
        'lease_token', v_lease_token
      );
    END IF;

    -- If failed, allow safe retry
    IF v_idem.status = 'FAILED' THEN
      v_fencing_token := v_idem.fencing_token + 1;
      v_lease_token := gen_random_uuid();
      UPDATE public.chat_turn_idempotency
      SET fencing_token = v_fencing_token,
          lease_token = v_lease_token,
          status = 'PROCESSING',
          lease_expires_at = v_now + v_lease_duration,
          hard_deadline_at = v_now + v_hard_deadline,
          error_message = NULL,
          updated_at = v_now
      WHERE idempotency_key = p_idempotency_key;

      RETURN jsonb_build_object(
        'status', 'LEASE_ACQUIRED',
        'fencing_token', v_fencing_token,
        'lease_token', v_lease_token
      );
    END IF;
  ELSE
    -- Brand new turn
    v_fencing_token := 1;
    v_lease_token := gen_random_uuid();
    INSERT INTO public.chat_turn_idempotency (
      idempotency_key,
      session_id,
      user_id,
      guest_id,
      request_hash,
      status,
      fencing_token,
      lease_token,
      lease_expires_at,
      hard_deadline_at,
      created_at,
      updated_at
    ) VALUES (
      p_idempotency_key,
      p_session_id,
      p_user_id,
      p_guest_id,
      p_request_hash,
      'PROCESSING',
      v_fencing_token,
      v_lease_token,
      v_now + v_lease_duration,
      v_now + v_hard_deadline,
      v_now,
      v_now
    );

    RETURN jsonb_build_object(
      'status', 'LEASE_ACQUIRED',
      'fencing_token', v_fencing_token,
      'lease_token', v_lease_token
    );
  END IF;

  RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNHANDLED_STATE');
END;
$$;

-- ─── 6. RPC: COMMIT CHAT TURN ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.commit_chat_turn(
  p_session_id UUID,
  p_idempotency_key TEXT,
  p_fencing_token INTEGER,
  p_lease_token UUID,
  p_user_id UUID,
  p_guest_id TEXT,
  p_user_message JSONB,
  p_assistant_message JSONB,
  p_response_data JSONB,
  p_session_title TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_idem RECORD;
  v_session RECORD;
  v_now TIMESTAMPTZ;
  v_user_msg_id UUID;
  v_asst_msg_id UUID;
BEGIN
  v_now := TIMEZONE('utc'::text, NOW());

  -- 1. Lock and validate idempotency record
  SELECT * INTO v_idem FROM public.chat_turn_idempotency WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_RECORD_NOT_FOUND');
  END IF;

  -- If already completed, return already committed
  IF v_idem.status = 'COMPLETED' THEN
    RETURN jsonb_build_object('status', 'ALREADY_COMMITTED', 'response_payload', v_idem.response_payload);
  END IF;

  -- Verify session match
  IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MISMATCH');
  END IF;

  -- Identity match
  IF (p_user_id IS NOT NULL AND v_idem.user_id IS DISTINCT FROM p_user_id) OR
     (p_guest_id IS NOT NULL AND v_idem.guest_id IS DISTINCT FROM p_guest_id) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDENTITY_MISMATCH');
  END IF;

  -- Fencing token validation (stale worker protection)
  IF v_idem.fencing_token != p_fencing_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'STALE_FENCING_TOKEN: Turn was reclaimed by a newer worker or migrated');
  END IF;

  -- Lease token validation
  IF v_idem.lease_token != p_lease_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_LEASE_TOKEN');
  END IF;

  -- Lease expiration check
  IF v_now > v_idem.lease_expires_at THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'LEASE_EXPIRED: Worker lease expired before commit');
  END IF;

  -- Hard deadline check
  IF v_now > v_idem.hard_deadline_at THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'HARD_DEADLINE_EXCEEDED: Turn exceeded hard execution deadline');
  END IF;

  -- 2. Verify and lock session
  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  -- Guard against migrating guest session
  IF p_guest_id IS NOT NULL AND (v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED');
  END IF;

  -- 3. Insert user message atomically
  v_user_msg_id := (p_user_message->>'id')::UUID;
  INSERT INTO public.chat_messages (
    id, session_id, user_id, guest_id, sender, content, hotels_payload, created_at
  ) VALUES (
    v_user_msg_id,
    p_session_id,
    p_user_id,
    p_guest_id,
    'user',
    p_user_message->>'content',
    COALESCE(p_user_message->'hotels_payload', '{}'::jsonb),
    COALESCE((p_user_message->>'created_at')::TIMESTAMPTZ, v_now)
  )
  ON CONFLICT (id) DO NOTHING;

  -- 4. Insert assistant message atomically
  v_asst_msg_id := (p_assistant_message->>'id')::UUID;
  INSERT INTO public.chat_messages (
    id, session_id, user_id, guest_id, sender, content, hotels_payload, created_at
  ) VALUES (
    v_asst_msg_id,
    p_session_id,
    p_user_id,
    p_guest_id,
    'assistant',
    p_assistant_message->>'content',
    COALESCE(p_assistant_message->'hotels_payload', '{}'::jsonb),
    COALESCE((p_assistant_message->>'created_at')::TIMESTAMPTZ, v_now)
  )
  ON CONFLICT (id) DO NOTHING;

  -- 5. Update session updated_at and title if appropriate
  IF p_session_title IS NOT NULL AND (v_session.title = 'Family Trip Discussion' OR v_session.title = 'New Conversation' OR v_session.title IS NULL) THEN
    UPDATE public.chat_sessions SET title = p_session_title, updated_at = v_now WHERE id = p_session_id;
  ELSE
    UPDATE public.chat_sessions SET updated_at = v_now WHERE id = p_session_id;
  END IF;

  -- 6. Mark idempotency status COMPLETED with response payload
  UPDATE public.chat_turn_idempotency
  SET status = 'COMPLETED',
      response_payload = p_response_data,
      updated_at = v_now
  WHERE idempotency_key = p_idempotency_key;

  RETURN jsonb_build_object('status', 'COMMITTED');
END;
$$;

-- ─── 7. RPC: RECORD CHAT TURN FAILURE ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.record_chat_turn_failure(
  p_idempotency_key TEXT,
  p_fencing_token INTEGER,
  p_lease_token UUID,
  p_error_message TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_idem RECORD;
  v_now TIMESTAMPTZ;
BEGIN
  v_now := TIMEZONE('utc'::text, NOW());
  SELECT * INTO v_idem FROM public.chat_turn_idempotency WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_RECORD_NOT_FOUND');
  END IF;

  IF v_idem.status = 'COMPLETED' THEN
    RETURN jsonb_build_object('status', 'IGNORED', 'message', 'Turn already completed');
  END IF;

  IF v_idem.fencing_token != p_fencing_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'STALE_FENCING_TOKEN');
  END IF;

  IF v_idem.lease_token != p_lease_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_LEASE_TOKEN');
  END IF;

  UPDATE public.chat_turn_idempotency
  SET status = 'FAILED',
      error_message = p_error_message,
      updated_at = v_now
  WHERE idempotency_key = p_idempotency_key;

  RETURN jsonb_build_object('status', 'RECORDED');
END;
$$;

-- ─── 8. RPC: MIGRATE GUEST SESSION ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.migrate_guest_session(
  p_guest_session_id UUID,
  p_guest_id TEXT,
  p_target_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session RECORD;
  v_active_turn RECORD;
  v_now TIMESTAMPTZ;
BEGIN
  v_now := TIMEZONE('utc'::text, NOW());

  IF p_guest_session_id IS NULL OR p_guest_id IS NULL OR p_target_user_id IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISSING_PARAMETERS');
  END IF;

  -- 1. Lock guest session row
  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_guest_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  -- Concurrent idempotency: If already migrated to this target user, return success immediately
  IF v_session.migrated_at IS NOT NULL OR v_session.user_id = p_target_user_id THEN
    RETURN jsonb_build_object('status', 'SUCCESS', 'session_id', p_guest_session_id, 'already_migrated', true);
  END IF;

  -- If session belongs to another user, fail
  IF v_session.user_id IS NOT NULL AND v_session.user_id IS DISTINCT FROM p_target_user_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_OWNED_BY_ANOTHER_USER');
  END IF;

  -- Check guest ownership
  IF v_session.guest_id IS DISTINCT FROM p_guest_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_GUEST_SESSION');
  END IF;

  -- 2. Mark session as migrating to block new guest turns
  UPDATE public.chat_sessions SET is_migrating = TRUE WHERE id = p_guest_session_id;

  -- 3. Lock all idempotency records for this session
  PERFORM 1 FROM public.chat_turn_idempotency WHERE session_id = p_guest_session_id FOR UPDATE;

  -- 4. Check for active turns currently processing
  SELECT * INTO v_active_turn 
  FROM public.chat_turn_idempotency 
  WHERE session_id = p_guest_session_id 
    AND status = 'PROCESSING' 
    AND v_now < lease_expires_at
  LIMIT 1;

  IF FOUND THEN
    -- Active turn in flight: unlock migrating flag and notify caller
    UPDATE public.chat_sessions SET is_migrating = FALSE WHERE id = p_guest_session_id;
    RETURN jsonb_build_object('status', 'BLOCKED_ACTIVE_TURN', 'error', 'An active turn is currently processing on this session. Retry once completed.');
  END IF;

  -- 5. Invalidate any stale workers by bumping fencing token
  UPDATE public.chat_turn_idempotency
  SET fencing_token = fencing_token + 1,
      user_id = p_target_user_id,
      guest_id = NULL,
      updated_at = v_now
  WHERE session_id = p_guest_session_id;

  -- 6. Atomically migrate chat_messages and chat_sessions
  UPDATE public.chat_messages
  SET user_id = p_target_user_id,
      guest_id = NULL
  WHERE session_id = p_guest_session_id;

  UPDATE public.chat_sessions
  SET user_id = p_target_user_id,
      guest_id = NULL,
      is_migrating = FALSE,
      migrated_at = v_now,
      updated_at = v_now
  WHERE id = p_guest_session_id;

  RETURN jsonb_build_object('status', 'SUCCESS', 'session_id', p_guest_session_id);
END;
$$;

-- ─── 9. FUNCTION EXECUTE PERMISSIONS ─────────────────────────────────────────
REVOKE ALL ON FUNCTION public.acquire_chat_turn_lease FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_chat_turn_lease TO service_role;

REVOKE ALL ON FUNCTION public.commit_chat_turn FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_chat_turn TO service_role;

REVOKE ALL ON FUNCTION public.record_chat_turn_failure FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_chat_turn_failure TO service_role;

REVOKE ALL ON FUNCTION public.migrate_guest_session FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_guest_session TO service_role;

COMMIT;
