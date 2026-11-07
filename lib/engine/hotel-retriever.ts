/**
 * HappyTraveler — MVP Structured SQL Retrieval Module
 * 
 * Responsibilities:
 * 1. Understands structured travel search criteria (HotelSearchCriteria).
 * 2. Queries Supabase PostgreSQL using indexed, parameterized filters (destination, active status).
 * 3. Does NOT hard-filter over-budget hotels in SQL — allows deterministic eligibility engine to evaluate budget.
 * 4. Distinguishes optional preferences (e.g. preferred category) from mandatory constraints —
 *    optional preferences NEVER eliminate otherwise eligible hotels.
 * 5. Robust PostgREST filter construction with structural AST validation preventing query injection or clause breakout.
 * 6. Offline synchronized registry fallback with strict cache freshness (TTL) and non-active record exclusion.
 * 7. Preserves unknown prices (starting_price = 0 or null), provenance (official_source_url, last_verified_at), and missing attributes.
 * 8. Strictly decouples candidate retrieval from mandatory eligibility evaluation (handled solely by rag-engine.ts).
 */

import { createClient as createSupabaseClient, SupabaseClient } from '@supabase/supabase-js';
import {
  HotelSearchCriteria,
  RetrievedHotel,
  HotelRetrievalResult,
  RetrievalMetadata,
  HotelRecord,
} from './types';
import {
  normalizeHotelRecord,
  getActiveHotelsRegistry,
  syncUploadedHotels,
  REGISTRY_CACHE_TTL_MS,
} from './hotel-registry';

/**
 * Standardized 10-item canonical database amenities dictionary
 */
export const CANONICAL_AMENITIES_MAP: Record<string, string> = {
  'pool': 'Pool',
  'swimming pool': 'Pool',
  'pools': 'Pool',
  'kids club': 'Kids Club',
  'children club': 'Kids Club',
  'theme park shuttle': 'Theme Park Shuttle',
  'shuttle': 'Theme Park Shuttle',
  'kitchen': 'Kitchen',
  'in-suite laundry': 'In-Suite Laundry',
  'laundry': 'In-Suite Laundry',
  'connecting rooms': 'Connecting Rooms',
  'infant care': 'Infant Care',
  'accessible rooms': 'Accessible Rooms',
  'accessible': 'Accessible Rooms',
  'teen activities': 'Teen Activities',
  'family suites': 'Family Suites',
};

function getSupabaseClient(): SupabaseClient | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const isPlaceholderUrl = !supabaseUrl || supabaseUrl.includes('placeholder-project');
  if (isPlaceholderUrl) return null;

  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!supabaseKey) return null;

  return createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Extracts a clean primary destination term while preserving Unicode characters
 * and strictly stripping SQL/PostgREST injection characters (quotes, backslashes, semicolons, brackets).
 */
