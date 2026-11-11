/**
-- ==============================================================================
-- HappyTraveler — Hotel Duplicate Detection & Import System Types
-- File: lib/hotels/types.ts
-- ==============================================================================
*/

export type CustomFieldType =
  | 'TEXT'
  | 'LONG_TEXT'
  | 'NUMBER'
  | 'BOOLEAN'
  | 'DATE'
  | 'URL'
  | 'EMAIL'
  | 'DROPDOWN'
  | 'MULTI_SELECT';

export interface CustomFieldDefinition {
  id: string;
  key: string; // e.g. "ev_charging_stations"
  displayName: string;
  description?: string;
  fieldType: CustomFieldType;
  isRequired: boolean;
  defaultValue?: any;
  placeholder?: string;
  options?: string[]; // for DROPDOWN / MULTI_SELECT
  validationRules?: {
    min?: number;
    max?: number;
    minLength?: number;
    maxLength?: number;
    pattern?: string;
  };
  sortOrder: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface NormalizedAddress {
  raw: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  canonical: string;
}

export interface NormalizedHotelInput {
  name: string;
  destination?: string;
  location?: string;
  address?: string;
  category?: string;
  phone?: string;
  website?: string;
  googlePlaceId?: string;
  latitude?: number | null;
  longitude?: number | null;
  startingPrice?: number | null;
  rating?: number | null;
  reviewCount?: number | null;
  amenities?: string[];
  kidsClubAgeRange?: string;
  infantCareStatus?: string;
  connectingRoomsStatus?: string;
  roomSetup?: string;
  kitchenType?: string;
  laundryType?: string;
  poolFeatures?: string;
  shuttleTransportation?: string;
  airportTransportation?: string;
  diningAllergyInfo?: string;
  officialSourceUrl?: string;
  additionalSourceUrl?: string;
  lastVerifiedAt?: string;
  customFields?: Record<string, any>;
  [key: string]: any;
}

export type MatchConfidence = 'EXACT' | 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';

export type MatchOutcome =
  | 'MATCHED_EXISTING_HOTEL'
  | 'POSSIBLE_DUPLICATE'
  | 'NEW_HOTEL'
  | 'INSUFFICIENT_INFORMATION';

export type RecommendedAction =
  | 'CREATE'
  | 'UPDATE_ENRICH'
  | 'SKIP_DUPLICATE'
  | 'MANUAL_REVIEW';

export interface FieldConflict {
  field: string;
  existingValue: any;
  incomingValue: any;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  description: string;
}

export interface FieldEnrichment {
  field: string;
  oldValue: any;
  newValue: any;
  reason: string;
}

export interface DuplicateDetectionResult {
  outcome: MatchOutcome;
  recommendedAction: RecommendedAction;
  confidence: MatchConfidence;
  confidenceScore: number; // 0 to 100
  matchedHotelId?: string;
  matchedHotelName?: string;
  matchedHotel?: any;
  matchReasons: string[];
  matchingFields: string[];
  conflictingFields: FieldConflict[];
  enrichableFields: FieldEnrichment[];
  canAutoEnrich: boolean;
}

export type ImportRowStatus =
  | 'CREATED'
  | 'UPDATED'
  | 'DUPLICATE_SKIPPED'
  | 'NEEDS_REVIEW'
  | 'FAILED';

export type ImportBatchStatus =
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'COMPLETED_WITH_ERRORS'
  | 'FAILED'
  | 'CANCELLED';

export interface HotelImportRowRecord {
  id?: string;
  batchId?: string;
  rowIndex: number;
  hotelName: string;
  destination: string;
  status: ImportRowStatus;
  matchedHotelId?: string;
  matchConfidence?: MatchConfidence;
  matchScore?: number;
  matchReasons?: string[];
  conflictingFields?: FieldConflict[];
  enrichmentFields?: FieldEnrichment[];
  errorMessage?: string;
  rawData: Record<string, any>;
  normalizedData: Record<string, any>;
  reviewDecision?: 'PENDING' | 'APPROVED_NEW' | 'APPROVED_MERGE' | 'REJECTED';
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface HotelImportBatchRecord {
  id: string;
  fileName: string;
  originalFilename?: string;
  fileType: string;
  uploadSource: string;
  uploadedBy?: string;
  totalRows: number;
  processedRows: number;
  createdHotelsCount: number;
  updatedHotelsCount: number;
  duplicateSkippedCount: number;
  needsReviewCount: number;
  failedCount: number;
  status: ImportBatchStatus;
  errorSummary?: string;
  columnMapping?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}
