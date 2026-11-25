-- Minimal disposable baseline for Phase 4 PostgreSQL integration tests.
-- This is not a production/Supabase migration. It runs only in a fresh CI service DB.
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END;
$roles$;

CREATE TABLE public.hotels (
  id text PRIMARY KEY,
  name text,
  destination text,
  location text
);

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY
);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$ SELECT false $$;
