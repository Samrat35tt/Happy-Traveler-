-- ==============================================================================
-- Migration: 20261109150001_fix_user_feedback_hotel_id_type.down.sql
-- Module: Rollback for user_feedback.hotel_id type fix
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Reversible
-- ==============================================================================

BEGIN;

-- No-op: Reverting hotel_id from TEXT back to UUID is unsafe because public.hotels(id) is TEXT.
-- Dropping constraint and reverting column is provided for rollback framework completeness.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 
        FROM information_schema.columns 
        WHERE table_schema = 'public' 
          AND table_name = 'user_feedback' 
          AND column_name = 'hotel_id' 
          AND data_type = 'text'
    ) THEN
        ALTER TABLE public.user_feedback DROP CONSTRAINT IF EXISTS user_feedback_hotel_id_fkey;
    END IF;
END $$;

COMMIT;
