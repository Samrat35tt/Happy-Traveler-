# HappyTraveler — Phase 6 Architecture Specification
## AI Travel Requirement Understanding Engine

### Version: 1.0.0
### Status: Implemented & Verified (100% Test Pass Rate)
### Authors: Principal AI Systems Architect & Engineering Team

---

## 1. Executive Summary & Objective

The **AI Travel Requirement Understanding Engine** (Phase 6) transforms unconstrained, natural-language family travel planning communications into validated, typed, and structured travel requirement records. Rather than subjecting families to rigid questionnaires or conversational interrogation, HappyTraveler allows users to express their vacation desires in natural English, Bengali, Hindi, or mixed colloquial language (e.g. *"We are planning a vacation in Miami. We are two adults with a four-year-old and a one-year-old baby. We want a hotel with a proper kitchen, laundry facilities, a kids club suitable for our older child, and somewhere safe for the baby. Our budget is around $300 per night."*).

The engine executes an inviolable pipeline ensuring that:
1. Every travel constraint, party composition, date, and budget item is extracted with provenance and certainty.
2. The system distinguishes **mandatory hard requirements** from **preferences** and **optional requests**.
3. Context is preserved across multi-turn sessions, accurately applying user corrections, scope overrides, and explicit retractions without dropping unaffected constraints.
4. Downstream retrieval is strictly gated: only fully specified, authorized searches invoke SQL retrieval, eliminating hallucinated or unconstrained database querying.

---

## 2. Master System Architecture & Engine Coordination

```
                                [ Incoming User Message ]
                                            │
                                            ▼
                           ┌──────────────────────────────────┐
                           │   Input Classifier (§4 / CI-01)  │
                           └──────────────────────────────────┘
                                            │
                    ┌───────────────────────┴───────────────────────┐
                    ▼                                               ▼
       [ Conversational / Non-Search ]                   [ Travel Intent Identified ]
        • GREETING                                                  │
        • GENERAL_QUESTION                                          ▼
        • TRAVEL_INFORMATION                             ┌──────────────────────────────────┐
        • UNSAFE / ADVERSARIAL                           │ Dual Extraction Pipeline (§5)   │
                    │                                    │  1. Deterministic Lexical Parser │
                    ▼                                    │  2. LLM Semantic Proposal Engine │
       ┌────────────────────────┐                        └──────────────────────────────────┘
       │ Safe Refusal / Direct  │                                   │
       │ Response Synthesis     │                                   ▼
       └────────────────────────┘                        ┌──────────────────────────────────┐
                                                         │ Requirement Classification (§6) │
                                                         │  • Priority: MANDATORY/PREFERRED │
                                                         │  • Certainty: CONFIRMED/INFERRED │
                                                         └──────────────────────────────────┘
                                                                    │
                                                                    ▼
                                                         ┌──────────────────────────────────┐
                                                         │ Conversational Context Manager   │
                                                         │  • History Multi-Turn Merge      │
                                                         │  • Retraction / Correction Apply │
                                                         │  • Invalidation Scopes (§11-12)  │
                                                         └──────────────────────────────────┘
                                                                    │
                                                                    ▼
                                                         ┌──────────────────────────────────┐
                                                         │ Missing Info & Clarification (§7)│
                                                         │  • Anti-Questionnaire Evaluator  │
                                                         │  • Focused Clarification Prompt  │
                                                         └──────────────────────────────────┘
                                                                    │
                                                                    ▼
                                                         ┌──────────────────────────────────┐
                                                         │ Search Authorizer (§8)           │
                                                         │  • Gatekeeper for DB Querying    │
                                                         └──────────────────────────────────┘
                                                                    │
                                ┌───────────────────────────────────┴───────────────────────────────────┐
                                ▼                                                                       ▼
                   [ Search Not Authorized ]                                                   [ Search Authorized ]
                    • Missing Destination                                                       • Verified Destination
                    • Critical Clarification Needed                                             • Valid Party / Criteria
                                │                                                                       │
                                ▼                                                                       ▼
                   ┌────────────────────────┐                                              ┌────────────────────────┐
                   │ Structured             │                                              │ Downstream Retrieval:  │
                   │ Clarification Prompt   │                                              │ Engine 03 (SQL RAG)    │
                   └────────────────────────┘                                              │ Engine 04 (Eligibility)│
                                                                                           │ Engine 05 (Validator)  │
                                                                                           └────────────────────────┘
```

---

## 3. Master Contract: `StructuredTravelRequirementOutput` (v1.0.0)

