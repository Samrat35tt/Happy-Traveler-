-- ==============================================================================
-- HappyTraveler — Hardened Database Integrity & Security Reconciliation (UP)
-- File: supabase/migrations/20261111030000_platform_database_integrity_reconciliation.sql
-- Description:
--   1. Fixes privilege escalation in handle_new_user (forces 'traveler' role).
--   2. Secures views with security_invoker = true.
--   3. Deploys hardened chat_messages RLS enforcing user and session ownership.
--   4. Optimizes RLS policies across core tables to use (select auth.uid()).
--   5. Cleans up duplicate indexes on search_queries.
--   6. Adds missing foreign-key covering indexes.
--   7. Creates missing tables: destination_aliases, product_events,
--      analytics_event_queue, user_feedback, recommendation_evaluations, rate_limit_buckets.
--   8. Creates concurrency-safe, secured RPC functions for queue worker and rate limiting.
-- ==============================================================================

BEGIN;

-- ─── 1. SECURITY FIX: Prevent Privilege Escalation on User Signup ─────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    pg_catalog.coalesce(NEW.raw_user_meta_data->>'full_name', pg_catalog.split_part(NEW.email, '@', 1)),
    'traveler'::text -- Strictly hardcoded: never trust user-supplied role during registration
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = pg_catalog.coalesce(public.profiles.full_name, EXCLUDED.full_name);
  RETURN NEW;
END;
$$;

-- Revoke execute from public/anon/authenticated on trigger function; grant to auth admin
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO supabase_auth_admin, postgres, service_role;

-- ─── 2. SECURITY FIX: Recreate Views with security_invoker = true ─────────────
DROP VIEW IF EXISTS public.view_destination_analytics;
CREATE VIEW public.view_destination_analytics
WITH (security_invoker = true) AS
SELECT 
    destination,
    count(id) AS total_hotels,
    COALESCE(sum(queries_count), 0::bigint) AS total_queries,
    COALESCE(sum(saves_count), 0::bigint) AS total_saves,
    round(avg(rating), 1) AS avg_rating
FROM public.hotels
WHERE status = 'Active'
GROUP BY destination
ORDER BY total_queries DESC, total_hotels DESC;

GRANT SELECT ON public.view_destination_analytics TO anon, authenticated, service_role;

DROP VIEW IF EXISTS public.view_top_performing_hotels;
CREATE VIEW public.view_top_performing_hotels
WITH (security_invoker = true) AS
SELECT 
    id,
    name,
    destination,
    category,
    rating,
    review_count,
    queries_count,
    saves_count,
    image_url,
    status
FROM public.hotels
ORDER BY queries_count DESC, saves_count DESC, rating DESC
LIMIT 10;

GRANT SELECT ON public.view_top_performing_hotels TO anon, authenticated, service_role;

-- ─── 3. CHAT PERSISTENCE: Harden chat_messages RLS & Session Ownership ─────────
DROP POLICY IF EXISTS "Users can manage only their own chat messages" ON public.chat_messages;
CREATE POLICY "Users can manage only their own chat messages"
ON public.chat_messages FOR ALL
TO authenticated
USING (
  (((select auth.uid()) = user_id) AND EXISTS (
    SELECT 1 FROM public.chat_sessions 
    WHERE id = chat_messages.session_id AND user_id = (select auth.uid())
  )) OR public.is_admin()
)
WITH CHECK (
  (((select auth.uid()) = user_id) AND EXISTS (
    SELECT 1 FROM public.chat_sessions 
    WHERE id = chat_messages.session_id AND user_id = (select auth.uid())
  )) OR public.is_admin()
);

-- Optimize chat_sessions RLS with InitPlan
DROP POLICY IF EXISTS "Users can manage only their own chat sessions" ON public.chat_sessions;
CREATE POLICY "Users can manage only their own chat sessions"
ON public.chat_sessions FOR ALL
TO authenticated
USING (
  ((select auth.uid()) = user_id) OR public.is_admin()
)
WITH CHECK (
  ((select auth.uid()) = user_id) OR public.is_admin()
);

-- ─── 4. PERFORMANCE & RLS: Fix InitPlan Evaluation across Core Tables ──────────
-- Family Members
DROP POLICY IF EXISTS "Users access own family members only" ON public.family_members;
CREATE POLICY "Users access own family members only"
ON public.family_members FOR ALL
TO authenticated
USING (((select auth.uid()) = user_id) OR public.is_admin())
WITH CHECK (((select auth.uid()) = user_id) OR public.is_admin());

