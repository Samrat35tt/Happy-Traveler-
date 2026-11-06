# Project: Happy Traveler

## Architecture
- **Framework**: Next.js 14 App Router (`app/`), React 18, TypeScript, Tailwind CSS, Lucide React.
- **Backend & Database**: Supabase PostgreSQL (`hotels`, `profiles`, `saved_hotels`, `trips` tables) with Row Level Security (RLS) policies.
- **Decision Engine**: `lib/engine/decision-engine.ts`, `lib/engine/rag.ts`, `lib/engine/openai.ts` interfacing with OpenAI GPT-4o-mini and Supabase live hotel catalog.
- **Client State & Navigation**: `app/page.tsx` manages active tabs (`chats`, `my-trips`, `saved-hotels`, `profile`, `edit-profile`), chat sessions (`ChatSession[]`), current user state, and hotel details modals.
- **Persistence Boundary**: Hybrid architecture combining Supabase authenticated PostgreSQL tables with browser `localStorage` fallbacks for guest/offline sessions.

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Render Deployment Build & CI Stability | Zero-error Next.js production compilation, non-interactive ESLint config, `$PORT` binding | M1 | R1, survey |
| 2 | Live Hotel Catalog Querying | Query live Supabase `hotels` table (`status = 'Active'`) with 3 tiered queries | M2 | R6, survey |
| 3 | Demo Hotel Elimination | Remove `FALLBACK_OFFLINE_HOTELS` completely; return `[]` and contextual concierge reply on empty | M2 | R6, survey |
| 4 | My Trips Serializable Tags | Replace JSX elements in `Trip.tags` with serializable `{ label: string }` records | M3 | R3, survey |
| 5 | My Trips Render-Time Icon Resolver & Null Safety | Compute tag icons dynamically in render phase; guard date calculations and null trips | M3 | R3, survey |
| 6 | Chat Session Serializable Amenities | Replace JSX elements in `hotel.amenitiesList` with serializable string label records | M4 | R5, survey |
| 7 | Chat Session Loading Crash Resolution | Render-time amenity icon resolver with `React.isValidElement` guards in `HorizontalHotelCard.tsx` | M4 | R5, survey |
| 8 | User Profile Persistence & Display Sync | Sync name updates to Supabase, update `currentUser` in `app/page.tsx` for immediate avatar/nav sync | M5 | R2, survey |
| 9 | Database Truth Prioritization | Prioritize Supabase profiles over stale `localStorage` in `ProfileView` and `EditProfileView` | M5 | R2, survey |
| 10 | Hotel Saving Toggle & Persistence | Full save/remove toggle in `app/page.tsx`, `isSaved` prop on cards, UUID validation for Supabase | M6 | R4, survey |
| 11 | Saved Hotels View Multi-Source Merge | Merge Supabase and `localStorage` saved hotels; harmonize `ProfileView` preview card | M6 | R4, survey |
| 12 | End-to-End Verification & Adversarial Hardening | Automated multi-tier test suite covering build, persistence, crashes, and live catalog fidelity | M7 | R1-R6, survey |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Render Build Fix & CI Stability | `.eslintrc.json`, `package.json`, `render.yaml`, Next.js build verification | none | PLANNED |
| M2 | Live Hotel Catalog Decision Engine Integration | `lib/engine/decision-engine.ts`, `lib/engine/rag.ts`, `lib/engine/openai.ts`, `app/api/chat/route.ts` | none | PLANNED |
| M3 | My Trips Crash Resolution | `components/MyTripsView.tsx` | none | PLANNED |
| M4 | Chat History Session Loading Crash Resolution | `app/page.tsx`, `components/HorizontalHotelCard.tsx` | M1 | PLANNED |
| M5 | User Profile Persistence & Display | `components/EditProfileView.tsx`, `components/ProfileView.tsx`, `app/page.tsx` | M1 | PLANNED |
| M6 | Hotel & Property Saving Persistence | `components/SavedHotelsView.tsx`, `app/page.tsx`, `components/ProfileView.tsx`, `components/HorizontalHotelCard.tsx` | M4, M5 | PLANNED |
| M7 | Full E2E Verification & Adversarial Hardening | Test suite across all requirements, adversarial validation | M1-M6 | PLANNED |

