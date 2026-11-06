# E2E Test Infra: Happy Traveler

## Test Philosophy
- Opaque-box, requirement-driven. No dependency on implementation design.
- Methodology: Category-Partition + BVA + Pairwise + Workload Testing.

## Feature Inventory
| # | Feature | Source (requirement) | Tier 1 | Tier 2 | Tier 3 |
|---|---------|---------------------|:------:|:------:|:------:|
| 1 | Render Deployment Build & Packaging | ORIGINAL_REQUEST §R1 | 5 | 5 | ✓ |
| 2 | Profile Persistence & Synchronized Display | ORIGINAL_REQUEST §R2 | 5 | 5 | ✓ |
| 3 | My Trips View & Safe Tag Deserialization | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ |
| 4 | Hotel Saving Persistence & Unsave Toggle | ORIGINAL_REQUEST §R4 | 5 | 5 | ✓ |
| 5 | Chat History Session Loading & Serialization | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ |
| 6 | Live Supabase Hotel Decision Engine Fidelity | ORIGINAL_REQUEST §R6 | 5 | 5 | ✓ |

## Test Architecture
- Test runner: Automated Node.js and Next.js verification runner (`scripts/test-runner.js`) invoking dedicated tier verification scripts.
- Pass/fail semantics: Process exit code 0 indicates 100% test pass. Any failed assertion or uncaught exception yields non-zero exit code with detailed stack trace.
- Directory layout:
  - `scripts/verify-build.js` - Build & packaging validation (R1)
  - `scripts/verify-profile.js` - Profile persistence & state sync validation (R2)
  - `scripts/verify-trips.js` - My Trips tag serialization & render validation (R3)
  - `scripts/verify-saved-hotels.js` - Hotel saving & toggle persistence validation (R4)
  - `scripts/verify-chat-session.js` - Chat history session loading & amenities serialization validation (R5)
  - `scripts/verify-decision-engine.js` - Live hotel catalog querying & demo hotel elimination validation (R6)
  - `scripts/test-runner.js` - Master E2E runner executing Tiers 1-4.

## Real-World Application Scenarios (Tier 4)
| # | Scenario | Features Exercised | Complexity |
|---|----------|--------------------|------------|
| 1 | Full User Journey: Profile Update -> Live Chat -> Save Hotel -> View Saved -> Verify Profile Preview | F2, F4, F5, F6 | High |
| 2 | Trip Creation & Reload Lifecycle: Create Trip with tags -> Persist -> Reload Tab -> Verify Tag Rendering | F1, F3 | Medium |
| 3 | Chat History Continuity: Multi-turn Chat with Recommendations -> Persist Sessions -> Select Past Sessions | F4, F5, F6 | High |
| 4 | Guest / Unauthenticated Session Resilience: Profile & Hotel Saves without Supabase Auth -> Verify Zero Crashes | F2, F3, F4, F5 | High |
| 5 | Live Catalog Fidelity & Zero Demo Data: Unmatched Queries -> Zero Mock Orlando Hotels -> Pure Concierge Advice | F6 | Medium |

## Coverage Thresholds
- Tier 1: >=5 per feature (30 test cases)
- Tier 2: >=5 per feature (30 test cases)
- Tier 3: Pairwise coverage across major feature pairs (6 test cases)
- Tier 4: Realistic end-to-end workload scenarios (5 test cases)
- Total minimum test cases: 71
