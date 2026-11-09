# HappyTraveler — Phase 9 Architecture Specification
## Product Intelligence & Improvement

### 1. Architectural Overview

Phase 9 establishes the intelligence, measurement, evaluation, and controlled improvement system for the HappyTraveler platform.

It is built upon strict architectural boundaries:
- **Product Analytics**: Captures versioned, privacy-safe telemetry events without recording sensitive traveler data.
- **Recommendation Quality Intelligence**: Independently evaluates recommendation correctness, mandatory constraint adherence, requirement alignment, and evidence provenance. A false-eligible output immediately trips the Hard Safety Gate, resulting in an automatic quality score of 0.
- **User Feedback Intelligence**: Collects and categorizes traveler-reported discrepancies. Feedback is treated strictly as an *investigative signal* and is never allowed to automatically alter hotel facts or eligibility rules.
- **Hotel Data Quality Intelligence**: Continuously audits hotel records for completeness, conflicting statements, and stale verification timestamps (>12 months), while capping synthetic/sample records at 40% confidence.
- **Product Insight Engine**: Derives grounded, reproducible insights from empirical metrics, explicitly distinguishing correlation from causation.
- **Improvement Management**: Converts actionable insights into tracked proposals with a mandatory human approval gate for all changes affecting eligibility, ranking, verification, database schema, or privacy.
- **Controlled Experimentation**: Provides deterministic, sample-size-guarded A/B variant assignments with explicit safeguards that forbid weakening eligibility rules or hiding property limitations.

---

### 2. Event Taxonomy & Privacy Safeguards

The event taxonomy spans five categories:
1. `ACQUISITION_ENTRY`: `APP_VISITED`, `SIGNUP_COMPLETED`, `LOGIN_COMPLETED`, `TRAVEL_SEARCH_STARTED`.
2. `REQUIREMENT_COLLECTION`: `REQUIREMENT_SUBMITTED`, `REQUIREMENT_CORRECTED`, `REQUIREMENT_REMOVED`, `CLARIFICATION_REQUESTED`, `CLARIFICATION_ANSWERED`.
3. `RECOMMENDATION_JOURNEY`: `RECOMMENDATION_REQUESTED`, `RECOMMENDATION_RESULTS_RETURNED`, `RECOMMENDATION_RESULTS_EMPTY`, `HOTEL_CARD_VIEWED`, `HOTEL_DETAILS_OPENED`, `HOTEL_SAVED`, `HOTEL_REMOVED_FROM_SHORTLIST`, `HOTEL_COMPARISON_STARTED`, `HOTEL_COMPARISON_COMPLETED`.
4. `FEEDBACK`: `FEEDBACK_SUBMITTED`, `RECOMMENDATION_REPORTED`, `HOTEL_INFORMATION_REPORTED`, `SEARCH_EXPERIENCE_RATED`.
5. `RELIABILITY`: `API_REQUEST_FAILED`, `RECOMMENDATION_REQUEST_FAILED`, `HOTEL_DETAIL_LOAD_FAILED`, `SHORTLIST_OPERATION_FAILED`.

#### Privacy Firewall
The analytics engine enforces a strict privacy firewall:
- **Forbidden Properties**: Properties matching `childName`, `childrenNames`, `birthDate`, `dob`, `passport`, `ssn`, `creditCard`, `token`, `password`, or `rawConversation` are automatically stripped before persistence.
- **Regex Rejection**: Payloads containing credit card patterns (`\b(?:\d{4}[ -]?){3}\d{4}\b`) or bearer token signatures are hard-rejected with a validation error.

---

### 3. Evaluation Dimensions & Quality Scoring

| Dimension | Primary Metric | Safety Invariant |
|---|---|---|
| **Mandatory Correctness** | `mandatoryPass === true` for all ranked hotels | Any false eligible trips the Hard Safety Gate (`score = 0`) |
| **Requirement Alignment** | Match on destination, capacity, budget, amenities | Scored from 0 to 100 based on verified attributes |
| **Evidence Quality** | Provenance distribution (`OFFICIAL`, `RESEARCHER`, `SAMPLE_DATA`) | Synthetic data capped at `UNVERIFIED`; official partners rewarded |
| **Coverage & Retrieval** | Retrieval strategy (`STRUCTURED_SQL`, `PARTIAL`, `COMPLETE`) | Honest disclaimers on bounded retrieval |

---

### 4. Database Entities & Security

The following entities are managed under Supabase PostgreSQL with strict Row Level Security (RLS):
- `public.product_events`: Insert allowed for public/anon/authenticated; Select strictly restricted to administrative roles and service_role.
- `public.recommendation_evaluations`: Managed exclusively by service_role and verified administrators.
- `public.user_feedback`: Public insert; users may select their own submitted feedback; updates restricted to administrators.
- `public.product_insights`: Admin-only read/write.
- `public.improvement_proposals`: Admin-only read/write with mandatory `approved_by` audit column.

Migration script: `supabase/migrations/20261109150000_phase9_product_intelligence.sql`.
Rollback script: `supabase/migrations/20261109150000_phase9_product_intelligence.down.sql`.

---

### 5. Automated Verification Results

- **Phase 9 Test Suite (`scripts/test-phase9-product-intelligence.ts`)**: 17/17 passed (100%).
- **Master Regression Suite (`scripts/test-runner.js`)**: 71/71 passed (100%).
- **TypeScript Type Safety (`npx tsc --noEmit`)**: 0 errors (Exit 0).
- **Next.js Production Build (`npm run build`)**: Compiled successfully (Exit 0).
