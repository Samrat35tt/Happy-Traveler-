-- ==============================================================================
-- HappyTraveler Phase 4 — Rollback Migration
-- Migration: 20261108000004_hotel_evidence_and_verification.down.sql
-- 
-- Cleanly rolls back all objects created in 20261108000004
-- ==============================================================================

-- Drop partner submissions
DROP TABLE IF EXISTS public.partner_submissions CASCADE;

-- Drop verification conflicts
DROP TABLE IF EXISTS public.verification_conflicts CASCADE;

-- Drop hotel evidence
DROP TABLE IF EXISTS public.hotel_evidence CASCADE;

-- Drop destination aliases
DROP TABLE IF EXISTS public.destination_aliases CASCADE;
