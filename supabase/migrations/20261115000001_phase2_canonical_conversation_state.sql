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
  p_expected_state_version INTEGER DEFAULT NULL,
  p_hold_lock_duration_ms INTEGER DEFAULT 0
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

  -- If controlled test synchronization barrier requested: sleep inside transaction while holding the row lock
  IF p_hold_lock_duration_ms > 0 THEN
    PERFORM pg_sleep(p_hold_lock_duration_ms / 1000.0);
  END IF;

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

-- Test-barrier harness for controlled database concurrency and lock overlap proof
CREATE OR REPLACE FUNCTION public.test_commit_chat_turn_with_barrier(
  p_session_id UUID,
  p_idempotency_key TEXT,
  p_fencing_token BIGINT,
  p_lease_token UUID,
  p_user_id UUID,
  p_guest_id TEXT,
  p_user_message JSONB,
  p_assistant_message JSONB,
  p_response_data JSONB,
  p_session_title TEXT DEFAULT NULL,
  p_canonical_state JSONB DEFAULT NULL,
  p_expected_state_version INTEGER DEFAULT NULL,
  p_hold_lock_duration_ms INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session RECORD;
  v_idempotency RECORD;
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

  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  v_lock_acquired_at := clock_timestamp();

  IF p_hold_lock_duration_ms > 0 THEN
    PERFORM pg_sleep(p_hold_lock_duration_ms / 1000.0);
  END IF;

  IF p_guest_id IS NOT NULL AND (v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED: Cannot commit guest turn during or after session migration');
  END IF;

  IF p_user_id IS NOT NULL AND v_session.user_id IS NOT NULL AND v_session.user_id != p_user_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'FORBIDDEN: User does not own this session');
  END IF;
  IF p_guest_id IS NOT NULL AND v_session.guest_id IS NOT NULL AND v_session.guest_id != p_guest_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'FORBIDDEN: Guest does not own this session');
  END IF;

  SELECT * INTO v_idempotency FROM public.chat_turn_idempotency WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_KEY_NOT_FOUND');
  END IF;

  IF v_idempotency.status = 'COMPLETED' THEN
    RETURN jsonb_build_object(
      'status', 'ALREADY_COMMITTED',
      'state_version', v_session.state_version,
      'response_payload', v_idempotency.response_payload,
      'pid', pg_backend_pid(),
      'txid', txid_current()
    );
  END IF;

  IF v_idempotency.fencing_token != p_fencing_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'FENCING_TOKEN_MISMATCH');
  END IF;
  IF v_idempotency.lease_token != p_lease_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'LEASE_TOKEN_MISMATCH');
  END IF;

  IF p_expected_state_version IS NOT NULL AND v_session.state_version != p_expected_state_version THEN
    RETURN jsonb_build_object(
      'status', 'ERROR',
      'error', format('STATE_VERSION_CONFLICT: Expected state version %s, but found %s', p_expected_state_version, v_session.state_version),
      'current_state_version', v_session.state_version,
      'pid', pg_backend_pid(),
      'txid', txid_current(),
      'lock_acquired_at', v_lock_acquired_at
    );
  END IF;

  v_user_msg_id := (p_user_message->>'id')::UUID;
  v_asst_msg_id := (p_assistant_message->>'id')::UUID;
  v_user_content := p_user_message->>'content';
  v_asst_content := p_assistant_message->>'content';

  SELECT * INTO v_existing_user_msg FROM public.chat_messages WHERE id = v_user_msg_id;
  IF FOUND THEN
    IF v_existing_user_msg.session_id != p_session_id OR v_existing_user_msg.content != v_user_content THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_CONFLICT: Conflicting user message id or content');
    END IF;
  ELSE
    INSERT INTO public.chat_messages (id, session_id, user_id, role, content, created_at)
    VALUES (v_user_msg_id, p_session_id, p_user_id, 'user', v_user_content, COALESCE((p_user_message->>'created_at')::TIMESTAMPTZ, v_now));
  END IF;

  SELECT * INTO v_existing_asst_msg FROM public.chat_messages WHERE id = v_asst_msg_id;
  IF FOUND THEN
    IF v_existing_asst_msg.session_id != p_session_id OR v_existing_asst_msg.content != v_asst_content THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_CONFLICT: Conflicting assistant message id or content');
    END IF;
  ELSE
    INSERT INTO public.chat_messages (id, session_id, user_id, role, content, hotels_payload, created_at)
    VALUES (v_asst_msg_id, p_session_id, p_user_id, 'assistant', v_asst_content, p_assistant_message->'hotels_payload', COALESCE((p_assistant_message->>'created_at')::TIMESTAMPTZ, v_now));
  END IF;

  IF p_canonical_state IS NOT NULL THEN
    UPDATE public.chat_sessions
    SET canonical_state = p_canonical_state,
        state_version = v_session.state_version + 1,
        title = COALESCE(p_session_title, title),
        updated_at = v_now
    WHERE id = p_session_id;
  ELSE
    UPDATE public.chat_sessions
    SET title = COALESCE(p_session_title, title),
        updated_at = v_now
    WHERE id = p_session_id;
  END IF;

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

-- Observer helper to inspect active lock contention and blocked workers
CREATE OR REPLACE FUNCTION public.get_active_session_lock_waiters()
RETURNS TABLE (
  waiting_pid INTEGER,
  blocking_pid INTEGER,
  wait_event_type TEXT,
  wait_event TEXT,
  query_start TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    blocked_locks.pid     AS waiting_pid,
    blocking_locks.pid    AS blocking_pid,
    blocked_activity.wait_event_type,
    blocked_activity.wait_event,
    blocked_activity.query_start
  FROM  pg_catalog.pg_locks         blocked_locks
  JOIN pg_catalog.pg_stat_activity blocked_activity ON blocked_activity.pid = blocked_locks.pid
  JOIN pg_catalog.pg_locks         blocking_locks 
      ON blocking_locks.locktype = blocked_locks.locktype
      AND blocking_locks.database IS NOT DISTINCT FROM blocked_locks.database
      AND blocking_locks.relation IS NOT DISTINCT FROM blocked_locks.relation
      AND blocking_locks.page IS NOT DISTINCT FROM blocked_locks.page
      AND blocking_locks.tuple IS NOT DISTINCT FROM blocked_locks.tuple
      AND blocking_locks.virtualxid IS NOT DISTINCT FROM blocked_locks.virtualxid
      AND blocking_locks.transactionid IS NOT DISTINCT FROM blocked_locks.transactionid
      AND blocking_locks.classid IS NOT DISTINCT FROM blocked_locks.classid
      AND blocking_locks.objid IS NOT DISTINCT FROM blocked_locks.objid
      AND blocking_locks.objsubid IS NOT DISTINCT FROM blocked_locks.objsubid
      AND blocking_locks.pid != blocked_locks.pid
  JOIN pg_catalog.pg_stat_activity blocking_activity ON blocking_activity.pid = blocking_locks.pid
  WHERE NOT blocked_locks.granted;
$$;

GRANT EXECUTE ON FUNCTION public.get_active_session_lock_waiters() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.test_commit_chat_turn_with_barrier(UUID, TEXT, BIGINT, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT, JSONB, INTEGER, INTEGER) TO anon, authenticated, service_role;

COMMIT;
