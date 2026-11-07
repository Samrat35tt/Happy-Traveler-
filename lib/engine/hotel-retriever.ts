/**
 * HappyTraveler — MVP Structured SQL Retrieval Module
 * 
 * Responsibilities:
 * 1. Understands structured travel search criteria (HotelSearchCriteria).
 * 2. Queries Supabase PostgreSQL using indexed, parameterized filters (destination, active status, category).
 * 3. Does NOT hard-filter over-budget hotels in SQL — allows deterministic eligibility engine to evaluate budget.
 * 4. Distinguishes optional preferences from mandatory constraints — optional preferences never eliminate eligible hotels.
 * 5. Preserves unknown prices (starting_price = 0 or null), provenance (official_source_url, last_verified_at), and missing attributes.
 * 6. Strictly decouples candidate retrieval from mandatory eligibility evaluation (handled solely by rag-engine.ts).
 */

import { createClient as createSupabaseClient, SupabaseClient } from '@supabase/supabase-js';
import {
  HotelSearchCriteria,
  RetrievedHotel,
  HotelRetrievalResult,
  RetrievalMetadata,
  HotelRecord,
} from './types';
import { normalizeHotelRecord, getActiveHotelsRegistry, syncUploadedHotels } from './decision-engine';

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
    .replace(/['"`;\\%_(),=<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
 * Retrieves candidate hotel records from Supabase PostgreSQL matching destination, active status,
 * and category. Preserves unknown prices and missing attributes.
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

  if (criteria.preferredCategory && criteria.preferredCategory !== 'All') {
    metadata.sqlFiltersApplied.category = criteria.preferredCategory;
  }

  // ─── 1. LIVE SUPABASE POSTGRESQL QUERY ─────────────────────────────────────────
  if (supabase && cleanDest) {
    try {
      // Safe sanitized term: strip PostgREST filter injection characters
      const sanitizedTerm = cleanDest.replace(/[%_,()]/g, ' ').trim();

      let query = supabase
        .from('hotels')
        .select('*')
        .eq('status', 'Active')
        .or(`destination.ilike.%${sanitizedTerm}%,location.ilike.%${sanitizedTerm}%,name.ilike.%${sanitizedTerm}%`);

      // Category filter push-down (if valid structured enum)
      if (criteria.preferredCategory && criteria.preferredCategory !== 'All') {
        query = query.eq('category', criteria.preferredCategory);
      }

      // Hard price filtering is INTENTIONALLY OMITTED in SQL (Constraint 5)
      // Preserves unknown prices and slightly over-budget candidates so rag-engine.ts
      // can determine PASS, FAIL, or UNKNOWN.

      const { data: dbData, error: dbError } = await query
        .order('rating', { ascending: false, nullsFirst: false })
        .limit(criteria.limit || 50);

      if (!dbError && dbData && dbData.length > 0) {
        // Synchronize in-memory cache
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
  const activeCatalog = getActiveHotelsRegistry();
  const matchedFromCatalog = activeCatalog.filter(h => {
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
    if (criteria.preferredCategory && criteria.preferredCategory !== 'All') {
      if (h.category !== criteria.preferredCategory) return false;
    }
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
