-- Production security hardening for legacy analytics/event-trigger helpers.
-- Safe on environments where optional legacy functions are absent.
-- is_admin() is intentionally untouched: 15 Production RLS policies depend on
-- authenticated execution. Legacy rate/counter RPCs are also left unchanged
-- until runtime callers are proven absent.

BEGIN;

DO $$
BEGIN
  -- Preserve the ensure_rls DDL event trigger while removing direct API grants.
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO service_role;
  END IF;

  -- This is SECURITY INVOKER; pin object resolution and stop anonymous RPC calls.
  IF to_regprocedure('public.get_query_trends_daily(integer)') IS NOT NULL THEN
    ALTER FUNCTION public.get_query_trends_daily(integer)
      SET search_path = pg_catalog, public, pg_temp;
    REVOKE EXECUTE ON FUNCTION public.get_query_trends_daily(integer) FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION public.get_query_trends_daily(integer) TO authenticated, service_role;
  END IF;
END;
$$;

COMMIT;
