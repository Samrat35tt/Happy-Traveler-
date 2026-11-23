-- User data tables should be service_role-only when no row policies exist.
-- Preserve authenticated grants when reviewed owner-scoped RLS policies exist;
-- revoking table privileges unconditionally would bypass neither RLS nor improve
-- isolation, and can break legitimate authenticated client access.
BEGIN;

DO $$
DECLARE
  table_name text;
  table_oid regclass;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['family_members', 'saved_hotels', 'trips']
  LOOP
    table_oid := to_regclass(format('public.%I', table_name));

    IF table_oid IS NOT NULL
       AND NOT EXISTS (
         SELECT 1
         FROM pg_policy
         WHERE polrelid = table_oid
       )
    THEN
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated',
        table_name
      );
      EXECUTE format(
        'GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role',
        table_name
      );
    END IF;
  END LOOP;
END;
$$;

COMMIT;
