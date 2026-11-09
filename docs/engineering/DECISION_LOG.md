# HappyTraveler — Engineering Decision Log

---

### DEC-001: Separation of Parallel Agent Workspaces
- **Date**: 2026-11-08
- **Context**: Two Antigravity agent instances running simultaneously (one in Decision Engine thread focusing on Gate 4.2 database migrations, one in main track).
- **Decision**: Partitioned work scopes cleanly with zero file collisions. Migration files and database index scripts are isolated to the Gate 4.2 team; application layer security hardening, architecture contracts, and middleware are handled in this track.

### DEC-002: Neutralization of Admin API Referer Bypass
- **Date**: 2026-11-08
- **Context**: `checkAdminAuth` allowed any request containing `Referer: .../admin` to perform administrative operations.
- **Decision**: Removed the `Referer` bypass and static header bypass in production. Require authenticated Supabase server sessions or verified HttpOnly `admin_session` cookies issued by `/api/admin/auth`.

### DEC-003: Neutralization of User Signup Role Self-Escalation
- **Date**: 2026-11-08
- **Context**: `public.handle_new_user()` trigger extracted `role` from `raw_user_meta_data->>'role'`, enabling self-assigned admin privileges upon registration.
- **Decision**: Forced `role = 'traveler'` unconditionally in `handle_new_user()`. Admin roles must only be granted via protected administrative workflows.

### DEC-004: Root Middleware Session Token Refresh
- **Date**: 2026-11-08
- **Context**: Server components and route handlers using `@supabase/ssr` had no middleware to refresh cookies on incoming requests.
- **Decision**: Implemented root `middleware.ts` with route-level protection for `/admin` paths and cookie refresh propagation.

### DEC-005: Client-Side Timeout & Retry Bounds on AI Provider
- **Date**: 2026-11-08
- **Context**: Default OpenAI client had unbound HTTP timeouts, creating potential hung requests during upstream provider outages.
- **Decision**: Configured `timeout: 8000` (8s) and `maxRetries: 2` across all OpenAI client initializers with immediate fallback to deterministic rule parsers.

### DEC-006: AI Travel Requirement Understanding Engine (Phase 6 Architecture)
- **Date**: 2026-11-09
- **Context**: Natural-language travel requests need flexible family-oriented parsing without rigid questionnaires or hallucinated requirements.
- **Decision**: Implemented an 8-section `StructuredTravelRequirementOutput` contract (v1.0.0) supported by:
  1. Fine-grained 15-category intent routing with multi-lingual Indic script support.
  2. Four-state priority (`MANDATORY`, `PREFERRED`, `OPTIONAL`, `NOT_SPECIFIED`) and five-state certainty (`CONFIRMED`, `INFERRED`, `UNKNOWN`, `CONFLICT`, `SUPERSEDED`).
  3. Gated search authorization strictly blocking unconstrained database queries.
  4. Scoped conversational context invalidation preserving unaffected constraints during corrections or retractions.
  5. 100% test pass rate across 40 Scenario Groups and 9 End-to-End User Journeys.
