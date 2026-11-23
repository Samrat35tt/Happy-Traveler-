-- Remove inherited PUBLIC execution from the SECURITY DEFINER admin helper.
-- Authenticated execution is retained for any legitimate signed-in admin checks.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
COMMIT;
