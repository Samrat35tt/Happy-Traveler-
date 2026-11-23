-- Tighten the debug RPC search_path and prevent anonymous admin-check RPC calls.
BEGIN;

ALTER FUNCTION public.get_session_debug_state(uuid)
  SET search_path = pg_catalog, public, pg_temp;

-- Keep authenticated execution for compatibility while preventing anonymous probing.
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;

COMMIT;