-- Trips
DROP POLICY IF EXISTS "Users can manage only their own trips" ON public.trips;
CREATE POLICY "Users can manage only their own trips"
ON public.trips FOR ALL
TO authenticated
USING (((select auth.uid()) = user_id) OR public.is_admin())
WITH CHECK (((select auth.uid()) = user_id) OR public.is_admin());

-- Saved Hotels
DROP POLICY IF EXISTS "Users can manage only their saved hotels" ON public.saved_hotels;
CREATE POLICY "Users can manage only their saved hotels"
ON public.saved_hotels FOR ALL
TO authenticated
USING (((select auth.uid()) = user_id) OR public.is_admin())
WITH CHECK (((select auth.uid()) = user_id) OR public.is_admin());

-- Profiles
DROP POLICY IF EXISTS "Profiles select policy" ON public.profiles;
CREATE POLICY "Profiles select policy"
ON public.profiles FOR SELECT
TO authenticated
USING (
  (((id = (select auth.uid())) AND (is_suspended = false)) OR public.is_admin())
);

DROP POLICY IF EXISTS "Profiles update own policy" ON public.profiles;
CREATE POLICY "Profiles update own policy"
ON public.profiles FOR UPDATE
TO authenticated
USING ((id = (select auth.uid())) AND (is_suspended = false))
WITH CHECK ((id = (select auth.uid())) AND (is_suspended = false));

-- ─── 5. PERFORMANCE FIX: Deduplicate and Covering Indexes ───────────────────────
DROP INDEX IF EXISTS public.idx_search_queries_created_at;
DROP INDEX IF EXISTS public.idx_search_queries_destination;

CREATE INDEX IF NOT EXISTS idx_admin_invitations_invited_by ON public.admin_invitations(invited_by);
CREATE INDEX IF NOT EXISTS idx_saved_hotels_hotel_id ON public.saved_hotels(hotel_id);
CREATE INDEX IF NOT EXISTS idx_saved_hotels_trip_id ON public.saved_hotels(trip_id);
CREATE INDEX IF NOT EXISTS idx_upload_batches_uploaded_by ON public.upload_batches(uploaded_by);

-- ─── 6. MISSING TABLE: destination_aliases (Matches hotel-retriever.ts) ────────
CREATE TABLE IF NOT EXISTS public.destination_aliases (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    alias TEXT NOT NULL UNIQUE,
    canonical_destination TEXT NOT NULL,
    region TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_destination_aliases_alias_lower 
    ON public.destination_aliases (LOWER(alias));
ALTER TABLE public.destination_aliases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read destination aliases" ON public.destination_aliases;
CREATE POLICY "Public read destination aliases"
    ON public.destination_aliases FOR SELECT
    TO anon, authenticated
    USING (true);

INSERT INTO public.destination_aliases (alias, canonical_destination, region)
VALUES
    ('magic kingdom', 'Orlando', 'FL'),
    ('walt disney world', 'Orlando', 'FL'),
    ('disney world', 'Orlando', 'FL'),
    ('disneyland', 'Anaheim', 'CA'),
    ('universal studios orlando', 'Orlando', 'FL'),
    ('universal orlando', 'Orlando', 'FL'),
    ('universal studios', 'Orlando', 'FL'),
    ('lake buena vista', 'Orlando', 'FL'),
    ('international drive', 'Orlando', 'FL'),
    ('south beach', 'Miami Beach', 'FL'),
    ('french quarter', 'New Orleans', 'LA'),
    ('the strip', 'Las Vegas', 'NV'),
    ('strip', 'Las Vegas', 'NV'),
    ('waikiki', 'Honolulu', 'HI'),
    ('mission bay', 'San Diego', 'CA')
ON CONFLICT (alias) DO NOTHING;

-- ─── 7. MISSING TABLES: Product Analytics & Event Queue (Fixes PGRST205) ──────
-- Matches lib/intelligence/analytics-engine.ts
CREATE TABLE IF NOT EXISTS public.product_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id TEXT NOT NULL UNIQUE,
    event_name TEXT NOT NULL,
    event_category TEXT NOT NULL,
    event_version TEXT NOT NULL DEFAULT '1.0.0',
    occurred_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    anonymous_session_id TEXT,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
    correlation_id TEXT,
    app_version TEXT DEFAULT '1.0.0',
    platform TEXT DEFAULT 'web',
    properties JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_product_events_name ON public.product_events(event_name);
CREATE INDEX IF NOT EXISTS idx_product_events_user ON public.product_events(user_id);
CREATE INDEX IF NOT EXISTS idx_product_events_occurred_at ON public.product_events(occurred_at DESC);
ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role full access on product_events" ON public.product_events;
CREATE POLICY "Service role full access on product_events"
    ON public.product_events FOR ALL
    TO service_role
    USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated and anon insert product_events" ON public.product_events;
CREATE POLICY "Authenticated and anon insert product_events"
    ON public.product_events FOR INSERT
    TO anon, authenticated
    WITH CHECK (
      (user_id IS NULL) OR (user_id = (select auth.uid()))
    );

DROP POLICY IF EXISTS "Admins read product_events" ON public.product_events;
CREATE POLICY "Admins read product_events"
    ON public.product_events FOR SELECT
    TO authenticated
    USING (public.is_admin());

-- Analytics Event Queue (Concurrency-Safe)
CREATE TABLE IF NOT EXISTS public.analytics_event_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id TEXT NOT NULL UNIQUE,
    payload JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'DELIVERED', 'DEAD_LETTER')),
    attempts INT NOT NULL DEFAULT 0,
    last_error TEXT,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_analytics_queue_status_next 
    ON public.analytics_event_queue(status, next_attempt_at) 
    WHERE status IN ('PENDING', 'PROCESSING');
