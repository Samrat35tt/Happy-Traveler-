/**
 * HappyTraveler — Phase 9 & 10: Hotel Data Quality Intelligence
 */

import { HotelDataQualityCheckResult, OccupancyEvidenceValidation } from './types';

/**
 * Validates whether a hotel has explicit, verified occupancy evidence.
 * CRITICAL INVARIANT: A bedroom count or free-text room_setup does NOT establish verified capacity.
 */
export function validateOccupancyEvidence(hotel: any): OccupancyEvidenceValidation {
  const isSynthetic = Boolean(hotel.isSynthetic || hotel.is_synthetic);

  // 1. Check explicit max occupancy
  const rawMax = hotel.max_occupancy !== undefined ? hotel.max_occupancy : hotel.maxOccupancy;
  const maxOcc = Number(rawMax);
  if (!isNaN(maxOcc) && maxOcc > 0) {
    return {
      hasOccupancyEvidence: true,
      documentedCapacity: maxOcc,
      evidenceSource: 'EXPLICIT_MAX_OCCUPANCY',
      isSynthetic,
      isConflicting: false,
      notes: `Explicit maximum occupancy of ${maxOcc} guests documented.`,
    };
  }

  // 2. Check documented capacity in evaluationDetail
  const rawDocCap = hotel.evaluationDetail?.documentedCapacity !== undefined 
    ? hotel.evaluationDetail.documentedCapacity 
    : hotel.documentedCapacity;
  const docCap = Number(rawDocCap);
  if (!isNaN(docCap) && docCap > 0) {
    return {
      hasOccupancyEvidence: true,
      documentedCapacity: docCap,
      evidenceSource: 'DOCUMENTED_CAPACITY',
      isSynthetic,
      isConflicting: false,
      notes: `Documented capacity of ${docCap} guests confirmed in evaluation detail.`,
    };
  }

  // 3. Check explicit adult and child capacity breakdown
  const rawAdult = hotel.adult_capacity !== undefined ? hotel.adult_capacity : hotel.adultCapacity;
  const rawChild = hotel.child_capacity !== undefined ? hotel.child_capacity : hotel.childCapacity;
  const adultCap = Number(rawAdult);
  const childCap = Number(rawChild);
  if (!isNaN(adultCap) && adultCap > 0 && !isNaN(childCap)) {
    const total = adultCap + childCap;
    return {
      hasOccupancyEvidence: true,
      documentedCapacity: total,
      evidenceSource: 'EXPLICIT_ADULT_CHILD_CAPACITY',
      isSynthetic,
      isConflicting: false,
      notes: `Explicit capacity breakdown: ${adultCap} adults + ${childCap} children (total ${total}).`,
    };
  }

  // 4. Inspect room_setup for EXPLICIT capacity keywords only
  const rawRoomSetup = hotel.room_setup || hotel.roomSetup;
  if (typeof rawRoomSetup === 'string' && rawRoomSetup.trim().length > 0) {
    // Check for conflicting statements
    const hasSleeps4 = /sleeps\s*4/i.test(rawRoomSetup);
    const hasSleeps2 = /sleeps\s*2/i.test(rawRoomSetup);
    if (hasSleeps4 && hasSleeps2 && !/suite|bedroom/i.test(rawRoomSetup)) {
      return {
        hasOccupancyEvidence: false,
        documentedCapacity: null,
        evidenceSource: 'NONE',
        isSynthetic,
        isConflicting: true,
        notes: 'Conflicting occupancy statements detected in room setup description.',
      };
    }

    const explicitCapMatch = rawRoomSetup.match(
      /(?:synthetic\s*capacity|capacity\s*:?|sleeps(?:\s*up\s*to)?|accommodates(?:\s*up\s*to)?|max(?:\s*room)?(?:\s*occupancy)?\s*:?|max\s*guests?\s*:?)\s*([0-9]{1,2})/i
    );
    if (explicitCapMatch && explicitCapMatch[1]) {
      const parsedNum = parseInt(explicitCapMatch[1], 10);
      if (!isNaN(parsedNum) && parsedNum > 0) {
        return {
          hasOccupancyEvidence: true,
          documentedCapacity: parsedNum,
          evidenceSource: 'PARSED_EXPLICIT_KEYWORD',
          isSynthetic,
          isConflicting: false,
          notes: `Explicit occupancy clause '${explicitCapMatch[0]}' found in room description.`,
        };
      }
    }
  }

  // Bedroom count alone without explicit capacity
  return {
    hasOccupancyEvidence: false,
    documentedCapacity: null,
    evidenceSource: 'NONE',
    isSynthetic,
    isConflicting: false,
    notes: 'No explicit occupancy capacity documented. Bedroom count or room type alone does not establish verified capacity.',
  };
}

