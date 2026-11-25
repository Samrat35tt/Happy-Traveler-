# Phase 4 — Verification & Research System

## Architecture audit

Confirmed existing foundations:
- `lib/engine/types.ts` exposes optional source and last-verified metadata on attribute evaluations.
- `lib/hotels/hotel-enrichment.ts` updates hotel fields and attempts to append `hotel_change_history` records.
- `app/api/admin/data/route.ts` reads hotel history, import batches/rows, and custom field definitions.
- `lib/hotels/import-service.ts` supports duplicate detection, row-level review outcomes, and non-durable in-memory/disk fallbacks.
- The admin portal already has Hotels, Intelligence, Operations, and Data Upload sections.

## Gaps

1. No normalized, attribute-specific evidence record is defined in the inspected app types.
2. PASS/FAIL/UNKNOWN/CONFLICT are evaluation outcomes, not a research workflow lifecycle.
3. Change history does not necessarily capture source excerpts, retrieval time, source authority, evidence direction, or a reviewer decision.
4. Some history/import paths fall back to process memory or local disk; these are not a durable production system of record.
5. No dedicated research queue/evidence-review workspace was found in the inspected admin views.

## Proposed domain model

### hotel_evidence
- id, hotel_id, attribute_key, claim_value
- source_url, source_name, source_type
- source_published_at, retrieved_at, excerpt_or_observation
- evidence_status: SUPPORTS | CONTRADICTS | INCONCLUSIVE
- confidence_score (0–100), created_by, created_at

### hotel_attribute_verifications
Current state per hotel + canonical attribute:
- status: UNVERIFIED | IN_RESEARCH | PENDING_REVIEW | VERIFIED | CONFLICT | EXPIRED | REJECTED
- last_verified_at, next_review_at, verified_by, verification_method
- linked evidence IDs and decision rationale

### hotel_verification_history
Append-only record of each verification decision, including prior/new status, reviewer, timestamp, rationale, and evidence references.

### hotel_research_tasks
Hotel/attribute-linked task with OPEN | IN_PROGRESS | BLOCKED | COMPLETED | CANCELLED status, priority, assignee, due date, and completion notes.

## Rules

1. Evidence is attribute-specific; one source does not verify every hotel attribute.
2. Prefer primary/official sources. Secondary sources may corroborate but must not silently override official conflicts.
3. VERIFIED requires admissible supporting evidence and an explicit reviewer decision.
4. Contradictory admissible evidence sets CONFLICT; do not average scores to hide conflict.
5. Missing evidence remains UNVERIFIED, not FAIL.
6. Expiry policy is attribute-specific; do not use one universal TTL.
7. Keep source publication time, retrieval time, and decision time distinct.
8. Preserve evidence and verification history append-only.
9. Confidence is explainable/advisory and cannot independently promote an attribute to VERIFIED.
10. Search must continue to distinguish verified facts from indicative/unverified facts and preserve strict mandatory gates.

## Delivery sequence

1. Inspect the live Supabase schema, constraints, RLS, and existing audit tables.
2. Approve canonical attribute keys and freshness policies.
3. Add additive, non-destructive migrations only where equivalent durable structures do not already exist.
4. Implement authenticated server-side APIs and validation.
5. Build research queue and hotel/attribute evidence workspace in the existing admin portal.
6. Add expiry/conflict monitoring.
7. Test permissions, provenance, conflicts, expiry, and search non-regression.
8. Deploy through reviewed PR; validate with non-destructive production test records.

## Acceptance criteria

- Each verified attribute links to evidence and a named reviewer.
- Conflicts block silent promotion to VERIFIED.
- Expiry updates current status without deleting historical evidence.
- Decisions are auditable and append-only.
- Authorized admins can assign and complete research tasks.
- Unauthorized users cannot access research records.
- Existing hotels, saved trips, and traveler data remain unchanged.
- Search never presents unverified claims as verified.

## Guardrails

Do not infer live database schema from code alone. Do not create duplicate tables if equivalent durable structures exist. Do not treat in-memory fallbacks as persistence. Do not perform destructive cleanup or bulk-rewrite existing hotel attributes in Phase 4 foundation work.


## Code-level foundation added

The branch now includes `lib/hotels/verification-domain.ts`, a pure domain module that defines:
- Evidence source/status types.
- Attribute verification lifecycle types.
- Research task status and priority types.
- Typed evidence, verification, and task records.
- Runtime validation for untrusted evidence drafts, including required fields, date validation, confidence bounds, and absolute HTTP(S) source URLs.
- A deterministic due-date helper for expiry monitoring.

The module deliberately does not write to Supabase, infer confidence, or promote evidence into a VERIFIED decision. Those actions require the reviewed persistence/API layer and explicit reviewer workflow.

A focused regression script is available through `npm run test:phase4` (`scripts/test-phase4-verification-domain.ts`). The script covers valid/invalid evidence payloads, unsafe URLs, confidence bounds, and due-date boundaries.

## Current implementation boundary

This is code-level groundwork with authenticated API endpoints. The migration remains un-applied, the admin research UI is not yet built, and no production deployment has occurred. Run the focused test and repository build/CI before merging.


## Server-side research API foundation

Added `app/api/admin/research/route.ts` with:
- Admin-only listing for tasks, evidence, current verifications, and decision history.
- Filters for hotel, attribute, task status, and priority; response size is capped at 100.
- Evidence submission through the domain validator.
- Research task creation and updates (status, priority, assignee, due date, completion notes).
- Verification decisions through a single database RPC call.

The API uses a dedicated guard that requires a verified Supabase session, an active profile, and the `admin` or `super_admin` role. It does not accept the legacy unsigned `admin_session` JSON cookie fallback.

