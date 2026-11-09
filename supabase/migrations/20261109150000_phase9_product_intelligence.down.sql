-- ==============================================================================
-- 20261109150000_phase9_product_intelligence.down.sql
-- Rollback for HappyTraveler Phase 9: Product Intelligence Schema
-- ==============================================================================

DROP TABLE IF EXISTS public.improvement_proposals CASCADE;
DROP TABLE IF EXISTS public.product_insights CASCADE;
DROP TABLE IF EXISTS public.user_feedback CASCADE;
DROP TABLE IF EXISTS public.recommendation_evaluations CASCADE;
DROP TABLE IF EXISTS public.product_events CASCADE;