ALTER TABLE public.analytics_event_queue ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.analytics_event_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.analytics_event_queue TO service_role;

-- ─── 8. MISSING TABLES: User Feedback & Recommendation Evaluations ────────────
-- Matches lib/intelligence/feedback-engine.ts
CREATE TABLE IF NOT EXISTS public.user_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    feedback_id TEXT UNIQUE NOT NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    hotel_id TEXT REFERENCES public.hotels(id) ON DELETE SET NULL,
    hotel_name TEXT,
    recommendation_request_id TEXT,
    category TEXT NOT NULL,
    comment TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'SUBMITTED',
    submitted_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    reviewed_at TIMESTAMPTZ,
    reviewer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolution_notes TEXT,
    is_verified_evidence BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_hotel ON public.user_feedback(hotel_id);
CREATE INDEX IF NOT EXISTS idx_user_feedback_category ON public.user_feedback(category);
CREATE INDEX IF NOT EXISTS idx_user_feedback_status ON public.user_feedback(status);
CREATE INDEX IF NOT EXISTS idx_user_feedback_submitted ON public.user_feedback(submitted_at DESC);
ALTER TABLE public.user_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert feedback" ON public.user_feedback;
CREATE POLICY "Users can insert feedback"
    ON public.user_feedback FOR INSERT
    TO anon, authenticated
    WITH CHECK (
      (user_id IS NULL) OR (user_id = (select auth.uid()))
    );

DROP POLICY IF EXISTS "Users read own feedback or admin reads all" ON public.user_feedback;
CREATE POLICY "Users read own feedback or admin reads all"
    ON public.user_feedback FOR SELECT
    TO authenticated
    USING ((user_id = (select auth.uid())) OR public.is_admin());

DROP POLICY IF EXISTS "Service role manage user_feedback" ON public.user_feedback;
CREATE POLICY "Service role manage user_feedback"
    ON public.user_feedback FOR ALL
    TO service_role
    USING (true) WITH CHECK (true);

-- Recommendation Evaluations (Matches lib/intelligence/recommendation-evaluator.ts)
CREATE TABLE IF NOT EXISTS public.recommendation_evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    evaluation_id TEXT UNIQUE NOT NULL,
    request_id TEXT NOT NULL,
    trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
    evaluated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
    matching_engine_version TEXT NOT NULL,
    candidate_retrieval_status TEXT NOT NULL,
    recommendation_status TEXT NOT NULL,
    hard_safety_pass BOOLEAN NOT NULL DEFAULT true,
    quality_score NUMERIC(5, 2) NOT NULL DEFAULT 0,
    details JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_recommendation_evaluations_request ON public.recommendation_evaluations(request_id);
CREATE INDEX IF NOT EXISTS idx_recommendation_evaluations_safety ON public.recommendation_evaluations(hard_safety_pass);
CREATE INDEX IF NOT EXISTS idx_recommendation_evaluations_time ON public.recommendation_evaluations(evaluated_at DESC);
ALTER TABLE public.recommendation_evaluations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read evaluations" ON public.recommendation_evaluations;
CREATE POLICY "Admins read evaluations"
    ON public.recommendation_evaluations FOR SELECT
    TO authenticated
    USING (public.is_admin());

