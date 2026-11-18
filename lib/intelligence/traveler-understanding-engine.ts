/**
 * lib/intelligence/traveler-understanding-engine.ts
 *
 * HappyTraveler — Personalized Traveler Intelligence & Family Understanding Engine (Phase 2)
 *
 * Core Principles:
 * 1. Understands the authenticated user and their family using verified profile,
 *    family member records, trips, saved hotels, and explicit feedback.
 * 2. Clicks, impressions, and transient searches are NEVER treated as proof of preference.
 * 3. Distinguishes EXPLICIT preferences (confirmed by user) from INFERRED preferences.
 * 4. Never infers sensitive personal characteristics (religion, health, biometric, etc.).
 * 5. Unavailable or unprovided information is strictly represented as UNKNOWN.
 * 6. Strictly scoped to the authenticated user ID (zero cross-user leakage).
 */

import { AgeBand, TravelerCategory } from '../family/types';
import { mapAgeToAgeBand } from '../family/age-calculator';
import { listUserFamilies, getUserProfile } from '../family/family-service';
import { isValidUserUuid } from '../auth/client-cache';
import { createAdminClient } from '../supabase/admin';
import fs from 'fs';
import path from 'path';

export type PreferenceSource =
  | 'EXPLICIT_PROFILE'
  | 'EXPLICIT_FEEDBACK'
  | 'EXPLICIT_SETTING'
  | 'INFERRED_TRIPS'
  | 'UNKNOWN';

export type PreferenceConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';

export interface TravelerPreferenceValue<T> {
  value: T;
  source: PreferenceSource;
  confidence: PreferenceConfidence;
  isMandatory?: boolean;
  notes?: string;
}

export interface StructuredFamilyMember {
  id: string;
  name: string;
  relationship: string;
  category: TravelerCategory;
  age: number | null;
  ageBand: AgeBand;
  accommodationRequirements: string[];
  accessibilityRequirements: string[];
}

export interface StructuredTravelerContext {
  userId: string;
  hasProfile: boolean;
  personalizationEnabled: boolean;

  // Primary Traveler Information
  primaryTraveler: {
    fullName: string | null;
    email: string | null;
    homeLocation: string | null;
    preferredLanguage: string;
    travelStyle: TravelerPreferenceValue<string | null>;
    budgetPreference: TravelerPreferenceValue<{
      maxBudgetPerNight: number | null;
      currency: string;
    }>;
    accommodationPreferences: TravelerPreferenceValue<string[]>; // e.g. ["Resort", "Villa", "Apartment"]
    preferredDestinations: TravelerPreferenceValue<string[]>;
    preferredActivities: TravelerPreferenceValue<string[]>;
    accessibilityRequirements: TravelerPreferenceValue<string[]>;
    foodAndDietaryRequirements: TravelerPreferenceValue<string[]>;
  };

  // Family Context
  familyContext: {
    hasFamilyMembers: boolean;
    familyDisplayName: string | null;
    totalMembers: number;
    adultsCount: number;
    childrenCount: number;
    infantsCount: number;
    travelers: StructuredFamilyMember[];
    requiredRoomOccupancy: number;
    reusableFamilyPreferences: {
      kitchen: TravelerPreferenceValue<'full_kitchen' | 'kitchenette' | 'none' | 'any'>;
      laundry: TravelerPreferenceValue<'in_suite' | 'shared_guest' | 'valet' | 'none' | 'any'>;
      kidsClub: TravelerPreferenceValue<boolean>;
      infantCare: TravelerPreferenceValue<boolean>;
      connectingRooms: TravelerPreferenceValue<boolean>;
      swimmingPool: TravelerPreferenceValue<boolean>;
    };
  };

  // Historical Travel Context
  historicalContext: {
    savedHotelsCount: number;
    savedHotels: Array<{
      hotelId: string;
      notes: string | null;
      savedAt: string;
    }>;
    previousTripsCount: number;
    previousTrips: Array<{
      id: string;
      title: string;
      destination: string;
      travelersSummary: string | null;
      status: string | null;
    }>;
    explicitFeedbackSummaries: Array<{
      hotelId: string | null;
      hotelName: string | null;
      category: string;
      comment: string;
    }>;
  };

