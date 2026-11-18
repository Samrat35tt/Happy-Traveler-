-- ==============================================================================
-- HappyTraveler — Isolated Test Concurrency & Barrier Test Harness
-- Target: ISOLATED DEVELOPMENT / TEST DATABASE ONLY (mgbpywjgulsxudqityaq)
-- DO NOT RUN ON PRODUCTION (qbhjfzagbczzmlpucyqu)
--
-- INTERNAL INSTALLER PAYLOAD ONLY — NOT STANDALONE AUTHENTICATION:
-- This SQL file is an internal installer payload intended strictly for execution
-- by the hardened TypeScript installer (scripts/setup-test-concurrency-harness.ts).
--
-- LIMITATION & CALLER-CONTROL NOTICE:
-- Pure SQL cannot establish cloud project identity across identical database
-- environments where database names and schemas match (e.g. Supabase 'postgres').
-- The session setting `app.target_project_ref` is caller-controlled and is NOT
-- independent proof of physical or cloud project identity. The session setting does
-- NOT independently secure production from manual or misdirected invocation.
--
-- SOLE SUPPORTED EXECUTION PATH:
-- The hardened TypeScript installer (scripts/setup-test-concurrency-harness.ts) is
-- the ONLY supported installation mechanism. The installer strictly parses and
-- validates the target project URL host fail-closed BEFORE connecting or sending SQL,
-- guarantees that production reference 'qbhjfzagbczzmlpucyqu' is blocked, sets the
-- session parameter SET app.target_project_ref = 'mgbpywjgulsxudqityaq', transmits
-- the payload across the validated connection, and enforces service_role execution.
--
-- Standalone, un-parameterized, or manual console execution of this file is STRICTLY
-- PROHIBITED.
-- ==============================================================================

DO $$
DECLARE
  v_jwt_claims jsonb;
  v_iss text;
  v_app_ref text;
  v_is_dev boolean := false;
BEGIN
  -- Retrieve explicit session setting injected by the hardened TypeScript installer
  v_app_ref := current_setting('app.target_project_ref', true);

  -- Safely inspect JWT claims if present
  BEGIN
    v_jwt_claims := current_setting('request.jwt.claims', true)::jsonb;
    v_iss := v_jwt_claims->>'iss';
  EXCEPTION WHEN OTHERS THEN
    v_jwt_claims := null;
    v_iss := null;
  END;

  -- 1. Hard fail on production project reference in any context
  IF v_iss LIKE '%qbhjfzagbczzmlpucyqu%' OR v_app_ref = 'qbhjfzagbczzmlpucyqu' THEN
    RAISE EXCEPTION 'FATAL SECURITY ERROR: Attempted execution on PRODUCTION project (qbhjfzagbczzmlpucyqu)';
  END IF;

  -- 2. Fail-Closed Positive Identification Check:
  -- The execution environment MUST positively identify itself as isolated dev project mgbpywjgulsxudqityaq
  IF v_app_ref = 'mgbpywjgulsxudqityaq' THEN
    v_is_dev := true;
  ELSIF v_iss LIKE '%mgbpywjgulsxudqityaq%' OR (v_jwt_claims->>'ref') = 'mgbpywjgulsxudqityaq' THEN
    v_is_dev := true;
  END IF;

  IF NOT v_is_dev THEN
    RAISE EXCEPTION 'FATAL SECURITY ERROR: Pure SQL cannot establish cloud project identity across identical database environments. Unidentified execution aborted. Execution is only permitted through the hardened TypeScript installer with explicit verified target project identity (app.target_project_ref = ''mgbpywjgulsxudqityaq'').';
  END IF;
END $$;