## Interface Contracts

### `components/MyTripsView.tsx` ↔ `localStorage`
- `Trip.tags`: `Array<{ label: string } | string>` (purely serializable data; NO JSX or React elements).
- Icon resolution: `getTripTagIcon(tag: { label: string } | string): React.ReactNode` executed at render time.
- Date calculation: fallback to ISO date string to prevent `NaN` night calculations.
- Safe filtering: `(trips || []).filter(Boolean)`.

### `app/page.tsx` ↔ `components/HorizontalHotelCard.tsx`
- `HorizontalCardHotel.amenitiesList`: `Array<{ label: string; icon?: React.ReactNode }>` where stored objects contain `{ label: string }`.
- Icon resolution: `renderAmenityIcon(item: any): React.ReactNode` checks `React.isValidElement(item?.icon)` before falling back to icon lookup by label string.
- Safe ratings: `typeof hotel.rating === "number" ? hotel.rating.toFixed(1) : "4.5"`.
- Card props: `isSaved: boolean`, `onToggleSave: (hotelId: string) => void`.

### `components/EditProfileView.tsx` ↔ `components/ProfileView.tsx` ↔ `app/page.tsx`
- Callback signature: `onSave?: (updatedProfile: { fullName: string; email?: string; location?: string; travelStyle?: string }) => void`.
- Supabase sync: `.update({ full_name: profilePayload.fullName, ... }).eq("id", user.id)` and `supabase.auth.updateUser({ data: { full_name: profilePayload.fullName } })`.
- Navbar/Avatar sync: `app/page.tsx` updates `currentUser` state upon `onSave`, immediately updating avatar initial and header dropdown display name.

### `app/page.tsx` ↔ `components/SavedHotelsView.tsx` ↔ `components/ProfileView.tsx`
- Toggle save handler: checks `savedHotels.some(h => h.id === hotelId)`.
  - If saved: removes from state, removes from `localStorage`, deletes from Supabase `saved_hotels` (if user ID is a valid UUID).
  - If not saved: adds to state, prepends to `localStorage`, upserts to Supabase `saved_hotels` (if user ID is a valid UUID).
- UUID guard: validate `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)` before database queries to prevent Postgres `22P02` errors.
- SavedHotelsView: merges Supabase records with `localStorage` records deduplicated by `hotel.id`.
- ProfileView: falls back to first item in `localStorage` if Supabase has 0 records.

### `lib/engine/decision-engine.ts` ↔ `app/api/chat/route.ts`
- Return type: `EngineResult { reply: string; recommendedHotels: HotelRecord[]; followUpSuggestions: string[]; parsedIntent: any; }`.
- Live catalog: `fetchHotelsFromDatabase()` exclusively queries Supabase `public.hotels` table with `status = 'Active'`.
- Zero mock data: `FALLBACK_OFFLINE_HOTELS` completely removed. When Supabase returns 0 records, `recommendedHotels` is `[]`.

## Code Layout
- `render.yaml` - Render deployment build command and configuration (Owned by M1)
- `.eslintrc.json` - Non-interactive ESLint configuration (Owned by M1)
- `package.json` - Project scripts and dependencies (Owned by M1)
- `lib/engine/decision-engine.ts` - Concierge decision engine (Owned by M2)
- `lib/engine/rag.ts` - RAG retrieval and family scoring (Owned by M2)
- `lib/engine/openai.ts` - OpenAI intent parsing and synthesis (Owned by M2)
- `app/api/chat/route.ts` - Chat API endpoint (Owned by M2)
- `components/MyTripsView.tsx` - My Trips tab component (Owned by M3)
- `components/HorizontalHotelCard.tsx` - Hotel card in chat (Owned by M4, read by M6)
- `components/EditProfileView.tsx` - Edit Profile component (Owned by M5)
- `components/ProfileView.tsx` - Profile view component (Owned by M5, read/updated by M6)
- `components/SavedHotelsView.tsx` - Saved Hotels component (Owned by M6)
- `app/page.tsx` - Main app orchestrator, chat UI, state manager (Owned by M4 for session crash, M5 for profile sync, M6 for saved hotels toggle)
- `scripts/verify-*.js` - Automated verification test scripts (Owned by M7)