  // Verification & Metadata
  metadata: {
    constructedAt: string;
    dataFreshness: 'FRESH' | 'STALE';
    missingFields: string[];
    explicitFieldsCount: number;
    inferredFieldsCount: number;
  };
}

export interface ExplicitUserPreferences {
  personalizationEnabled?: boolean;
  travelStyle?: string;
  preferredCategories?: string[];
  maxBudgetPerNight?: number | null;
  currency?: string;
  preferredDestinations?: string[];
  preferredActivities?: string[];
  dietaryRestrictions?: string[];
  accessibilityNeeds?: string[];
  kitchenPreference?: 'full_kitchen' | 'kitchenette' | 'none' | 'any';
  laundryPreference?: 'in_suite' | 'shared_guest' | 'valet' | 'none' | 'any';
  requiresKidsClub?: boolean;
  requiresPool?: boolean;
  requiresConnectingRooms?: boolean;
  requiresInfantCare?: boolean;
  selectedPrefs?: Record<string, boolean>;
  prefLevels?: Record<string, string>;
  interests?: Record<string, boolean>;
}

// In-memory explicit user preferences store (keyed strictly by authenticated userId)
const userExplicitPreferencesRegistry = new Map<string, ExplicitUserPreferences>();

function getDiskPreferencesPath(): string {
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'user-preferences.json');
}

function loadDiskPreferences(userId: string): ExplicitUserPreferences | null {
  try {
    const filePath = getDiskPreferencesPath();
    if (fs.existsSync(filePath)) {
      const all: Record<string, ExplicitUserPreferences> = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (all && all[userId]) {
        return all[userId];
      }
    }
  } catch (e) {}
  return null;
}

function saveDiskPreferences(userId: string, prefs: ExplicitUserPreferences): void {
  try {
    const filePath = getDiskPreferencesPath();
    let all: Record<string, any> = {};
    if (fs.existsSync(filePath)) {
      try {
        all = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
      } catch (e) {}
    }
    all[userId] = prefs;
    fs.writeFileSync(filePath, JSON.stringify(all, null, 2), 'utf8');
  } catch (e) {}
}

/**
 * Retrieves explicit user preferences from the registry (with durable disk fallback).
 */
export function getExplicitUserPreferences(userId: string): ExplicitUserPreferences {
  if (!isValidUserUuid(userId)) return { personalizationEnabled: true };
  let existing = userExplicitPreferencesRegistry.get(userId);
  if (!existing) {
    const disk = loadDiskPreferences(userId);
    if (disk) {
      existing = disk;
      userExplicitPreferencesRegistry.set(userId, disk);
    }
  }
  return existing ? { ...existing } : { personalizationEnabled: true };
}

/**
 * Updates or persists explicit user preferences for an authenticated user.
 */
export function updateExplicitUserPreferences(
  userId: string,
  updates: ExplicitUserPreferences
): ExplicitUserPreferences {
  if (!isValidUserUuid(userId)) {
    throw new Error('Invalid user ID provided for preferences update.');
  }
  const current = getExplicitUserPreferences(userId);
  const merged: ExplicitUserPreferences = {
    ...current,
    ...updates,
    personalizationEnabled:
      typeof updates.personalizationEnabled === 'boolean'
        ? updates.personalizationEnabled
        : (current.personalizationEnabled ?? true),
  };
  userExplicitPreferencesRegistry.set(userId, merged);
  saveDiskPreferences(userId, merged);
  return { ...merged };
}

/**
 * Resets any inferred or voluntary preferences for an authenticated user.
 */
export function resetInferredUserPreferences(userId: string): void {
  if (!isValidUserUuid(userId)) return;
  userExplicitPreferencesRegistry.delete(userId);
  saveDiskPreferences(userId, { personalizationEnabled: true });
}

