-- ==============================================================================
-- Rollback: 20261108000002_add_trigram_gin_indexes.down.sql
-- Module: Phase 4 Gate 2 — Search Performance & Trigram GIN Indexing Reversion
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Non-Destructive (Reverts indexes only; preserves all data)
-- ==============================================================================

BEGIN;

DROP INDEX IF EXISTS public.idx_hotels_destination_trgm;
DROP INDEX IF EXISTS public.idx_hotels_location_trgm;
DROP INDEX IF EXISTS public.idx_hotels_name_trgm;
DROP INDEX IF EXISTS public.idx_hotels_amenities_gin;

COMMIT;
