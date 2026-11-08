-- ==============================================================================
-- Migration: 20261108000003_analytics_and_counter_rpc.down.sql
-- Module: Revert Analytics Logging RLS & Atomic Hotel Query Counter RPC
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive
-- ==============================================================================

BEGIN;

-- 1. Drop functions
DROP FUNCTION IF EXISTS public.increment_hotel_queries_count(TEXT);
DROP FUNCTION IF EXISTS public.increment_hotel_queries_count(UUID);

-- 2. Drop policies
DROP POLICY IF EXISTS "Anyone can log search queries" ON public.search_queries;
DROP POLICY IF EXISTS "Admins read search queries" ON public.search_queries;
DROP POLICY IF EXISTS "Service role full access on search queries" ON public.search_queries;

COMMIT;
