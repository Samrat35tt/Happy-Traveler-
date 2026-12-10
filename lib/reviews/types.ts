/**
 * HappyTraveler — Integrated Reviews Domain Contracts
 */

export type TravelType = 'Family' | 'Couple' | 'Solo' | 'Business' | 'Other';

export type ReviewStatus =
  | 'draft'
  | 'submitted'
  | 'pending_review'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'flagged'
  | 'withdrawn';

export type ObservationDomain = 'accessibility' | 'family_amenity';

export type ObservationAnswer =
  | 'yes'
  | 'no'
  | 'not_sure'
  | 'not_applicable'
  | 'not_personally_checked';

export type ObservationVerificationStatus =
  | 'unverified'
  | 'verified'
  | 'disputed'
  | 'rejected';

export type ReviewMediaCategory =
  | 'hotel'
  | 'room'
  | 'bathroom'
  | 'accessibility'
  | 'facility'
  | 'video';

export interface ReviewObservationDraft {
  domain: ObservationDomain;
  attributeKey: string;
  answer: ObservationAnswer;
  comment?: string | null;
}

export interface ReviewObservationRecord extends ReviewObservationDraft {
  id: string;
  reviewId: string;
  hotelId: string | null;
  verificationStatus: ObservationVerificationStatus;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  verificationNotes?: string | null;
}

export interface ReviewMediaRecord {
  id: string;
  reviewId: string;
  userId: string;
  category: ReviewMediaCategory;
  storageBucket: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  scanStatus: 'pending' | 'clean' | 'blocked';
  moderationStatus: 'pending' | 'approved' | 'rejected';
  isPrivateDocument: boolean;
  signedUrl?: string | null;
  createdAt: string;
}

export interface ReviewConsentInput {
  confirmedOwnExperience: boolean;
  consentPublicReview: boolean;
  consentPublicMedia: boolean;
  acceptedGuidelines: boolean;
}

export interface ReviewSubmissionPayload {
  reviewId?: string;
  hotelId?: string | null;
  suggestedHotelName?: string | null;
  suggestedDestination?: string | null;
  travelType: TravelType;
  adultsCount: number;
  childrenCount: number;
  childrenAgeGroups?: string[];
  checkInDate: string;
  checkOutDate: string;
  roomType?: string | null;
  bookingPlatform?: string | null;
  overallRating: number;
  cleanlinessRating?: number | null;
  comfortRating?: number | null;
  staffRating?: number | null;
  valueRating?: number | null;
  locationRating?: number | null;
  likedText: string;
  improvementText?: string | null;
  wouldRecommend: boolean;
  observations: ReviewObservationDraft[];
  obstaclesEncountered?: string | null;
  consents?: ReviewConsentInput;
  submitMode: 'draft' | 'submit';
}

export interface HotelReviewRecord {
  id: string;
  hotelId: string | null;
  hotelName?: string | null;
  hotelDestination?: string | null;
  suggestedHotelName?: string | null;
  suggestedDestination?: string | null;
  userId: string;
  reviewerName?: string | null;
  travelType: TravelType;
  adultsCount: number;
  childrenCount: number;
  childrenAgeGroups: string[];
  checkInDate: string;
  checkOutDate: string;
  roomType?: string | null;
  bookingPlatform?: string | null;
  overallRating: number;
  cleanlinessRating?: number | null;
  comfortRating?: number | null;
  staffRating?: number | null;
  valueRating?: number | null;
  locationRating?: number | null;
  likedText: string;
  improvementText?: string | null;
  wouldRecommend: boolean;
  status: ReviewStatus;
  stayVerificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  syncStatus: 'not_synced' | 'synced' | 'failed' | 'partial';
  syncError?: string | null;
  submittedAt?: string | null;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  observations: ReviewObservationRecord[];
  media: ReviewMediaRecord[];
  moderationHistory?: Array<{
    id: string;
    action: string;
    priorStatus?: string | null;
    newStatus: string;
    moderatorEmail: string;
    rationale: string;
    createdAt: string;
  }>;
}
