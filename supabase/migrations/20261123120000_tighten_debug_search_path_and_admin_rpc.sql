-- Tighten the debug RPC search_path when the legacy diagnostic RPC exists.
-- Production and Development have drifted: some environments do not define it.
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.get_session_debug_state(uuid)') IS NOT NULL THEN
    EXECUTE 'ALTER FUNCTION public.get_session_debug_state(uuid) SET search_path = pg_catalog, public, pg_temp';
  END IF;
END;
$$;

-- Keep authenticated execution for compatibility while preventing anonymous probing.
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;

COMMIT;
