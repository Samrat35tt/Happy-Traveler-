/**
-- ==============================================================================
-- HappyTraveler — Reusable Hotel Duplicate Detection Service
-- File: lib/hotels/hotel-duplicate-detection.ts
-- Description:
--   Core shared service for hotel deduplication across Admin Registration,
--   Bulk CSV/Excel Import, and Partner/Ingestion APIs.
-- ==============================================================================
*/

import {
  NormalizedAddress,
  NormalizedHotelInput,
  DuplicateDetectionResult,
  MatchOutcome,
  MatchConfidence,
  RecommendedAction,
  FieldConflict,
  FieldEnrichment,
} from './types';

// State mapping for US states
const US_STATE_EXPANSIONS: Record<string, string> = {
  AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california',
  CO: 'colorado', CT: 'connecticut', DE: 'delaware', FL: 'florida', GA: 'georgia',
  HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa',
  KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine', MD: 'maryland',
  MA: 'massachusetts', MI: 'michigan', MN: 'minnesota', MS: 'mississippi', MO: 'missouri',
  MT: 'montana', NE: 'nebraska', NV: 'nevada', NH: 'new hampshire', NJ: 'new jersey',
  NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota', OH: 'ohio',
  OK: 'oklahoma', OR: 'oregon', PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina',
  SD: 'south dakota', TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont',
  VA: 'virginia', WA: 'washington', WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming',
  DC: 'district of columbia',
};

// Street type abbreviations
const STREET_ABBREVIATIONS: Record<string, string> = {
  avenue: 'ave', boulevard: 'blvd', street: 'st', drive: 'dr', road: 'rd',
  parkway: 'pkwy', court: 'ct', lane: 'ln', place: 'pl', circle: 'cir',
  highway: 'hwy', expressway: 'expy', suite: 'ste', apartment: 'apt',
};

/**
 * 1. Normalize Hotel Name
 * Cleans punctuation, normalizes spacing, converts '&' to 'and',
 * strips common commercial suffixes while keeping distinctive tokens.
 */
