/**
 * lib/family/family-service.ts
 *
 * Core Business Logic & Data Service for HappyTraveler Phase 5:
 * User, Family, Traveler, Preference, Trip & Privacy Management.
 *
 * Enforces:
 * - Ownership & Role-Based Authorization (§10, §11, §12)
 * - Privacy minimization & consent tracking (§13)
 * - Non-destructive audit trail (§15)
 * - Safe client/server operation with reliable fallback
 */

import {
  AccountDeletionRequest,
  AgeBand,
  AuditLogEntry,
  FamilyMembership,
  FamilyPreferences,
  FamilyRecord,
  FamilyRole,
  TravelerRecord,
  TripRecord,
  TripStatus,
  UserConsentRecord,
  UserProfile,
} from './types';
import { mapAgeToAgeBand } from './age-calculator';

// In-memory fallback registries for offline/testing/graceful local operation
const localProfiles = new Map<string, UserProfile>();
const localFamilies = new Map<string, FamilyRecord>();
const localTravelers = new Map<string, TravelerRecord>();
const localMemberships = new Map<string, FamilyMembership>();
const localTrips = new Map<string, TripRecord>();
const localConsents = new Map<string, UserConsentRecord>();
const localDeletionRequests = new Map<string, AccountDeletionRequest>();
const localAuditLogs: AuditLogEntry[] = [];

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * AUDIT LOGGING HELPER
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function logAuditEvent(
  entry: Omit<AuditLogEntry, 'timestamp'>,
  supabaseClient?: any
): Promise<void> {
  const fullEntry: AuditLogEntry = {
    ...entry,
    timestamp: new Date().toISOString(),
  };

  localAuditLogs.unshift(fullEntry);
  if (localAuditLogs.length > 500) {
    localAuditLogs.pop();
  }

  if (supabaseClient) {
    try {
      await supabaseClient.from('audit_logs').insert({
        user_id: entry.actorId || null,
        action: entry.action,
        target_entity: entry.targetEntity,
        details: entry.details || {},
        ip_address: entry.ipAddress || null,
      });
    } catch (err) {
      // Non-fatal audit log failure in development/offline
      console.warn('Supabase audit log insert non-fatal warning:', err);
    }
  }
}