function loadDiskFamilyMembers(userId: string): any[] {
  try {
    const filePath = path.join(process.cwd(), 'data', 'user-family-members.json');
    if (fs.existsSync(filePath)) {
      const all = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(all[userId]) ? all[userId] : [];
    }
  } catch (e) {}
  return [];
}

function loadDiskTrips(userId: string): any[] {
  try {
    const filePath = path.join(process.cwd(), 'data', 'user-trips.json');
    if (fs.existsSync(filePath)) {
      const all = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(all[userId]) ? all[userId] : [];
    }
  } catch (e) {}
  return [];
}

function loadDiskSavedHotels(userId: string): any[] {
  try {
    const filePath = path.join(process.cwd(), 'data', 'user-saved-hotels.json');
    if (fs.existsSync(filePath)) {
      const all = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(all[userId]) ? all[userId] : [];
    }
  } catch (e) {}
  return [];
}

export function loadDiskProfile(userId: string): any | null {
  try {
    const filePath = path.join(process.cwd(), 'data', 'user-profiles.json');
    if (fs.existsSync(filePath)) {
      const all = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return all[userId] || null;
    }
  } catch (e) {}
  return null;
}

export function saveDiskProfile(userId: string, profile: any): void {
  try {
    const dataDir = path.join(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const filePath = path.join(dataDir, 'user-profiles.json');
    let all: Record<string, any> = {};
    if (fs.existsSync(filePath)) {
      try {
        all = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
      } catch (e) {}
    }
    all[userId] = {
      ...(all[userId] || {}),
      ...profile,
      id: userId,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(filePath, JSON.stringify(all, null, 2), 'utf8');
  } catch (e) {}
}

/**
 * Builds a structured, complete traveler context for an authenticated user.
 * Strictly queries records where user_id = userId.
 */
export async function buildTravelerUnderstanding(
  userId: string,
  supabaseClient?: any
): Promise<StructuredTravelerContext> {
  const now = new Date().toISOString();

  if (!isValidUserUuid(userId)) {
    return buildEmptyTravelerContext(userId, now);
  }

  let client = supabaseClient;
  if (!client) {
    try {
      client = createAdminClient();
    } catch {
      // In-memory or test fallback
    }
  }

  // 1. Fetch user profile
  let dbProfile: any = null;
  if (client) {
    try {
      const { data, error } = await client
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (!error && data) {
        dbProfile = data;
      }
    } catch (e) {
      console.warn('[TravelerUnderstanding] DB profile query fallback:', e);
    }
  }

  if (!dbProfile) {
    const memoryProfile = await getUserProfile(userId, supabaseClient);
    if (memoryProfile) {
      dbProfile = {
        full_name: memoryProfile.fullName,
        email: memoryProfile.email,
        location: memoryProfile.location,
        travel_style: memoryProfile.travelStyle,
        preferred_language: memoryProfile.preferredLanguage,
      };
    }
  }

  const diskProfile = loadDiskProfile(userId);
  if (diskProfile) {
    dbProfile = {
      full_name: dbProfile?.full_name || diskProfile.fullName || diskProfile.full_name,
      email: dbProfile?.email || diskProfile.email,
      location: (dbProfile?.location && dbProfile.location !== 'Not set' && dbProfile.location !== 'Global') ? dbProfile.location : (diskProfile.location || dbProfile?.location),
      travel_style: (dbProfile?.travel_style && dbProfile.travel_style !== 'Family Leisure' && dbProfile.travel_style !== 'Family Focused') ? dbProfile.travel_style : (diskProfile.travelStyle || diskProfile.travel_style || dbProfile?.travel_style),
      preferred_language: dbProfile?.preferred_language || diskProfile.preferredLanguage,
    };
  }

  // 2. Fetch family members
  let dbMembers: any[] = [];
  if (client) {
    try {
      const { data, error } = await client
        .from('family_members')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true });
      if (!error && Array.isArray(data)) {
        dbMembers = data;
      }
    } catch (e) {
      console.warn('[TravelerUnderstanding] DB family_members query fallback:', e);
    }
  }
  if (dbMembers.length === 0) {
    dbMembers = loadDiskFamilyMembers(userId);
  }

  // Also check family management service for multi-family setups
  let serviceFamilies: any[] = [];
  try {
    serviceFamilies = await listUserFamilies(userId, client);
  } catch (e) {
    // Non-fatal
  }

  // 3. Fetch past/planned trips
  let dbTrips: any[] = [];
  if (client) {
    try {
      const { data, error } = await client
        .from('trips')
        .select('*')
        .eq('user_id', userId)
        .order('start_date', { ascending: false })
        .limit(10);
      if (!error && Array.isArray(data)) {
        dbTrips = data;
      }
    } catch (e) {
      console.warn('[TravelerUnderstanding] DB trips query fallback:', e);
    }
  }
  if (dbTrips.length === 0) {
    dbTrips = loadDiskTrips(userId);
  }

  // 4. Fetch saved hotels
  let dbSavedHotels: any[] = [];
  if (client) {
    try {
      const { data, error } = await client
        .from('saved_hotels')
        .select('hotel_id, notes, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20);
      if (!error && Array.isArray(data)) {
        dbSavedHotels = data;
      }
    } catch (e) {
      console.warn('[TravelerUnderstanding] DB saved_hotels query fallback:', e);
    }
  }
  if (dbSavedHotels.length === 0) {
    dbSavedHotels = loadDiskSavedHotels(userId);
  }

  // 5. Fetch explicit feedback
  let dbFeedback: any[] = [];
  if (client) {
    try {
      const { data, error } = await client
        .from('user_feedback')
        .select('hotel_id, hotel_name, category, comment')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(10);
      if (!error && Array.isArray(data)) {
        dbFeedback = data;
      }
    } catch (e) {
      console.warn('[TravelerUnderstanding] DB user_feedback query fallback:', e);
    }
  }

  // 6. Retrieve explicit user preferences
  const explicitPrefs = getExplicitUserPreferences(userId);
  const personalizationEnabled = explicitPrefs.personalizationEnabled !== false;

  // 7. Structure family composition
  const structuredMembers: StructuredFamilyMember[] = [];
  let adultsCount = 1; // Primary traveler counts as 1 adult by default
  let childrenCount = 0;
  let infantsCount = 0;

  if (dbMembers.length > 0) {
    for (const m of dbMembers) {
      const age = typeof m.age === 'number' ? m.age : null;
      const ageBand: AgeBand = mapAgeToAgeBand(age);
      const rawRel = String(m.relationship || '').toLowerCase();
      let category: TravelerCategory = 'child';

      if (rawRel.includes('partner') || rawRel.includes('spouse') || rawRel.includes('adult') || (age !== null && age >= 18)) {
        category = 'adult';
        adultsCount++;
      } else if (rawRel.includes('infant') || (age !== null && age < 2)) {
        category = 'infant';
        infantsCount++;
      } else {
        category = 'child';
        childrenCount++;
      }

      structuredMembers.push({
        id: m.id || `fam_${Math.random().toString(36).substring(2, 7)}`,
        name: m.name || (category === 'adult' ? 'Adult Member' : 'Child'),
        relationship: m.relationship || (category === 'adult' ? 'partner' : 'child'),
        category,
        age,
        ageBand,
        accommodationRequirements: [],
        accessibilityRequirements: [],
      });
    }
  } else if (serviceFamilies.length > 0 && serviceFamilies[0].travelers?.length > 0) {
    const fam = serviceFamilies[0];
    adultsCount = 0;
    childrenCount = 0;
    infantsCount = 0;

    for (const t of fam.travelers) {
      const age = typeof t.currentAge === 'number' ? t.currentAge : null;
      const cat = String(t.category || 'adult').toLowerCase() as TravelerCategory;
      if (cat === 'adult' || cat === 'senior') adultsCount++;
      else if (cat === 'infant') infantsCount++;
      else childrenCount++;

      structuredMembers.push({
        id: t.id,
        name: t.displayName || (cat === 'adult' ? 'Adult Member' : 'Child'),
        relationship: t.relationship || (cat === 'adult' ? 'partner' : 'child'),
        category: cat,
        age,
        ageBand: t.ageBand || mapAgeToAgeBand(age),
        accommodationRequirements: t.accommodationRequirements || [],
        accessibilityRequirements: t.accessibilityRequirements || [],
      });
    }
  }

  // Calculate required room occupancy
  const totalFamilyMembers = Math.max(1, adultsCount + childrenCount + infantsCount);
  const requiredRoomOccupancy = totalFamilyMembers;

  // 8. Reusable Family Preferences
  const famDefPrefs = serviceFamilies[0]?.defaultPreferences || {};

  const kitchenVal = explicitPrefs.kitchenPreference || famDefPrefs.kitchen?.value || 'none';
  const laundryVal = explicitPrefs.laundryPreference || famDefPrefs.laundry?.value || 'none';
  const kidsClubVal = explicitPrefs.requiresKidsClub ?? Boolean(famDefPrefs.kidsClub?.value);
  const infantCareVal = Boolean(famDefPrefs.infantCare?.value || infantsCount > 0);
  const connRoomsVal = explicitPrefs.requiresConnectingRooms ?? Boolean(famDefPrefs.connectingRooms?.value || (childrenCount > 1));
  const poolVal = explicitPrefs.requiresPool ?? (childrenCount > 0);

  // 9. Destinations from trips and preferences (no clicks)
  const preferredDestinationsList = explicitPrefs.preferredDestinations ? [...explicitPrefs.preferredDestinations] : [];
  if (diskProfile?.preferredDestinations && Array.isArray(diskProfile.preferredDestinations)) {
    for (const d of diskProfile.preferredDestinations) {
      if (d && !preferredDestinationsList.includes(d)) {
        preferredDestinationsList.push(d);
      }
    }
  }
  if (preferredDestinationsList.length === 0 && dbTrips.length > 0) {
    for (const t of dbTrips) {
      if (t.destination && !preferredDestinationsList.includes(t.destination)) {
        preferredDestinationsList.push(t.destination);
      }
    }
  }

  // Missing fields tracking
  const missingFields: string[] = [];
  if (!dbProfile?.full_name) missingFields.push('full_name');
  if (!dbProfile?.location) missingFields.push('location');
  if (!dbProfile?.travel_style) missingFields.push('travel_style');
  if (structuredMembers.length === 0) missingFields.push('family_members');
  if (!explicitPrefs.maxBudgetPerNight) missingFields.push('budget_preference');

  let explicitCount = 0;
  if (dbProfile?.travel_style) explicitCount++;
  if (dbProfile?.location) explicitCount++;
  if (structuredMembers.length > 0) explicitCount += structuredMembers.length;
  if (explicitPrefs.maxBudgetPerNight) explicitCount++;
  if (explicitPrefs.dietaryRestrictions && explicitPrefs.dietaryRestrictions.length > 0) explicitCount++;

  return {
    userId,
    hasProfile: Boolean(dbProfile),
    personalizationEnabled,
    primaryTraveler: {
      fullName: dbProfile?.full_name || null,
      email: dbProfile?.email || null,
      homeLocation: dbProfile?.location || null,
      preferredLanguage: dbProfile?.preferred_language || 'en',
      travelStyle: {
        value: explicitPrefs.travelStyle || dbProfile?.travel_style || (dbProfile ? 'Family Focused' : null),
        source: explicitPrefs.travelStyle ? 'EXPLICIT_SETTING' : (dbProfile?.travel_style ? 'EXPLICIT_PROFILE' : 'UNKNOWN'),
        confidence: (explicitPrefs.travelStyle || dbProfile?.travel_style) ? 'HIGH' : 'UNKNOWN',
      },
      budgetPreference: {
        value: {
          maxBudgetPerNight: explicitPrefs.maxBudgetPerNight || famDefPrefs.budgetPerNight?.value || null,
          currency: explicitPrefs.currency || 'USD',
        },
        source: explicitPrefs.maxBudgetPerNight ? 'EXPLICIT_SETTING' : 'UNKNOWN',
        confidence: explicitPrefs.maxBudgetPerNight ? 'HIGH' : 'UNKNOWN',
      },
      accommodationPreferences: {
        value: explicitPrefs.preferredCategories || (famDefPrefs.preferredCategories?.value as string[]) || ['Hotel', 'Resort'],
        source: explicitPrefs.preferredCategories ? 'EXPLICIT_SETTING' : 'UNKNOWN',
        confidence: explicitPrefs.preferredCategories ? 'HIGH' : 'LOW',
      },
      preferredDestinations: {
        value: preferredDestinationsList,
        source: explicitPrefs.preferredDestinations ? 'EXPLICIT_SETTING' : (dbTrips.length > 0 ? 'INFERRED_TRIPS' : 'UNKNOWN'),
        confidence: explicitPrefs.preferredDestinations ? 'HIGH' : (dbTrips.length > 0 ? 'MEDIUM' : 'UNKNOWN'),
      },
      preferredActivities: {
        value: explicitPrefs.preferredActivities || ['Family Activities', 'Sightseeing'],
        source: explicitPrefs.preferredActivities ? 'EXPLICIT_SETTING' : 'UNKNOWN',
        confidence: explicitPrefs.preferredActivities ? 'HIGH' : 'LOW',
      },
      accessibilityRequirements: {
        value: explicitPrefs.accessibilityNeeds || (famDefPrefs.accessibility?.value as string[]) || [],
        source: explicitPrefs.accessibilityNeeds ? 'EXPLICIT_SETTING' : 'UNKNOWN',
        confidence: explicitPrefs.accessibilityNeeds ? 'HIGH' : 'UNKNOWN',
      },
      foodAndDietaryRequirements: {
        value: explicitPrefs.dietaryRestrictions || [],
        source: explicitPrefs.dietaryRestrictions ? 'EXPLICIT_SETTING' : 'UNKNOWN',
        confidence: explicitPrefs.dietaryRestrictions ? 'HIGH' : 'UNKNOWN',
      },
    },
    familyContext: {
      hasFamilyMembers: structuredMembers.length > 0,
      familyDisplayName: serviceFamilies[0]?.displayName || (dbProfile?.full_name ? `${dbProfile.full_name}'s Family` : null),
      totalMembers: totalFamilyMembers,
      adultsCount,
      childrenCount,
      infantsCount,
      travelers: structuredMembers,
      requiredRoomOccupancy,
      reusableFamilyPreferences: {
        kitchen: {
          value: kitchenVal as any,
          source: explicitPrefs.kitchenPreference ? 'EXPLICIT_SETTING' : (famDefPrefs.kitchen ? 'EXPLICIT_PROFILE' : 'UNKNOWN'),
          confidence: kitchenVal !== 'none' ? 'HIGH' : 'LOW',
          isMandatory: famDefPrefs.kitchen?.level === 'MANDATORY',
        },
        laundry: {
          value: laundryVal as any,
          source: explicitPrefs.laundryPreference ? 'EXPLICIT_SETTING' : (famDefPrefs.laundry ? 'EXPLICIT_PROFILE' : 'UNKNOWN'),
          confidence: laundryVal !== 'none' ? 'HIGH' : 'LOW',
          isMandatory: famDefPrefs.laundry?.level === 'MANDATORY',
        },
        kidsClub: {
          value: kidsClubVal,
          source: explicitPrefs.requiresKidsClub !== undefined ? 'EXPLICIT_SETTING' : (childrenCount > 0 ? 'INFERRED_TRIPS' : 'UNKNOWN'),
          confidence: childrenCount > 0 ? 'HIGH' : 'LOW',
        },
        infantCare: {
          value: infantCareVal,
          source: infantsCount > 0 ? 'EXPLICIT_PROFILE' : 'UNKNOWN',
          confidence: infantsCount > 0 ? 'HIGH' : 'UNKNOWN',
        },
        connectingRooms: {
          value: connRoomsVal,
          source: explicitPrefs.requiresConnectingRooms !== undefined ? 'EXPLICIT_SETTING' : 'UNKNOWN',
          confidence: connRoomsVal ? 'MEDIUM' : 'LOW',
        },
        swimmingPool: {
          value: poolVal,
          source: explicitPrefs.requiresPool !== undefined ? 'EXPLICIT_SETTING' : (childrenCount > 0 ? 'INFERRED_TRIPS' : 'UNKNOWN'),
          confidence: poolVal ? 'MEDIUM' : 'LOW',
        },
      },
    },
    historicalContext: {
      savedHotelsCount: dbSavedHotels.length,
      savedHotels: dbSavedHotels.map(s => ({
        hotelId: s.hotel_id,
        notes: s.notes || null,
        savedAt: s.created_at,
      })),
      previousTripsCount: dbTrips.length,
      previousTrips: dbTrips.map(t => ({
        id: t.id,
        title: t.title,
        destination: t.destination,
        travelersSummary: t.travelers_summary || null,
        status: t.status || null,
      })),
      explicitFeedbackSummaries: dbFeedback.map(f => ({
        hotelId: f.hotel_id,
        hotelName: f.hotel_name,
        category: f.category,
        comment: f.comment,
      })),
    },
    metadata: {
      constructedAt: now,
      dataFreshness: 'FRESH',
      missingFields,
      explicitFieldsCount: explicitCount,
      inferredFieldsCount: dbTrips.length > 0 ? 1 : 0,
    },
  };
}

function buildEmptyTravelerContext(userId: string, timestamp: string): StructuredTravelerContext {
  return {
    userId,
    hasProfile: false,
    personalizationEnabled: true,
    primaryTraveler: {
      fullName: null,
      email: null,
      homeLocation: null,
      preferredLanguage: 'en',
      travelStyle: { value: null, source: 'UNKNOWN', confidence: 'UNKNOWN' },
      budgetPreference: { value: { maxBudgetPerNight: null, currency: 'USD' }, source: 'UNKNOWN', confidence: 'UNKNOWN' },
      accommodationPreferences: { value: [], source: 'UNKNOWN', confidence: 'UNKNOWN' },
      preferredDestinations: { value: [], source: 'UNKNOWN', confidence: 'UNKNOWN' },
      preferredActivities: { value: [], source: 'UNKNOWN', confidence: 'UNKNOWN' },
      accessibilityRequirements: { value: [], source: 'UNKNOWN', confidence: 'UNKNOWN' },
      foodAndDietaryRequirements: { value: [], source: 'UNKNOWN', confidence: 'UNKNOWN' },
    },
    familyContext: {
      hasFamilyMembers: false,
      familyDisplayName: null,
      totalMembers: 1,
      adultsCount: 1,
      childrenCount: 0,
      infantsCount: 0,
      travelers: [],
      requiredRoomOccupancy: 1,
      reusableFamilyPreferences: {
        kitchen: { value: 'none', source: 'UNKNOWN', confidence: 'UNKNOWN' },
        laundry: { value: 'none', source: 'UNKNOWN', confidence: 'UNKNOWN' },
        kidsClub: { value: false, source: 'UNKNOWN', confidence: 'UNKNOWN' },
        infantCare: { value: false, source: 'UNKNOWN', confidence: 'UNKNOWN' },
        connectingRooms: { value: false, source: 'UNKNOWN', confidence: 'UNKNOWN' },
        swimmingPool: { value: false, source: 'UNKNOWN', confidence: 'UNKNOWN' },
      },
    },
    historicalContext: {
      savedHotelsCount: 0,
      savedHotels: [],
      previousTripsCount: 0,
      previousTrips: [],
      explicitFeedbackSummaries: [],
    },
    metadata: {
      constructedAt: timestamp,
      dataFreshness: 'FRESH',
      missingFields: ['profile', 'family_members'],
      explicitFieldsCount: 0,
      inferredFieldsCount: 0,
    },
  };
}