The migration now defines `record_hotel_verification_decision`, an atomic database function that writes current verification state, append-only decision history, and evidence links in one transaction. It rejects a VERIFIED decision without supporting evidence, blocks VERIFIED when linked contradictory evidence exists, and requires both supporting and contradicting evidence for CONFLICT. Execution is granted only to `service_role`.

These endpoints depend on the Phase 4 migration being applied. Until then, database calls will fail closed; no production migration or deployment has been performed.


## Admin portal integration

The existing Admin Portal now includes a **Research & Verification** section with:
- Research queue and task status/priority updates.
- Evidence ledger and evidence submission form.
- Attribute verification list and decision form with linked evidence selection.
- Hotel selection from the existing admin catalog.

The existing root-admin login issues an additional eight-hour HMAC-signed `admin_research_session` cookie. Research APIs verify this signature and expiry; they do not trust the legacy unsigned `admin_session` cookie. Configure a dedicated `ADMIN_SESSION_SECRET` of at least 32 characters in the deployment environment. The signing helper does not fall back to `ADMIN_PASSWORD`; keep the session-signing key independent from the login credential.

Root-admin decisions store the reviewer email even when the root account has no Supabase profile UUID. Supabase-profile admins store both the profile UUID and email. Previous verification timestamp/reviewer metadata is preserved when a verified attribute transitions to EXPIRED, CONFLICT, or another non-verified state.


## Automated expiry processing

The migration also adds `expire_due_hotel_verifications`, a bounded batch function that:
- Selects due VERIFIED attributes using row locks and `SKIP LOCKED` to avoid duplicate processing by overlapping workers.
- Changes the current status to EXPIRED while preserving the last-verified timestamp, reviewer, and review date.
- Appends a system-attributed decision-history record for every expired attribute.

A CRON_SECRET-protected endpoint is available at `/api/cron/hotel-verification-expiry`. `vercel.json` schedules it daily at 03:00 UTC. Configure a random `CRON_SECRET` of at least 32 characters in Vercel before enabling the schedule. The worker cannot operate until the Phase 4 migration is applied.


## Follow-up hardening

- Research API offset pagination now uses a stable secondary key for every resource, preventing records with identical timestamps from having an undefined relative order. The verification resource uses its composite key (`hotel_id`, `attribute_key`); the other resources use `id`.
- Research-admin session signing requires a dedicated `ADMIN_SESSION_SECRET` of at least 32 characters. It never reuses `ADMIN_PASSWORD`.
- The focused regression script checks that an admin password alone cannot sign a research-admin session.
- The review-date policy remains an explicit product decision: VERIFIED records with no `next_review_at` are currently not auto-expired. Set an attribute-specific freshness policy before making review dates mandatory.
- Trusted proxy behavior for login IP rate limiting still requires deployment-level confirmation. Do not treat arbitrary client-supplied `x-forwarded-for` values as trusted unless the hosting proxy overwrites that header.

## PostgreSQL integration test and rollout gate

### Confirmed migration prerequisites
The repository baseline defines `public.hotels.id` as `text` and `public.profiles.id` as `uuid`, matching the Phase 4 foreign-key column types. The Stage 2 migration defines `public.is_admin()` as a SECURITY DEFINER helper and grants it to authenticated/service_role. These are repository-level confirmations, not a live-database schema inspection.

### Disposable database integration suite
Run the transactional SQL suite only against a disposable Supabase-compatible PostgreSQL database after applying the baseline, Stage 2, and Phase 4 migrations:

```sh
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/phase4_verification_research.sql
```

The suite creates a uniquely named hotel fixture, exercises decision/evidence validation, atomic rejection, conflict handling, expiry history, privilege boundaries, and append-only UPDATE/DELETE/TRUNCATE protection, then rolls back its fixture data.

The test requires Supabase roles (`anon`, `authenticated`, `service_role`) and the repository's baseline/Stage 2 schema. It has been authored but has **not** been executed in this environment. It does not replace dedicated RLS identity tests or two-session concurrency tests.

### Migration safety review
- Foreign-key types and the `is_admin()` prerequisite align with the checked-in baseline and Stage 2 migrations.
- The append-only triggers now reject TRUNCATE in addition to row UPDATE/DELETE. This closes a gap where row-level triggers alone do not protect against table truncation.
- `create table if not exists` is convenient for repeat application but does not prove that a pre-existing table has the expected columns/constraints. Before rollout, inspect the target catalog and compare it with this migration; do not treat a successful migration command as proof of schema equivalence.
- `VERIFIED` rows may have a null `next_review_at`; the expiry worker intentionally ignores them. Define attribute-specific freshness/review policy before making review dates mandatory.
- The expiry RPC and decision RPC are service-role-only. Validate actual role grants and RLS behavior against a disposable Supabase-compatible database before production.
- The admin login rate limiter's forwarded-IP trust boundary still requires confirmation against the deployed proxy configuration.

### Production rollout gates
1. Take a database backup and verify that the backup is restorable.
2. Compare the live catalog with the repository baseline, Stage 2, and Phase 4 migration assumptions.
3. Run the SQL suite on a disposable database; separately test RLS for anon, authenticated non-admin, authenticated admin, and service_role.
4. Run two-session tests for simultaneous decisions on the same hotel/attribute and overlapping expiry workers.
5. Review the migration diff and the rollback/forward-recovery procedure.
6. Apply the migration during a controlled window, then run read-only catalog/permission checks and application smoke tests.
7. Keep the migration and feature rollout reversible at the application layer. Do not drop Phase 4 tables as a routine rollback after production data has been written.

**Execution status:** the SQL suite is committed as a test artifact only. No PostgreSQL integration run, production schema inspection, backup, migration application, deployment, or production smoke test has been performed.