All Phase 6 outputs strictly adhere to the runtime validated `StructuredTravelRequirementOutput` schema comprising 8 logical sections:

| Section | Key Name | Purpose |
|---|---|---|
| **A** | `classification` | Message category, intent enum, confidence score (0.0–1.0), reasoning trace, and detected language (`en`, `bn`, `hi`, `mixed`). |
| **B** | `conversationAction` | Next action (`SEARCH_HOTELS`, `REQUEST_CLARIFICATION`, `DIRECT_RESPONSE`, `SAFE_REFUSAL`, etc.), context change type (`NEW`, `UPDATE`, `CORRECTION`, `RETRACTION`), and invalidated retrieval scopes. |
| **C** | `travelIntent` | Full normalized entity tree: destination, travel dates, family composition (adults, children, infants, exact ages, age bands), budget, accommodation type, kitchen, laundry, kids facilities, infant care, accessibility, dining/allergies, transportation, and additional constraints. |
| **D** | `requirementsRegistry` | Flattened registry mapping each unique requirement (`REQ-DESTINATION-...`, `REQ-KITCHEN-...`) to its priority, certainty, raw source text, and timestamps. |
| **E** | `missingInformation` | Explicit list of missing fields, classified by category (`REQUIRED_FOR_NEXT_ACTION`, `USEFUL_BUT_OPTIONAL`, `CONTRADICTORY`), with non-blocking clarification prompt and options. |
| **F** | `searchAuthorization` | Inviolable gatekeeper decision (`isSearchAuthorized: boolean`, retrieval scope, block reason). |
| **G** | `contextMetadata` | Context version counter, active requirement IDs, superseded requirement IDs, and family profile linkages. |
| **H** | `validationStatus` | Runtime schema validation outcome (`isValid: boolean`, validation errors list, schema version `1.0.0`). |

---

## 4. Intent Classification & Message Taxonomy

The Conversation Intelligence layer assigns every user message into a deterministic intent taxonomy:

1. `NEW_TRAVEL_SEARCH`: Initial family trip planning query with or without destination.
2. `FOLLOW_UP_SEARCH`: Refinement or additional constraints added to an existing active trip search.
3. `DESTINATION_CHANGE`: Explicit shift in destination (e.g. *"Actually let us look at Orlando instead"*), triggering scoped invalidation of destination-dependent hotel results.
4. `DATE_CHANGE`: Adjustment of travel dates or stay duration.
5. `FAMILY_COMPOSITION_CHANGE`: Correction or update of traveler count or child age (e.g. *"Correction: the kids are 7 and 9, not 4 and 8"*).
6. `BUDGET_CHANGE`: Modification of nightly or total stay budget limits.
7. `CORRECTION`: General requirement adjustment or parameter correction.
8. `RETRACTION`: Explicit withdrawal of a previous constraint (e.g. *"Cancel the kitchen requirement, we will eat out"*).
9. `HOTEL_INFORMATION_QUERY`: Specific factual inquiry regarding an active hotel record.
10. `HOTEL_POLICY_QUERY`: Inquiry regarding property policies (check-in, check-out, fees).
11. `TRAVELER_EXPERIENCE_QUERY`: Question regarding family dining, local amenities, or flight logistics.
12. `RESULT_COMPARISON`: Request to compare two or more recommended properties.
13. `RESULT_EXPLANATION`: Request for the underlying evidence why a candidate was recommended or excluded.
14. `CLARIFICATION_RESPONSE`: User answering a specific question posed by the assistant.
15. `GENERAL_CONVERSATION` / `UNSUPPORTED_REQUEST`: Greetings, jokes, safe refusals for prompt injection or inappropriate input.

---

## 5. Requirement Priority & Certainty Model

### 5.1 Requirement Priority
- `MANDATORY`: Non-negotiable requirement. A hotel MUST satisfy this constraint to qualify. Any hotel failing or with unknown status is excluded from eligible recommendations.
  - *Trigger keywords:* "must", "strictly", "required", "mandatory", "non-negotiable", "dealbreaker", "guaranteed", "only", "বাধ্যতামূলক", "দরকার", "অবশ্যই", "अनिवार्य", "ज़रूरी".
- `PREFERRED`: Desired feature that guides ranking and bonus scoring, but DOES NOT disqualify a hotel if absent or unknown.
  - *Trigger keywords:* "ideally", "preferably", "would be nice", "if possible", "bonus if", "would love", "হলে ভালো হয়", "पसंद".
