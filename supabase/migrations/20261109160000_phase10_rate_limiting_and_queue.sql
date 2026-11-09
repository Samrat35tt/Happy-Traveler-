-- ==============================================================================
-- Migration: 20261109160000_phase10_rate_limiting_and_queue.sql
-- Module: Phase 10 — Distributed Rate Limiting & Persistent Shared Event Queue
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive
-- ==============================================================================

BEGIN;

-- ─── 1. DISTRIBUTED RATE LIMIT BUCKETS TABLE ──────────────────────────────────
-- Provides shared rate limiting state across independent instances without Redis requirement
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
    key TEXT PRIMARY KEY,
    tokens DOUBLE PRECISION NOT NULL,
    last_refill BIGINT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_updated_at 
ON public.rate_limit_buckets(updated_at);

-- RLS: Only service_role can access directly; callers execute through atomic RPC
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rate_limit_buckets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rate_limit_buckets TO service_role;

-- ─── 2. ATOMIC RATE LIMIT CONSUME RPC (SECURITY DEFINER) ──────────────────────
-- Atomic Token Bucket implementation in PostgreSQL
CREATE OR REPLACE FUNCTION public.consume_rate_limit(
    p_key TEXT,
    p_capacity DOUBLE PRECISION,
    p_refill_per_sec DOUBLE PRECISION,
    p_cost DOUBLE PRECISION DEFAULT 1.0
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_now BIGINT;
    v_tokens DOUBLE PRECISION;
    v_last_refill BIGINT;
    v_elapsed DOUBLE PRECISION;
    v_new_tokens DOUBLE PRECISION;
BEGIN
    v_now := (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT;

    -- Lock the bucket row if exists
    SELECT tokens, last_refill INTO v_tokens, v_last_refill
    FROM public.rate_limit_buckets
    WHERE key = p_key
    FOR UPDATE;

    IF NOT FOUND THEN
        v_tokens := p_capacity;
        v_last_refill := v_now;
    ELSE
        v_elapsed := (v_now - v_last_refill) / 1000.0;
        IF v_elapsed > 0 THEN
            v_new_tokens := LEAST(p_capacity, v_tokens + (v_elapsed * p_refill_per_sec));
            v_tokens := v_new_tokens;
            v_last_refill := v_now;
        END IF;
    END IF;

    IF v_tokens >= p_cost THEN
        v_tokens := v_tokens - p_cost;
        INSERT INTO public.rate_limit_buckets (key, tokens, last_refill, updated_at)
        VALUES (p_key, v_tokens, v_last_refill, clock_timestamp())
        ON CONFLICT (key) DO UPDATE
        SET tokens = EXCLUDED.tokens,
            last_refill = EXCLUDED.last_refill,
            updated_at = EXCLUDED.updated_at;
        RETURN TRUE;
    ELSE
        RETURN FALSE;
    END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) TO anon, authenticated, service_role;

-- ─── 3. ANALYTICS EVENT QUEUE (DURABLE SHARED QUEUE) ──────────────────────────
-- Provides shared durable queueing across instances during transient ingestion spikes
CREATE TABLE IF NOT EXISTS public.analytics_event_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id TEXT UNIQUE NOT NULL,
    payload JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'DELIVERED', 'DEAD_LETTER')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    next_attempt_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_analytics_queue_status_next 
ON public.analytics_event_queue(status, next_attempt_at);

ALTER TABLE public.analytics_event_queue ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.analytics_event_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.analytics_event_queue TO service_role;

-- ─── 4. CONCURRENCY-SAFE WORKER QUEUE CLAIM & ACK RPCs ────────────────────────
-- Uses FOR UPDATE SKIP LOCKED to prevent concurrent workers from claiming the same event.
-- Automatically reclaims stale jobs whose worker crashed before acknowledgment (> 5 minutes).

CREATE OR REPLACE FUNCTION public.claim_analytics_queue_batch(p_batch_size INTEGER DEFAULT 50)
RETURNS SETOF public.analytics_event_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    -- 1. Reclaim stale processing records whose worker crashed
    UPDATE public.analytics_event_queue
    SET status = 'PENDING',
        updated_at = clock_timestamp()
    WHERE status = 'PROCESSING'
      AND updated_at < clock_timestamp() - INTERVAL '5 minutes';

    -- 2. Concurrently claim available pending jobs using SKIP LOCKED
    RETURN QUERY
    WITH available_events AS (
        SELECT id
        FROM public.analytics_event_queue
        WHERE status = 'PENDING'
          AND next_attempt_at <= clock_timestamp()
        ORDER BY created_at ASC
        LIMIT p_batch_size
        FOR UPDATE SKIP LOCKED
    )
    UPDATE public.analytics_event_queue q
    SET status = 'PROCESSING',
        attempts = q.attempts + 1,
        updated_at = clock_timestamp()
    FROM available_events a
    WHERE q.id = a.id
    RETURNING q.*;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_analytics_queue_batch(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_analytics_queue_batch(INTEGER) TO service_role;

-- Acknowledges successful delivery or handles retry backoff & dead-lettering
CREATE OR REPLACE FUNCTION public.ack_analytics_queue_event(
    p_event_id TEXT,
    p_success BOOLEAN,
    p_error TEXT DEFAULT NULL,
    p_max_retries INTEGER DEFAULT 5
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_attempts INTEGER;
    v_backoff_ms INTEGER;
BEGIN
    IF p_success THEN
        -- Delivered: update status to DELIVERED
        UPDATE public.analytics_event_queue
        SET status = 'DELIVERED',
            updated_at = clock_timestamp()
        WHERE event_id = p_event_id;
    ELSE
        SELECT attempts INTO v_attempts
        FROM public.analytics_event_queue
        WHERE event_id = p_event_id;

        IF v_attempts >= p_max_retries THEN
            -- Exceeded retries: Dead letter
            UPDATE public.analytics_event_queue
            SET status = 'DEAD_LETTER',
                last_error = p_error,
                updated_at = clock_timestamp()
            WHERE event_id = p_event_id;
        ELSE
            -- Exponential backoff: 2^attempts seconds
            v_backoff_ms := LEAST(60000, (POW(2, v_attempts) * 1000)::INTEGER);
            UPDATE public.analytics_event_queue
            SET status = 'PENDING',
                last_error = p_error,
                next_attempt_at = clock_timestamp() + (v_backoff_ms || ' milliseconds')::INTERVAL,
                updated_at = clock_timestamp()
            WHERE event_id = p_event_id;
        END IF;
    END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.ack_analytics_queue_event(TEXT, BOOLEAN, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ack_analytics_queue_event(TEXT, BOOLEAN, TEXT, INTEGER) TO service_role;

COMMIT;