DROP POLICY IF EXISTS "Service role manage evaluations" ON public.recommendation_evaluations;
CREATE POLICY "Service role manage evaluations"
    ON public.recommendation_evaluations FOR ALL
    TO service_role
    USING (true) WITH CHECK (true);

-- ─── 9. MISSING TABLE: Rate Limit Buckets (Matches abuse-protection.ts) ────────
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
    key TEXT PRIMARY KEY,
    tokens DOUBLE PRECISION NOT NULL,
    last_refill BIGINT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_updated_at 
    ON public.rate_limit_buckets(updated_at);
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rate_limit_buckets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.rate_limit_buckets TO service_role;

-- ─── 10. RPC FUNCTIONS (Concurrency-Safe, Secured & Signature Aligned) ─────────
-- Queue Worker Claim Batch
CREATE OR REPLACE FUNCTION public.claim_analytics_queue_batch(p_batch_size INTEGER DEFAULT 50)
RETURNS SETOF public.analytics_event_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    UPDATE public.analytics_event_queue
    SET status = 'PENDING',
        updated_at = clock_timestamp()
    WHERE status = 'PROCESSING'
      AND updated_at < clock_timestamp() - INTERVAL '5 minutes';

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

-- Queue Worker Acknowledge Batch (Matches lib/intelligence/analytics-engine.ts signature)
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
        UPDATE public.analytics_event_queue
        SET status = 'DELIVERED',
            updated_at = clock_timestamp()
        WHERE event_id = p_event_id;
    ELSE
        SELECT attempts INTO v_attempts
        FROM public.analytics_event_queue
        WHERE event_id = p_event_id;

        IF v_attempts IS NULL THEN
            RETURN;
        END IF;

        IF v_attempts >= p_max_retries THEN
            UPDATE public.analytics_event_queue
            SET status = 'DEAD_LETTER',
                last_error = p_error,
                updated_at = clock_timestamp()
            WHERE event_id = p_event_id;
        ELSE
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

-- Atomic Rate Limit RPC (Matches lib/intelligence/abuse-protection.ts signature)
-- Implements atomic insert-on-conflict seed + row-lock to prevent duplicate-key race conditions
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
    v_bucket public.rate_limit_buckets%ROWTYPE;
    v_elapsed DOUBLE PRECISION;
    v_new_tokens DOUBLE PRECISION;
BEGIN
    -- Guard against invalid parameters
    IF p_key IS NULL OR p_capacity <= 0 OR p_refill_per_sec < 0 OR p_cost <= 0 THEN
        RETURN FALSE;
    END IF;

    -- Current epoch milliseconds
    v_now := (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT;

    -- Concurrency Safety: Atomic seed row creation if absent.
    -- Guarantees the row exists before row-level locking, preventing race condition duplicate key errors.
    INSERT INTO public.rate_limit_buckets (key, tokens, last_refill, updated_at)
    VALUES (p_key, p_capacity, v_now, clock_timestamp())
    ON CONFLICT (key) DO NOTHING;

    -- Lock the existing row for atomic evaluation
    SELECT * INTO v_bucket
    FROM public.rate_limit_buckets
    WHERE key = p_key
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN FALSE;
    END IF;

    -- Calculate token refill based on elapsed time
    v_elapsed := GREATEST(0.0, (v_now - v_bucket.last_refill)::DOUBLE PRECISION / 1000.0);
    v_new_tokens := LEAST(p_capacity, v_bucket.tokens + (v_elapsed * p_refill_per_sec));

    -- Check if sufficient tokens exist
    IF v_new_tokens >= p_cost THEN
        UPDATE public.rate_limit_buckets
        SET tokens = v_new_tokens - p_cost,
            last_refill = v_now,
            updated_at = clock_timestamp()
        WHERE key = p_key;
        RETURN TRUE;
    ELSE
        -- Update state with newly refilled tokens without deducting cost
        UPDATE public.rate_limit_buckets
        SET tokens = v_new_tokens,
            last_refill = v_now,
            updated_at = clock_timestamp()
        WHERE key = p_key;
        RETURN FALSE;
    END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) TO anon, authenticated, service_role;

COMMIT;
