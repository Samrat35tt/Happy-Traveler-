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
  matchesDestination,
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

/**
 * Curated landmark-to-destination resolution dictionary.
 * Prevents LLM hallucination and enables deterministic lookup.
 */
export const CURATED_DESTINATION_ALIASES: Record<string, string> = {
  'magic kingdom': 'Orlando',
  'walt disney world': 'Orlando',
  'disney world': 'Orlando',
  'disneyland': 'Anaheim',
  'universal studios orlando': 'Orlando',
  'universal orlando': 'Orlando',
  'universal studios': 'Orlando',
  'lake buena vista': 'Orlando',
  'international drive': 'Orlando',
  'south beach': 'Miami Beach',
  'french quarter': 'New Orleans',
  'the strip': 'Las Vegas',
  'strip': 'Las Vegas',
  'waikiki': 'Honolulu',
  'mission bay': 'San Diego',
};

const COMMON_US_STATES = new Set([
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut',
  'delaware', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa',
  'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan',
  'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire',
  'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio',
  'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota',
  'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington', 'west virginia',
  'wisconsin', 'wyoming', 'fl', 'ca', 'ny', 'tx', 'nv', 'hi', 'co', 'az', 'il', 'wa', 'nc', 'sc', 'ga'
]);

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
 * Resolves curated aliases and non-comma city-state terms (e.g. "Orlando Florida" -> "Orlando").
 */
export function isSyntheticHotelRecord(h: any): boolean {
  if (!h || typeof h !== 'object') return false;
  if (h.is_synthetic === true || h.isSynthetic === true) return true;
  if (typeof h.id === 'string' && (h.id.startsWith('HT-2') || h.id.startsWith('mock-') || h.id.startsWith('test-') || h.id.startsWith('synthetic-'))) return true;
  const name = String(h.name || '').toLowerCase();
  const cat = String(h.category || '').toLowerCase();
  const desc = String(h.description || '').toLowerCase();
  if (name.includes('synthetic') || name.includes('sample test record') || name.includes('demo hotel') || cat === 'demo' || desc.includes('synthetic test record')) {
    return true;
  }
  return false;
}

