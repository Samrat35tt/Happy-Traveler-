-- ==============================================================================
-- Migration: 20261109150001_fix_user_feedback_hotel_id_type.sql
-- Module: Phase 9 Correction — Align user_feedback.hotel_id type with public.hotels(id) (TEXT)
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive
-- ==============================================================================

BEGIN;

DO $$
BEGIN
    -- Check if user_feedback exists and hotel_id is UUID
    IF EXISTS (
        SELECT 1 
        FROM information_schema.columns 
        WHERE table_schema = 'public' 
          AND table_name = 'user_feedback' 
          AND column_name = 'hotel_id' 
          AND data_type = 'uuid'
    ) THEN
        -- Drop legacy foreign key constraint
        ALTER TABLE public.user_feedback DROP CONSTRAINT IF EXISTS user_feedback_hotel_id_fkey;

        -- Alter column type to TEXT
        ALTER TABLE public.user_feedback ALTER COLUMN hotel_id TYPE TEXT USING hotel_id::TEXT;

        -- Re-add foreign key referencing public.hotels(id)
        ALTER TABLE public.user_feedback 
            ADD CONSTRAINT user_feedback_hotel_id_fkey 
            FOREIGN KEY (hotel_id) REFERENCES public.hotels(id) ON DELETE SET NULL;
    END IF;
END $$;

COMMIT;