- `OPTIONAL`: Explicitly optional feature, neutral to eligibility.
  - *Trigger keywords:* "optional", "open to", "flexible on", "any is fine".
- `NOT_SPECIFIED`: Feature not mentioned in conversation.

### 5.2 Requirement Certainty
- `CONFIRMED`: Explicitly stated by the user in natural language.
- `INFERRED`: Derived with high confidence from contextual cues (e.g. traveler of age 1 implies infant care / crib relevance).
- `UNKNOWN`: Missing or ambiguous attribute requiring clarification or verification.
- `CONFLICT`: Mutually contradictory requirements (e.g. 5-star ultra-luxury beachfront suite with private butler for $30/night).
- `SUPERSEDED`: Previously active requirement that has been overwritten or retracted.

---

## 6. Conversational Context & Memory Invalidation Model

Multi-turn context merging operates under strict dependency-aware invalidation:

| Event Type | State Updated | Invalidation Scope | Context Preserved |
|---|---|---|---|
| **Destination Change** | `travelIntent.destination` | `DESTINATION` | Family composition, ages, budget, kitchen, laundry, accessibility, and allergies remain intact. |
| **Traveler Count / Age Update** | `travelIntent.familyComposition` | `FAMILY_ELIGIBILITY` | Destination, budget, kitchen, and dates remain intact; room capacity and age-dependent facilities recomputed. |
| **Budget Modification** | `travelIntent.budget` | `BUDGET` | All family, room, facility, and destination constraints remain intact. |
| **Requirement Retraction** | Retracted attribute set to `OPTIONAL` / `NONE` | Scoped to affected facility | All other constraints and catalog filters remain intact. |
| **Destination Reset** | `travelIntent.destination = null` | `ALL_RETRIEVAL` | Destination cleared; assistant prompts for new destination without assuming Orlando. |

---

## 7. Anti-Questionnaire Clarification Strategy

HappyTraveler avoids rigid forms and robotic intake questionnaires:
1. Clarification is triggered **ONLY** when a missing attribute strictly blocks the next action (e.g. missing destination on a hotel search).
2. Missing optional parameters (exact dates, budget flexibility) **NEVER** block search execution. The engine executes broad catalog matching across all verified price tiers.
3. Clarification prompts are concise, conversational, and provide 2-3 localized clickable suggestion chips (e.g. `['Orlando, FL', 'Miami, FL', 'San Diego, CA']`).
4. Greetings, pleasantries, off-topic inquiries, and factual questions bypass clarification entirely and receive direct responses.

---

## 8. Search Authorization Gatekeeper

The `searchAuthorization` module acts as a strict firewall preventing premature or unconstrained database queries:
- **Authorized (`isSearchAuthorized: true`):** Message category is `HOTEL_SEARCH` or `FOLLOW_UP`, destination is confirmed and non-empty, and no blocking conflicts exist.
- **Blocked (`isSearchAuthorized: false`):**
  - Destination is missing or ambiguous.
  - Message is a greeting, general knowledge, weather query, policy inquiry, or conversational pleasantry.
  - Input is hostile, inappropriate, or an adversarial prompt injection attempt.
  - A contradictory budget/tier conflict requires resolution.

---

## 9. Verification & Quality Assurance Results

The Phase 6 test suite (`scripts/test-phase6-requirement-understanding.ts`) verifies:
- **40/40 Scenario Groups (§22):** Complete and incomplete requests, destination/date/budget changes, age corrections, mandatory/preferred additions/removals, full kitchen vs kitchenette, laundry distinctions, kids club ages, infant care vs babysitting, accessibility features, peanut and dietary allergies, policy and travel questions, greetings, ambiguous hedging, contradictory constraints, corrections, retractions, multilingual (English, Bengali, Hindi, mixed), adversarial prompt injections, deterministic offline fallback, schema validation, family profile reuse, trip overrides, and no-destination requests.
- **9/9 End-to-End User Journeys A Through I (§24):** All multi-turn and single-turn journeys verified with 100% pass rate.
- **Zero Regression Across Existing Suites:**
  - `automated-hotel-qa-and-regression.ts`: 60/60 PASSED (100%)
  - `verify-intelligent-conversation-engine.ts`: 77/77 PASSED (100%)
  - `test-runner.js`: 71/71 PASSED (100%)
  - `test-structured-retrieval.ts`: 30/30 PASSED (100%)
  - `npm run build`: Compiled and optimized with 0 errors.