/**
 * Evaluates the data quality, completeness, and evidence confidence of a hotel record.
 */
export function evaluateHotelDataQuality(hotel: any): HotelDataQualityCheckResult {
  const missingFields: string[] = [];
  const conflictingAttributes: string[] = [];
  const staleAttributes: string[] = [];
  const unsupportedClaims: string[] = [];

  const isSynthetic = Boolean(hotel.isSynthetic || hotel.is_synthetic);

  // 1. Completeness Checks
  if (!hotel.name || !hotel.name.trim()) missingFields.push('name');
  if (!hotel.destination && !hotel.location) missingFields.push('destination');
  if (!hotel.address) missingFields.push('address');
  if (!hotel.official_url && !hotel.officialUrl) missingFields.push('official_url');
  if (!hotel.starting_price && !hotel.pricePerNight) missingFields.push('pricing');
  if (!hotel.room_setup && !hotel.roomSetup) missingFields.push('room_setup');

  const hasAddress = Boolean(hotel.address);
  const hasCoordinates = Boolean(
    (hotel.latitude !== null && hotel.latitude !== undefined && hotel.latitude !== 0) &&
    (hotel.longitude !== null && hotel.longitude !== undefined && hotel.longitude !== 0)
  );
  const hasOfficialUrl = Boolean(hotel.official_url || hotel.officialUrl);
  
  // Phase 10: Strict occupancy evidence evaluation
  const occValidation = validateOccupancyEvidence(hotel);
  const hasOccupancyEvidence = occValidation.hasOccupancyEvidence;
  if (occValidation.isConflicting) {
    conflictingAttributes.push('occupancy_conflict');
  }
  if (!hasOccupancyEvidence && (hotel.bedrooms || hotel.roomCount)) {
    unsupportedClaims.push('bedroom_count_without_occupancy_evidence');
  }

  const hasPricing = Boolean(hotel.starting_price || hotel.pricePerNight);

  if (!hasCoordinates) missingFields.push('coordinates');
  if (!hasOccupancyEvidence) missingFields.push('occupancy_evidence');

  // 2. Consistency & Conflicts
  if (hotel.kitchenType === 'FULL_KITCHEN' && /no cooking|no kitchen/i.test(hotel.description || '')) {
    conflictingAttributes.push('kitchen_conflict');
  }
  if (hotel.connectingRooms === 'Guaranteed' && /subject to availability/i.test(hotel.description || '')) {
    conflictingAttributes.push('connecting_rooms_policy_conflict');
  }

  // 3. Verification & Freshness
  const verifiedDateStr = hotel.lastVerifiedAt || hotel.verified_date || hotel.verifiedDate;
  if (!verifiedDateStr && !isSynthetic) {
    unsupportedClaims.push('missing_verification_date');
  } else if (verifiedDateStr) {
    const verifiedDate = new Date(verifiedDateStr);
    const monthsOld = (Date.now() - verifiedDate.getTime()) / (1000 * 60 * 60 * 24 * 30);
    if (monthsOld > 12) {
      staleAttributes.push('verification_older_than_12_months');
    }
  }

  // 4. Scoring Calculations
  // Total checked features = 8 (name, dest, address, coords, url, pricing, occupancy, roomSetup)
  const presentFeaturesCount =
    (hotel.name ? 1 : 0) +
    ((hotel.destination || hotel.location) ? 1 : 0) +
    (hasAddress ? 1 : 0) +
    (hasCoordinates ? 1 : 0) +
    (hasOfficialUrl ? 1 : 0) +
    (hasPricing ? 1 : 0) +
    (hasOccupancyEvidence ? 1 : 0) +
    (hotel.room_setup || hotel.roomSetup ? 1 : 0);

  let dataCompletenessScore = Math.round((presentFeaturesCount / 8) * 100);

  // Confidence score: rewards real official verification, penalizes conflicts & stale data
  let dataConfidenceScore = 70;
  if (isSynthetic) {
    // Synthetic data is strictly capped at 40% confidence and marked as SAMPLE DATA
    dataConfidenceScore = 40;
  } else {
    if (hasOfficialUrl) dataConfidenceScore += 10;
    if (hasCoordinates) dataConfidenceScore += 10;
    if (verifiedDateStr) dataConfidenceScore += 10;
    if (conflictingAttributes.length > 0) dataConfidenceScore -= 30;
    if (staleAttributes.length > 0) dataConfidenceScore -= 20;
  }
  dataConfidenceScore = Math.max(0, Math.min(100, dataConfidenceScore));

  const needsAdminReview =
    conflictingAttributes.length > 0 ||
    staleAttributes.length > 0 ||
    missingFields.length >= 4 ||
    !hasOccupancyEvidence;

  let reviewReason = undefined;
  if (conflictingAttributes.length > 0) {
    reviewReason = `Conflicting attributes detected: ${conflictingAttributes.join(', ')}`;
  } else if (!hasOccupancyEvidence) {
    reviewReason = 'Missing verified family occupancy / room setup evidence';
  } else if (staleAttributes.length > 0) {
    reviewReason = 'Property verification is older than 12 months';
  } else if (missingFields.length >= 4) {
    reviewReason = `Low data completeness (${missingFields.length} critical fields missing)`;
  }

  return {
    hotelId: hotel.id || 'unknown',
    hotelName: hotel.name || 'Unnamed Hotel',
    destination: hotel.destination || hotel.location || 'Unknown Destination',
    checkedAt: new Date().toISOString(),
    isSynthetic,
    missingFields,
    conflictingAttributes,
    staleAttributes,
    unsupportedClaims,
    hasAddress,
    hasCoordinates,
    hasOfficialUrl,
    hasOccupancyEvidence,
    hasPricing,
    dataCompletenessScore,
    dataConfidenceScore,
    needsAdminReview,
    reviewReason,
  };
}