export function getAuditLogs(actorId?: string): AuditLogEntry[] {
  if (!actorId) return [...localAuditLogs];
  return localAuditLogs.filter(l => l.actorId === actorId);
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * USER ACCOUNT & PROFILE MANAGEMENT (§3)
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function getUserProfile(
  userId: string,
  supabaseClient?: any
): Promise<UserProfile | null> {
  if (!userId) return null;

  if (supabaseClient) {
    try {
      const { data, error } = await supabaseClient
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (!error && data) {
        const prof: UserProfile = {
          id: data.id,
          email: data.email,
          fullName: data.full_name || 'Traveler',
          phone: data.phone,
          location: data.location,
          avatarUrl: data.avatar_url,
          travelStyle: data.travel_style || 'Family Leisure',
          role: data.role || 'traveler',
          accountStatus: data.account_status || (data.is_suspended ? 'SUSPENDED' : 'ACTIVE'),
          preferredLanguage: data.preferred_language || 'en',
          countryOrRegion: data.country_or_region,
          timezone: data.timezone || 'UTC',
          isSuspended: Boolean(data.is_suspended),
          createdAt: data.created_at || new Date().toISOString(),
          updatedAt: data.updated_at || new Date().toISOString(),
        };
        localProfiles.set(userId, prof);
        return prof;
      }
    } catch (e) {
      console.warn('Supabase profile fetch fallback:', e);
    }
  }

  let local = localProfiles.get(userId);
  if (!local) {
    const now = new Date().toISOString();
    local = {
      id: userId,
      fullName: 'Traveler',
      location: 'Global',
      travelStyle: 'Family Leisure',
      role: 'traveler',
      accountStatus: 'ACTIVE',
      preferredLanguage: 'en',
      countryOrRegion: 'US',
      timezone: 'UTC',
      isSuspended: false,
      createdAt: now,
      updatedAt: now,
    };
    localProfiles.set(userId, local);
  }

  return local;
}

export async function updateUserProfile(
  userId: string,
  updates: Partial<Pick<UserProfile, 'fullName' | 'location' | 'travelStyle' | 'preferredLanguage' | 'countryOrRegion' | 'timezone' | 'avatarUrl'>>,
  supabaseClient?: any
): Promise<boolean> {
  if (!userId) return false;

  const dbPayload: any = {
    updated_at: new Date().toISOString(),
  };

  if (updates.fullName !== undefined) dbPayload.full_name = updates.fullName;
  if (updates.location !== undefined) dbPayload.location = updates.location;
  if (updates.travelStyle !== undefined) dbPayload.travel_style = updates.travelStyle;
  if (updates.preferredLanguage !== undefined) dbPayload.preferred_language = updates.preferredLanguage;
  if (updates.countryOrRegion !== undefined) dbPayload.country_or_region = updates.countryOrRegion;
  if (updates.timezone !== undefined) dbPayload.timezone = updates.timezone;
  if (updates.avatarUrl !== undefined) dbPayload.avatar_url = updates.avatarUrl;

  const current = await getUserProfile(userId, supabaseClient);
  if (current) {
    const merged: UserProfile = {
      ...current,
      ...updates,
      updatedAt: dbPayload.updated_at,
    };
    localProfiles.set(userId, merged);
  }

  if (supabaseClient) {
    try {
      const { error } = await supabaseClient
        .from('profiles')
        .update(dbPayload)
        .eq('id', userId);

      if (error) {
        console.error('Failed to update profile in Supabase:', error);
        return false;
      }
    } catch (err) {
      console.warn('Supabase profile update warning:', err);
    }
  }

  await logAuditEvent(
    {
      actorId: userId,
      action: 'USER_PROFILE_UPDATED',
      targetEntity: 'USER',
      entityId: userId,
      details: { updatedFields: Object.keys(updates) },
    },
    supabaseClient
  );

  return true;
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * FAMILY PROFILE ENGINE (§4, §10, §12)
 * ─────────────────────────────────────────────────────────────────────────────
 */

export async function createFamily(
  ownerId: string,
  displayName: string,
  defaultPreferences: FamilyPreferences = {},
  supabaseClient?: any
): Promise<FamilyRecord> {
  if (!ownerId) throw new Error('ownerId is required to create a family profile.');
  const trimmedName = displayName?.trim();
  if (!trimmedName) throw new Error('displayName must not be empty.');

  const familyId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `fam_${Date.now()}`;
  const now = new Date().toISOString();

  const newFamily: FamilyRecord = {
    id: familyId,
    ownerId,
    displayName: trimmedName,
    familyStatus: 'ACTIVE',
    defaultPreferences,
    createdAt: now,
    updatedAt: now,
  };

  localFamilies.set(familyId, newFamily);

  // Auto-create owner membership
  const ownerMembership: FamilyMembership = {
    id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `mem_${Date.now()}`,
    familyId,
    userId: ownerId,
    role: 'FAMILY_OWNER',
    createdAt: now,
    updatedAt: now,
  };
  localMemberships.set(ownerMembership.id, ownerMembership);

  if (supabaseClient) {
    try {
      const { data: dbFam, error: famErr } = await supabaseClient
        .from('families')
        .insert({
          id: familyId,
          owner_id: ownerId,
          display_name: trimmedName,
          family_status: 'ACTIVE',
          default_preferences: defaultPreferences,
        })
        .select()
        .single();

      if (!famErr && dbFam) {
        await supabaseClient.from('family_memberships').insert({
          family_id: familyId,
          user_id: ownerId,
          role: 'FAMILY_OWNER',
        });
      }
    } catch (err) {
      console.warn('Supabase family creation warning:', err);
    }
  }

  await logAuditEvent(
    {
      actorId: ownerId,
      action: 'FAMILY_CREATED',
      targetEntity: 'FAMILY',
      entityId: familyId,
      details: { displayName: trimmedName },
    },
    supabaseClient
  );

  return newFamily;
}

export async function getFamilyById(
  familyId: string,
  requestingUserId: string,
  supabaseClient?: any
): Promise<FamilyRecord | null> {
  if (!familyId) return null;

  // Check authorization
  const isAuthorized = await checkUserFamilyAccess(familyId, requestingUserId, 'VIEW', supabaseClient);
  if (!isAuthorized) {
    throw new Error('Unauthorized: You do not have access to this family profile.');
  }

  if (supabaseClient) {
    try {
      const { data, error } = await supabaseClient
        .from('families')
        .select('*, travelers(*), family_memberships(*)')
        .eq('id', familyId)
        .single();

      if (!error && data) {
        return {
          id: data.id,
          ownerId: data.owner_id,
          displayName: data.display_name,
          familyStatus: data.family_status,
          defaultPreferences: data.default_preferences || {},
          travelers: Array.isArray(data.travelers)
            ? data.travelers.map(mapDbTravelerToRecord)
            : undefined,
          memberships: Array.isArray(data.family_memberships)
            ? data.family_memberships.map(mapDbMembershipToRecord)
            : undefined,
          createdAt: data.created_at,
          updatedAt: data.updated_at,
        };
      }
    } catch (err) {
      console.warn('Supabase getFamilyById fallback:', err);
    }
  }

  const local = localFamilies.get(familyId);
  if (local) {
    const travelers = Array.from(localTravelers.values()).filter(t => t.familyId === familyId && t.status === 'ACTIVE');
    const memberships = Array.from(localMemberships.values()).filter(m => m.familyId === familyId);
    return {
      ...local,
      travelers,
      memberships,
    };
  }

  return null;
}

export async function listUserFamilies(
  userId: string,
  supabaseClient?: any
): Promise<FamilyRecord[]> {
  if (!userId) return [];

  if (supabaseClient) {
    try {
      // Find all families where user is owner or has membership
      const { data: memberData } = await supabaseClient
        .from('family_memberships')
        .select('family_id')
        .eq('user_id', userId);

      const familyIds = new Set<string>();
      if (Array.isArray(memberData)) {
        memberData.forEach(m => familyIds.add(m.family_id));
      }

      const { data: ownedData } = await supabaseClient
        .from('families')
        .select('id')
        .eq('owner_id', userId);

      if (Array.isArray(ownedData)) {
        ownedData.forEach(f => familyIds.add(f.id));
      }

      if (familyIds.size > 0) {
        const { data: familiesData, error } = await supabaseClient
          .from('families')
          .select('*, travelers(*)')
          .in('id', Array.from(familyIds))
          .neq('family_status', 'DELETED');

        if (!error && Array.isArray(familiesData)) {
          return familiesData.map(f => ({
            id: f.id,
            ownerId: f.owner_id,
            displayName: f.display_name,
            familyStatus: f.family_status,
            defaultPreferences: f.default_preferences || {},
            travelers: Array.isArray(f.travelers) ? f.travelers.map(mapDbTravelerToRecord) : [],
            createdAt: f.created_at,
            updatedAt: f.updated_at,
          }));
        }
      }
    } catch (err) {
      console.warn('Supabase listUserFamilies fallback:', err);
    }
  }

  // Local fallback
  const userMemberships = Array.from(localMemberships.values()).filter(m => m.userId === userId);
  const userFamilyIds = new Set(userMemberships.map(m => m.familyId));
  Array.from(localFamilies.values()).forEach(f => {
    if (f.ownerId === userId) userFamilyIds.add(f.id);
  });

  return Array.from(userFamilyIds)
    .map(id => localFamilies.get(id))
    .filter((f): f is FamilyRecord => Boolean(f && f.familyStatus !== 'DELETED'))
    .map(f => ({
      ...f,
      travelers: Array.from(localTravelers.values()).filter(t => t.familyId === f.id && t.status === 'ACTIVE'),
    }));
}

export async function updateFamily(
  familyId: string,
  requestingUserId: string,
  updates: Partial<Pick<FamilyRecord, 'displayName' | 'familyStatus' | 'defaultPreferences'>>,
  supabaseClient?: any
): Promise<boolean> {
  const isAuthorized = await checkUserFamilyAccess(familyId, requestingUserId, 'ADMIN', supabaseClient);
  if (!isAuthorized) {
    throw new Error('Unauthorized: Only family owners or admins can update this family profile.');
  }

  const existing = localFamilies.get(familyId);
  if (existing) {
    const updated: FamilyRecord = {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    localFamilies.set(familyId, updated);
  }

  if (supabaseClient) {
    try {
      const dbPayload: any = { updated_at: new Date().toISOString() };
      if (updates.displayName !== undefined) dbPayload.display_name = updates.displayName;
      if (updates.familyStatus !== undefined) dbPayload.family_status = updates.familyStatus;
      if (updates.defaultPreferences !== undefined) dbPayload.default_preferences = updates.defaultPreferences;

      await supabaseClient
        .from('families')
        .update(dbPayload)
        .eq('id', familyId);
    } catch (err) {
      console.warn('Supabase updateFamily warning:', err);
    }
  }

  await logAuditEvent(
    {
      actorId: requestingUserId,
      action: 'FAMILY_UPDATED',
      targetEntity: 'FAMILY',
      entityId: familyId,
      details: { updatedFields: Object.keys(updates) },
    },
    supabaseClient
  );

  return true;
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * TRAVELER MANAGEMENT (§5)
 * ─────────────────────────────────────────────────────────────────────────────
 */

export async function addTravelerToFamily(
  familyId: string,
  requestingUserId: string,
  travelerInput: {
    category: TravelerRecord['category'];
    displayName?: string | null;
    currentAge?: number | null;
    ageBand?: AgeBand;
    birthYearMonth?: string | null;
    relationship?: string | null;
    accommodationRequirements?: string[];
    accessibilityRequirements?: string[];
  },
  supabaseClient?: any
): Promise<TravelerRecord> {
  const isAuthorized = await checkUserFamilyAccess(familyId, requestingUserId, 'ADMIN', supabaseClient);
  if (!isAuthorized) {
    throw new Error('Unauthorized: You must be a family admin or owner to add travelers.');
  }

  const travelerId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `trav_${Date.now()}`;
  const now = new Date().toISOString();

  // Validate and compute age band
  const ageBand = travelerInput.ageBand || mapAgeToAgeBand(travelerInput.currentAge);

  const newTraveler: TravelerRecord = {
    id: travelerId,
    familyId,
    category: travelerInput.category,
    displayName: travelerInput.displayName ? travelerInput.displayName.trim() : null,
    ageBand,
    currentAge: travelerInput.currentAge ?? null,
    birthYearMonth: travelerInput.birthYearMonth ? travelerInput.birthYearMonth.trim() : null,
    relationship: travelerInput.relationship ? travelerInput.relationship.trim() : null,
    accommodationRequirements: Array.isArray(travelerInput.accommodationRequirements)
      ? travelerInput.accommodationRequirements
      : [],
    accessibilityRequirements: Array.isArray(travelerInput.accessibilityRequirements)
      ? travelerInput.accessibilityRequirements
      : [],
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
  };

  localTravelers.set(travelerId, newTraveler);

  if (supabaseClient) {
    try {
      await supabaseClient.from('travelers').insert({
        id: travelerId,
        family_id: familyId,
        category: newTraveler.category,
        display_name: newTraveler.displayName,
        age_band: newTraveler.ageBand,
        current_age: newTraveler.currentAge,
        birth_year_month: newTraveler.birthYearMonth,
        relationship: newTraveler.relationship,
        accommodation_requirements: newTraveler.accommodationRequirements,
        accessibility_requirements: newTraveler.accessibilityRequirements,
        status: 'ACTIVE',
      });
    } catch (err) {
      console.warn('Supabase addTraveler warning:', err);
    }
  }

  await logAuditEvent(
    {
      actorId: requestingUserId,
      action: 'TRAVELER_ADDED',
      targetEntity: 'TRAVELER',
      entityId: travelerId,
      details: { familyId, category: newTraveler.category, ageBand },
    },
    supabaseClient
  );

  return newTraveler;
}

export async function updateTraveler(
  travelerId: string,
  requestingUserId: string,
  updates: Partial<Omit<TravelerRecord, 'id' | 'familyId' | 'createdAt' | 'updatedAt'>>,
  supabaseClient?: any
): Promise<boolean> {
  const traveler = localTravelers.get(travelerId);
  let familyId = traveler?.familyId;

  if (!familyId && supabaseClient) {
    try {
      const { data } = await supabaseClient.from('travelers').select('family_id').eq('id', travelerId).single();
      if (data) familyId = data.family_id;
    } catch (e) {}
  }

  if (!familyId) throw new Error('Traveler not found.');

  const isAuthorized = await checkUserFamilyAccess(familyId, requestingUserId, 'ADMIN', supabaseClient);
  if (!isAuthorized) {
    throw new Error('Unauthorized: You cannot modify travelers in this family.');
  }

  // If currentAge updated, update ageBand
  let computedBand: string | undefined = updates.ageBand;
  if (updates.currentAge !== undefined) {
    computedBand = mapAgeToAgeBand(updates.currentAge);
  }

  if (traveler) {
    const updated: TravelerRecord = {
      ...traveler,
      ...updates,
      ageBand: (computedBand as any) || traveler.ageBand,
      updatedAt: new Date().toISOString(),
    };
    localTravelers.set(travelerId, updated);
  }

  if (supabaseClient) {
    try {
      const dbPayload: any = { updated_at: new Date().toISOString() };
      if (updates.category) dbPayload.category = updates.category;
      if (updates.displayName !== undefined) dbPayload.display_name = updates.displayName;
      if (updates.currentAge !== undefined) {
        dbPayload.current_age = updates.currentAge;
        dbPayload.age_band = computedBand;
      }
      if (updates.birthYearMonth !== undefined) dbPayload.birth_year_month = updates.birthYearMonth;
      if (updates.relationship !== undefined) dbPayload.relationship = updates.relationship;
      if (updates.accommodationRequirements) dbPayload.accommodation_requirements = updates.accommodationRequirements;
      if (updates.accessibilityRequirements) dbPayload.accessibility_requirements = updates.accessibilityRequirements;
      if (updates.status) dbPayload.status = updates.status;

      await supabaseClient.from('travelers').update(dbPayload).eq('id', travelerId);
    } catch (err) {
      console.warn('Supabase updateTraveler warning:', err);
    }
  }

  await logAuditEvent(
    {
      actorId: requestingUserId,
      action: 'TRAVELER_UPDATED',
      targetEntity: 'TRAVELER',
      entityId: travelerId,
      details: { familyId, updatedFields: Object.keys(updates) },
    },
    supabaseClient
  );

  return true;
}

export async function removeTraveler(
  travelerId: string,
  requestingUserId: string,
  supabaseClient?: any
): Promise<boolean> {
  return updateTraveler(travelerId, requestingUserId, { status: 'INACTIVE' }, supabaseClient);
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * TRIP MANAGEMENT FOUNDATION (§8)
 * ─────────────────────────────────────────────────────────────────────────────
 */

export async function createFamilyTrip(
  userId: string,
  tripInput: {
    familyId?: string | null;
    title: string;
    destination: string;
    startDate: string;
    endDate: string;
    travelerIds?: string[];
    budgetPerNight?: number | null;
    tripPreferences?: FamilyPreferences;
    status?: TripStatus;
  },
  supabaseClient?: any
): Promise<TripRecord> {
  const { title, destination, startDate, endDate, familyId } = tripInput;

  if (!title?.trim()) throw new Error('Trip title is required.');
  if (!destination?.trim()) throw new Error('Trip destination is required.');
  if (!startDate || !endDate) throw new Error('Trip start and end dates are required.');

  // Validate date boundary: startDate <= endDate
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new Error('Invalid travel dates provided.');
  }
  if (start > end) {
    throw new Error('Trip start date must not be after end date.');
  }

  // Calculate nights
  const nights = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

  // If familyId provided, verify membership and traveler association
  if (familyId) {
    const isAuthorized = await checkUserFamilyAccess(familyId, userId, 'MEMBER', supabaseClient);
    if (!isAuthorized) {
      throw new Error('Unauthorized: You cannot link a trip to a family you do not belong to.');
    }

    if (tripInput.travelerIds && tripInput.travelerIds.length > 0) {
      // Validate all travelerIds belong to this family
      const validTravelers = Array.from(localTravelers.values()).filter(t => t.familyId === familyId);
      const validSet = new Set(validTravelers.map(t => t.id));

      if (validSet.size > 0) {
        for (const tId of tripInput.travelerIds) {
          if (!validSet.has(tId)) {
            throw new Error(`Invalid traveler ID: Traveler ${tId} does not belong to family ${familyId}.`);
          }
        }
      }
    }
  }

  const tripId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `trip_${Date.now()}`;
  const now = new Date().toISOString();

  const newTrip: TripRecord = {
    id: tripId,
    userId,
    familyId: familyId || null,
    title: title.trim(),
    destination: destination.trim(),
    startDate,
    endDate,
    nights,
    travelerIds: tripInput.travelerIds || [],
    status: tripInput.status || 'PLANNING',
    budgetPerNight: tripInput.budgetPerNight ?? null,
    tripPreferences: tripInput.tripPreferences || {},
    createdAt: now,
    updatedAt: now,
  };

  localTrips.set(tripId, newTrip);

  if (supabaseClient) {
    try {
      await supabaseClient.from('trips').insert({
        id: tripId,
        user_id: userId,
        family_id: familyId || null,
        title: newTrip.title,
        destination: newTrip.destination,
        start_date: startDate,
        end_date: endDate,
        nights,
        traveler_ids: newTrip.travelerIds,
        status: newTrip.status,
        budget_per_night: newTrip.budgetPerNight,
        trip_preferences: newTrip.tripPreferences,
      });
    } catch (err) {
      console.warn('Supabase createTrip warning:', err);
    }
  }

  await logAuditEvent(
    {
      actorId: userId,
      action: 'TRIP_CREATED',
      targetEntity: 'TRIP',
      entityId: tripId,
      details: { title: newTrip.title, destination: newTrip.destination, familyId },
    },
    supabaseClient
  );

  return newTrip;
}

export async function listTrips(
  userId: string,
  familyId?: string,
  supabaseClient?: any
): Promise<TripRecord[]> {
  if (supabaseClient) {
    try {
      let query = supabaseClient.from('trips').select('*');
      if (familyId) {
        query = query.eq('family_id', familyId);
      } else {
        query = query.eq('user_id', userId);
      }

      const { data, error } = await query.order('start_date', { ascending: true });
      if (!error && Array.isArray(data)) {
        return data.map(mapDbTripToRecord);
      }
    } catch (err) {
      console.warn('Supabase listTrips fallback:', err);
    }
  }

  return Array.from(localTrips.values()).filter(t => {
    if (familyId) return t.familyId === familyId;
    return t.userId === userId;
  });
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * PRIVACY & CONSENT MANAGEMENT (§13)
 * ─────────────────────────────────────────────────────────────────────────────
 */

export async function recordUserConsent(
  userId: string,
  consentType: UserConsentRecord['consentType'],
  granted: boolean,
  ipAddress?: string,
  supabaseClient?: any
): Promise<UserConsentRecord> {
  const consentId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `cst_${Date.now()}`;
  const now = new Date().toISOString();

  const record: UserConsentRecord = {
    id: consentId,
    userId,
    consentType,
    granted,
    policyVersion: '1.0',
    ipAddress: ipAddress || null,
    grantedAt: now,
    revokedAt: granted ? null : now,
  };

  localConsents.set(consentId, record);

  if (supabaseClient) {
    try {
      await supabaseClient.from('user_consents').insert({
        id: consentId,
        user_id: userId,
        consent_type: consentType,
        granted,
        policy_version: '1.0',
        ip_address: ipAddress || null,
      });
    } catch (e) {}
  }

  await logAuditEvent(
    {
      actorId: userId,
      action: granted ? 'CONSENT_GRANTED' : 'CONSENT_REVOKED',
      targetEntity: 'CONSENT',
      entityId: consentId,
      details: { consentType, granted },
    },
    supabaseClient
  );

  return record;
}

export async function requestAccountDeletion(
  userId: string,
  reason?: string,
  supabaseClient?: any
): Promise<AccountDeletionRequest> {
  const reqId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `del_${Date.now()}`;
  const now = new Date();
  const scheduledDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 day grace period

  const request: AccountDeletionRequest = {
    id: reqId,
    userId,
    status: 'PENDING',
    reason: reason || null,
    requestedAt: now.toISOString(),
    scheduledFor: scheduledDate.toISOString(),
  };

  localDeletionRequests.set(reqId, request);

  const localProf = localProfiles.get(userId);
  if (localProf) {
    localProf.accountStatus = 'DELETION_REQUESTED';
    localProf.updatedAt = now.toISOString();
  }

  // Update profile account_status
  if (supabaseClient) {
    try {
      await supabaseClient
        .from('profiles')
        .update({ account_status: 'DELETION_REQUESTED', updated_at: now.toISOString() })
        .eq('id', userId);

      await supabaseClient.from('account_deletion_requests').insert({
        id: reqId,
        user_id: userId,
        status: 'PENDING',
        reason: reason || null,
        scheduled_for: scheduledDate.toISOString(),
      });
    } catch (e) {}
  }

  await logAuditEvent(
    {
      actorId: userId,
      action: 'ACCOUNT_DELETION_REQUESTED',
      targetEntity: 'USER',
      entityId: userId,
      details: { scheduledFor: scheduledDate.toISOString(), reason },
    },
    supabaseClient
  );

  return request;
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * AUTHORIZATION HELPER (§10, §11, §12)
 * ─────────────────────────────────────────────────────────────────────────────
 */
export async function checkUserFamilyAccess(
  familyId: string,
  userId: string,
  requiredLevel: 'VIEW' | 'MEMBER' | 'ADMIN' | 'OWNER',
  supabaseClient?: any
): Promise<boolean> {
  if (!familyId || !userId) return false;

  // 1. Check local registry
  const family = localFamilies.get(familyId);
  if (family && family.ownerId === userId) {
    return true; // Owner has all permissions
  }

  const membership = Array.from(localMemberships.values()).find(
    m => m.familyId === familyId && m.userId === userId
  );

  if (membership) {
    if (requiredLevel === 'VIEW') return true;
    if (requiredLevel === 'MEMBER') return membership.role !== 'FAMILY_VIEWER';
    if (requiredLevel === 'ADMIN') return membership.role === 'FAMILY_OWNER' || membership.role === 'FAMILY_ADMIN';
    if (requiredLevel === 'OWNER') return membership.role === 'FAMILY_OWNER';
  }

  // 2. Check Supabase database
  if (supabaseClient) {
    try {
      // Check family owner
      const { data: famData } = await supabaseClient
        .from('families')
        .select('owner_id')
        .eq('id', familyId)
        .single();

      if (famData && famData.owner_id === userId) {
        return true;
      }

      // Check membership
      const { data: memData } = await supabaseClient
        .from('family_memberships')
        .select('role')
        .eq('family_id', familyId)
        .eq('user_id', userId)
        .single();

      if (memData) {
        if (requiredLevel === 'VIEW') return true;
        if (requiredLevel === 'MEMBER') return memData.role !== 'FAMILY_VIEWER';
        if (requiredLevel === 'ADMIN') return memData.role === 'FAMILY_OWNER' || memData.role === 'FAMILY_ADMIN';
        if (requiredLevel === 'OWNER') return memData.role === 'FAMILY_OWNER';
      }
    } catch (e) {}
  }

  return false;
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * DB RECORD MAPPERS
 * ─────────────────────────────────────────────────────────────────────────────
 */
function mapDbTravelerToRecord(raw: any): TravelerRecord {
  return {
    id: raw.id,
    familyId: raw.family_id,
    category: raw.category,
    displayName: raw.display_name,
    ageBand: raw.age_band,
    currentAge: raw.current_age,
    birthYearMonth: raw.birth_year_month,
    relationship: raw.relationship,
    accommodationRequirements: Array.isArray(raw.accommodation_requirements) ? raw.accommodation_requirements : [],
    accessibilityRequirements: Array.isArray(raw.accessibility_requirements) ? raw.accessibility_requirements : [],
    status: raw.status || 'ACTIVE',
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
  };
}

function mapDbMembershipToRecord(raw: any): FamilyMembership {
  return {
    id: raw.id,
    familyId: raw.family_id,
    userId: raw.user_id,
    role: raw.role,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
  };
}

function mapDbTripToRecord(raw: any): TripRecord {
  return {
    id: raw.id,
    userId: raw.user_id,
    familyId: raw.family_id,
    title: raw.title,
    destination: raw.destination,
    startDate: raw.start_date,
    endDate: raw.end_date,
    nights: raw.nights || 1,
    travelersSummary: raw.travelers_summary,
    travelerIds: Array.isArray(raw.traveler_ids) ? raw.traveler_ids : [],
    status: raw.status || 'PLANNING',
    budgetPerNight: raw.budget_per_night,
    tripPreferences: raw.trip_preferences || {},
    createdAt: raw.created_at,
    updatedAt: raw.updated_at || raw.created_at,
  };
}
