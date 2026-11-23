-- Security hardening: keep internal debug and auth trigger functions off the Data API.
-- Preserve trigger execution and authenticated is_admin() policy helper access.
BEGIN;

-- Internal diagnostic RPC exposes complete session state and messages.
-- It must never be callable by anon/authenticated API clients.
DO $$
BEGIN
  IF to_regprocedure('public.get_session_debug_state(uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.get_session_debug_state(uuid) FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_session_debug_state(uuid) TO service_role';
  END IF;
END;
$$;

-- Registration hook is invoked by the auth.users trigger, not as a client RPC.
-- Pin the search_path and remove direct API execution grants.
ALTER FUNCTION public.handle_new_user()
  SET search_path = pg_catalog, public, pg_temp;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- is_admin() remains executable by authenticated users because it may be used
-- by RLS policies. Its search_path is pinned separately for safety.
ALTER FUNCTION public.is_admin()
  SET search_path = pg_catalog, public, pg_temp;

COMMIT;