export function extractCleanDestination(destination: string): string {
  if (!destination || typeof destination !== 'string') return '';
  
  const rawTrimmed = destination.trim().toLowerCase();
  if (CURATED_DESTINATION_ALIASES[rawTrimmed]) {
    return CURATED_DESTINATION_ALIASES[rawTrimmed];
  }

  // Split at comma if comma is present
  let primary = destination.split(',')[0].trim();

  // If no comma was present, check for non-comma city + state pattern (e.g. "Orlando Florida" or "San Diego California")
  if (!destination.includes(',')) {
    const words = primary.split(/\s+/);
    if (words.length >= 2) {
      const lastWord = words[words.length - 1].toLowerCase();
      if (COMMON_US_STATES.has(lastWord)) {
        primary = words.slice(0, words.length - 1).join(' ').trim();
      }
    }
  }

  // Check alias again for the normalized primary term
  const primaryLower = primary.toLowerCase();
  if (CURATED_DESTINATION_ALIASES[primaryLower]) {
    return CURATED_DESTINATION_ALIASES[primaryLower];
  }

  return primary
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
 * 3. Validates against a strict column allowlist (destination, location, name, address).
 * 4. Fails closed (returns null) if the sanitized term is too short or if the constructed expression
 *    does not match the strict PostgREST clause grammar.
 */
export function buildSafePostgrestOrFilter(
  columns: string[],
  rawTerm: string
): string | null {
  if (!rawTerm || typeof rawTerm !== 'string') return null;

  const ALLOWED_COLUMNS = new Set(['destination', 'location', 'name', 'address']);
  const validCols = columns.filter(c => ALLOWED_COLUMNS.has(c));
  if (validCols.length === 0) return null;

  // Extract clean primary term (handling aliases and non-comma state tokens)
  const primary = extractCleanDestination(rawTerm);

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
  const clauseRegex = /^(?:destination|location|name|address)\.ilike\.%[\p{L}\p{M}\p{N}\s-]+%$/u;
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

  const standardFields = [
    'room_setup',
    'kitchen_type',
    'laundry_type',
    'infant_care_status',
    'kids_club_age_range',
    'connecting_rooms_status',
    'accessibility',
    'starting_price',
    'pool_features'
  ];
  let knownCount = 0;
  for (const f of standardFields) {
    const val = (hotel as any)[f];
    if (val !== undefined && val !== null && String(val).trim() !== '' && !/not yet|unverified/i.test(String(val))) {
      knownCount++;
    }
  }
  const completeness = Math.round((knownCount / standardFields.length) * 100) / 100;
  const confidence = hotel.official_source_url ? 0.85 : 0.50;

  return {
    ...hotel,
    priceClassification: {
      amount,
      isKnown: isKnownPrice,
      isExceedingBudget,
    },
    provenance,
    scoreBreakdown: {
      matchScore: 0,
      dataCompleteness: completeness,
      dataConfidence: confidence,
      evaluatedCriteriaCount: standardFields.length,
      knownCriteriaCount: knownCount,
    },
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

  let retrievalStatus: 'COMPLETE' | 'PARTIAL' | 'INCOMPLETE' | 'FAILED' = 'COMPLETE';
  let retrievalReason: string | undefined = undefined;
  let hasDbError = false;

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

  const hasMandatoryConstraints = Boolean(
    criteria.requiresAccessibleRoom ||
    criteria.requiresKitchen ||
    criteria.requiresInSuiteLaundry ||
    criteria.requiresConnectingRooms ||
    (criteria.minRoomCapacity && criteria.minRoomCapacity > 4) ||
    criteria.requiresInfantCare ||
    (criteria.mandatoryRequirements && criteria.mandatoryRequirements.length > 0)
  );

  // Adaptive Candidate Retrieval (TASK-G2-04 / Gate 4.3):
  // When mandatory family constraints exist, expand candidate retrieval limit to prevent rating-based exclusion
  const baseLimit = criteria.limit || 50;
  const effectiveLimit = (hasMandatoryConstraints && !criteria.limit) ? 100 : baseLimit;

  if (!cleanDest || cleanDest.length < 2) {
    retrievalStatus = 'INCOMPLETE';
    retrievalReason = 'Destination term is empty or insufficient for indexed location filtering.';
    missingInformationNotes.push('No specific destination provided; candidate pool reflects catalog broad match.');
  }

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

      if (typeof criteria.offset === 'number' && criteria.offset > 0) {
        query = query.range(criteria.offset, criteria.offset + effectiveLimit - 1);
      } else {
        query = query.limit(effectiveLimit);
      }

      const { data: dbData, error: dbError } = await query.order('rating', { ascending: false, nullsFirst: false });

      if (dbError) {
        hasDbError = true;
        console.warn('[Structured Hotel Retrieval note]: Supabase query error:', dbError.message);
      } else if (dbData) {
        // Synchronize in-memory cache with fresh active records
        const allowSynthetic = Boolean(
          (criteria as any).includeSynthetic ||
          (criteria as any).allowSynthetic ||
          process.env.HAPPYTRAVELER_ALLOW_SYNTHETIC_TEST_DATA === 'true'
        );
        const cleanDbData = (dbData || []).filter((r: any) => allowSynthetic || !isSyntheticHotelRecord(r));
        syncUploadedHotels(cleanDbData);

        // Include any fresh in-memory additions matching destination (e.g. from syncAddedHotel)
        const existingIds = new Set(cleanDbData.map((r: any) => r.id));
        const activeLocal = getActiveHotelsRegistry({ maxAgeMs: REGISTRY_CACHE_TTL_MS });
        const localAdditions = activeLocal.filter(h => {
          if (existingIds.has(h.id)) return false;
          if (h.status && h.status !== 'Active') return false;
          if (!allowSynthetic && isSyntheticHotelRecord(h)) return false;
          if (cleanDest) {
            return matchesDestination(h, cleanDest);
          }
          return true;
        });

        const combinedRows = [...localAdditions, ...cleanDbData];
        combinedRows.sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));

        const selectedRows = combinedRows.slice(0, effectiveLimit);

        // Phase 4: Retrieve verified attribute decisions from hotel_attribute_verifications
        const candidateHotelIds = selectedRows.map((r: any) => r.id).filter(Boolean);
        if (supabase && candidateHotelIds.length > 0) {
          try {
            const { data: verifData } = await supabase
              .from('hotel_attribute_verifications')
              .select('hotel_id, attribute_key, status, decision_rationale, last_verified_at, verified_by_email, verification_method')
              .in('hotel_id', candidateHotelIds);

            if (verifData && verifData.length > 0) {
              const verifMap: Record<string, Record<string, any>> = {};
              for (const v of verifData) {
                if (!verifMap[v.hotel_id]) verifMap[v.hotel_id] = {};
                verifMap[v.hotel_id][v.attribute_key] = {
                  attributeKey: v.attribute_key,
                  status: v.status,
                  decisionRationale: v.decision_rationale,
                  lastVerifiedAt: v.last_verified_at,
                  verifiedBy: v.verified_by_email,
                  verificationMethod: v.verification_method,
                };
              }
              for (const row of selectedRows) {
                if (verifMap[row.id]) {
                  row.verified_attributes = verifMap[row.id];
                }
              }
            }

            // Reviews Integration: Load ONLY published reviews and admin-verified observations
            const { data: pubReviews } = await supabase
              .from('hotel_reviews')
              .select('id, hotel_id, overall_rating, improvement_text, hotel_review_observations(attribute_key, answer, comment, verification_status)')
              .in('hotel_id', candidateHotelIds)
              .eq('status', 'published');

            if (pubReviews && pubReviews.length > 0) {
              const revMap: Record<string, { ratings: number[]; verifiedObs: Array<{ attributeKey: string; answer: string; comment?: string | null }>; issues: string[] }> = {};
              for (const pr of pubReviews as any[]) {
                if (!pr.hotel_id) continue;
                if (!revMap[pr.hotel_id]) revMap[pr.hotel_id] = { ratings: [], verifiedObs: [], issues: [] };
                if (typeof pr.overall_rating === 'number') revMap[pr.hotel_id].ratings.push(pr.overall_rating);
                if (pr.improvement_text) revMap[pr.hotel_id].issues.push(String(pr.improvement_text).slice(0, 140));
                for (const obs of (pr.hotel_review_observations || [])) {
                  if (obs.verification_status === 'verified') {
                    revMap[pr.hotel_id].verifiedObs.push({
                      attributeKey: obs.attribute_key,
                      answer: obs.answer,
                      comment: obs.comment || null,
                    });
                  }
                }
              }
              for (const row of selectedRows) {
                const entry = revMap[row.id];
                if (entry) {
                  const avg = entry.ratings.length > 0
                    ? Math.round((entry.ratings.reduce((a, b) => a + b, 0) / entry.ratings.length) * 10) / 10
                    : null;
                  row.published_review_summary = {
                    publishedCount: entry.ratings.length,
                    averageRating: avg,
                    verifiedObservations: entry.verifiedObs,
                    reportedIssues: entry.issues.slice(0, 3),
                  };
                }
              }
            }
          } catch (verifErr: any) {
            console.warn('[Structured Hotel Retrieval note]: Could not load attribute verifications:', verifErr?.message || verifErr);
          }
        }

        for (const row of selectedRows) {
          const enriched = enrichRetrievedHotel(row, criteria.maxBudgetPerNight);
          candidates.push(enriched);

          if (!enriched.priceClassification.isKnown) {
            missingInformationNotes.push(`Hotel "${enriched.name}" (${enriched.id}) has unlisted starting price.`);
          }
          if (!enriched.accessibility) {
            missingInformationNotes.push(`Hotel "${enriched.name}" (${enriched.id}) has unverified accessibility features.`);
          }
        }

        if (candidates.length >= effectiveLimit) {
          retrievalStatus = 'PARTIAL';
          retrievalReason = `Candidate pool reached limit of ${effectiveLimit} properties; additional catalog listings may exist.`;
        } else if (retrievalStatus !== 'INCOMPLETE') {
          retrievalStatus = 'COMPLETE';
        }

        metadata.totalCandidatesRetrieved = candidates.length;
        metadata.executionTimeMs = Date.now() - startTime;

        return {
          metadata,
          candidates,
          missingInformationNotes,
          retrievalStatus,
          retrievalReason,
          totalCatalogMatches: candidates.length,
        };
      }
    } catch (err) {
      hasDbError = true;
      console.warn('[Structured Hotel Retrieval note]: Supabase live query encountered error, checking synchronized registry:', err);
    }
  }

  // ─── 2. SYNCHRONIZED REGISTRY FALLBACK (OFFLINE / SYNCED DATA) ────────────────
  // Invariant: Only fresh, active records are returned from registry.
  // Inactive, archived, or deleted records are never presented as verified inventory.
  const activeCatalog = getActiveHotelsRegistry({ maxAgeMs: REGISTRY_CACHE_TTL_MS });

  if (!supabase) {
    missingInformationNotes.push('Live database connection unavailable. Query served from fresh active local registry.');
    if (retrievalStatus !== 'INCOMPLETE') {
      retrievalStatus = 'PARTIAL';
      retrievalReason = 'Live database connection unavailable; served from synchronized local cache.';
    }
  } else if (hasDbError) {
    missingInformationNotes.push('Database query encountered an issue. Falling back to active local cache.');
    if (activeCatalog.length === 0) {
      retrievalStatus = 'FAILED';
      retrievalReason = 'Database query failed and active local cache contains zero records.';
    } else {
      retrievalStatus = 'PARTIAL';
      retrievalReason = 'Live query failed; candidate pool served from local cache.';
    }
  }

  const allowSyntheticFallback = Boolean(
    (criteria as any).includeSynthetic ||
    (criteria as any).allowSynthetic ||
    process.env.HAPPYTRAVELER_ALLOW_SYNTHETIC_TEST_DATA === 'true'
  );
  const matchedFromCatalog = activeCatalog.filter(h => {
    // Hard invariant: non-active and synthetic records are NEVER returned in production
    if (h.status && h.status !== 'Active') return false;
    if (!allowSyntheticFallback && isSyntheticHotelRecord(h)) return false;

    if (cleanDest) {
      return matchesDestination(h, cleanDest);
    }

    // Invariant: Category is NOT hard-filtered here; it is evaluated during ranking
    return true;
  });

  const paginatedCatalog = matchedFromCatalog.slice(criteria.offset || 0, (criteria.offset || 0) + effectiveLimit);

  for (const row of paginatedCatalog) {
    const enriched = enrichRetrievedHotel(row, criteria.maxBudgetPerNight);
    candidates.push(enriched);

    if (!enriched.priceClassification.isKnown) {
      missingInformationNotes.push(`Hotel "${enriched.name}" (${enriched.id}) has unlisted starting price.`);
    }
  }

  if (candidates.length >= effectiveLimit) {
    retrievalStatus = 'PARTIAL';
    retrievalReason = `Candidate pool reached limit of ${effectiveLimit} properties; additional catalog listings may exist.`;
  } else if (!hasDbError && supabase && retrievalStatus !== 'INCOMPLETE' && retrievalStatus !== 'FAILED') {
    retrievalStatus = 'COMPLETE';
  }

  metadata.totalCandidatesRetrieved = candidates.length;
  metadata.executionTimeMs = Date.now() - startTime;

  return {
    metadata,
    candidates,
    missingInformationNotes,
    retrievalStatus,
    retrievalReason,
    totalCatalogMatches: candidates.length,
  };
}
