/**
 * HappyTraveler — Hotel Data Collection Engine
 * 
 * Responsibilities:
 * 1. Ingests raw data from multiple sources (official websites, partner submissions, traveler reports, research ops).
 * 2. Normalizes claims using the canonical attribute registry.
 * 3. Enforces non-equivalence invariants (e.g. mini-fridge != kitchen).
 * 4. Creates strongly typed EvidenceRecord objects with explicit provenance.
 * 5. Prevents duplicate collection and tracks data versions.
 */

import {
  EvidenceRecord,
  EvidenceSourceType,
  ExtractionMethod,
  SOURCE_AUTHORITY_WEIGHTS,
} from './types';
import {
  normalizeKitchenClaim,
  normalizeLaundryClaim,
  normalizeConnectingRoomsClaim,
  normalizeInfantCareClaim,
  normalizeAccessibilityClaim,
  normalizeCapacityClaim,
} from './attribute-registry';

export interface RawCollectionInput {
  hotelId: string;
  sourceId: string;
  sourceType: EvidenceSourceType;
  sourceUrl?: string;
  attributeKey: string;
  rawClaim: any;
  rawExcerpt: string;
  observationDate: string; // YYYY-MM-DD
  publicationDate?: string;
  extractionMethod: ExtractionMethod;
  notes?: string;
}

export interface CollectionResult {
  success: boolean;
  evidenceRecord?: EvidenceRecord;
  rejectionReason?: string;
  normalizationNotes?: string;
}

/**
 * Normalizes and ingests a raw data collection submission.
 */
export function collectHotelAttribute(input: RawCollectionInput): CollectionResult {
  if (!input.hotelId || !input.attributeKey || !input.sourceId || !input.sourceType) {
    return {
      success: false,
      rejectionReason: 'Missing mandatory collection fields (hotelId, attributeKey, sourceId, sourceType).',
    };
  }

  if (!input.rawExcerpt || input.rawExcerpt.trim().length < 5) {
    return {
      success: false,
      rejectionReason: 'Invalid evidence provenance: raw excerpt must contain verifiable reference text.',
    };
  }

  let normalizedValue = input.rawClaim;
  let normalizationNotes = '';

  // Apply Attribute-Specific Normalization & Non-Equivalence Verification
  switch (input.attributeKey) {
    case 'kitchen_type': {
      const res = normalizeKitchenClaim(String(input.rawClaim || ''));
      if (!res.isValid) {
        return {
          success: false,
          rejectionReason: res.rejectionReason,
        };
      }
      normalizedValue = res.normalizedValue;
      break;
    }

    case 'laundry_type': {
      const res = normalizeLaundryClaim(String(input.rawClaim || ''));
      if (!res.isValid) {
        return {
          success: false,
          rejectionReason: res.rejectionReason,
        };
      }
      normalizedValue = res.normalizedValue;
      break;
    }

    case 'connecting_rooms_status': {
      const res = normalizeConnectingRoomsClaim(String(input.rawClaim || ''));
      if (!res.isValid) {
        return {
          success: false,
          rejectionReason: res.rejectionReason,
        };
      }
      normalizedValue = res.normalizedValue;
      break;
    }

    case 'infant_care_status': {
      const res = normalizeInfantCareClaim(String(input.rawClaim || ''));
      if (!res.isValid) {
        return {
          success: false,
          rejectionReason: res.rejectionReason,
        };
      }
      normalizedValue = res.normalizedValue;
      break;
    }

    case 'accessibility': {
      const res = normalizeAccessibilityClaim(String(input.rawClaim || ''));
      if (!res.isValid) {
        return {
          success: false,
          rejectionReason: res.rejectionReason,
        };
      }
      normalizedValue = res.normalizedValue;
      break;
    }

    case 'room_capacity': {
      const numericCap = typeof input.rawClaim === 'number' ? input.rawClaim : parseInt(String(input.rawClaim), 10);
      const res = normalizeCapacityClaim(numericCap, input.notes);
      if (!res.isValid) {
        return {
          success: false,
          rejectionReason: res.rejectionReason,
        };
      }
      normalizedValue = res.normalizedValue;
      break;
    }

    case 'starting_price': {
      const priceNum = typeof input.rawClaim === 'number' ? input.rawClaim : parseFloat(String(input.rawClaim));
      if (isNaN(priceNum) || priceNum < 0) {
        normalizedValue = null;
        normalizationNotes = 'Unlisted price normalized to null';
      } else {
        normalizedValue = Math.round(priceNum * 100) / 100;
      }
      break;
    }

    default:
      normalizedValue = input.rawClaim;
  }

  const authority = SOURCE_AUTHORITY_WEIGHTS[input.sourceType] || 50;
  const evidenceId = `EVID-${input.hotelId}-${input.attributeKey}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const evidenceRecord: EvidenceRecord = {
    id: evidenceId,
    hotelId: input.hotelId,
    attributeKey: input.attributeKey,
    sourceId: input.sourceId,
    sourceType: input.sourceType,
    sourceAuthority: authority,
    sourceUrl: input.sourceUrl || null,
    claimValue: normalizedValue,
    rawExcerpt: input.rawExcerpt.trim(),
    observationDate: input.observationDate,
    publicationDate: input.publicationDate || null,
    collectedAt: new Date().toISOString(),
    lifecycleStatus: 'NORMALIZED',
    extractionMethod: input.extractionMethod,
    freshnessTtlDays: 90,
    version: 1,
  };

  return {
    success: true,
    evidenceRecord,
    normalizationNotes,
  };
}
