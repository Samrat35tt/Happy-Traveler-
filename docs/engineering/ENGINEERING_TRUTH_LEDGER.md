# HappyTraveler — Engineering Truth Ledger

**Last Updated:** 2026-11-08  
**Baseline Git Head:** `d7672ce`  
**Active Working Branch:** `feat/phase-1-foundation-security`

---

## 1. Verified Architecture Truths

| Domain | Architecture Reality | Verified Test Evidence |
|---|---|---|
| **Frontend Framework** | Next.js 14.2.35 App Router (Modular Monolith) | `npm run build` generates 12 static/dynamic routes |
| **Database** | Supabase PostgreSQL with RLS and `pg_trgm` | 23 contract assertions in `scripts/test-supabase-stage2-rls.ts` |
| **Authentication** | Supabase Auth + HttpOnly Admin Session Cookie | `app/api/admin/auth/route.ts` with IP Jail brute-force limiter |
| **Decision Engine** | Rule-first Deterministic Classifier + Shadow AI | 77/77 passing assertions in `scripts/verify-intelligent-conversation-engine.ts` |
| **Matching Engine** | Deterministic Eligibility (`PASS`, `FAIL`, `UNKNOWN`) | 49 assertions in `scripts/automated-hotel-qa-and-regression.ts` |
| **Map Integration** | Grounded Leaflet Coordinates with Pin Classification | 16 assertions in `scripts/verify-google-maps-integration.ts` |
| **Test Coverage** | 71 Master Tests + 77 Engine QA Tests = 148 Tests | 100% Pass Rate (0 failures) |

---

## 2. Security Boundaries & Invariants

1. **Production Supabase Isolation**: Hosted staging is unavailable. The live production project (`qbhjfzagbczzmlpucyqu.supabase.co`) is strictly read-only protected in tests. All automated test suites use deterministic mock or in-memory fixtures.
2. **Signup Privilege Escalation Prevention**: `public.handle_new_user()` hardcodes `role = 'traveler'` and ignores `raw_user_meta_data->>'role'`.
3. **Admin API Protection**: `app/api/admin/data/route.ts` requires a valid HttpOnly `admin_session` cookie or Supabase super-admin role. The `Referer` bypass has been permanently removed.
4. **Client-Side Timeout Bounds**: OpenAI API client uses `timeout: 8000ms` and `maxRetries: 2` to prevent infinite hangs.
