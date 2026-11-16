-- ==============================================================================
-- Migration: 20261115000000_phase1_database_security_and_conversation_persistence.sql
-- Module: Database Security, Permissions, and Server-Side Conversation Persistence
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Hardened
-- Phase 1.3: Hardened PROCESSING State Enforcement, Strict Exactly-One Identity,
--            Active Guest Session Pruning Protection, Identity-Enforced Renewal,
--            and Immutable Hard Deadline Reclamation Bounding
-- ==============================================================================

BEGIN;

-- ─── 1. CHAT SESSIONS & CHAT MESSAGES SCHEMA ADJUSTMENTS ──────────────────────
-- Ensure chat_sessions.id and chat_messages.session_id are UUID
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' AND table_name = 'chat_sessions' AND column_name = 'id' AND data_type = 'text'
  ) THEN
    ALTER TABLE public.chat_messages DROP CONSTRAINT IF EXISTS chat_messages_session_id_fkey;
    ALTER TABLE public.chat_sessions ALTER COLUMN id TYPE UUID USING id::UUID;
    ALTER TABLE public.chat_messages ALTER COLUMN session_id TYPE UUID USING session_id::UUID;
    ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_session_id_fkey 
      FOREIGN KEY (session_id) REFERENCES public.chat_sessions(id) ON DELETE CASCADE;
  END IF;
END $$;

-- Allow guest sessions by dropping NOT NULL on user_id and adding guest_id
ALTER TABLE IF EXISTS public.chat_sessions ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE IF EXISTS public.chat_sessions ADD COLUMN IF NOT EXISTS guest_id TEXT;
ALTER TABLE IF EXISTS public.chat_sessions ADD COLUMN IF NOT EXISTS is_migrating BOOLEAN DEFAULT FALSE;
ALTER TABLE IF EXISTS public.chat_sessions ADD COLUMN IF NOT EXISTS migrated_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.chat_messages ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE IF EXISTS public.chat_messages ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE IF EXISTS public.chat_messages ADD COLUMN IF NOT EXISTS guest_id TEXT;
ALTER TABLE IF EXISTS public.chat_messages ADD COLUMN IF NOT EXISTS sender TEXT;
ALTER TABLE IF EXISTS public.chat_messages ADD COLUMN IF NOT EXISTS hotels_payload JSONB DEFAULT '{}'::jsonb;
-- DEF-10: Drop any misleading default on role so assistant messages are never silently misclassified
ALTER TABLE IF EXISTS public.chat_messages ALTER COLUMN role DROP DEFAULT;
-- Backfill any existing rows to ensure role and sender are mutually consistent
UPDATE public.chat_messages SET sender = role WHERE sender IS NULL AND role IS NOT NULL;
UPDATE public.chat_messages SET role = sender WHERE role IS NULL AND sender IS NOT NULL;

-- Enforce strict role and sender synchronization: role and sender must never contradict each other
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_chat_messages_role_sender_sync'
  ) THEN
    ALTER TABLE public.chat_messages ADD CONSTRAINT chk_chat_messages_role_sender_sync
      CHECK (role IS NULL OR sender IS NULL OR role = sender);
  END IF;
