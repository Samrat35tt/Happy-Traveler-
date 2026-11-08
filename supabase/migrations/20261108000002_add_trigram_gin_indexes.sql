-- ==============================================================================
-- Migration: 20261108000002_add_trigram_gin_indexes.sql
-- Module: Phase 4 Gate 2 — Search Performance & Trigram GIN Indexing
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive
-- ==============================================================================

BEGIN;

-- 1. Enable pg_trgm extension for fast substring / ILIKE pattern matching
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Trigram GIN Indexes on searchable hotel columns for PostgREST ILIKE optimization
CREATE INDEX IF NOT EXISTS idx_hotels_destination_trgm
ON public.hotels USING gin (destination gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_hotels_location_trgm
ON public.hotels USING gin (location gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_hotels_name_trgm
ON public.hotels USING gin (name gin_trgm_ops);

-- 3. JSONB GIN Index on amenities for high-performance JSON containment queries
CREATE INDEX IF NOT EXISTS idx_hotels_amenities_gin
ON public.hotels USING gin (amenities);

COMMIT;
