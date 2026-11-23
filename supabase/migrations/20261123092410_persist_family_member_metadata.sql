-- Persist family-member metadata in Supabase instead of relying on ephemeral Vercel disk.
BEGIN;

ALTER TABLE public.family_members
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS age_band text,
  ADD COLUMN IF NOT EXISTS accommodation_requirements jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS accessibility_requirements jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
