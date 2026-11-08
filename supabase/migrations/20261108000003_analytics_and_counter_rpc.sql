-- ==============================================================================
-- Migration: 20261108000003_analytics_and_counter_rpc.sql
-- Module: Analytics Logging RLS & Atomic Hotel Query Counter RPC
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive
-- ==============================================================================

BEGIN;

-- ─── 1. SEARCH QUERIES TABLE & INDEXES ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.search_queries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    query_text TEXT NOT NULL,
    destination TEXT,
    results_count INTEGER DEFAULT 0,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    session_id TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_search_queries_user ON public.search_queries(user_id);
CREATE INDEX IF NOT EXISTS idx_search_queries_dest ON public.search_queries(destination);
CREATE INDEX IF NOT EXISTS idx_search_queries_created_at ON public.search_queries(created_at DESC);

-- ─── 2. SEARCH QUERIES RLS & TABLE GRANTS ─────────────────────────────────────
ALTER TABLE public.search_queries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.search_queries FROM PUBLIC;
REVOKE UPDATE, DELETE ON TABLE public.search_queries FROM anon, authenticated;

GRANT INSERT ON TABLE public.search_queries TO anon, authenticated, service_role;
GRANT SELECT ON TABLE public.search_queries TO authenticated, service_role;

DROP POLICY IF EXISTS "Anyone can log search queries" ON public.search_queries;
CREATE POLICY "Anyone can log search queries"
ON public.search_queries FOR INSERT
TO anon, authenticated, service_role
WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Admins read search queries" ON public.search_queries;
CREATE POLICY "Admins read search queries"
ON public.search_queries FOR SELECT
TO authenticated
USING (public.is_admin());

DROP POLICY IF EXISTS "Service role full access on search queries" ON public.search_queries;
CREATE POLICY "Service role full access on search queries"
ON public.search_queries FOR ALL
TO service_role
USING (TRUE)
WITH CHECK (TRUE);

-- ─── 3. ATOMIC HOTEL QUERY COUNTER RPC (SECURITY DEFINER) ─────────────────────
-- Provides safe, race-free counter increments without granting wide table UPDATE to callers.
-- Uses TEXT identifier matching public.hotels(id).

CREATE OR REPLACE FUNCTION public.increment_hotel_queries_count(hotel_id TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  UPDATE public.hotels
  SET queries_count = COALESCE(queries_count, 0) + 1
  WHERE id = hotel_id;
$$;

-- Secure execution permissions
REVOKE EXECUTE ON FUNCTION public.increment_hotel_queries_count(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_hotel_queries_count(TEXT) TO anon, authenticated, service_role;

COMMIT;
