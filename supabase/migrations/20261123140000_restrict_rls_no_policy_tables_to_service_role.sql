-- These tables intentionally have no client-facing RLS policies.
-- Restrict them to trusted server-side service_role access until owner-scoped policies exist.
BEGIN;
REVOKE ALL PRIVILEGES ON TABLE public.family_members, public.saved_hotels, public.trips FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.family_members, public.saved_hotels, public.trips TO service_role;
COMMIT;
