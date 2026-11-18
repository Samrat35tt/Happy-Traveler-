-- ==============================================================================
-- HappyTraveler — Migration 20261115000001 (Rollback)
-- Module: Phase 2 Canonical Conversation State & Requirement Lifecycle Engine
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Reversible, Clean Teardown
-- ==============================================================================

BEGIN;

-- 1. Remove state columns from chat_sessions
ALTER TABLE public.chat_sessions
  DROP COLUMN IF EXISTS canonical_state;

ALTER TABLE public.chat_sessions
  DROP COLUMN IF EXISTS state_version;

-- 2. Restore Phase 1.1 acquire_chat_turn_lease function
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

  IF p_session_id IS NULL OR p_idempotency_key IS NULL OR p_request_hash IS NULL THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISSING_PARAMETERS');
  END IF;

  SELECT * INTO v_session FROM public.chat_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.chat_sessions (id, user_id, guest_id, title, created_at, updated_at)
    VALUES (p_session_id, p_user_id, p_guest_id, COALESCE(p_default_title, 'Family Trip Discussion'), v_now, v_now);
  ELSE
    IF p_user_id IS NOT NULL THEN
      IF v_session.user_id IS DISTINCT FROM p_user_id THEN
        RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
      END IF;
    ELSE
      IF v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL THEN
        RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED');
      END IF;
      IF v_session.guest_id IS DISTINCT FROM p_guest_id THEN
        RETURN jsonb_build_object('status', 'ERROR', 'error', 'UNAUTHORIZED_SESSION_ACCESS');
      END IF;
    END IF;
  END IF;

  SELECT * INTO v_idem FROM public.chat_turn_idempotency WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF FOUND THEN
    IF v_idem.session_id IS DISTINCT FROM p_session_id THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MISMATCH');
    END IF;

    IF v_idem.request_hash IS DISTINCT FROM p_request_hash THEN
      RETURN jsonb_build_object('status', 'ERROR', 'error', 'MISMATCHED_REQUEST_HASH');
    END IF;

    IF v_idem.status = 'COMPLETED' THEN
      RETURN jsonb_build_object(
        'status', 'COMPLETED_REPLAY',
        'fencing_token', v_idem.fencing_token,
        'response_payload', v_idem.response_payload
      );
    END IF;

    IF v_idem.status = 'PROCESSING' THEN
      IF v_now < v_idem.lease_expires_at THEN
        RETURN jsonb_build_object('status', 'IN_FLIGHT', 'error', 'Turn is currently being processed');
      END IF;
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
    v_fencing_token := 1;
    v_lease_token := gen_random_uuid();
    INSERT INTO public.chat_turn_idempotency (
      idempotency_key, session_id, user_id, guest_id, request_hash, status, fencing_token, lease_token, lease_expires_at, hard_deadline_at, created_at, updated_at
    ) VALUES (
      p_idempotency_key, p_session_id, p_user_id, p_guest_id, p_request_hash, 'PROCESSING', v_fencing_token, v_lease_token, v_now + v_lease_duration, v_now + v_hard_deadline, v_now, v_now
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

-- 3. Restore Phase 1.1 commit_chat_turn function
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
  v_now TIMESTAMPTZ;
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

  IF p_guest_id IS NOT NULL AND (v_session.is_migrating = TRUE OR v_session.migrated_at IS NOT NULL OR v_session.user_id IS NOT NULL) THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'SESSION_MIGRATING_OR_MIGRATED');
  END IF;

  SELECT * INTO v_idem FROM public.chat_turn_idempotency WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'ERROR', 'error', 'IDEMPOTENCY_RECORD_NOT_FOUND');
  END IF;

  IF v_idem.status = 'COMPLETED' THEN
    RETURN jsonb_build_object('status', 'ALREADY_COMMITTED', 'response_payload', v_idem.response_payload);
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
    VALUES (v_user_msg_id, p_session_id, p_user_id, p_guest_id, 'user', v_user_content, COALESCE(p_user_message->'hotels_payload', '{}'::jsonb), COALESCE((p_user_message->>'created_at')::TIMESTAMPTZ, v_now));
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
    VALUES (v_asst_msg_id, p_session_id, p_user_id, p_guest_id, 'assistant', v_asst_content, COALESCE(p_assistant_message->'hotels_payload', '{}'::jsonb), COALESCE((p_assistant_message->>'created_at')::TIMESTAMPTZ, v_now));
  END IF;

  UPDATE public.chat_sessions
  SET title = CASE WHEN p_session_title IS NOT NULL THEN p_session_title ELSE title END,
      updated_at = v_now
  WHERE id = p_session_id;

  UPDATE public.chat_turn_idempotency
  SET status = 'COMPLETED',
      response_payload = p_response_data,
      updated_at = v_now
  WHERE idempotency_key = p_idempotency_key;

  RETURN jsonb_build_object('status', 'COMMITTED');
END;
$$;

-- 4. Drop Phase 2 12-parameter commit_chat_turn overload
DROP FUNCTION IF EXISTS public.commit_chat_turn(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT, JSONB, INTEGER);

-- 5. Restore Phase 1.1 function execution privileges
REVOKE ALL ON FUNCTION public.acquire_chat_turn_lease(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_chat_turn_lease(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.commit_chat_turn(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_chat_turn(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.record_chat_turn_failure(TEXT, INTEGER, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_chat_turn_failure(TEXT, INTEGER, UUID, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.migrate_guest_session(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migrate_guest_session(UUID, TEXT, UUID) TO service_role;

-- 6. Cleanly drop test-only functions if installed in test environments
DROP FUNCTION IF EXISTS public.test_commit_chat_turn_with_barrier(UUID, TEXT, INTEGER, UUID, UUID, TEXT, JSONB, JSONB, JSONB, TEXT, JSONB, INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public.get_active_session_lock_waiters();

COMMIT;