-- 1. Test-barrier harness for controlled database concurrency and lock overlap proof
CREATE OR REPLACE FUNCTION public.test_commit_chat_turn_with_barrier(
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

  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_NOT_FOUND');
  END IF;

  v_lock_acquired_at := clock_timestamp();

  -- Hold lock for duration to simulate transaction contention
  IF p_hold_lock_duration_ms > 0 THEN
    PERFORM pg_sleep(p_hold_lock_duration_ms / 1000.0);
  END IF;

  IF p_guest_id IS NOT NULL AND (v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED: Cannot commit guest turn during or after session migration');
  END IF;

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

  IF v_idem.status = 'COMPLETED' THEN
    RETURN jsonb_build_object(
      'status', 'ALREADY_COMMITTED',
      'response_payload', v_idem.response_payload,
      'state_version', v_session.state_version,
      'pid', pg_backend_pid(),
      'txid', txid_current()
    );
  END IF;

  IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MISMATCH');
  END IF;

  IF v_idem.fencing_token != p_fencing_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'STALE_FENCING_TOKEN');
  END IF;

  IF v_idem.lease_token != p_lease_token THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'INVALID_LEASE_TOKEN');
  END IF;

  IF v_now > v_idem.lease_expires_at THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'LEASE_EXPIRED');
  END IF;

  IF v_now > v_idem.hard_deadline_at THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'HARD_DEADLINE_EXCEEDED');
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
  v_user_content := p_user_message->>'content';
  SELECT * INTO v_existing_user_msg FROM public.chat_messages WHERE id = v_user_msg_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing_user_msg.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT');
    END IF;
    IF (p_user_id IS NOT NULL AND v_existing_user_msg.user_id IS DISTINCT FROM p_user_id) OR
       (p_guest_id IS NOT NULL AND v_existing_user_msg.guest_id IS DISTINCT FROM p_guest_id) THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT');
    END IF;
    IF v_existing_user_msg.content IS DISTINCT FROM v_user_content THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_CONTENT_CONFLICT');
    END IF;
  ELSE
    INSERT INTO public.chat_messages (id, session_id, user_id, guest_id, sender, content, hotels_payload, created_at)
    VALUES (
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

  v_asst_msg_id := (p_assistant_message->>'id')::UUID;
  v_asst_content := p_assistant_message->>'content';
  SELECT * INTO v_existing_asst_msg FROM public.chat_messages WHERE id = v_asst_msg_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing_asst_msg.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT');
    END IF;
    IF (p_user_id IS NOT NULL AND v_existing_asst_msg.user_id IS DISTINCT FROM p_user_id) OR
       (p_guest_id IS NOT NULL AND v_existing_asst_msg.guest_id IS DISTINCT FROM p_guest_id) THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_ID_CONFLICT');
    END IF;
    IF v_existing_asst_msg.content IS DISTINCT FROM v_asst_content THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MESSAGE_CONTENT_CONFLICT');
    END IF;
  ELSE
    INSERT INTO public.chat_messages (id, session_id, user_id, guest_id, sender, content, hotels_payload, created_at)
    VALUES (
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

  IF p_canonical_state IS NOT NULL THEN
    UPDATE public.chat_sessions
    SET canonical_state = p_canonical_state,
        state_version = v_session.state_version + 1,
        title = CASE 
          WHEN p_session_title IS NOT NULL AND (title = 'Family Trip Discussion' OR title = 'New Conversation' OR title IS NULL) THEN p_session_title 
          ELSE title 
        END,
        updated_at = v_now
    WHERE id = p_session_id;
  ELSE
    UPDATE public.chat_sessions
    SET title = CASE 
          WHEN p_session_title IS NOT NULL AND (title = 'Family Trip Discussion' OR title = 'New Conversation' OR title IS NULL) THEN p_session_title 
          ELSE title 
        END,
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

-- 2. Observer helper to inspect active lock contention and blocked workers
CREATE OR REPLACE FUNCTION public.get_active_session_lock_waiters()
RETURNS TABLE (
  waiting_pid INTEGER,
  blocking_pid INTEGER,
  wait_event_type TEXT,
  wait_event TEXT,
  query_start TIMESTAMPTZ,
  waiting_state TEXT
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
    blocked_activity.query_start,
    blocked_activity.state AS waiting_state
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

-- 3. Strict Privilege Hardening: Granted ONLY to service_role, strictly revoked from PUBLIC, anon, and authenticated
REVOKE ALL ON FUNCTION public.test_commit_chat_turn_with_barrier(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT, JSONB, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.test_commit_chat_turn_with_barrier(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT, JSONB, INTEGER, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.get_active_session_lock_waiters() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_active_session_lock_waiters() TO service_role;
