# HappyTraveler — Database Migration & Rollback Plan

## 1. Migration Overview
- **Migration 0 (Baseline Schema)**: `20261108000000_baseline_schema.sql`
- **Migration 1 (Stage 2 Security & RLS)**: `20261108000001_stage2_database_permissions_and_rls.sql`
  - Paired Down Migration: `20261108000001_stage2_database_permissions_and_rls.down.sql`
- **Migration 2 (Search Trigram & GIN Indexing)**: `20261108000002_add_trigram_gin_indexes.sql`
  - Paired Down Migration: `20261108000002_add_trigram_gin_indexes.down.sql`
- **Migration 3 (Analytics RLS & Counter RPC)**: `20261108000003_analytics_and_counter_rpc.sql`
  - Paired Down Migration: `20261108000003_analytics_and_counter_rpc.down.sql`
- **Target Database**: Supabase PostgreSQL (`public` schema)
- **Execution Mode**: Additive, idempotent migrations with paired physical down-scripts.

---

## 2. Forward Migration Plan (What Is Applied in Stage 2 & Gate 4.2)

1. **Baseline Schema (`20261108000000_baseline_schema.sql`)**:
   - Creates master tables (`profiles`, `family_members`, `hotels`, `trips`, `saved_hotels`, `upload_batches`, `chat_sessions`, `chat_messages`, `admin_invitations`).
   - Sets up core extensions (`uuid-ossp`, `pgcrypto`) and baseline B-Tree indexes.
   - Enables initial Row Level Security with permissive baseline policies.

2. **Public Profiles & Hotels Hardened RLS (`20261108000001_stage2_database_permissions_and_rls.sql`)**:
   - Revokes table-level `UPDATE` on `profiles` from `authenticated`, `anon`, and `PUBLIC`.
   - Grants column-level `UPDATE` strictly on non-privileged fields (`full_name, phone, location, avatar_url, travel_style`).
   - Attaches server-controlled timestamp trigger `trg_profiles_set_updated_at` with isolated `search_path`.
   - Creates `public.is_admin()` helper (`SECURITY DEFINER`, search_path: `pg_catalog, public, pg_temp`).
   - Separates hotel queries: anonymous users access active catalog listings via SQL grant without function calls; authenticated mutations are restricted to verified active administrators.

3. **Search Trigram & GIN Indexing (`20261108000002_add_trigram_gin_indexes.sql`)**:
   - Enables `pg_trgm` extension.
   - Adds Trigram GIN indexes on `hotels.destination`, `hotels.location`, and `hotels.name` using `gin_trgm_ops`.
   - Adds JSONB GIN index on `hotels.amenities` for fast JSON containment (`@>`).

4. **Analytics Logging & Atomic Counter RPC (`20261108000003_analytics_and_counter_rpc.sql`)**:
   - Creates `public.search_queries` table with indexes and RLS.
   - Provides safe `SECURITY DEFINER` function `public.increment_hotel_queries_count(hotel_id)` to atomically update inquiry counts without granting broad UPDATE permissions to travelers or guests.

---

## 3. Rollback Procedures & Down-Scripts

Every migration in `supabase/migrations/` has a paired, idempotent down-script on disk. In the event of an operational anomaly, rollback is executed cleanly in reverse order:

### 3.1 Rollback Migration 3: Analytics & Counter RPC
Execute `supabase/migrations/20261108000003_analytics_and_counter_rpc.down.sql`:
```sql
BEGIN;
DROP FUNCTION IF EXISTS public.increment_hotel_queries_count(TEXT);
DROP FUNCTION IF EXISTS public.increment_hotel_queries_count(UUID);
DROP POLICY IF EXISTS "Anyone can log search queries" ON public.search_queries;
DROP POLICY IF EXISTS "Admins read search queries" ON public.search_queries;
DROP POLICY IF EXISTS "Service role full access on search queries" ON public.search_queries;
COMMIT;
```

### 3.2 Rollback Migration 2: Trigram GIN Indexes
Execute `supabase/migrations/20261108000002_add_trigram_gin_indexes.down.sql`:
```sql
BEGIN;
DROP INDEX IF EXISTS public.idx_hotels_destination_trgm;
DROP INDEX IF EXISTS public.idx_hotels_location_trgm;
DROP INDEX IF EXISTS public.idx_hotels_name_trgm;
DROP INDEX IF EXISTS public.idx_hotels_amenities_gin;
COMMIT;
```
- Reversion is strictly non-destructive.
- No rows or columns are modified.
- Queries safely fall back to existing B-Tree indexes or sequential scans.

### 3.3 Rollback Migration 1: Stage 2 Permissions & RLS
Execute `supabase/migrations/20261108000001_stage2_database_permissions_and_rls.down.sql`:
```sql
BEGIN;
DROP POLICY IF EXISTS "Service role full access on profiles" ON public.profiles;
DROP POLICY IF EXISTS "Profiles select policy" ON public.profiles;
DROP POLICY IF EXISTS "Profiles update own policy" ON public.profiles;
CREATE POLICY "Users read own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Admins manage all profiles" ON public.profiles FOR ALL USING (
    (SELECT auth.jwt() ->> 'role') = 'service_role' OR role IN ('admin', 'super_admin')
);
REVOKE REFERENCES (id) ON TABLE public.profiles FROM anon, authenticated;
GRANT ALL ON TABLE public.profiles TO authenticated, service_role;

DROP POLICY IF EXISTS "Service role full access on hotels" ON public.hotels;
DROP POLICY IF EXISTS "Anon public active hotels select" ON public.hotels;
DROP POLICY IF EXISTS "Authenticated hotels select" ON public.hotels;
DROP POLICY IF EXISTS "Admin hotels mutation" ON public.hotels;
CREATE POLICY "Public read active hotels" ON public.hotels FOR SELECT USING (status = 'Active');
CREATE POLICY "Admin full access on hotels" ON public.hotels FOR ALL USING (
    (SELECT auth.jwt() ->> 'role') = 'service_role' OR EXISTS (
        SELECT 1 FROM public.profiles WHERE id = (SELECT auth.uid()) AND role IN ('admin', 'super_admin')
    )
);
GRANT SELECT ON TABLE public.hotels TO anon;
GRANT ALL ON TABLE public.hotels TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_profiles_set_updated_at ON public.profiles;
DROP FUNCTION IF EXISTS public.set_updated_at();

-- Restore baseline is_admin helper (without Stage 2 suspension check)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  );
$$;
COMMIT;
```

---

## 4. Verification Check After Rollback
1. Run `npx tsx scripts/test-migration-rollback-isolated.ts` to verify clean forward migration and rollback cycle.
2. Run `node scripts/test-runner.js` to ensure 71/71 master tests pass.
3. Run `npx tsx scripts/test-structured-retrieval.ts` to verify 28/28 retrieval filter invariants.
4. Run `npm test` to verify zero regression across all suites.
