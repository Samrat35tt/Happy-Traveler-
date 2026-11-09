-- ==============================================================================
-- Migration: 20261109170000_phase11_operations.down.sql
-- Module: Phase 11 — Rollback Script
-- Target: Supabase PostgreSQL (public schema)
-- ==============================================================================

BEGIN;

DROP TABLE IF EXISTS public.disaster_recovery_logs CASCADE;
DROP TABLE IF EXISTS public.cost_tracking_records CASCADE;
DROP TABLE IF EXISTS public.support_tickets CASCADE;
DROP TABLE IF EXISTS public.operational_metrics_snapshots CASCADE;
DROP TABLE IF EXISTS public.operational_incidents CASCADE;

COMMIT;
