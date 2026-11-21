-- Harden the distributed Chat API rate limiter.
-- Refresh timestamps after the per-key lock and bound global event-table cleanup.

BEGIN;

CREATE INDEX IF NOT EXISTS idx_chat_rate_limit_events_created_at
  ON public.chat_rate_limit_events (created_at);

CREATE OR REPLACE FUNCTION public.consume_chat_rate_limit(
  p_key TEXT,
  p_limit INTEGER DEFAULT 30,
  p_window_ms INTEGER DEFAULT 10000
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ;
  v_window INTERVAL;
  v_count INTEGER;
  v_oldest TIMESTAMPTZ;
  v_reset_ms INTEGER;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0 OR p_limit < 1 OR p_window_ms < 1 THEN
    RAISE EXCEPTION 'Invalid chat rate-limit arguments';
  END IF;

  v_window := make_interval(secs => p_window_ms::DOUBLE PRECISION / 1000.0);

  -- Serialize requests for this key, then timestamp the operation so lock wait
  -- time cannot make the sliding-window decision use a stale clock value.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_key, 0));
  v_now := clock_timestamp();

  -- Opportunistic bounded retention cleanup. A transaction-scoped try-lock
  -- ensures only one request performs a cleanup batch at a time.
  IF pg_try_advisory_xact_lock(741852963) THEN
    DELETE FROM public.chat_rate_limit_events
     WHERE id IN (
       SELECT id
         FROM public.chat_rate_limit_events
        WHERE created_at < v_now - INTERVAL '1 day'
        ORDER BY created_at
        LIMIT 1000
     );
  END IF;

  DELETE FROM public.chat_rate_limit_events
   WHERE rate_key = p_key
     AND created_at <= v_now - v_window;

  SELECT count(*)::INTEGER, min(created_at)
    INTO v_count, v_oldest
    FROM public.chat_rate_limit_events
   WHERE rate_key = p_key
     AND created_at > v_now - v_window;

  IF v_count >= p_limit THEN
    v_reset_ms := GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM (v_oldest + v_window - v_now)) * 1000)::INTEGER
    );
    RETURN jsonb_build_object(
      'allowed', false,
      'count', v_count,
      'remaining', 0,
      'reset_in_ms', v_reset_ms
    );
  END IF;

  INSERT INTO public.chat_rate_limit_events (rate_key, created_at)
  VALUES (p_key, v_now);

  RETURN jsonb_build_object(
    'allowed', true,
    'count', v_count + 1,
    'remaining', GREATEST(0, p_limit - v_count - 1),
    'reset_in_ms', p_window_ms
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_chat_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_chat_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

COMMIT;
