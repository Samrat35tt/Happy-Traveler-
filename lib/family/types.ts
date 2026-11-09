/**
 * lib/family/types.ts
 *
 * Strongly-typed definitions for HappyTraveler Phase 5:
 * User, Family & Traveler Management System.
 *
 * Core principles:
 * - Privacy-by-design & data minimization (no passport, SSN, payment, or required child names)
 * - Separation of reusable family preferences from trip-specific requirements
 * - Date-aware age-at-travel calculations without assumptions
 * - Multi-family ownership and role-based access control
 * - Structured Downstream Engine Context Payload
 */

export type AccountStatus =
  | 'ACTIVE'
  | 'INACTIVE'
  | 'SUSPENDED'
  | 'DELETION_REQUESTED'
  | 'DELETED';

export type UserRole = 'traveler' | 'travel_agent' | 'admin' | 'super_admin';

export interface UserProfile {
  id: string;
  email?: string;
  fullName: string;
  displayName?: string | null;
  phone?: string | null;
  location?: string | null;
  avatarUrl?: string | null;
  travelStyle: string;
  role: UserRole;
  accountStatus: AccountStatus;
  preferredLanguage: string;
  countryOrRegion?: string | null;
  countryRegion?: string | null;
  timezone: string;
  isSuspended: boolean;
  createdAt: string;
  updatedAt: string;
}

export type FamilyRole =
  | 'FAMILY_OWNER'
  | 'FAMILY_ADMIN'
  | 'FAMILY_MEMBER'
  | 'FAMILY_VIEWER';

export type FamilyStatus = 'ACTIVE' | 'ARCHIVED' | 'DELETED';

export type TravelerCategory = 'adult' | 'child' | 'infant' | 'senior' | 'ADULT' | 'CHILD' | 'INFANT' | 'SENIOR';

export type AgeBand =
  | 'infant_0_2'     // 0 - 23 months: Cribs, bottle warming, infant care, stroller
  | 'toddler_2_4'    // 2 - 4 years: Toddler beds, splash pads, nursery supervision
  | 'child_4_12'     // 4 - 12 years: Standard kids club eligibility, family activities
  | 'teen_13_17'     // 13 - 17 years: Teen clubs, older youth activities, full bed
  | 'adult_18_64'    // 18 - 64 years: Standard adult occupant
  | 'senior_65_plus' // 65+ years: Elevator access, step-free, accessibility considerations
  | 'unknown';

export interface TravelerRecord {
  id: string;
  familyId: string;
  category: TravelerCategory;
  displayName?: string | null; // Pseudonymous nickname (e.g., "Kid 1", "Alex") - never forced
  ageBand?: AgeBand;
  currentAge?: number | null; // Integer 0-120
  birthYearMonth?: string | null; // Privacy-preserving "YYYY-MM" for date-aware age calculation
  relationship?: string | null; // e.g., "parent", "spouse", "child", "grandparent"
  accommodationRequirements?: string[]; // e.g., ["crib", "separate_bed", "connecting_room"]
  accessibilityRequirements?: string[]; // e.g., ["elevator", "step_free", "accessible_bathroom"]
  status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' | 'DELETED';
  createdAt: string;
  updatedAt: string;
}

export type PreferenceLevel =
  | 'MANDATORY'     // Strict hard constraint (must have, fails hotel qualification if absent)
  | 'PREFERRED'     // Soft preference (influences ranking score, does not disqualify)
  | 'OPTIONAL'      // Low priority consideration
  | 'NOT_SPECIFIED';// Unconstrained

export interface PreferenceItem<T> {
  value?: T;
  level: PreferenceLevel;
}

export interface FamilyPreferences {
  preferredCategories?: PreferenceItem<string[]>; // e.g. ["Resort", "Villa"]
  budgetPerNight?: PreferenceItem<number | null>; // Max budget per night
  budget?: { maxBudgetPerNight?: number; isMandatory?: boolean; level?: PreferenceLevel } | any;
  kitchen?: PreferenceItem<'full_kitchen' | 'kitchenette' | 'mini_fridge' | 'any' | string>;
  laundry?: PreferenceItem<'in_suite' | 'shared_guest' | 'valet_service' | 'any' | string>;
  kidsClub?: PreferenceItem<boolean>;
  infantCare?: PreferenceItem<boolean>;
  connectingRooms?: PreferenceItem<boolean>;
  accessibility?: PreferenceItem<string[]>; // e.g. ["elevator", "step_free"]
  shuttle?: PreferenceItem<boolean>;
  customPreferences?: Record<string, PreferenceItem<any>>;
}

