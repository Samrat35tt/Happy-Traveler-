-- ==============================================================================
-- HappyTraveler — Hotel Duplicate Detection, Smart Enrichment & Import Management System
-- File: supabase/migrations/20261111040000_hotel_duplicate_detection_and_import_system.sql
-- Description:
--   1. Adds identifier, coordinates, and custom field columns to public.hotels.
--   2. Creates hotel_custom_field_definitions for dynamic admin-managed fields.
--   3. Creates hotel_import_batches and hotel_import_rows for granular upload tracking.
--   4. Creates hotel_change_history for provenance and field-level audit trail.
--   5. Adds trigram and composite indexes for fast fuzzy duplicate matching.
-- ==============================================================================

-- ─── 1. EXTEND HOTELS TABLE ───────────────────────────────────────────────────
ALTER TABLE public.hotels
    ADD COLUMN IF NOT EXISTS custom_fields JSONB DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS phone TEXT,
    ADD COLUMN IF NOT EXISTS website TEXT,
    ADD COLUMN IF NOT EXISTS google_place_id TEXT,
    ADD COLUMN IF NOT EXISTS latitude NUMERIC(10, 7),
    ADD COLUMN IF NOT EXISTS longitude NUMERIC(10, 7);

-- Trigram and identifier indexes on hotels
CREATE INDEX IF NOT EXISTS idx_hotels_name_trgm 
    ON public.hotels USING gin (LOWER(name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_hotels_google_place_id 
    ON public.hotels (google_place_id) 
    WHERE google_place_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_hotels_destination_lower 
    ON public.hotels (LOWER(destination));

-- ─── 2. DYNAMIC CUSTOM FIELD DEFINITIONS ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.hotel_custom_field_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    description TEXT,
    field_type TEXT NOT NULL CHECK (
        field_type IN ('TEXT', 'LONG_TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'URL', 'EMAIL', 'DROPDOWN', 'MULTI_SELECT')
    ),
    is_required BOOLEAN NOT NULL DEFAULT false,
    default_value JSONB,
    placeholder TEXT,
    options JSONB DEFAULT '[]'::jsonb,
    validation_rules JSONB DEFAULT '{}'::jsonb,
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_custom_fields_active_sort 
    ON public.hotel_custom_field_definitions (is_active, sort_order);

ALTER TABLE public.hotel_custom_field_definitions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_custom_field_definitions' AND policyname = 'Public and authenticated read active custom fields') THEN
    CREATE POLICY "Public and authenticated read active custom fields"
      ON public.hotel_custom_field_definitions FOR SELECT
      TO anon, authenticated
      USING (is_active = true OR public.is_admin());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_custom_field_definitions' AND policyname = 'Admins manage custom fields') THEN
    CREATE POLICY "Admins manage custom fields"
      ON public.hotel_custom_field_definitions FOR ALL
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_custom_field_definitions' AND policyname = 'Service role full access on custom fields') THEN
    CREATE POLICY "Service role full access on custom fields"
      ON public.hotel_custom_field_definitions FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- ─── 3. HOTEL IMPORT BATCHES ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.hotel_import_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name TEXT NOT NULL,
    original_filename TEXT,
    file_type TEXT DEFAULT 'CSV',
    upload_source TEXT DEFAULT 'ADMIN_PORTAL',
    uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    total_rows INT NOT NULL DEFAULT 0,
    processed_rows INT NOT NULL DEFAULT 0,
    created_hotels_count INT NOT NULL DEFAULT 0,
    updated_hotels_count INT NOT NULL DEFAULT 0,
    duplicate_skipped_count INT NOT NULL DEFAULT 0,
    needs_review_count INT NOT NULL DEFAULT 0,
    failed_count INT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'QUEUED' CHECK (
        status IN ('QUEUED', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'CANCELLED')
    ),
    error_summary TEXT,
    column_mapping JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_import_batches_status 
    ON public.hotel_import_batches (status);
CREATE INDEX IF NOT EXISTS idx_import_batches_created_at 
    ON public.hotel_import_batches (created_at DESC);

ALTER TABLE public.hotel_import_batches ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_import_batches' AND policyname = 'Admins manage import batches') THEN
    CREATE POLICY "Admins manage import batches"
      ON public.hotel_import_batches FOR ALL
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_import_batches' AND policyname = 'Service role full access on import batches') THEN
    CREATE POLICY "Service role full access on import batches"
      ON public.hotel_import_batches FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- ─── 4. HOTEL IMPORT ROWS ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.hotel_import_rows (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    batch_id UUID NOT NULL REFERENCES public.hotel_import_batches(id) ON DELETE CASCADE,
    row_index INT NOT NULL,
    raw_data JSONB NOT NULL,
    normalized_data JSONB,
    hotel_name TEXT,
    destination TEXT,
    status TEXT NOT NULL CHECK (
        status IN ('CREATED', 'UPDATED', 'DUPLICATE_SKIPPED', 'NEEDS_REVIEW', 'FAILED')
    ),
    matched_hotel_id TEXT REFERENCES public.hotels(id) ON DELETE SET NULL,
    match_confidence TEXT CHECK (
        match_confidence IN ('EXACT', 'HIGH', 'MEDIUM', 'LOW', 'NONE')
    ),
    match_score NUMERIC(5, 2),
    match_reasons JSONB DEFAULT '[]'::jsonb,
    conflicting_fields JSONB DEFAULT '[]'::jsonb,
    enrichment_fields JSONB DEFAULT '[]'::jsonb,
    error_message TEXT,
    review_decision TEXT DEFAULT 'PENDING' CHECK (
        review_decision IN ('PENDING', 'APPROVED_NEW', 'APPROVED_MERGE', 'REJECTED')
    ),
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_import_rows_batch_idx 
    ON public.hotel_import_rows (batch_id, row_index);
CREATE INDEX IF NOT EXISTS idx_import_rows_status 
    ON public.hotel_import_rows (status);
CREATE INDEX IF NOT EXISTS idx_import_rows_matched_hotel 
    ON public.hotel_import_rows (matched_hotel_id);

ALTER TABLE public.hotel_import_rows ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_import_rows' AND policyname = 'Admins manage import rows') THEN
    CREATE POLICY "Admins manage import rows"
      ON public.hotel_import_rows FOR ALL
      TO authenticated
      USING (public.is_admin())
      WITH CHECK (public.is_admin());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_import_rows' AND policyname = 'Service role full access on import rows') THEN
    CREATE POLICY "Service role full access on import rows"
      ON public.hotel_import_rows FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

-- ─── 5. HOTEL CHANGE HISTORY (Provenance & Audit Trail) ───────────────────────
CREATE TABLE IF NOT EXISTS public.hotel_change_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
    field_name TEXT NOT NULL,
    old_value JSONB,
    new_value JSONB,
    source TEXT NOT NULL,
    source_batch_id UUID REFERENCES public.hotel_import_batches(id) ON DELETE SET NULL,
    changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    change_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_hotel_change_history_hotel 
    ON public.hotel_change_history (hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hotel_change_history_batch 
    ON public.hotel_change_history (source_batch_id);

ALTER TABLE public.hotel_change_history ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_change_history' AND policyname = 'Admins read change history') THEN
    CREATE POLICY "Admins read change history"
      ON public.hotel_change_history FOR SELECT
      TO authenticated
      USING (public.is_admin());
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotel_change_history' AND policyname = 'Service role full access on change history') THEN
    CREATE POLICY "Service role full access on change history"
      ON public.hotel_change_history FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
