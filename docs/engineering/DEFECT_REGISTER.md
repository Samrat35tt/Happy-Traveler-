# HappyTraveler — Defect Register

---

## Closed Defects

### DEF-001: Table Pagination Display & Bounds Inversion
- **Severity**: High
- **Component**: `components/AdminHotelsView.tsx`
- **Symptom**: `Showing 81–61 of 61 hotels` or `Showing 31–11 of 11 hotels` with only single hardcoded `1` button.
- **Root Cause**: `startIndex` was calculated directly from unbound `currentPage`, and pagination buttons were static.
- **Fix**: Clamped `safeCurrentPage`, generated dynamic pagination array with ellipsis, fixed 10 items per page (`PAGE_SIZE = 10`), and added cache-busting headers.
- **Status**: CLOSED (Verified via UI test & build).

### DEF-002: Admin API Referer Header Bypass
- **Severity**: Critical (Security)
- **Component**: `app/api/admin/data/route.ts`
- **Symptom**: Unauthenticated clients could spoof admin privileges by providing a `Referer` header containing `/admin`.
- **Root Cause**: Insecure fallback in `checkAdminAuth`.
- **Fix**: Removed `Referer` header check; enforced verified HttpOnly session cookies or Supabase super-admin role.
- **Status**: CLOSED (Verified via `scripts/test-security-and-reliability-suite.ts` SEC-01 & SEC-02 returning 401).

### DEF-003: User Signup Role Self-Escalation
- **Severity**: Critical (Security)
- **Component**: `supabase/schema.sql`
- **Symptom**: New accounts could register with `role: admin` via client-controlled metadata.
- **Root Cause**: `COALESCE(NEW.raw_user_meta_data->>'role', 'traveler')`.
- **Fix**: Hardcoded `'traveler'` role upon insert in `public.handle_new_user()`.
- **Status**: CLOSED (Verified via `scripts/test-security-and-reliability-suite.ts` SEC-04 & SEC-05).

### DEF-004: Type Invalidation in RAG Module
- **Severity**: Medium (Build Blocker)
- **Component**: `lib/engine/rag.ts`
- **Symptom**: `scoreHotelsRAG` omitted `dataCompleteness`, `dataConfidence`, `scoreBreakdown`, causing `next build` failure.
- **Root Cause**: Disconnected interface update when `RecommendedHotel` was expanded.
- **Fix**: Mapped `evaluation.dataCompleteness`, `evaluation.dataConfidence`, and `scoreBreakdown` in `rag.ts`.
- **Status**: CLOSED (Verified via `npm run build` and `tsc --noEmit`).

### DEF-005: Unprotected Live DDL Query in Migration Test Runner
- **Severity**: High (Production Safety)
- **Component**: `scripts/test-migration-rollback-isolated.ts`
- **Symptom**: Script executed live database DDL queries against `SUPABASE_PROJECT_REF` from `.env.local` without validating whether it points to production.
- **Root Cause**: Lack of production project reference allowlist guard.
- **Fix**: Added explicit guard checking `PROD_PROJECT_REFS = ['qbhjfzagbczzmlpucyqu']` and exiting cleanly without executing DDL if targeting production without an authorized staging environment.
- **Status**: CLOSED (Verified).

### DEF-006: Standalone Execution Error with Next.js cookies() Store
- **Severity**: Low (Test Harness)
- **Component**: `app/api/admin/data/route.ts`
- **Symptom**: Calling `cookies()` from `next/headers` outside an active Next.js request store threw unhandled 500 in standalone unit tests.
- **Root Cause**: Missing fallback to `req.cookies.get("admin_session")`.
- **Fix**: Wrapped `cookies()` in try/catch and fell back to `req.cookies.get("admin_session")`.
- **Status**: CLOSED (Verified via unit test).
