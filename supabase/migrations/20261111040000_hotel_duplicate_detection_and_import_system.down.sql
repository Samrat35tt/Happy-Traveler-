-- ==============================================================================
-- HappyTraveler — Hotel Duplicate Detection & Import System (DOWN / Rollback)
-- File: supabase/migrations/20261111040000_hotel_duplicate_detection_and_import_system.down.sql
-- Description:
--   Rollback script for 20261111040000_hotel_duplicate_detection_and_import_system.sql
--
-- PRODUCTION SAFETY WARNING:
--   In a live production environment, dropping tables created by this migration
--   will permanently destroy custom field metadata, import history, and field audit logs.
--   Destructive table drops are guarded to protect historical data.
-- ==============================================================================

-- ─── 1. DROP POLICIES ─────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Service role full access on change history" ON public.hotel_change_history;
DROP POLICY IF EXISTS "Admins read change history" ON public.hotel_change_history;
DROP POLICY IF EXISTS "Service role full access on import rows" ON public.hotel_import_rows;
DROP POLICY IF EXISTS "Admins manage import rows" ON public.hotel_import_rows;
DROP POLICY IF EXISTS "Service role full access on import batches" ON public.hotel_import_batches;
DROP POLICY IF EXISTS "Admins manage import batches" ON public.hotel_import_batches;
DROP POLICY IF EXISTS "Service role full access on custom fields" ON public.hotel_custom_field_definitions;
DROP POLICY IF EXISTS "Admins manage custom fields" ON public.hotel_custom_field_definitions;
DROP POLICY IF EXISTS "Public and authenticated read active custom fields" ON public.hotel_custom_field_definitions;

-- ─── 2. DROP INDEXES ──────────────────────────────────────────────────────────
DROP INDEX IF EXISTS public.idx_hotel_change_history_batch;
DROP INDEX IF EXISTS public.idx_hotel_change_history_hotel;
DROP INDEX IF EXISTS public.idx_import_rows_matched_hotel;
DROP INDEX IF EXISTS public.idx_import_rows_status;
DROP INDEX IF EXISTS public.idx_import_rows_batch_idx;
DROP INDEX IF EXISTS public.idx_import_batches_created_at;
DROP INDEX IF EXISTS public.idx_import_batches_status;
DROP INDEX IF EXISTS public.idx_custom_fields_active_sort;
DROP INDEX IF EXISTS public.idx_hotels_destination_lower;
DROP INDEX IF EXISTS public.idx_hotels_google_place_id;
DROP INDEX IF EXISTS public.idx_hotels_name_trgm;

-- ─── 3. TABLES ROLLBACK (Guarded for production safety) ────────────────────────
-- To execute full rollback in a staging/dev environment:
-- DROP TABLE IF EXISTS public.hotel_change_history RESTRICT;
-- DROP TABLE IF EXISTS public.hotel_import_rows RESTRICT;
-- DROP TABLE IF EXISTS public.hotel_import_batches RESTRICT;
-- DROP TABLE IF EXISTS public.hotel_custom_field_definitions RESTRICT;
-- ALTER TABLE public.hotels 
--   DROP COLUMN IF EXISTS custom_fields,
--   DROP COLUMN IF EXISTS phone,
--   DROP COLUMN IF EXISTS website,
--   DROP COLUMN IF EXISTS google_place_id,
--   DROP COLUMN IF EXISTS latitude,
--   DROP COLUMN IF EXISTS longitude;
