-- ==============================================================================
-- Migration: 20261109160000_phase10_rate_limiting_and_queue.down.sql
-- Module: Rollback for Phase 10 Distributed Rate Limiting & Persistent Shared Event Queue
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Reversible
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.ack_analytics_queue_event(TEXT, BOOLEAN, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.claim_analytics_queue_batch(INTEGER);
DROP FUNCTION IF EXISTS public.consume_rate_limit(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION);
DROP TABLE IF EXISTS public.rate_limit_buckets;
DROP TABLE IF EXISTS public.analytics_event_queue;

COMMIT;