END $$;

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
-- Surrogate primary key with identity-scoped partial unique indexes to prevent cross-user key collision
CREATE TABLE IF NOT EXISTS public.chat_turn_idempotency (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key TEXT NOT NULL,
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
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_turn_owner CHECK ((user_id IS NOT NULL AND guest_id IS NULL) OR (user_id IS NULL AND guest_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_turn_idempotency_session ON public.chat_turn_idempotency(session_id);
CREATE INDEX IF NOT EXISTS idx_turn_idempotency_status_lease ON public.chat_turn_idempotency(status, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_turn_idempotency_key ON public.chat_turn_idempotency(idempotency_key);

-- Strict Identity-Scoped Idempotency Uniqueness:
-- Prevents cross-identity key collisions, pre-occupation attacks, and namespace poisoning
CREATE UNIQUE INDEX IF NOT EXISTS idx_turn_idem_user_key 
  ON public.chat_turn_idempotency (user_id, idempotency_key) 
  WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_turn_idem_guest_key 
  ON public.chat_turn_idempotency (guest_id, idempotency_key) 
  WHERE guest_id IS NOT NULL;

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
-- Consistent Lock Order: Lock chat_sessions FOR UPDATE first, then chat_turn_idempotency FOR UPDATE
-- Race-Safe First-Time Acquisition: Uses ON CONFLICT and exception trapping to guarantee zero unhandled 23505 errors
-- Hard-Deadline Reclamation Bounding: Strictly enforces immutable hard execution deadline upon lease reclamation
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
  v_now := clock_timestamp();
  v_lease_duration := (LEAST(GREATEST(p_lease_duration_ms, 5000), 60000) || ' milliseconds')::INTERVAL;
  v_hard_deadline := (LEAST(GREATEST(p_hard_deadline_ms, 10000), 300000) || ' milliseconds')::INTERVAL;

  -- 1. Identity validation: exactly one identity must be provided
  IF (p_user_id IS NULL AND p_guest_id IS NULL) OR (p_user_id IS NOT NULL AND p_guest_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_IDENTITY: Must provide either user_id or guest_id');
  END IF;

  IF p_session_id IS NULL OR p_idempotency_key IS NULL OR p_request_hash IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISSING_PARAMETERS: session_id, idempotency_key, and request_hash are required');
  END IF;

  -- 2. Lock or create chat_sessions row FOR UPDATE (consistent lock hierarchy)
  -- Uses INSERT ... ON CONFLICT (id) DO NOTHING to eliminate concurrent insertion race
  INSERT INTO public.chat_sessions (id, user_id, guest_id, title, created_at, updated_at)
  VALUES (p_session_id, p_user_id, p_guest_id, COALESCE(p_default_title, 'Family Trip Discussion'), v_now, v_now)
  ON CONFLICT (id) DO NOTHING;

  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  -- Verify session ownership & migration status
  IF p_user_id IS NOT NULL THEN
    IF v_session.user_id IS DISTINCT FROM p_user_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
    END IF;
  ELSE
    -- Guest turn: verify session is not currently migrating or already migrated
    IF v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED: Cannot start guest turn during or after session migration');
    END IF;
    IF v_session.guest_id IS DISTINCT FROM p_guest_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
    END IF;
  END IF;

  -- 3. Lock chat_turn_idempotency row FOR UPDATE using identity scope
  IF p_user_id IS NOT NULL THEN
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  ELSE
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE guest_id = p_guest_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    -- Brand new turn: attempt race-safe insert
    v_now := clock_timestamp();
    v_fencing_token := 1;
    v_lease_token := gen_random_uuid();

    BEGIN
      INSERT INTO public.chat_turn_idempotency (
        session_id,
        user_id,
        guest_id,
        idempotency_key,
        request_hash,
        status,
        fencing_token,
        lease_token,
        lease_expires_at,
        hard_deadline_at,
        created_at,
        updated_at
      ) VALUES (
        p_session_id,
        p_user_id,
        p_guest_id,
        p_idempotency_key,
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
    EXCEPTION WHEN unique_violation THEN
      -- Concurrent worker inserted between SELECT and INSERT: re-query FOR UPDATE
      IF p_user_id IS NOT NULL THEN
        SELECT * INTO v_idem FROM public.chat_turn_idempotency
        WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key FOR UPDATE;
      ELSE
        SELECT * INTO v_idem FROM public.chat_turn_idempotency
        WHERE guest_id = p_guest_id AND idempotency_key = p_idempotency_key FOR UPDATE;
      END IF;
    END;
  END IF;

  -- 4. Unified Validation & State Transition (Applies to both initial SELECT and unique_violation recovery)
  -- Refresh wall-clock time after acquiring row lock on chat_turn_idempotency and immediately before time-sensitive decisions
  v_now := clock_timestamp();

  IF v_idem.id IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_RECORD_NOT_FOUND');
  END IF;

  -- Check session alignment
  IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_KEY_REUSED_ACROSS_SESSIONS');
  END IF;

  -- Canonical request hash verification
  IF v_idem.request_hash IS DISTINCT FROM p_request_hash THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISMATCHED_REQUEST_HASH: Idempotency key already used with different request payload');
  END IF;

  -- Identity verification
  IF (p_user_id IS NOT NULL AND v_idem.user_id IS DISTINCT FROM p_user_id) OR
     (p_guest_id IS NOT NULL AND v_idem.guest_id IS DISTINCT FROM p_guest_id) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDENTITY_MISMATCH');
  END IF;

  -- If completed, return cached response for replay
  IF v_idem.status = 'COMPLETED' THEN
    RETURN jsonb_build_object(
      'status', 'COMPLETED_REPLAY',
      'fencing_token', v_idem.fencing_token,
      'response_payload', v_idem.response_payload
    );
  END IF;

  -- If processing, check lease expiration and immutable hard deadline
  IF v_idem.status = 'PROCESSING' THEN
    -- Lease active boundary: active when v_now < lease_expires_at
    IF v_now < v_idem.lease_expires_at THEN
      RETURN jsonb_build_object('status', 'IN_FLIGHT', 'error', 'Turn is currently being processed by active worker');
    END IF;

    -- Lease expired (v_now >= lease_expires_at) -> check immutable hard deadline
    IF v_now >= v_idem.hard_deadline_at THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'HARD_DEADLINE_EXCEEDED: Turn exceeded immutable hard execution deadline');
    END IF;

    -- Reclaim expired lease bounded by remaining hard deadline
    v_lease_duration := LEAST(v_lease_duration, v_idem.hard_deadline_at - v_now);
    v_fencing_token := v_idem.fencing_token + 1;
    v_lease_token := gen_random_uuid();
    UPDATE public.chat_turn_idempotency
    SET fencing_token = v_fencing_token,
        lease_token = v_lease_token,
        lease_expires_at = v_now + v_lease_duration,
        updated_at = v_now
    WHERE id = v_idem.id;

    RETURN jsonb_build_object(
      'status', 'LEASE_ACQUIRED',
      'fencing_token', v_fencing_token,
      'lease_token', v_lease_token
    );
  END IF;

  -- If failed, check hard deadline and allow safe retry inheriting existing hard deadline
  IF v_idem.status = 'FAILED' THEN
    IF v_now >= v_idem.hard_deadline_at THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'HARD_DEADLINE_EXCEEDED: Failed turn exceeded immutable hard execution deadline');
    END IF;

    v_lease_duration := LEAST(v_lease_duration, v_idem.hard_deadline_at - v_now);
    v_fencing_token := v_idem.fencing_token + 1;
    v_lease_token := gen_random_uuid();
    UPDATE public.chat_turn_idempotency
    SET fencing_token = v_fencing_token,
        lease_token = v_lease_token,
        status = 'PROCESSING',
        lease_expires_at = v_now + v_lease_duration,
        error_message = NULL,
        updated_at = v_now
    WHERE id = v_idem.id;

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
-- Consistent Lock Order: Lock chat_sessions FOR UPDATE first, then chat_turn_idempotency FOR UPDATE
-- Authorization Gate: Session ownership & identity match verified BEFORE returning cached COMPLETED payload
-- Strict State Gate: Requires status = 'PROCESSING' before committing (rejects FAILED, COMPLETED, etc.)
-- Strict Message Conflict Check: Rejects conflicting IDs or mismatched content; never silently ignores conflicts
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
  v_session RECORD;
  v_idem RECORD;
  v_existing_user_msg RECORD;
  v_existing_asst_msg RECORD;
  v_user_msg_found BOOLEAN := FALSE;
  v_asst_msg_found BOOLEAN := FALSE;
  v_now TIMESTAMPTZ;
  v_user_msg_id UUID;
  v_asst_msg_id UUID;
  v_user_content TEXT;
  v_asst_content TEXT;
BEGIN
  v_now := clock_timestamp();

  -- Require valid exactly-one identity
  IF (p_user_id IS NULL AND p_guest_id IS NULL) OR (p_user_id IS NOT NULL AND p_guest_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_IDENTITY: Must provide either user_id or guest_id');
  END IF;

  -- 1. Step 1 in Lock Order: Lock and verify chat_sessions FOR UPDATE
  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  -- Verify session ownership
  IF p_user_id IS NOT NULL THEN
    IF v_session.user_id IS DISTINCT FROM p_user_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
    END IF;
  ELSE
    -- Guard against migrating or already-migrated guest session
    IF v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED: Cannot commit guest turn during or after session migration');
    END IF;
    IF v_session.guest_id IS DISTINCT FROM p_guest_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
    END IF;
  END IF;

  -- 2. Step 2 in Lock Order: Lock and validate idempotency record FOR UPDATE using identity scope
  IF p_user_id IS NOT NULL THEN
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  ELSE
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE guest_id = p_guest_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_RECORD_NOT_FOUND');
  END IF;

  -- Verify session match
  IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MISMATCH');
  END IF;

  -- Identity match verification
  IF (p_user_id IS NOT NULL AND v_idem.user_id IS DISTINCT FROM p_user_id) OR
     (p_guest_id IS NOT NULL AND v_idem.guest_id IS DISTINCT FROM p_guest_id) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDENTITY_MISMATCH');
  END IF;

  -- If already completed, return already committed safely to verified owner
  IF v_idem.status = 'COMPLETED' THEN
    RETURN jsonb_build_object('status', 'ALREADY_COMMITTED', 'response_payload', v_idem.response_payload);
  END IF;

  -- STRICT STATE GATE: Must be in PROCESSING state to commit
  IF v_idem.status != 'PROCESSING' THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_STATE: Turn status must be PROCESSING to commit, current status is ' || v_idem.status);
  END IF;

  -- Fencing token validation (stale worker protection)
  IF v_idem.fencing_token != p_fencing_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'STALE_FENCING_TOKEN: Turn was reclaimed by a newer worker or migrated');
  END IF;

  -- Lease token validation
  IF v_idem.lease_token != p_lease_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_LEASE_TOKEN');
  END IF;

  -- Refresh wall-clock time after acquiring row locks and immediately before time-sensitive validation
  v_now := clock_timestamp();

  -- Lease expiration check: lease is expired once v_now >= lease_expires_at
  IF v_now >= v_idem.lease_expires_at THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'LEASE_EXPIRED: Worker lease expired before commit');
  END IF;

  -- Hard deadline check: hard deadline exceeded once v_now >= hard_deadline_at
  IF v_now >= v_idem.hard_deadline_at THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'HARD_DEADLINE_EXCEEDED: Turn exceeded hard execution deadline');
  END IF;

  -- 3. Extract Message IDs and Contents
  v_user_msg_id := (p_user_message->>'id')::UUID;
  v_user_content := p_user_message->>'content';
  v_asst_msg_id := (p_assistant_message->>'id')::UUID;
  v_asst_content := p_assistant_message->>'content';

  IF v_user_msg_id IS NULL OR v_asst_msg_id IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISSING_MESSAGE_ID');
  END IF;

  IF v_user_msg_id = v_asst_msg_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'DUPLICATE_MESSAGE_ID: User and assistant messages cannot share the same ID');
  END IF;

  -- 4. Pre-Write Validation: Validate All Existing Message Conflicts BEFORE Any Write
  -- Canonical lock acquisition order: Enforce deterministic UUID ordering (MIN first, MAX second)
  -- to prevent AB-BA deadlock cycles (40P01) when concurrent transactions process crossed client-supplied message IDs
  IF v_user_msg_id < v_asst_msg_id THEN
    SELECT * INTO v_existing_user_msg FROM public.chat_messages WHERE id = v_user_msg_id FOR UPDATE;
    v_user_msg_found := FOUND;
    SELECT * INTO v_existing_asst_msg FROM public.chat_messages WHERE id = v_asst_msg_id FOR UPDATE;
    v_asst_msg_found := FOUND;
  ELSE
    SELECT * INTO v_existing_asst_msg FROM public.chat_messages WHERE id = v_asst_msg_id FOR UPDATE;
    v_asst_msg_found := FOUND;
    SELECT * INTO v_existing_user_msg FROM public.chat_messages WHERE id = v_user_msg_id FOR UPDATE;
    v_user_msg_found := FOUND;
  END IF;

  -- Validate user message if it already exists
  IF v_user_msg_found THEN
    IF v_existing_user_msg.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: User message ID already exists in a different session');
    END IF;
    IF (p_user_id IS NOT NULL AND v_existing_user_msg.user_id IS DISTINCT FROM p_user_id) OR
       (p_guest_id IS NOT NULL AND v_existing_user_msg.guest_id IS DISTINCT FROM p_guest_id) THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: User message ID belongs to another identity');
    END IF;
    IF (v_existing_user_msg.sender IS DISTINCT FROM 'user' AND v_existing_user_msg.role IS DISTINCT FROM 'user') THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: User message ID exists with sender mismatch');
    END IF;
    IF v_existing_user_msg.content IS DISTINCT FROM v_user_content THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_CONTENT_CONFLICT: User message ID exists with conflicting content payload');
    END IF;
  END IF;

  -- Validate assistant message if it already exists BEFORE Any Write
  IF v_asst_msg_found THEN
    IF v_existing_asst_msg.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: Assistant message ID already exists in a different session');
    END IF;
    IF (p_user_id IS NOT NULL AND v_existing_asst_msg.user_id IS DISTINCT FROM p_user_id) OR
       (p_guest_id IS NOT NULL AND v_existing_asst_msg.guest_id IS DISTINCT FROM p_guest_id) THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: Assistant message ID belongs to another identity');
    END IF;
    IF (v_existing_asst_msg.sender IS DISTINCT FROM 'assistant' AND v_existing_asst_msg.role IS DISTINCT FROM 'assistant') THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: Assistant message ID exists with sender mismatch');
    END IF;
    IF v_existing_asst_msg.content IS DISTINCT FROM v_asst_content THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_CONTENT_CONFLICT: Assistant message ID exists with conflicting content payload');
    END IF;
  END IF;

  -- 5. Atomic Message Writes: Both messages validated with zero conflicts
  -- Insert in canonical order (matching lock acquisition order) to avoid any lock conversion inversion
  -- DEF-10: Populate BOTH role and sender with identical values to preserve full compatibility with all history readers
  -- Wrap write operations in subtransaction exception block to trap concurrent duplicate key collisions
  -- and return clean MESSAGE_ID_CONFLICT error with 0 partial writes.
  BEGIN
    IF v_user_msg_id < v_asst_msg_id THEN
      IF NOT v_user_msg_found THEN
        INSERT INTO public.chat_messages (
          id, session_id, user_id, guest_id, role, sender, content, hotels_payload, created_at
        ) VALUES (
          v_user_msg_id,
          p_session_id,
          p_user_id,
          p_guest_id,
          'user',
          'user',
          v_user_content,
          COALESCE(p_user_message->'hotels_payload', '{}'::jsonb),
          COALESCE((p_user_message->>'created_at')::TIMESTAMPTZ, v_now)
        );
      END IF;

      IF NOT v_asst_msg_found THEN
        INSERT INTO public.chat_messages (
          id, session_id, user_id, guest_id, role, sender, content, hotels_payload, created_at
        ) VALUES (
          v_asst_msg_id,
          p_session_id,
          p_user_id,
          p_guest_id,
          'assistant',
          'assistant',
          v_asst_content,
          COALESCE(p_assistant_message->'hotels_payload', '{}'::jsonb),
          COALESCE((p_assistant_message->>'created_at')::TIMESTAMPTZ, v_now)
        );
      END IF;
    ELSE
      IF NOT v_asst_msg_found THEN
        INSERT INTO public.chat_messages (
          id, session_id, user_id, guest_id, role, sender, content, hotels_payload, created_at
        ) VALUES (
          v_asst_msg_id,
          p_session_id,
          p_user_id,
          p_guest_id,
          'assistant',
          'assistant',
          v_asst_content,
          COALESCE(p_assistant_message->'hotels_payload', '{}'::jsonb),
          COALESCE((p_assistant_message->>'created_at')::TIMESTAMPTZ, v_now)
        );
      END IF;

      IF NOT v_user_msg_found THEN
        INSERT INTO public.chat_messages (
          id, session_id, user_id, guest_id, role, sender, content, hotels_payload, created_at
        ) VALUES (
          v_user_msg_id,
          p_session_id,
          p_user_id,
          p_guest_id,
          'user',
          'user',
          v_user_content,
          COALESCE(p_user_message->'hotels_payload', '{}'::jsonb),
          COALESCE((p_user_message->>'created_at')::TIMESTAMPTZ, v_now)
        );
      END IF;
    END IF;
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: Duplicate message ID inserted concurrently by another transaction');
  END;

  -- 6. Update session title and updated_at
  IF p_session_title IS NOT NULL AND (v_session.title = 'Family Trip Discussion' OR v_session.title = 'New Conversation' OR v_session.title IS NULL) THEN
    UPDATE public.chat_sessions SET title = p_session_title, updated_at = v_now WHERE id = p_session_id;
  ELSE
    UPDATE public.chat_sessions SET updated_at = v_now WHERE id = p_session_id;
  END IF;

  -- 7. Mark idempotency status COMPLETED with response payload
  UPDATE public.chat_turn_idempotency
  SET status = 'COMPLETED',
      response_payload = p_response_data,
      updated_at = v_now
  WHERE id = v_idem.id;

  RETURN jsonb_build_object('status', 'COMMITTED');
END;
$$;

-- ─── 7. RPC: RECORD CHAT TURN FAILURE ────────────────────────────────────────
-- Strict Exactly-One Identity Enforcement: Rejects both-null and both-present identities
-- Strict State Enforcement: Requires status = 'PROCESSING' to record failure
-- Lease Invalidation: Generates fresh lease token to prevent failed worker from subsequent commit
CREATE OR REPLACE FUNCTION public.record_chat_turn_failure(
  p_idempotency_key TEXT,
  p_fencing_token INTEGER,
  p_lease_token UUID,
  p_error_message TEXT,
  p_user_id UUID,
  p_guest_id TEXT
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
  v_now := clock_timestamp();

  -- Require valid exactly-one identity
  IF (p_user_id IS NULL AND p_guest_id IS NULL) OR (p_user_id IS NOT NULL AND p_guest_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_IDENTITY: Must provide either user_id or guest_id');
  END IF;

  -- Identity-scoped query
  IF p_user_id IS NOT NULL THEN
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  ELSE
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE guest_id = p_guest_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_RECORD_NOT_FOUND');
  END IF;

  -- Refresh wall-clock time after acquiring lock
  v_now := clock_timestamp();

  IF v_idem.status = 'COMPLETED' THEN
    RETURN jsonb_build_object('status', 'IGNORED', 'message', 'Turn already completed');
  END IF;

  IF v_idem.status = 'FAILED' THEN
    RETURN jsonb_build_object('status', 'ALREADY_FAILED', 'message', 'Turn already recorded as failed');
  END IF;

  IF v_idem.status != 'PROCESSING' THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_STATE: Turn status must be PROCESSING to record failure, current status is ' || v_idem.status);
  END IF;

  IF v_idem.fencing_token != p_fencing_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'STALE_FENCING_TOKEN');
  END IF;

  IF v_idem.lease_token != p_lease_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_LEASE_TOKEN');
  END IF;

  -- Invalidate lease token upon failure recording
  UPDATE public.chat_turn_idempotency
  SET status = 'FAILED',
      error_message = p_error_message,
      lease_token = gen_random_uuid(),
      updated_at = v_now
  WHERE id = v_idem.id;

  RETURN jsonb_build_object('status', 'RECORDED');
END;
$$;

-- ─── 8. RPC: RENEW CHAT TURN LEASE ───────────────────────────────────────────
-- Formal Bounded Lease Contract: Extends processing lease up to immutable hard deadline
-- Common Lock Hierarchy: Locks chat_sessions FOR UPDATE first, then chat_turn_idempotency FOR UPDATE
-- Strict Exactly-One Identity Enforcement: Requires verified user or guest identity (zero identity-free fallback)
CREATE OR REPLACE FUNCTION public.renew_chat_turn_lease(
  p_session_id UUID,
  p_idempotency_key TEXT,
  p_fencing_token INTEGER,
  p_lease_token UUID,
  p_user_id UUID,
  p_guest_id TEXT,
  p_extend_ms INTEGER DEFAULT 30000
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session RECORD;
  v_idem RECORD;
  v_now TIMESTAMPTZ;
  v_extension INTERVAL;
  v_new_expiry TIMESTAMPTZ;
BEGIN
  v_now := clock_timestamp();
  v_extension := (LEAST(GREATEST(p_extend_ms, 5000), 60000) || ' milliseconds')::INTERVAL;

  -- Require valid exactly-one identity
  IF (p_user_id IS NULL AND p_guest_id IS NULL) OR (p_user_id IS NOT NULL AND p_guest_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_IDENTITY: Must provide either user_id or guest_id');
  END IF;

  IF p_session_id IS NULL OR p_idempotency_key IS NULL OR p_lease_token IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISSING_PARAMETERS');
  END IF;

  -- 1. Step 1 in Lock Order: Lock chat_sessions FOR UPDATE
  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  -- Verify session ownership & migration status
  IF p_user_id IS NOT NULL THEN
    IF v_session.user_id IS DISTINCT FROM p_user_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
    END IF;
  ELSE
    -- Guard against migrating or already-migrated guest session
    IF v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED: Cannot renew lease during or after session migration');
    END IF;
    IF v_session.guest_id IS DISTINCT FROM p_guest_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
    END IF;
  END IF;

  -- 2. Step 2 in Lock Order: Strictly identity-scoped lookup with FOR UPDATE
  IF p_user_id IS NOT NULL THEN
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  ELSE
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE guest_id = p_guest_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_RECORD_NOT_FOUND');
  END IF;

  -- Verify session match
  IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MISMATCH');
  END IF;

  IF v_idem.status != 'PROCESSING' THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_STATE_FOR_RENEWAL: Turn is not currently processing, current status is ' || v_idem.status);
  END IF;

  IF v_idem.fencing_token != p_fencing_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'STALE_FENCING_TOKEN');
  END IF;

  IF v_idem.lease_token != p_lease_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_LEASE_TOKEN');
  END IF;

  -- Refresh wall-clock time after acquiring row locks and immediately before time-sensitive validation
  v_now := clock_timestamp();

  IF v_now >= v_idem.lease_expires_at THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'LEASE_ALREADY_EXPIRED');
  END IF;

  IF v_now >= v_idem.hard_deadline_at THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'HARD_DEADLINE_EXCEEDED');
  END IF;

  -- Bounded extension: never exceed immutable hard deadline
  v_new_expiry := LEAST(v_now + v_extension, v_idem.hard_deadline_at);

  UPDATE public.chat_turn_idempotency
  SET lease_expires_at = v_new_expiry,
      updated_at = v_now
  WHERE id = v_idem.id;

  RETURN jsonb_build_object(
    'status', 'RENEWED',
    'lease_expires_at', v_new_expiry,
    'hard_deadline_at', v_idem.hard_deadline_at
  );
END;
$$;

-- ─── 9. RPC: PRUNE EXPIRED CHAT RECORDS (MAINTENANCE SWEEPER) ─────────────────
-- Consistent Lock Order: Prunes expired guest sessions in chat_sessions FIRST (cascades to children),
--                        then prunes expired idempotency records SECOND.
-- Active Lease Protection: NEVER prunes a guest session with an active unexpired PROCESSING lease.
-- Concurrent Safety: Uses FOR UPDATE SKIP LOCKED to eliminate lock contention and deadlocks with in-flight turns.
-- Robust NULL Handling: COALESCE guards ensure expired/NULL records cannot evade cleanup.
CREATE OR REPLACE FUNCTION public.prune_expired_chat_records(
  p_idempotency_retention INTERVAL DEFAULT INTERVAL '24 hours',
  p_guest_session_retention INTERVAL DEFAULT INTERVAL '7 days'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ;
  v_pruned_guest_sessions INTEGER := 0;
  v_pruned_idempotency_records INTEGER := 0;
BEGIN
  v_now := clock_timestamp();

  -- 1. Consistent Lock Hierarchy: Prune expired guest sessions in chat_sessions FIRST
  -- Guest sessions with guest_id NOT NULL and created older than retention period
  -- Active turn protection: NEVER prune a session with an active unexpired PROCESSING lease
  -- Deleting from chat_sessions automatically cascades to chat_turn_idempotency and chat_messages
  WITH candidate_sessions AS (
    SELECT s.id
    FROM public.chat_sessions s
    WHERE s.guest_id IS NOT NULL
      AND s.user_id IS NULL
      AND s.migrated_at IS NULL
      AND COALESCE(s.created_at, s.updated_at, v_now) < (v_now - p_guest_session_retention)
      AND NOT EXISTS (
        SELECT 1 FROM public.chat_turn_idempotency i
        WHERE i.session_id = s.id
          AND i.status = 'PROCESSING'
          AND v_now < i.lease_expires_at
      )
    FOR UPDATE SKIP LOCKED
  ),
  deleted_sessions AS (
    DELETE FROM public.chat_sessions
    WHERE id IN (SELECT id FROM candidate_sessions)
    RETURNING id
  )
  SELECT count(*) INTO v_pruned_guest_sessions FROM deleted_sessions;

  -- 2. Prune old idempotency records SECOND
  -- Records with status COMPLETED or FAILED past their retention window
  -- Uses FOR UPDATE SKIP LOCKED to prevent lock contention with committing turns
  -- NULL handling: COALESCE ensures records cannot evade cleanup due to NULL timestamps
  WITH candidate_idem AS (
    SELECT id
    FROM public.chat_turn_idempotency
    WHERE status IN ('COMPLETED', 'FAILED')
      AND COALESCE(updated_at, created_at, v_now) < (v_now - p_idempotency_retention)
      AND COALESCE(lease_expires_at, v_now) <= v_now
    FOR UPDATE SKIP LOCKED
  ),
  deleted_idem AS (
    DELETE FROM public.chat_turn_idempotency
    WHERE id IN (SELECT id FROM candidate_idem)
    RETURNING id
  )
  SELECT count(*) INTO v_pruned_idempotency_records FROM deleted_idem;

  RETURN jsonb_build_object(
    'status', 'PRUNED',
    'pruned_guest_sessions', v_pruned_guest_sessions,
    'pruned_idempotency_records', v_pruned_idempotency_records
  );
END;
$$;

-- ─── 10. RPC: MIGRATE GUEST SESSION ──────────────────────────────────────────
-- Consistent Lock Order: Lock chat_sessions FOR UPDATE first, then chat_turn_idempotency FOR UPDATE
-- Strict Identity Verification: Requires both guest_id and target_user_id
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
  v_now := clock_timestamp();

  IF p_guest_session_id IS NULL OR p_guest_id IS NULL OR p_target_user_id IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISSING_PARAMETERS');
  END IF;

  -- 1. Lock guest session row FOR UPDATE first (consistent hierarchy)
  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_guest_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  -- 1. Explicit ownership conflict: If session already belongs to another user
  IF v_session.user_id IS NOT NULL AND v_session.user_id IS DISTINCT FROM p_target_user_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_OWNED_BY_ANOTHER_USER');
  END IF;

  -- 2. Idempotent Success: If already owned by this exact target user, return success immediately
  IF v_session.user_id = p_target_user_id THEN
    RETURN jsonb_build_object('status', 'SUCCESS', 'session_id', p_guest_session_id, 'already_migrated', true);
  END IF;

  -- 3. If marked as migrated but not owned by target user, fail
  IF v_session.migrated_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_ALREADY_MIGRATED');
  END IF;

  -- 4. Check guest ownership
  IF v_session.guest_id IS DISTINCT FROM p_guest_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_GUEST_SESSION');
  END IF;

  -- 2. Mark session as migrating to block new guest turns immediately
  UPDATE public.chat_sessions SET is_migrating = TRUE WHERE id = p_guest_session_id;

  -- 3. Lock all idempotency records for this session FOR UPDATE second
  PERFORM 1 FROM public.chat_turn_idempotency WHERE session_id = p_guest_session_id FOR UPDATE;

  -- Refresh wall-clock time after acquiring row locks and immediately before checking active turns
  v_now := clock_timestamp();

  -- 4. Check for active turns currently processing within lease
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

-- ─── 11. STRICT FUNCTION EXECUTE PRIVILEGES ──────────────────────────────────
-- Defeats default public execution privileges: revoke from public/anon/auth and grant strictly to service_role
REVOKE ALL ON FUNCTION public.acquire_chat_turn_lease FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_chat_turn_lease TO service_role;

REVOKE ALL ON FUNCTION public.commit_chat_turn FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_chat_turn TO service_role;

REVOKE ALL ON FUNCTION public.record_chat_turn_failure FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_chat_turn_failure TO service_role;

REVOKE ALL ON FUNCTION public.renew_chat_turn_lease FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.renew_chat_turn_lease TO service_role;

REVOKE ALL ON FUNCTION public.prune_expired_chat_records FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_expired_chat_records TO service_role;

REVOKE ALL ON FUNCTION public.migrate_guest_session FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_guest_session TO service_role;

COMMIT;
