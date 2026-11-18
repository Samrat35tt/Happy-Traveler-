-- ==============================================================================
-- HappyTraveler — Migration 20261115000001
-- Module: Phase 2 Canonical Conversation State & Requirement Lifecycle Engine
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Hardened
-- ==============================================================================

BEGIN;

-- ─── 1. EXTEND chat_sessions WITH VERSIONED CANONICAL STATE ───────────────────
ALTER TABLE public.chat_sessions
  ADD COLUMN IF NOT EXISTS canonical_state JSONB DEFAULT '{}'::jsonb;

ALTER TABLE public.chat_sessions
  ADD COLUMN IF NOT EXISTS state_version INTEGER NOT NULL DEFAULT 0;

-- Ensure default privileges protect the new columns:
-- Authenticated users have UPDATE ONLY ON (title, updated_at), preserving browser isolation.
-- Direct browser writes to canonical_state and state_version remain strictly forbidden.

-- ─── 2. RPC: ACQUIRE CHAT TURN LEASE (Phase 2 Update) ─────────────────────────
-- Locks chat_sessions FOR UPDATE first, returns current canonical_state and state_version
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
  v_now TIMESTAMPTZ;
  v_lease_duration INTERVAL;
  v_hard_deadline INTERVAL;
  v_lease_token UUID;
  v_fencing_token INTEGER;
BEGIN
  v_now := TIMEZONE('utc'::text, NOW());
  v_lease_duration := (p_lease_duration_ms || ' milliseconds')::INTERVAL;
  v_hard_deadline := (p_hard_deadline_ms || ' milliseconds')::INTERVAL;

  -- 1. Input parameter validation
  IF p_session_id IS NULL OR p_idempotency_key IS NULL OR p_request_hash IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISSING_PARAMETERS: session_id, idempotency_key, and request_hash are required');
  END IF;

  -- 2. Lock chat_sessions row FOR UPDATE (consistent lock hierarchy)
  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.chat_sessions (id, user_id, guest_id, title, canonical_state, state_version, created_at, updated_at)
    VALUES (p_session_id, p_user_id, p_guest_id, COALESCE(p_default_title, 'Family Trip Discussion'), '{}'::jsonb, 0, v_now, v_now)
    RETURNING * INTO v_session;
  ELSE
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
  END IF;

  -- 3. Lock chat_turn_idempotency row FOR UPDATE
  IF p_user_id IS NOT NULL THEN
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  ELSE
    SELECT * INTO v_idem FROM public.chat_turn_idempotency
    WHERE guest_id = p_guest_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  END IF;

  IF FOUND THEN
    -- Check session alignment
    IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MISMATCH: Idempotency key already bound to different session');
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
        'response_payload', v_idem.response_payload,
        'state_version', v_session.state_version,
        'canonical_state', v_session.canonical_state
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
        'lease_token', v_lease_token,
        'state_version', v_session.state_version,
        'canonical_state', v_session.canonical_state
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
        'lease_token', v_lease_token,
        'state_version', v_session.state_version,
        'canonical_state', v_session.canonical_state
      );
    END IF;
  ELSE
    -- Brand new turn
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
        'lease_token', v_lease_token,
        'state_version', v_session.state_version,
        'canonical_state', v_session.canonical_state
      );
    EXCEPTION WHEN unique_violation THEN
      IF p_user_id IS NOT NULL THEN
        SELECT * INTO v_idem FROM public.chat_turn_idempotency
        WHERE user_id = p_user_id AND idempotency_key = p_idempotency_key FOR UPDATE;
      ELSE
        SELECT * INTO v_idem FROM public.chat_turn_idempotency
        WHERE guest_id = p_guest_id AND idempotency_key = p_idempotency_key FOR UPDATE;
      END IF;

      IF FOUND THEN
        IF v_idem.status = 'COMPLETED' THEN
          RETURN jsonb_build_object(
            'status', 'COMPLETED_REPLAY',
            'fencing_token', v_idem.fencing_token,
            'response_payload', v_idem.response_payload,
            'state_version', v_session.state_version,
            'canonical_state', v_session.canonical_state
          );
        END IF;
        IF v_idem.status = 'PROCESSING' AND v_now < v_idem.lease_expires_at THEN
          RETURN jsonb_build_object('status', 'IN_FLIGHT', 'error', 'Turn is currently being processed by active worker');
        END IF;
      END IF;

      RETURN jsonb_build_object('status', 'IN_FLIGHT', 'error', 'Concurrent turn acquisition in progress');
    END;
  END IF;

  RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNHANDLED_STATE');
