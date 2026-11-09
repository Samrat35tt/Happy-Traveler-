# HappyTraveler — Master System Architecture

**Document Version:** 1.0.0  
**Status:** Approved Active Baseline  
**System Type:** Family Accommodation Intelligence & Decision Platform  
**Target Environment:** Render.com (Frontend & Next.js API) + Supabase PostgreSQL (Managed DB, Auth, Storage)

---

## 1. System Overview & Technology Stack

HappyTraveler is a family accommodation research and recommendation system designed to provide 100% verified, evidence-grounded recommendations for families traveling with children, infants, and multi-generational groups.

### Technology Stack
- **Frontend & App Framework**: Next.js 14 App Router, React 18, TypeScript, Tailwind CSS, Lucide Icons.
- **Backend Services**: Next.js API Route Handlers (`app/api/chat`, `app/api/admin/data`, `app/api/admin/auth`, `app/api/health`).
- **Database & Storage**: Supabase PostgreSQL with `pg_trgm` GIN indexing, Row Level Security (RLS), and Postgres Functions / Triggers.
- **Authentication**: Supabase Auth (`@supabase/ssr` with HttpOnly cookie session management and root `middleware.ts`).
- **AI & Language Layer**: OpenAI API (`gpt-4o-mini` with strict JSON schema validation, client timeout bounds, and deterministic rule-based fallbacks).
- **Deployment Platform**: Render.com Web Service (`render.yaml`).

---

## 2. The Six Engineering Intelligence Engines

```mermaid
flowchart TD
    User([Family Traveler / Admin]) --> Edge[Next.js Middleware & Security Layer]
    Edge --> E01[Engine 01: Conversation Intelligence Engine]
    E01 --> E02[Engine 02: Orchestration & Context Engine]
    
    subgraph Core Retrieval & Verification
        E02 -->|Structured Query| E03[Engine 03: Knowledge & RAG Engine]
        E03 --> DB[(Supabase PostgreSQL / pg_trgm)]
        DB --> E03
        E03 --> E04[Engine 04: Recommendation & Eligibility Engine]
    end
    
    subgraph Grounded Synthesis
        E04 --> E05[Engine 05: Response Generation & Validation Engine]
        E05 --> AI[OpenAI API / Schema Adapter]
        AI --> E05
    end
    
    E05 --> E02
    E02 --> UI[Frontend / Interactive Family UI]
    
    E06[Engine 06: Production Infrastructure & Quality Engine] -.->|Observability, Security, RLS, CI/CD| E01
    E06 -.-> E02
    E06 -.-> E03
    E06 -.-> E04
    E06 -.-> E05
```

### Engine 01 — Conversation Intelligence Engine
- **Responsibility**: Intent understanding, travel vs conversational classification, entity extraction, boundary condition handling, and Phase 6 multi-lingual understanding.
- **Contracts**: Produces `InputCategory` (`HOTEL_SEARCH`, `GREETING`, `OFF_TOPIC`, `FOLLOW_UP`, etc.), `EngineAction` (`SEARCH`, `GREET`, `ANSWER`, `REFUSE`, `CLARIFY`, `REDIRECT`), and `Phase6Intent` with certainty ratings.
- **Safety Invariant**: Never executes hotel search on non-travel messages; never hallucinates destination or travel requirements; blocks prompt injections with `SAFE_REFUSAL`.

### Engine 02 — Orchestration & Context Engine
- **Responsibility**: Coordinates conversation turn lifecycle, maintains multi-turn context (`UserFamilyContext`), manages session history, controls retrieval authorization, and executes Phase 6 travel requirement understanding pipeline (`understandTravelRequirements`).
- **Contracts**: Produces `StructuredTravelRequirementOutput` (v1.0.0), merges follow-up queries, preserves guest counts and children age groups, handles explicit destination corrections with dependency-aware invalidation scopes (`DESTINATION`, `FAMILY_ELIGIBILITY`, `BUDGET`, `ALL`).
- **Safety Invariant**: LLM cannot authorize database mutations or bypass access control; unauthenticated sessions safely persist in local storage; search is strictly unauthorized without a confirmed destination.

### Engine 03 — Knowledge & RAG Engine
- **Responsibility**: Multi-tier hotel retrieval from Supabase PostgreSQL using `pg_trgm` GIN indexes and sanitization.
- **Retrieval States**: `COMPLETE`, `PARTIAL`, `INCOMPLETE`, `FAILED`.
- **Safety Invariant**: Never infers structured facts (e.g. room capacity, kitchen type) from ambiguous text. Database failure never produces an empty "no hotels" match.

### Engine 04 — Recommendation & Eligibility Engine
- **Responsibility**: Deterministic hotel eligibility evaluation against family mandatory constraints.
- **Outcomes**: Every mandatory requirement evaluates strictly to `PASS`, `FAIL`, `UNKNOWN`, or `CONFLICT`.
- **Safety Invariant**: Only `PASS` qualifies a hotel. `UNKNOWN` and `CONFLICT` never qualify a candidate. Optional preferences only influence post-eligibility ranking bonus (+5).

### Engine 05 — Response Generation & Validation Engine
- **Responsibility**: Evidence-grounded natural language synthesis with claim-level provenance.
- **Safety Invariant**: 100% of factual assertions must map to database columns or verified attributes. Zero fabricated ratings, reviews, prices, or capacities.

### Engine 06 — Production Infrastructure & Quality Engine
- **Responsibility**: Security (RLS, CSRF, Admin Auth), reliability (timeouts, bounded retries, connection resilience), and CI/CD verification.
- **Safety Invariant**: Least-privilege database policies; strict isolation for test fixtures; zero testing against live production databases.