export function extractCleanDestination(destination: string): string {
  if (!destination || typeof destination !== 'string') return '';
  return destination
    .split(',')[0]
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a strictly validated PostgREST .or() filter string for multi-column search.
 * 
 * Protection measures against PostgREST/SQL injection and AST manipulation:
 * 1. Strips all structural operators: parentheses, commas, dots, quotes, backslashes, colons, wildcards.
 * 2. Only permits safe Unicode alphanumeric characters, combining marks, spaces, and hyphens.
 * 3. Validates against a strict column allowlist (destination, location, name).
 * 4. Fails closed (returns null) if the sanitized term is too short or if the constructed expression
 *    does not match the strict PostgREST clause grammar.
 */
export function buildSafePostgrestOrFilter(
  columns: string[],
  rawTerm: string
): string | null {
  if (!rawTerm || typeof rawTerm !== 'string') return null;

  const ALLOWED_COLUMNS = new Set(['destination', 'location', 'name']);
  const validCols = columns.filter(c => ALLOWED_COLUMNS.has(c));
  if (validCols.length === 0) return null;

  // Split at comma to focus on primary geographical term and eliminate any injected commas
  const primary = rawTerm.split(',')[0].trim();

  // Strip any characters that could act as PostgREST operators, delimiters, or control characters.
  // Strictly allow Unicode letters (\p{L}), combining marks (\p{M}), numbers (\p{N}), spaces, and hyphens.
  const sanitized = primary
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Enforce token length boundary: must be between 2 and 80 chars
  if (sanitized.length < 2 || sanitized.length > 80) {
    return null;
  }

  // Construct individual column conditions
  const clauses = validCols.map(col => `${col}.ilike.%${sanitized}%`);
  const filterString = clauses.join(',');

  // Structural grammar check: ensure no comma/paren/operator breakout
  // Each clause must strictly be: <allowed_col>.ilike.%<safe_term>%
  const clauseRegex = /^(?:destination|location|name)\.ilike\.%[\p{L}\p{M}\p{N}\s-]+%$/u;
  const allClausesValid = clauses.every(cl => clauseRegex.test(cl));

  if (!allClausesValid) {
    return null;
  }

  return filterString;
}

/**
 * Enriches a normalized hotel record with explicit pricing classifications and source provenance.
 * Preserves missing values without fabricating defaults or claiming global verification.
 */
export function enrichRetrievedHotel(
  rawRecord: any,
  budget?: number | null
): RetrievedHotel {
  const hotel = normalizeHotelRecord(rawRecord);

  // Price Classification
  // Invariant: starting_price = 0 or null represents UNKNOWN / unlisted price, not free ($0).
  const rawPrice = hotel.starting_price;
  const isKnownPrice = typeof rawPrice === 'number' && !isNaN(rawPrice) && rawPrice > 0;
  const amount = isKnownPrice ? rawPrice : null;

  let isExceedingBudget: boolean | null = null;
  if (typeof budget === 'number' && budget > 0) {
    if (isKnownPrice) {
      isExceedingBudget = (amount as number) > budget;
    } else {
      isExceedingBudget = null; // Cannot determine if price is unknown
    }
  }

  // Provenance Transparency
  // Invariant: Populated URLs/dates indicate reference data; do NOT synthesize a global "isVerified = true" boolean.
  const provenance = {
    officialSourceUrl: hotel.official_source_url ? String(hotel.official_source_url).trim() : null,
    additionalSourceUrl: hotel.additional_source_url ? String(hotel.additional_source_url).trim() : null,
    lastVerifiedAt: hotel.last_verified_at ? String(hotel.last_verified_at).trim() : null,
  };

  return {
    ...hotel,
    priceClassification: {
      amount,
      isKnown: isKnownPrice,
      isExceedingBudget,
    },
    provenance,
  };
}

/**
 * Primary Structured SQL Retrieval Function
 * Retrieves candidate hotel records from Supabase PostgreSQL matching destination and active status.
 * Preserves unknown prices and missing attributes.
 * Category is treated as an optional preference and NOT as a hard SQL exclusion filter.
 */
export async function retrieveHotelsFromDatabase(
  criteria: HotelSearchCriteria
): Promise<HotelRetrievalResult> {
  const startTime = Date.now();
  const cleanDest = extractCleanDestination(criteria.destination);
  const supabase = getSupabaseClient();
  const candidates: RetrievedHotel[] = [];
  const missingInformationNotes: string[] = [];

  const metadata: RetrievalMetadata = {
    queryTimestamp: new Date().toISOString(),
    destinationApplied: cleanDest,
    totalCandidatesRetrieved: 0,
    sqlFiltersApplied: {
      destination: cleanDest,
      status: 'Active',
      budgetFilterApplied: 'None (Prices preserved for deterministic evaluation)',
    },
    executionTimeMs: 0,
  };

  // Optional category preference is preserved for ranking, never hard-filtered in SQL
  if (criteria.preferredCategory && criteria.preferredCategory !== 'All') {
    metadata.sqlFiltersApplied.category = `None (Optional preference '${criteria.preferredCategory}' preserved for ranking)`;
  }

  // ─── 1. LIVE SUPABASE POSTGRESQL QUERY ─────────────────────────────────────────
  const orFilter = buildSafePostgrestOrFilter(['destination', 'location', 'name'], criteria.destination);

  if (supabase && orFilter) {
    try {
      // Invariant: Status filter strictly applied at SQL layer
      let query = supabase
        .from('hotels')
        .select('*')
        .eq('status', 'Active')
        .or(orFilter);

      // CRITICAL FIX: Optional preferred category is NOT hard-filtered in SQL.
      // Doing so would eliminate otherwise eligible hotels (e.g. family suites, kitchen, laundry).
      // Category is evaluated downstream during preference ranking.

      // Hard price filtering is INTENTIONALLY OMITTED in SQL (Constraint 5)
      // Preserves unknown prices and slightly over-budget candidates so rag-engine.ts
      // can determine PASS, FAIL, or UNKNOWN.

      const { data: dbData, error: dbError } = await query
        .order('rating', { ascending: false, nullsFirst: false })
        .limit(criteria.limit || 50);

      if (!dbError && dbData && dbData.length > 0) {
        // Synchronize in-memory cache with fresh active records
        syncUploadedHotels(dbData);

        for (const row of dbData) {
          const enriched = enrichRetrievedHotel(row, criteria.maxBudgetPerNight);
          candidates.push(enriched);

          if (!enriched.priceClassification.isKnown) {
            missingInformationNotes.push(`Hotel "${enriched.name}" (${enriched.id}) has unlisted starting price.`);
          }
          if (!enriched.accessibility) {
            missingInformationNotes.push(`Hotel "${enriched.name}" (${enriched.id}) has unverified accessibility features.`);
          }
        }

        metadata.totalCandidatesRetrieved = candidates.length;
        metadata.executionTimeMs = Date.now() - startTime;

        return {
          metadata,
          candidates,
          missingInformationNotes,
        };
      }
    } catch (err) {
      console.warn('[Structured Hotel Retrieval note]: Supabase live query encountered error, checking synchronized registry:', err);
    }
  }

  // ─── 2. SYNCHRONIZED REGISTRY FALLBACK (OFFLINE / SYNCED DATA) ────────────────
  // Invariant: Only fresh, active records are returned from registry.
  // Inactive, archived, or deleted records are never presented as verified inventory.
  const activeCatalog = getActiveHotelsRegistry({ maxAgeMs: REGISTRY_CACHE_TTL_MS });

  if (!supabase) {
    missingInformationNotes.push('Live database connection unavailable. Query served from fresh active local registry.');
  }

  const matchedFromCatalog = activeCatalog.filter(h => {
    // Hard invariant: non-active records are NEVER returned
    if (h.status && h.status !== 'Active') return false;

    if (cleanDest) {
      const hDest = (h.destination || '').toLowerCase();
      const hLoc = (h.location || '').toLowerCase();
      const hName = (h.name || '').toLowerCase();
      const target = cleanDest.toLowerCase();
      if (!hDest.includes(target) && !hLoc.includes(target) && !hName.includes(target)) {
        return false;
      }
    }

    // Invariant: Category is NOT hard-filtered here; it is evaluated during ranking
    return true;
  });

  for (const row of matchedFromCatalog) {
    const enriched = enrichRetrievedHotel(row, criteria.maxBudgetPerNight);
    candidates.push(enriched);

    if (!enriched.priceClassification.isKnown) {
      missingInformationNotes.push(`Hotel "${enriched.name}" (${enriched.id}) has unlisted starting price.`);
    }
  }

  metadata.totalCandidatesRetrieved = candidates.length;
  metadata.executionTimeMs = Date.now() - startTime;

  return {
    metadata,
    candidates,
    missingInformationNotes,
  };
}
