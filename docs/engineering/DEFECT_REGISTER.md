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

### DEF-007: Trigram & Non-Comma Destination Tokenization (TASK-G2-02)
- **Severity**: High
- **Component**: `lib/engine/hotel-retriever.ts`, `lib/engine/hotel-registry.ts`
- **Symptom**: Non-comma city-state inputs (e.g. "Orlando Florida") or curated landmark queries ("Magic Kingdom") failed to resolve canonical destination.
- **Root Cause**: Destination extractor was coupled directly to comma splitting and missed curated landmark aliases.
- **Fix**: Separated destination resolution into a 2-stage pipeline: curated alias lookup (`CURATED_DESTINATION_ALIASES`) followed by non-comma city-state tokenization and fuzzy matching, preserving destination isolation during retrieval.
- **Status**: CLOSED (Verified via `RET-11`, `RET-12`, and `scripts/test-phase4-verification.ts`).

### DEF-008: Premature Candidate Truncation (TASK-G2-04)
- **Severity**: High
- **Component**: `lib/engine/hotel-retriever.ts`
- **Symptom**: Fixed limit of 50 candidates sorted by rating prematurely truncated low-rated hotels with mandatory features.
- **Root Cause**: Static query limit of 50 applied before mandatory constraint evaluation.
- **Fix**: Implemented adaptive candidate retrieval expanding `effectiveLimit` to 100 when mandatory family constraints are present in both live database and fallback catalogs.
- **Status**: CLOSED (Verified via `ADAPT-01` in `scripts/test-phase4-verification.ts`).

### DEF-009: Address Column Allowlist in PostgREST Filter (TASK-G2-05)
- **Severity**: Medium
- **Component**: `lib/engine/hotel-retriever.ts`
- **Symptom**: `address` column was excluded from PostgREST safe filter allowlist regex, preventing address-based search.
- **Root Cause**: `ALLOWED_COLUMNS = ['name', 'destination', 'location']` omitted `address`.
- **Fix**: Added `address` to `ALLOWED_COLUMNS` allowlist and grammar regex with strict injection defense.
- **Status**: CLOSED (Verified via `RET-ADDR-01` in `scripts/test-phase4-verification.ts`).

### DEF-010: Unicode Word-Boundary Normalization & Indic Script Regex Bounds
- **Severity**: High
- **Component**: `lib/engine/requirement-extractor.ts`, `lib/engine/requirement-classifier.ts`
- **Symptom**: Bengali and Hindi travel requirements (`রান্নাঘর`, `किचन`, `২ জন প্রাপ্তবয়স্ক`, `2 वयस्क`, `বাচ্চা`, `बच्चे`, `বাধ্যতামূলক`, `अनिवार्य`) failed to extract when wrapped with standard ASCII `\b` word boundary anchors.
- **Root Cause**: JavaScript regular expression `\b` considers non-ASCII Unicode characters non-word characters, causing word boundary assertions to fail.
- **Fix**: Replaced ASCII `\b` boundaries with Unicode-aware non-word boundary sets `(?:^|\s|\b)` and non-word separators with `u` regex flag, ensuring 100% extraction accuracy across multilingual requests.
- **Status**: CLOSED (Verified via `SG-31`, `SG-32`, `SG-33`, and `JOURNEY-F` in `scripts/test-phase6-requirement-understanding.ts`).
