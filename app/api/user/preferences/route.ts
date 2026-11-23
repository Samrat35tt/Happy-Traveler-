export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getExplicitUserPreferences,
  updateExplicitUserPreferences,
  resetInferredUserPreferences,
  buildTravelerUnderstanding,
  ExplicitUserPreferences,
} from '@/lib/intelligence';

/**
 * GET /api/user/preferences
 * Returns the current authenticated user's travel preferences,
 * personalization status, and traveler understanding context.
 */
export async function GET(req: NextRequest) {
  try {
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    if (await isUserSuspended(user.id)) {
      return NextResponse.json(
        { success: false, error: 'This account is suspended. Please connect to support.', isSuspended: true },
        { status: 403 }
      );
    }

    const explicitPreferences = getExplicitUserPreferences(user.id);
    const adminClient = createAdminClient();
    const { data: persistedProfile, error: persistedProfileError } = await adminClient
      .from('profiles').select('explicit_preferences').eq('id', user.id).maybeSingle();
    if (persistedProfileError) throw persistedProfileError;
    const persistedPreferences = persistedProfile?.explicit_preferences;
    const durablePreferences = persistedPreferences && typeof persistedPreferences === 'object'
      ? { ...explicitPreferences, ...persistedPreferences } : explicitPreferences;
    const travelerUnderstanding = await buildTravelerUnderstanding(user.id, supabase);

    return NextResponse.json({
      success: true,
      personalizationEnabled: durablePreferences.personalizationEnabled !== false,
      explicitPreferences: durablePreferences,
      travelerUnderstanding,
    });
  } catch (err: any) {
    console.error('[API/USER/PREFERENCES GET Error]:', err);
    return NextResponse.json(
      { success: false, error: 'A temporary error occurred while retrieving preferences.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/user/preferences
 * Updates explicit travel preferences for the authenticated user.
 */
export async function PATCH(req: NextRequest) {
  try {
    const { user, supabase } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    if (await isUserSuspended(user.id)) {
      return NextResponse.json(
        { success: false, error: 'This account is suspended. Please connect to support.', isSuspended: true },
        { status: 403 }
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Malformed request: JSON payload is invalid or empty.' },
        { status: 400 }
      );
    }

    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid request: Body must be a JSON object.' },
        { status: 400 }
      );
    }

    // Sanitize and whitelist acceptable updates
    const updates: ExplicitUserPreferences = {};
    if (typeof body.personalizationEnabled === 'boolean') {
      updates.personalizationEnabled = body.personalizationEnabled;
    }
    if (typeof body.travelStyle === 'string') {
      updates.travelStyle = body.travelStyle.trim();
    }
    if (Array.isArray(body.preferredCategories)) {
      updates.preferredCategories = body.preferredCategories.filter((c: any) => typeof c === 'string');
    }
    if (typeof body.maxBudgetPerNight === 'number' || body.maxBudgetPerNight === null) {
      updates.maxBudgetPerNight = body.maxBudgetPerNight;
    }
    if (typeof body.currency === 'string') {
      updates.currency = body.currency.trim().toUpperCase();
    }
    if (Array.isArray(body.preferredDestinations)) {
      updates.preferredDestinations = body.preferredDestinations.filter((d: any) => typeof d === 'string');
    }
    if (Array.isArray(body.preferredActivities)) {
      updates.preferredActivities = body.preferredActivities.filter((a: any) => typeof a === 'string');
    }
    if (Array.isArray(body.dietaryRestrictions)) {
      updates.dietaryRestrictions = body.dietaryRestrictions.filter((d: any) => typeof d === 'string');
    }
    if (Array.isArray(body.accessibilityNeeds)) {
      updates.accessibilityNeeds = body.accessibilityNeeds.filter((a: any) => typeof a === 'string');
    }
    if (['full_kitchen', 'kitchenette', 'none', 'any'].includes(body.kitchenPreference)) {
      updates.kitchenPreference = body.kitchenPreference;
    }
    if (['in_suite', 'shared_guest', 'valet', 'none', 'any'].includes(body.laundryPreference)) {
      updates.laundryPreference = body.laundryPreference;
    }
    if (typeof body.requiresKidsClub === 'boolean') {
      updates.requiresKidsClub = body.requiresKidsClub;
    }
    if (typeof body.requiresPool === 'boolean') {
      updates.requiresPool = body.requiresPool;
    }
    if (typeof body.requiresConnectingRooms === 'boolean') {
      updates.requiresConnectingRooms = body.requiresConnectingRooms;
    }
    if (typeof body.requiresInfantCare === 'boolean') {
      updates.requiresInfantCare = body.requiresInfantCare;
    }
    if (body.selectedPrefs && typeof body.selectedPrefs === 'object') {
      updates.selectedPrefs = body.selectedPrefs;
    }
    if (body.prefLevels && typeof body.prefLevels === 'object') {
      updates.prefLevels = body.prefLevels;
    }
    if (body.interests && typeof body.interests === 'object') {
      updates.interests = body.interests;
    }

    const saved = updateExplicitUserPreferences(user.id, updates);
    const adminClient = createAdminClient();
    const { data: existingProfile, error: profileReadError } = await adminClient
      .from('profiles').select('id').eq('id', user.id).maybeSingle();
    if (profileReadError) throw profileReadError;
    const { error: preferencesWriteError } = await adminClient.from('profiles').upsert({
      id: user.id,
      email: user.email,
      explicit_preferences: saved,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });
    if (preferencesWriteError) throw preferencesWriteError;

    // If travelStyle was updated, also update profiles table if supabase client is active
    if (updates.travelStyle && supabase) {
      try {
        await supabase
          .from('profiles')
          .update({ travel_style: updates.travelStyle, updated_at: new Date().toISOString() })
          .eq('id', user.id);
      } catch (dbErr) {
        console.warn('[Preferences DB sync warning]:', dbErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Preferences updated successfully.',
      preferences: saved,
    });
  } catch (err: any) {
    console.error('[API/USER/PREFERENCES PATCH Error]:', err);
    return NextResponse.json(
      { success: false, error: 'A temporary error occurred while updating preferences.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/user/preferences
 * Resets preferences or toggles personalization.
 * - ?action=RESET_INFERRED: Clears inferred behavioral preferences without touching explicit data
 * - ?action=DISABLE_PERSONALIZATION: Disables personalization
 * - ?action=CLEAR_EXPLICIT: Clears saved explicit travel preferences
 */
export async function DELETE(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    if (await isUserSuspended(user.id)) {
      return NextResponse.json(
        { success: false, error: 'This account is suspended. Please connect to support.', isSuspended: true },
        { status: 403 }
      );
    }

    const searchParams = req.nextUrl.searchParams;
    const action = searchParams.get('action') || 'CLEAR_EXPLICIT';

    if (action === 'RESET_INFERRED') {
      resetInferredUserPreferences(user.id);
      return NextResponse.json({
        success: true,
        message: 'Inferred preferences reset successfully. Family profile and explicit settings preserved.',
      });
    }

    if (action === 'DISABLE_PERSONALIZATION') {
      updateExplicitUserPreferences(user.id, { personalizationEnabled: false });
      return NextResponse.json({
        success: true,
        message: 'Personalization disabled. Future recommendations will use generic criteria.',
      });
    }

    // Default: Clear explicit preferences
    resetInferredUserPreferences(user.id);
    return NextResponse.json({
      success: true,
      message: 'Travel preferences cleared successfully.',
    });
  } catch (err: any) {
    console.error('[API/USER/PREFERENCES DELETE Error]:', err);
    return NextResponse.json(
      { success: false, error: 'A temporary error occurred while resetting preferences.' },
      { status: 500 }
    );
  }
}
