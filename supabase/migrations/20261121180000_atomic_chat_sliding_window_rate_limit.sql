-- Atomic sliding-window limiter for the Chat API.
-- Preserves the documented contract: at most 30 requests in any rolling 10-second window.

BEGIN;

CREATE TABLE IF NOT EXISTS public.chat_rate_limit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rate_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_chat_rate_limit_events_key_created
  ON public.chat_rate_limit_events (rate_key, created_at);

ALTER TABLE public.chat_rate_limit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.chat_rate_limit_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.chat_rate_limit_events TO service_role;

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
  v_now TIMESTAMPTZ := clock_timestamp();
  v_window INTERVAL;
  v_count INTEGER;
  v_oldest TIMESTAMPTZ;
  v_reset_ms INTEGER;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0 OR p_limit < 1 OR p_window_ms < 1 THEN
    RAISE EXCEPTION 'Invalid chat rate-limit arguments';
  END IF;

  v_window := make_interval(secs => p_window_ms::DOUBLE PRECISION / 1000.0);

  -- Serialize requests for this key so concurrent Vercel instances cannot overshoot.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_key, 0));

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

CREATE OR REPLACE FUNCTION public.chat_rate_limit_store_health()
RETURNS BOOLEAN
LANGUAGE SQL
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT to_regclass('public.chat_rate_limit_events') IS NOT NULL;
$$;

REVOKE EXECUTE ON FUNCTION public.chat_rate_limit_store_health() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_rate_limit_store_health() TO service_role;

COMMIT;