END;
$$;

-- ─── 3. RPC: COMMIT CHAT TURN (Phase 2 Update with OCC) ───────────────────────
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
  p_session_title TEXT DEFAULT NULL,
  p_canonical_state JSONB DEFAULT NULL,
  p_expected_state_version INTEGER DEFAULT NULL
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
  v_now TIMESTAMPTZ;
  v_lock_acquired_at TIMESTAMPTZ;
  v_user_msg_id UUID;
  v_asst_msg_id UUID;
  v_user_content TEXT;
  v_asst_content TEXT;
BEGIN
  v_now := TIMEZONE('utc'::text, NOW());

  -- 1. Lock chat_sessions FOR UPDATE first (hierarchical row lock)
  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  v_lock_acquired_at := clock_timestamp();

  -- Guard against migrating or already-migrated guest session
  IF p_guest_id IS NOT NULL AND (v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED: Cannot commit guest turn during or after session migration');
  END IF;

  -- 2. Lock idempotency record FOR UPDATE second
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

  -- If already completed, return already committed (idempotent replay precedes OCC check)
  IF v_idem.status = 'COMPLETED' THEN
    RETURN jsonb_build_object(
      'status', 'ALREADY_COMMITTED',
      'response_payload', v_idem.response_payload,
      'state_version', v_session.state_version
    );
  END IF;

  -- Optimistic Concurrency Control (OCC) check for new turn commit against concurrent updates
  IF p_expected_state_version IS NOT NULL AND v_session.state_version != p_expected_state_version THEN
    RETURN jsonb_build_object(
      'status', 'ERROR',
      'error', 'STATE_VERSION_CONFLICT: Expected state version ' || p_expected_state_version || ', but found ' || v_session.state_version
    );
  END IF;

  -- Verify session match
  IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MISMATCH');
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

  -- 3. Strict User Message Conflict Validation & Persistence
  v_user_msg_id := (p_user_message->>'id')::UUID;
  v_user_content := p_user_message->>'content';

  SELECT * INTO v_existing_user_msg FROM public.chat_messages WHERE id = v_user_msg_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing_user_msg.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: User message ID already exists in a different session');
    END IF;
    IF (p_user_id IS NOT NULL AND v_existing_user_msg.user_id IS DISTINCT FROM p_user_id) OR
       (p_guest_id IS NOT NULL AND v_existing_user_msg.guest_id IS DISTINCT FROM p_guest_id) THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: User message ID belongs to another identity');
    END IF;
    IF v_existing_user_msg.sender IS DISTINCT FROM 'user' THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: User message ID exists with sender mismatch');
    END IF;
    IF v_existing_user_msg.content IS DISTINCT FROM v_user_content THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_CONTENT_CONFLICT: User message ID exists with conflicting content payload');
    END IF;
  ELSE
    INSERT INTO public.chat_messages (
      id, session_id, user_id, guest_id, sender, content, hotels_payload, created_at
    ) VALUES (
      v_user_msg_id,
      p_session_id,
      p_user_id,
      p_guest_id,
      'user',
      v_user_content,
      COALESCE(p_user_message->'hotels_payload', '{}'::jsonb),
      COALESCE((p_user_message->>'created_at')::TIMESTAMPTZ, v_now)
    );
  END IF;

  -- 4. Strict Assistant Message Conflict Validation & Persistence
  v_asst_msg_id := (p_assistant_message->>'id')::UUID;
  v_asst_content := p_assistant_message->>'content';

  SELECT * INTO v_existing_asst_msg FROM public.chat_messages WHERE id = v_asst_msg_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing_asst_msg.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: Assistant message ID already exists in a different session');
    END IF;
    IF (p_user_id IS NOT NULL AND v_existing_asst_msg.user_id IS DISTINCT FROM p_user_id) OR
       (p_guest_id IS NOT NULL AND v_existing_asst_msg.guest_id IS DISTINCT FROM p_guest_id) THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: Assistant message ID belongs to another identity');
    END IF;
    IF v_existing_asst_msg.sender IS DISTINCT FROM 'assistant' THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT: Assistant message ID exists with sender mismatch');
    END IF;
    IF v_existing_asst_msg.content IS DISTINCT FROM v_asst_content THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_CONTENT_CONFLICT: Assistant message ID exists with conflicting content payload');
    END IF;
  ELSE
    INSERT INTO public.chat_messages (
      id, session_id, user_id, guest_id, sender, content, hotels_payload, created_at
    ) VALUES (
      v_asst_msg_id,
      p_session_id,
      p_user_id,
      p_guest_id,
      'assistant',
      v_asst_content,
      COALESCE(p_assistant_message->'hotels_payload', '{}'::jsonb),
      COALESCE((p_assistant_message->>'created_at')::TIMESTAMPTZ, v_now)
    );
  END IF;

  -- 5. Update session canonical_state, state_version, title, and updated_at
  UPDATE public.chat_sessions
  SET canonical_state = CASE 
        WHEN p_canonical_state IS NOT NULL THEN p_canonical_state 
        ELSE canonical_state 
      END,
      state_version = CASE 
        WHEN p_canonical_state IS NOT NULL THEN state_version + 1 
        ELSE state_version 
      END,
      title = CASE 
        WHEN p_session_title IS NOT NULL AND (title = 'Family Trip Discussion' OR title = 'New Conversation' OR title IS NULL) THEN p_session_title 
        ELSE title 
      END,
      updated_at = v_now
  WHERE id = p_session_id;

  -- 6. Mark idempotency record as COMPLETED
  UPDATE public.chat_turn_idempotency
  SET status = 'COMPLETED',
      response_payload = p_response_data,
      updated_at = v_now
  WHERE idempotency_key = p_idempotency_key;

  RETURN jsonb_build_object(
    'status', 'COMMITTED',
    'state_version', CASE WHEN p_canonical_state IS NOT NULL THEN v_session.state_version + 1 ELSE v_session.state_version END,
    'pid', pg_backend_pid(),
    'txid', txid_current(),
    'lock_acquired_at', v_lock_acquired_at,
    'committed_at', clock_timestamp()
  );
END;
$$;

-- ─── 4. PRODUCTION RPC PRIVILEGE HARDENING ──────────────────────────────────
-- Enforce strict production privilege matrix:
-- - PUBLIC: EXECUTE REVOKED
-- - anon: EXECUTE REVOKED
-- - authenticated: EXECUTE REVOKED
-- - service_role: EXECUTE GRANTED (trusted server-side execution only)

-- acquire_chat_turn_lease
REVOKE ALL ON FUNCTION public.acquire_chat_turn_lease(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_chat_turn_lease(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT) TO service_role;

-- commit_chat_turn (12-parameter overload with OCC & canonical state)
REVOKE ALL ON FUNCTION public.commit_chat_turn(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT, JSONB, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_chat_turn(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT, JSONB, INTEGER) TO service_role;

-- commit_chat_turn (10-parameter legacy Phase 1 overload)
REVOKE ALL ON FUNCTION public.commit_chat_turn(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_chat_turn(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT) TO service_role;

-- record_chat_turn_failure
REVOKE ALL ON FUNCTION public.record_chat_turn_failure(TEXT, INTEGER, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_chat_turn_failure(TEXT, INTEGER, UUID, TEXT) TO service_role;

-- migrate_guest_session
REVOKE ALL ON FUNCTION public.migrate_guest_session(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_guest_session(UUID, TEXT, UUID) TO service_role;

COMMIT;