export function normalizeHotelName(name: string): {
  raw: string;
  cleaned: string;
  coreTokens: string[];
} {
  if (!name || typeof name !== 'string') {
    return { raw: '', cleaned: '', coreTokens: [] };
  }

  const raw = name.trim();
  let cleaned = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // remove diacritics
    .replace(/&/g, ' and ')
    .replace(/['’"]/g, '') // remove quotes/apostrophes ("Disney's" -> "disneys")
    .replace(/[^\w\s]/g, ' ') // replace punctuation with space
    .replace(/\s+/g, ' ')
    .trim();

  // Distinctive words (remove common filler words when extracting core tokens)
  const stopTokens = new Set([
    'the', 'a', 'an', 'hotel', 'hotels', 'resort', 'resorts', 'and', 'spa',
    'suites', 'suite', 'inn', 'lodge', 'club', 'residence', 'residences',
    'motel', 'llc', 'inc', 'corp', 'at', 'by', 'near', 'property',
  ]);

  const allTokens = cleaned.split(' ').filter(t => t.length > 0);
  const coreTokens = allTokens.filter(t => !stopTokens.has(t) && t.length > 1);

  return { raw, cleaned, coreTokens };
}

/**
 * 2. Normalize Address & Location
 */
export function normalizeAddress(rawAddress: string, destination?: string): NormalizedAddress {
  const combined = `${rawAddress || ''} ${destination || ''}`.trim();
  if (!combined) {
    return {
      raw: '',
      street: '',
      city: '',
      state: '',
      postalCode: '',
      country: 'US',
      canonical: '',
    };
  }

  let text = combined
    .toLowerCase()
    .replace(/[,\.\-\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract 5-digit US postal code
  let postalCode = '';
  const zipMatch = text.match(/\b\d{5}(?:-\d{4})?\b/);
  if (zipMatch) {
    postalCode = zipMatch[0].slice(0, 5);
    text = text.replace(zipMatch[0], ' ');
  }

  // Detect State
  let state = '';
  for (const [abbr, full] of Object.entries(US_STATE_EXPANSIONS)) {
    const stateRegex = new RegExp(`\\b(?:${abbr.toLowerCase()}|${full})\\b`, 'i');
    if (stateRegex.test(text)) {
      state = abbr;
      text = text.replace(stateRegex, ' ');
      break;
    }
  }

  // Abbreviate street types
  for (const [full, abbr] of Object.entries(STREET_ABBREVIATIONS)) {
    const stRegex = new RegExp(`\\b${full}\\b`, 'g');
    text = text.replace(stRegex, abbr);
  }

  // Normalize common cities
  let city = '';
  const knownCities = [
    'orlando', 'anaheim', 'san diego', 'miami beach', 'miami', 'las vegas',
    'honolulu', 'waikiki', 'new orleans', 'maui', 'lake buena vista',
    'kissimmee', 'tampa', 'fort lauderdale', 'chicago', 'new york',
  ];
  for (const kc of knownCities) {
    if (text.includes(kc)) {
      city = kc;
      text = text.replace(new RegExp(`\\b${kc}\\b`, 'g'), ' ');
      break;
    }
  }

  const cleanedStreet = text.replace(/\s+/g, ' ').trim();
  // A genuine street address must contain digits or a recognized street abbreviation
  const hasStreetIndicator = /\d/.test(cleanedStreet) || /\b(?:ave|st|dr|rd|blvd|way|ln|cir|hwy|pkwy|ct|ter|loop|pl)\b/i.test(cleanedStreet);
  const street = hasStreetIndicator ? cleanedStreet : '';
  const canonical = [street, city, state, postalCode].filter(Boolean).join(' ');

  return {
    raw: combined,
    street,
    city: city || (destination ? destination.toLowerCase().split(',')[0].trim() : ''),
    state,
    postalCode,
    country: 'US',
    canonical,
  };
}

/**
 * 3. Normalize Phone Number to Digits
 */
export function normalizePhoneNumber(phone?: string | null): string {
  if (!phone || typeof phone !== 'string') return '';
  const digits = phone.replace(/\D/g, '');
  // Standardize 10-digit US or 11-digit starting with 1
  if (digits.length === 11 && digits.startsWith('1')) {
    return digits.slice(1);
  }
  return digits;
}

/**
 * 4. Normalize Official Website URL to Domain
 */
export function normalizeWebsiteDomain(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  try {
    let clean = url.trim().toLowerCase();
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
      clean = 'https://' + clean;
    }
    const parsed = new URL(clean);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').split('/')[0].split('?')[0];
  }
}

/**
 * 5. Calculate Haversine Distance (in meters) between coordinates
 */
export function calculateHaversineDistance(
  lat1: number | null | undefined,
  lon1: number | null | undefined,
  lat2: number | null | undefined,
  lon2: number | null | undefined
): number | null {
  if (
    lat1 === null || lat1 === undefined || isNaN(lat1) ||
    lon1 === null || lon1 === undefined || isNaN(lon1) ||
    lat2 === null || lat2 === undefined || isNaN(lat2) ||
    lon2 === null || lon2 === undefined || isNaN(lon2)
  ) {
    return null;
  }

  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c);
}

/**
 * 6. String Similarity (N-gram / Dice Coefficient)
 */
export function calculateDiceSimilarity(str1: string, str2: string): number {
  if (!str1 || !str2) return 0;
  const s1 = str1.trim();
  const s2 = str2.trim();
  if (s1 === s2) return 1.0;
  if (s1.length < 2 || s2.length < 2) return 0;

  const getBigrams = (str: string): Map<string, number> => {
    const bigrams = new Map<string, number>();
    for (let i = 0; i < str.length - 1; i++) {
      const bigram = str.substring(i, i + 2);
      bigrams.set(bigram, (bigrams.get(bigram) || 0) + 1);
    }
    return bigrams;
  };

  const b1 = getBigrams(s1);
  const b2 = getBigrams(s2);

  let intersection = 0;
  for (const [bigram, count1] of b1.entries()) {
    if (b2.has(bigram)) {
      intersection += Math.min(count1, b2.get(bigram)!);
    }
  }

  const total = (s1.length - 1) + (s2.length - 1);
  return (2.0 * intersection) / total;
}

/**
 * 7. Token Overlap Score (Jaccard on core tokens)
 */
export function calculateTokenOverlap(tokens1: string[], tokens2: string[]): number {
  if (!tokens1.length || !tokens2.length) return 0;
  const set1 = new Set(tokens1);
  const set2 = new Set(tokens2);

  let matchCount = 0;
  for (const t of set1) {
    if (set2.has(t)) matchCount++;
  }

  const unionSize = new Set([...tokens1, ...tokens2]).size;
  return unionSize > 0 ? matchCount / unionSize : 0;
}

/**
 * 8. Detect Conflicts between Existing and Incoming Hotel Records
 */
export function detectFieldConflicts(
  existingHotel: any,
  incoming: NormalizedHotelInput
): FieldConflict[] {
  const conflicts: FieldConflict[] = [];

  // Check Address / City conflict
  const exCity = (existingHotel.destination || existingHotel.location || '').toLowerCase();
  const inCity = (incoming.destination || incoming.location || '').toLowerCase();
  if (exCity && inCity && !exCity.includes(inCity) && !inCity.includes(exCity)) {
    // If cities are in different states or distinct destinations
    const exState = exCity.includes('fl') ? 'FL' : exCity.includes('ca') ? 'CA' : '';
    const inState = inCity.includes('fl') ? 'FL' : inCity.includes('ca') ? 'CA' : '';
    if (exState && inState && exState !== inState) {
      conflicts.push({
        field: 'destination',
        existingValue: existingHotel.destination,
        incomingValue: incoming.destination,
        severity: 'CRITICAL',
        description: `Different geographic state: existing "${existingHotel.destination}" vs incoming "${incoming.destination}"`,
      });
    }
  }

  // Check Coordinates distance conflict
  const dist = calculateHaversineDistance(
    existingHotel.latitude,
    existingHotel.longitude,
    incoming.latitude,
    incoming.longitude
  );
  if (dist !== null && dist > 5000) {
    // Over 5km apart with same name indicates different branch/property
    conflicts.push({
      field: 'coordinates',
      existingValue: { lat: existingHotel.latitude, lon: existingHotel.longitude },
      incomingValue: { lat: incoming.latitude, lon: incoming.longitude },
      severity: 'CRITICAL',
      description: `Geographic coordinates are ${Math.round(dist / 1000)}km apart.`,
    });
  }

  // Check Google Place ID conflict
  if (
    existingHotel.google_place_id &&
    incoming.googlePlaceId &&
    existingHotel.google_place_id !== incoming.googlePlaceId
  ) {
    conflicts.push({
      field: 'google_place_id',
      existingValue: existingHotel.google_place_id,
      incomingValue: incoming.googlePlaceId,
      severity: 'CRITICAL',
      description: 'Conflicting Google Place IDs represent distinct places.',
    });
  }

  return conflicts;
}

/**
 * 9. Detect Field-Level Enrichments (Smart Merging)
 */
export function detectFieldEnrichments(
  existingHotel: any,
  incoming: NormalizedHotelInput
): FieldEnrichment[] {
  const enrichments: FieldEnrichment[] = [];

  const checkEnrichment = (field: string, existingVal: any, incomingVal: any, reason: string) => {
    // Never overwrite verified / non-empty values with null or empty values
    if (incomingVal === null || incomingVal === undefined || incomingVal === '' || incomingVal === 'Not yet verified') {
      return;
    }
    // If existing is missing or unverified, and incoming has concrete value
    const isExistingEmpty =
      existingVal === null ||
      existingVal === undefined ||
      existingVal === '' ||
      existingVal === 'Not yet verified' ||
      existingVal === 'Not Available' ||
      (Array.isArray(existingVal) && existingVal.length === 0);

    if (isExistingEmpty && incomingVal) {
      enrichments.push({
        field,
        oldValue: existingVal,
        newValue: incomingVal,
        reason,
      });
      return;
    }

    // Merge array fields without duplicates (e.g. amenities)
    if (Array.isArray(existingVal) && Array.isArray(incomingVal)) {
      const existingSet = new Set(existingVal.map(String));
      const newItems = incomingVal.filter(item => !existingSet.has(String(item)));
      if (newItems.length > 0) {
        enrichments.push({
          field,
          oldValue: existingVal,
          newValue: Array.from(new Set([...existingVal, ...incomingVal])),
          reason: `Added ${newItems.length} new verified amenities`,
        });
      }
    }
  };

  // Inspect standard family attributes
  checkEnrichment('kids_club_age_range', existingHotel.kids_club_age_range, incoming.kidsClubAgeRange, 'Populated missing kids club info');
  checkEnrichment('infant_care_status', existingHotel.infant_care_status, incoming.infantCareStatus, 'Populated missing infant care info');
  checkEnrichment('connecting_rooms_status', existingHotel.connecting_rooms_status, incoming.connectingRoomsStatus, 'Populated connecting rooms policy');
  checkEnrichment('room_setup', existingHotel.room_setup, incoming.roomSetup, 'Populated room setup & bedding details');
  checkEnrichment('kitchen_type', existingHotel.kitchen_type, incoming.kitchenType, 'Populated kitchen amenities');
  checkEnrichment('laundry_type', existingHotel.laundry_type, incoming.laundryType, 'Populated laundry facilities');
  checkEnrichment('pool_features', existingHotel.pool_features, incoming.poolFeatures, 'Populated pool features');
  checkEnrichment('shuttle_transportation', existingHotel.shuttle_transportation, incoming.shuttleTransportation, 'Populated theme park shuttle details');
  checkEnrichment('phone', existingHotel.phone, incoming.phone, 'Populated missing phone number');
  checkEnrichment('website', existingHotel.website, incoming.website, 'Populated official website URL');
  checkEnrichment('google_place_id', existingHotel.google_place_id, incoming.googlePlaceId, 'Attached verified Google Place ID');
  checkEnrichment('latitude', existingHotel.latitude, incoming.latitude, 'Populated geographic latitude');
  checkEnrichment('longitude', existingHotel.longitude, incoming.longitude, 'Populated geographic longitude');
  checkEnrichment('amenities', existingHotel.amenities, incoming.amenities, 'Merged new amenities');

  return enrichments;
}

/**
 * 10. Core Match Evaluation Engine: Evaluates a single candidate pair
 */
export function evaluateHotelMatch(
  existingHotel: any,
  incoming: NormalizedHotelInput
): DuplicateDetectionResult {
  const matchReasons: string[] = [];
  const matchingFields: string[] = [];
  let score = 0;

  // Name Normalization
  const exNameNorm = normalizeHotelName(existingHotel.name || '');
  const inNameNorm = normalizeHotelName(incoming.name || '');

  if (!inNameNorm.cleaned || !exNameNorm.cleaned) {
    return {
      outcome: 'INSUFFICIENT_INFORMATION',
      recommendedAction: 'MANUAL_REVIEW',
      confidence: 'NONE',
      confidenceScore: 0,
      matchReasons: ['Missing hotel name.'],
      matchingFields: [],
      conflictingFields: [],
      enrichableFields: [],
      canAutoEnrich: false,
    };
  }

  // ── High-Authority Signal 1: Google Place ID
  if (
    existingHotel.google_place_id &&
    incoming.googlePlaceId &&
    existingHotel.google_place_id === incoming.googlePlaceId
  ) {
    matchReasons.push('Exact Google Place ID match.');
    matchingFields.push('google_place_id');
    score = 100;
  }

  // ── High-Authority Signal 2: Exact Name Match
  const diceSim = calculateDiceSimilarity(exNameNorm.cleaned, inNameNorm.cleaned);
  const tokenOverlap = calculateTokenOverlap(exNameNorm.coreTokens, inNameNorm.coreTokens);

  if (exNameNorm.cleaned === inNameNorm.cleaned) {
    matchReasons.push('Exact normalized property name match.');
    matchingFields.push('name');
    score = Math.max(score, 60);
  } else if (diceSim >= 0.88 || tokenOverlap >= 0.85) {
    matchReasons.push(`High fuzzy name similarity (${Math.round(diceSim * 100)}%).`);
    matchingFields.push('name');
    score = Math.max(score, 45);
  } else if (diceSim >= 0.70 || tokenOverlap >= 0.65) {
    matchReasons.push(`Moderate name similarity (${Math.round(diceSim * 100)}%).`);
    matchingFields.push('name');
    score = Math.max(score, 25);
  }

  // ── High-Authority Signal 3: Phone Number
  const exPhone = normalizePhoneNumber(existingHotel.phone);
  const inPhone = normalizePhoneNumber(incoming.phone);
  if (exPhone && inPhone && exPhone === inPhone) {
    matchReasons.push('Matching verified phone number.');
    matchingFields.push('phone');
    score += 35;
  }

  // ── High-Authority Signal 4: Website Domain
  const exDomain = normalizeWebsiteDomain(existingHotel.website || existingHotel.official_source_url);
  const inDomain = normalizeWebsiteDomain(incoming.website || incoming.officialSourceUrl);
  if (exDomain && inDomain && exDomain === inDomain && !exDomain.includes('booking.com') && !exDomain.includes('expedia.com')) {
    matchReasons.push(`Identical official domain (${exDomain}).`);
    matchingFields.push('website');
    score += 30;
  }

  // ── High-Authority Signal 5: Geographic Coordinates Proximity
  const distanceMeters = calculateHaversineDistance(
    existingHotel.latitude,
    existingHotel.longitude,
    incoming.latitude,
    incoming.longitude
  );
  if (distanceMeters !== null) {
    if (distanceMeters <= 50) {
      matchReasons.push(`Exact geographic location (${distanceMeters}m proximity).`);
      matchingFields.push('coordinates');
      score += 40;
    } else if (distanceMeters <= 250) {
      matchReasons.push(`Very close geographic proximity (${distanceMeters}m).`);
      matchingFields.push('coordinates');
      score += 25;
    } else if (distanceMeters > 3000) {
      // Over 3km away: penalize heavily
      score = Math.max(0, score - 30);
    }
  }

  // ── High-Authority Signal 6: Address & Destination Comparison
  const exAddr = normalizeAddress(existingHotel.location, existingHotel.destination);
  const inAddr = normalizeAddress(incoming.location || incoming.address || '', incoming.destination);

  if (exAddr.city && inAddr.city && (exAddr.city === inAddr.city || exAddr.city.includes(inAddr.city) || inAddr.city.includes(exAddr.city))) {
    matchReasons.push(`Matching destination / city (${exAddr.city}).`);
    matchingFields.push('destination');
    score += 15;
  }

  if (exAddr.street && inAddr.street && exAddr.street.length > 5 && inAddr.street.length > 5) {
    const streetSim = calculateDiceSimilarity(exAddr.street, inAddr.street);
    if (streetSim > 0.8) {
      matchReasons.push('Matching street address.');
      matchingFields.push('address');
      score += 25;
    }
  }

  // Detect conflicts and enrichments
  const conflicts = detectFieldConflicts(existingHotel, incoming);
  const enrichments = detectFieldEnrichments(existingHotel, incoming);

  // Severe conflicts downgrade confidence to require manual review
  const hasCriticalConflict = conflicts.some(c => c.severity === 'CRITICAL');
  if (hasCriticalConflict) {
    score = Math.min(score, 65); // Caps below exact match threshold
  }

  // Determine outcome and confidence
  let confidence: MatchConfidence = 'NONE';
  let outcome: MatchOutcome = 'NEW_HOTEL';
  let recommendedAction: RecommendedAction = 'CREATE';

  const cappedScore = Math.min(100, Math.max(0, score));

  if (cappedScore >= 85 && !hasCriticalConflict) {
    confidence = 'EXACT';
    outcome = 'MATCHED_EXISTING_HOTEL';
    recommendedAction = enrichments.length > 0 ? 'UPDATE_ENRICH' : 'SKIP_DUPLICATE';
  } else if (cappedScore >= 60 || (cappedScore >= 50 && hasCriticalConflict)) {
    confidence = 'MEDIUM';
    outcome = 'POSSIBLE_DUPLICATE';
    recommendedAction = 'MANUAL_REVIEW';
  } else if (cappedScore >= 35) {
    confidence = 'LOW';
    outcome = 'POSSIBLE_DUPLICATE';
    recommendedAction = 'MANUAL_REVIEW';
  } else {
    confidence = 'NONE';
    outcome = 'NEW_HOTEL';
    recommendedAction = 'CREATE';
  }

  return {
    outcome,
    recommendedAction,
    confidence,
    confidenceScore: cappedScore,
    matchedHotelId: existingHotel.id,
    matchedHotelName: existingHotel.name,
    matchedHotel: existingHotel,
    matchReasons,
    matchingFields,
    conflictingFields: conflicts,
    enrichableFields: enrichments,
    canAutoEnrich: outcome === 'MATCHED_EXISTING_HOTEL' && enrichments.length > 0 && !hasCriticalConflict,
  };
}

/**
 * 11. Multi-Record Duplicate Search: Evaluates incoming hotel against all existing database hotels
 */
export function findDuplicateInRegistry(
  incoming: NormalizedHotelInput,
  existingHotels: any[]
): DuplicateDetectionResult {
  if (!incoming.name || !incoming.name.trim()) {
    return {
      outcome: 'INSUFFICIENT_INFORMATION',
      recommendedAction: 'MANUAL_REVIEW',
      confidence: 'NONE',
      confidenceScore: 0,
      matchReasons: ['Property name is required for duplicate checking.'],
      matchingFields: [],
      conflictingFields: [],
      enrichableFields: [],
      canAutoEnrich: false,
    };
  }

  let bestResult: DuplicateDetectionResult = {
    outcome: 'NEW_HOTEL',
    recommendedAction: 'CREATE',
    confidence: 'NONE',
    confidenceScore: 0,
    matchReasons: [],
    matchingFields: [],
    conflictingFields: [],
    enrichableFields: [],
    canAutoEnrich: false,
  };

  for (const existing of existingHotels) {
    const res = evaluateHotelMatch(existing, incoming);
    if (res.confidenceScore > bestResult.confidenceScore) {
      bestResult = res;
      // If we found an exact match (score >= 95), early break
      if (res.confidenceScore >= 95) break;
    }
  }

  return bestResult;
}