export interface FamilyRecord {
  id: string;
  ownerId: string;
  displayName: string;
  familyStatus: FamilyStatus;
  defaultPreferences: FamilyPreferences;
  memberships?: FamilyMembership[];
  travelers?: TravelerRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface FamilyMembership {
  id: string;
  familyId: string;
  userId: string;
  role: FamilyRole;
  userEmail?: string;
  userFullName?: string;
  createdAt: string;
  updatedAt: string;
}

export type TripStatus =
  | 'DRAFT'
  | 'PLANNING'
  | 'READY_FOR_SEARCH'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'ARCHIVED'
  | 'Planned';

export interface TripRecord {
  id: string;
  userId: string;
  familyId?: string | null;
  title: string;
  destination: string;
  startDate: string; // ISO date "YYYY-MM-DD"
  endDate: string;   // ISO date "YYYY-MM-DD"
  nights: number;
  travelersSummary?: string | null;
  travelerIds: string[]; // List of traveler UUIDs belonging to the family
  status: TripStatus;
  budgetPerNight?: number | null;
  tripPreferences?: FamilyPreferences; // Trip-specific overrides (never silently overrode by family defaults)
  createdAt: string;
  updatedAt: string;
}

/**
 * Calculated Family Composition
 * Evaluates travelers and date-aware age calculations without guessing.
 */
export interface FamilyComposition {
  totalTravelers: number;
  adultCount: number;
  childCount: number;
  infantCount: number;
  seniorCount: number;
  ageBands: AgeBand[];
  agesAtTravel: number[];
  roomOccupancyNeeds: number; // Minimum capacity needed
  separateSleepingRequired: boolean;
  connectingRoomsPreferred: boolean;
  cribsRequired: number;
  accessibilityNeeds: string[];
  hasUnknownAges: boolean;
  missingInformation: string[];
}

/**
 * Family Context API Contract
 * Downstream payload exposed to Orchestration, RAG, and Recommendation Engines.
 * Strictly privacy-minimized: zero credentials, tokens, payment, or PII exposed to LLM.
 */
export interface FamilyContextPayload {
  familyId: string;
  familyDisplayName: string;
  composition: FamilyComposition;
  reusablePreferences: FamilyPreferences;
  tripContext?: {
    tripId: string;
    destination: string;
    startDate: string;
    endDate: string;
    nights: number;
    budgetPerNight: number | null;
    tripSpecificOverrides: FamilyPreferences;
  } | null;
  confirmedRequirements: {
    minCapacity: number;
    mandatoryAmenities: string[];
    preferredAmenities: string[];
  };
  missingInformation: string[];
  dataFreshness: string;
  contextVersion: number;
}

/**
 * Privacy & Consent
 */
export interface UserConsentRecord {
  id: string;
  userId: string;
  consentType: 'TRAVEL_DATA_PROCESSING' | 'FAMILY_PROFILING' | 'AI_RECOMMENDATION' | 'MARKETING' | 'CHILD_DATA_PROCESSING' | string;
  granted: boolean;
  policyVersion: string;
  ipAddress?: string | null;
  grantedAt: string;
  revokedAt?: string | null;
}

export interface AccountDeletionRequest {
  id: string;
  userId: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'CANCELLED';
  reason?: string | null;
  requestedAt: string;
  scheduledFor: string;
  completedAt?: string | null;
}

/**
 * Audit Log Event
 */
export interface AuditLogEntry {
  actorId: string;
  action:
    | 'USER_PROFILE_CREATED'
    | 'USER_PROFILE_UPDATED'
    | 'ACCOUNT_DELETION_REQUESTED'
    | 'ACCOUNT_STATUS_CHANGED'
    | 'FAMILY_CREATED'
    | 'FAMILY_UPDATED'
    | 'FAMILY_DELETED'
    | 'FAMILY_MEMBERSHIP_ADDED'
    | 'FAMILY_MEMBERSHIP_REMOVED'
    | 'FAMILY_MEMBERSHIP_ROLE_UPDATED'
    | 'TRAVELER_ADDED'
    | 'TRAVELER_UPDATED'
    | 'TRAVELER_REMOVED'
    | 'FAMILY_PREFERENCES_UPDATED'
    | 'TRIP_CREATED'
    | 'TRIP_UPDATED'
    | 'TRIP_DELETED'
    | 'CONSENT_GRANTED'
    | 'CONSENT_REVOKED';
  targetEntity: 'USER' | 'FAMILY' | 'TRAVELER' | 'TRIP' | 'CONSENT';
  entityId: string;
  details?: Record<string, any>;
  ipAddress?: string | null;
  timestamp: string;
}
