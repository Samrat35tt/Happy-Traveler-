export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getExplicitUserPreferences,
  updateExplicitUserPreferences,
  loadDiskProfile,
  saveDiskProfile,
} from '@/lib/intelligence/traveler-understanding-engine';
import { getActiveDeletionRequest } from '@/lib/family/deletion-service';

/**
 * GET /api/user/profile
 * Returns the current authenticated user's profile, location, travel style,
 * preferred destinations, and deletion status from verified database and durable store.
 */
export async function GET(req: NextRequest) {
  try {
    const { user } = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    let dbProfile: any = null;
    try {
      const adminClient = createAdminClient();
      const { data, error } = await adminClient
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();
      if (!error && data) {
        dbProfile = data;
      }
    } catch (dbErr) {
      console.warn('[Profile GET DB Warning]:', dbErr);
    }

    const diskProfile = loadDiskProfile(user.id);
    const explicitPrefs = getExplicitUserPreferences(user.id);
    const activeDeletion = getActiveDeletionRequest(user.id);

    // Merge database record, disk persistence, auth user metadata, and explicit preferences
    const fullName =
      dbProfile?.full_name ||
      diskProfile?.fullName ||
      diskProfile?.full_name ||
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      'Traveler';

    const email = user.email || dbProfile?.email || diskProfile?.email || '';

    const location =
      (dbProfile?.location && dbProfile.location !== 'Not set' && dbProfile.location !== 'Global')
        ? dbProfile.location
        : (diskProfile?.location && diskProfile.location !== 'Not set' && diskProfile.location !== 'Global')
          ? diskProfile.location
          : (user.user_metadata?.location && user.user_metadata.location !== 'Not set' && user.user_metadata.location !== 'Global')
            ? user.user_metadata.location
            : (dbProfile?.location || diskProfile?.location || 'Not set');

    const travelStyle =
      (dbProfile?.travel_style && dbProfile.travel_style !== 'Family Leisure')
        ? dbProfile.travel_style
        : (diskProfile?.travelStyle || explicitPrefs.travelStyle || user.user_metadata?.travelStyle || dbProfile?.travel_style || 'Family Focused');

    const preferredDestinations =
      (Array.isArray(dbProfile?.preferred_destinations))
        ? dbProfile.preferred_destinations
        : (Array.isArray(explicitPrefs.preferredDestinations) && explicitPrefs.preferredDestinations.length > 0)
        ? explicitPrefs.preferredDestinations
        : (Array.isArray(diskProfile?.preferredDestinations) && diskProfile.preferredDestinations.length > 0)
          ? diskProfile.preferredDestinations
          : (Array.isArray(user.user_metadata?.preferredDestinations) && user.user_metadata.preferredDestinations.length > 0)
            ? user.user_metadata.preferredDestinations
            : [];

    const preferredLanguage =
      dbProfile?.preferred_language || diskProfile?.preferredLanguage || user.user_metadata?.preferredLanguage || 'en';

    const isSuspended =
      Boolean(dbProfile?.is_suspended) ||
      Boolean(diskProfile?.is_suspended) ||
      Boolean(diskProfile?.isSuspended) ||
      diskProfile?.status === 'Suspended' ||
      dbProfile?.account_status === 'SUSPENDED';

    const accountStatus = activeDeletion
      ? 'DELETION_REQUESTED'
      : isSuspended
        ? 'SUSPENDED'
        : 'ACTIVE';

    return NextResponse.json({
      success: true,
      profile: {
        id: user.id,
        email,
        fullName,
        location,
        travelStyle,
        preferredDestinations,
        preferredLanguage,
        accountStatus,
        isSuspended,
      },
      deletionRequest: activeDeletion,
    });
  } catch (err: any) {
    console.error('[API/USER/PROFILE GET Error]:', err);
    return NextResponse.json(
      { success: false, error: 'A temporary error occurred while retrieving profile.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/user/profile
 * Updates the profile, location, travel style, and preferred destinations
 * for the authenticated user with atomic database and durable disk updates.
 */
export async function PATCH(req: NextRequest) {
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
        { success: false, error: 'Account is suspended. Please connect to support.', isSuspended: true },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { fullName, location, travelStyle, preferredDestinations, preferredLanguage } = body;

    const sanitizedFullName = typeof fullName === 'string' && fullName.trim() ? fullName.trim() : undefined;
    const sanitizedLocation = typeof location === 'string' ? location.trim() : undefined;
    const sanitizedStyle = typeof travelStyle === 'string' && travelStyle.trim() ? travelStyle.trim() : undefined;
    const sanitizedLang = typeof preferredLanguage === 'string' && preferredLanguage.trim() ? preferredLanguage.trim() : undefined;

    const cleanDestinations: string[] | undefined = Array.isArray(preferredDestinations)
      ? Array.from(new Set(preferredDestinations.map((d: any) => String(d).trim()).filter(Boolean)))
      : undefined;

    // 1. Persist the canonical profile fields in Supabase; never report success on a failed write.
    try {
      const adminClient = createAdminClient();
      const updateData: Record<string, any> = {
        id: user.id,
        email: user.email,
        updated_at: new Date().toISOString(),
      };
      if (sanitizedFullName !== undefined) updateData.full_name = sanitizedFullName;
      if (sanitizedLocation !== undefined) updateData.location = sanitizedLocation;
      if (sanitizedStyle !== undefined) updateData.travel_style = sanitizedStyle;
      if (cleanDestinations !== undefined) updateData.preferred_destinations = cleanDestinations;
      if (sanitizedLang !== undefined) updateData.preferred_language = sanitizedLang;

      const { error: profileWriteError } = await adminClient.from('profiles').upsert(updateData, { onConflict: 'id' });
      if (profileWriteError) {
        console.error('[Profile PATCH DB Write Error]:', profileWriteError);
        return NextResponse.json({ success: false, error: 'Profile could not be saved. Please try again.' }, { status: 500 });
      }

      // Update Supabase Auth user metadata for direct auth persistence
      const metadataUpdates: Record<string, any> = {};
      if (sanitizedFullName !== undefined) metadataUpdates.full_name = sanitizedFullName;
      if (sanitizedLocation !== undefined) metadataUpdates.location = sanitizedLocation;
      if (sanitizedStyle !== undefined) metadataUpdates.travelStyle = sanitizedStyle;
      if (cleanDestinations !== undefined) metadataUpdates.preferredDestinations = cleanDestinations;
      if (sanitizedLang !== undefined) metadataUpdates.preferredLanguage = sanitizedLang;

      if (Object.keys(metadataUpdates).length > 0) {
        const { error: metadataError } = await adminClient.auth.admin.updateUserById(user.id, {
          user_metadata: { ...(user.user_metadata || {}), ...metadataUpdates },
        });
        if (metadataError) console.warn('[Profile metadata sync warning]:', metadataError);
      }
    } catch (dbErr) {
      console.error('[Profile PATCH DB Update Error]:', dbErr);
      return NextResponse.json({ success: false, error: 'Profile could not be saved because durable storage is unavailable.' }, { status: 500 });
    }

    // 2. Persist to explicit preferences engine
    if (cleanDestinations !== undefined || sanitizedStyle !== undefined) {
      updateExplicitUserPreferences(user.id, {
        ...(cleanDestinations !== undefined ? { preferredDestinations: cleanDestinations } : {}),
        ...(sanitizedStyle !== undefined ? { travelStyle: sanitizedStyle } : {}),
      });
    }

    // 3. Persist to durable disk storage
    const profileToSave: Record<string, any> = {
      id: user.id,
      email: user.email,
    };
    if (sanitizedFullName !== undefined) profileToSave.fullName = sanitizedFullName;
    if (sanitizedLocation !== undefined) profileToSave.location = sanitizedLocation;
    if (sanitizedStyle !== undefined) profileToSave.travelStyle = sanitizedStyle;
    if (cleanDestinations !== undefined) profileToSave.preferredDestinations = cleanDestinations;
    if (sanitizedLang !== undefined) profileToSave.preferredLanguage = sanitizedLang;

    saveDiskProfile(user.id, profileToSave);

    const updatedDisk = loadDiskProfile(user.id);
    const updatedExplicit = getExplicitUserPreferences(user.id);

    return NextResponse.json({
      success: true,
      profile: {
        id: user.id,
        email: user.email,
        fullName: sanitizedFullName || updatedDisk?.fullName || user.user_metadata?.full_name || 'Traveler',
        location: sanitizedLocation ?? (updatedDisk?.location || 'Not set'),
        travelStyle: sanitizedStyle || updatedDisk?.travelStyle || 'Family Focused',
        preferredDestinations: cleanDestinations ?? (updatedExplicit.preferredDestinations || []),
        preferredLanguage: sanitizedLang || updatedDisk?.preferredLanguage || 'en',
      },
    });
  } catch (err: any) {
    console.error('[API/USER/PROFILE PATCH Error]:', err);
    return NextResponse.json(
      { success: false, error: 'A temporary error occurred while updating profile.' },
      { status: 500 }
    );
  }
}
