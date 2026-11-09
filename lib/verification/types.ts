/**
 * HappyTraveler — Hotel Data Collection & Verification System Types
 * 
 * Defines the cross-engine contracts for:
 * - Evidence sources and authority levels
 * - Verification lifecycle states and transitions
 * - Attribute verification policies and freshness models
 * - Multi-source evidence assessment and conflict resolution
 * - Trust metadata and publication gateway contracts
 * - Partner submissions and research operations
 */

export type EvidenceSourceType =
  | 'official_website'
  | 'official_policy_page'
  | 'room_description'
  | 'facility_document'
  | 'trusted_third_party'
  | 'traveler_experience'
  | 'verified_stay'
  | 'partner_submission'
  | 'research_team';

export const SOURCE_AUTHORITY_WEIGHTS: Record<EvidenceSourceType, number> = {
  official_policy_page: 100,
  official_website: 95,
  facility_document: 95,
  room_description: 90,
  research_team: 85,
  partner_submission: 80,
  verified_stay: 75,
  trusted_third_party: 70,
  traveler_experience: 40,
};

export type VerificationLifecycleStatus =
  | 'COLLECTED'
  | 'NORMALIZED'
  | 'EVIDENCE_ATTACHED'
  | 'UNDER_REVIEW'
  | 'VERIFIED'
  | 'REJECTED'
  | 'CONFLICT'
  | 'APPROVED_FOR_PUBLICATION'
  | 'PUBLISHED';

export type FreshnessStatus =
  | 'CURRENT'
  | 'APPROACHING_EXPIRY'
  | 'STALE'
  | 'EXPIRED'
  | 'UNKNOWN';

export interface AttributeVerificationPolicy {
  attributeKey: string;
  acceptedSourceTypes: EvidenceSourceType[];
  minimumSourceAuthority: number;
  freshnessTtlDays: number;
  requiresManualReview: boolean;
  allowTravelerOverride: boolean;
  description: string;
}

export type ExtractionMethod =
  | 'structured_scrape'
  | 'manual_research'
  | 'partner_submission'
  | 'ai_assisted_extraction';

export interface EvidenceRecord {
  id: string;
  hotelId: string;
  attributeKey: string;
  sourceId: string;
  sourceType: EvidenceSourceType;
  sourceAuthority: number;
  sourceUrl?: string | null;
  claimValue: any;
  rawExcerpt: string;
  observationDate: string; // ISO date YYYY-MM-DD
  publicationDate?: string | null;
  collectedAt: string; // ISO timestamp
  lifecycleStatus: VerificationLifecycleStatus;
  extractionMethod: ExtractionMethod;
  reviewerId?: string | null;
  reviewNotes?: string | null;
  freshnessTtlDays: number;
  version: number;
}

export interface ConflictRecord {
  id: string;
  hotelId: string;
  attributeKey: string;
  conflictingEvidenceIds: string[];
  conflictReason: string;
  detectedAt: string;
  resolutionStatus: 'UNRESOLVED' | 'RESOLVED_BY_AUTHORITY' | 'RESOLVED_BY_RECENCY' | 'RESOLVED_BY_REVIEWER';
  resolutionRationale?: string;
  resolvedBy?: string;
  resolvedAt?: string;
}

export interface TrustMetadata {
  evidenceQuality: number;        // 0 - 100
  sourceAuthority: number;        // 0 - 100
  verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'CONFLICT' | 'REJECTED';
  dataCompleteness: number;       // 0.0 - 1.0
  dataConfidence: number;         // 0.0 - 1.0
  freshnessStatus: FreshnessStatus;
  daysSinceVerified: number;
  conflictCount: number;
}

export interface PublishedAttribute<T = any> {
  hotelId: string;
  attributeKey: string;
  value: T;
  verificationStatus: 'VERIFIED';
  evidenceReference: string;
  sourceType: EvidenceSourceType;
  sourceAuthority: number;
  lastVerifiedTimestamp: string;
  freshnessStatus: FreshnessStatus;
  trustMetadata: TrustMetadata;
  knownLimitations?: string[];
}

export interface PartnerSubmissionPayload {
  submissionId: string;
  partnerId: string;
  hotelId: string;
  attributes: Record<string, any>;
  supportingEvidence: Array<{
    attributeKey: string;
    url: string;
    excerpt: string;
    observationDate?: string;
  }>;
  submittedAt: string;
  status: 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
  reviewNotes?: string;
}

export interface ResearchTask {
  taskId: string;
  hotelId: string;
  hotelName: string;
  attributeKeys: string[];
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED';
  assignedTo?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}