/**
 * Audits an entire collection of hotel records.
 */
export function auditHotelCatalogQuality(hotels: any[]): HotelDataQualityCheckResult[] {
  if (!Array.isArray(hotels)) return [];
  return hotels.map(evaluateHotelDataQuality);
}

/**
 * Computes destination-level coverage and data gap metrics.
 */
export function getDestinationCoverageSummary(hotels: any[]): Record<string, {
  totalHotels: number;
  completeRecords: number;
  recordsNeedingReview: number;
  averageCompleteness: number;
  hasOccupancyRate: number;
}> {
  const summary: Record<string, any> = {};

  for (const h of hotels) {
    const dest = (h.destination || h.location || 'Other').split(',')[0].trim();
    if (!summary[dest]) {
      summary[dest] = {
        totalHotels: 0,
        completeRecords: 0,
        recordsNeedingReview: 0,
        totalCompleteness: 0,
        hasOccupancyCount: 0,
      };
    }

    const evalResult = evaluateHotelDataQuality(h);
    const item = summary[dest];
    item.totalHotels++;
    item.totalCompleteness += evalResult.dataCompletenessScore;
    if (evalResult.dataCompletenessScore >= 80) item.completeRecords++;
    if (evalResult.needsAdminReview) item.recordsNeedingReview++;
    if (evalResult.hasOccupancyEvidence) item.hasOccupancyCount++;
  }

  const result: Record<string, any> = {};
  for (const [dest, val] of Object.entries(summary)) {
    result[dest] = {
      totalHotels: val.totalHotels,
      completeRecords: val.completeRecords,
      recordsNeedingReview: val.recordsNeedingReview,
      averageCompleteness: Math.round(val.totalCompleteness / val.totalHotels),
      hasOccupancyRate: Math.round((val.hasOccupancyCount / val.totalHotels) * 100),
    };
  }

  return result;
}
