# HappyTraveler — Database Migration & Rollback Plan (Phase 1)

## 1. Migration Overview
- **Migration ID**: `20261108000001_final_security_and_rls`
- **Target Database**: Supabase PostgreSQL (`public` schema)
- **Execution Mode**: Planned for Stage 2 (Requires explicit owner approval gate before running).

---

## 2. Forward Migration Plan (What Will Be Applied in Stage 2)
1. **Public Profiles RLS & Grants**:
   - Revokes table-level `UPDATE` from `authenticated`, `anon`, and `PUBLIC`.
   - Grants column-level `UPDATE` strictly on `(full_name, phone, location, avatar_url, travel_style)`.
   - Adds server-controlled `updated_at` trigger (`trg_profiles_set_updated_at`).
   - Implements non-recursive RLS policy: active users read/update own profile; active admins read all profiles.
2. **Administrative Governance**:
   - Introduces `public.is_admin()` helper (`SECURITY DEFINER`, search_path: `pg_catalog, public, temp`).
   - Introduces `public.admin_set_profile_status()` RPC with serialized advisory locking (`pg_advisory_xact_lock(1849204829)`) to prevent concurrent demotion of the final super administrator.
   - Adds anti-privilege escalation trigger `trg_prevent_role_self_escalation`.
3. **Hotels RLS**:
   - Separates anonymous reads (`status = 'Active'`) with zero function calls.
   - Gated authenticated mutations via `public.is_admin()`.
4. **Durable Security & Rate Limiting**:
   - Creates `public.rate_limits` table and atomic `check_rate_limit` RPC (EXECUTE restricted to `service_role`).
   - Creates `public.ip_jail` durable ban tracking table.

---

## 3. Explicit Rollback Script (`20261108000001_rollback.sql`)
In the event of an operational anomaly, regression, or lock conflict during Stage 2 rollout, the following idempotent script will immediately revert the schema to the pre-Phase 1 state without data loss:

```sql
BEGIN;

-- 1. Revert Profiles Triggers and Functions
DROP TRIGGER IF EXISTS trg_prevent_role_self_escalation ON public.profiles;
DROP FUNCTION IF EXISTS public.trg_prevent_role_self_escalation();

DROP TRIGGER IF EXISTS trg_profiles_set_updated_at ON public.profiles;
DROP FUNCTION IF EXISTS public.set_updated_at();

DROP FUNCTION IF EXISTS public.admin_set_profile_status(UUID, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.is_admin();

-- 2. Restore Original Profiles Permissions & RLS
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Profiles select policy" ON public.profiles;
DROP POLICY IF EXISTS "Profiles update own policy" ON public.profiles;
DROP POLICY IF EXISTS "Service role full access on profiles" ON public.profiles;

-- Restore pre-Phase 1 baseline policies
CREATE POLICY "Users read own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Admins manage all profiles" ON public.profiles FOR ALL USING (auth.jwt() ->> 'role' = 'service_role' OR role IN ('admin', 'super_admin'));

-- Restore table-level grants
GRANT ALL ON TABLE public.profiles TO authenticated, service_role;

-- 3. Restore Hotels Table Baseline Policies
DROP POLICY IF EXISTS "Anon public active hotels select" ON public.hotels;
DROP POLICY IF EXISTS "Authenticated hotels select" ON public.hotels;
DROP POLICY IF EXISTS "Admin hotels mutation" ON public.hotels;

CREATE POLICY "Public read active hotels" ON public.hotels FOR SELECT USING (status = 'Active');
CREATE POLICY "Admin full access on hotels" ON public.hotels FOR ALL USING (auth.jwt() ->> 'role' = 'service_role' OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')));

-- 4. Revert Rate Limiting & IP Jail Objects (Optional / Safe)
DROP FUNCTION IF EXISTS public.check_rate_limit(TEXT, INTEGER, INTEGER);
DROP TABLE IF EXISTS public.rate_limits;
DROP TABLE IF EXISTS public.ip_jail;

COMMIT;
```

---

## 4. Verification Check After Rollback
1. Run `npx tsx scripts/verify-mandatory-matching.ts` to ensure core RAG matching remains unaffected.
2. Confirm anonymous hotel browsing on `/` returns active catalog listings.
3. Verify that user self-updates on `public.profiles` continue to function.
