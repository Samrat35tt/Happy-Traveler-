export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { getActiveHotelsRegistry } from '@/lib/engine/hotel-registry';
import fs from 'fs';
import path from 'path';

interface DiskSavedHotel {
  id: string;
  user_id: string;
  hotel_id: string;
  notes?: string;
  hotel_data?: any;
  created_at: string;
}

function getDiskStorePath(): string {
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'user-saved-hotels.json');
}

function loadDiskSavedHotels(userId: string): DiskSavedHotel[] {
  try {
    const filePath = getDiskStorePath();
    if (fs.existsSync(filePath)) {
      const all: Record<string, DiskSavedHotel[]> = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(all[userId]) ? all[userId] : [];
    }
  } catch (e) {}
  return [];
}

function saveDiskSavedHotels(userId: string, items: DiskSavedHotel[]): void {
  try {
    const filePath = getDiskStorePath();
    let all: Record<string, DiskSavedHotel[]> = {};
    if (fs.existsSync(filePath)) {
      try {
        all = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
      } catch (e) {}
    }
    all[userId] = items;
    fs.writeFileSync(filePath, JSON.stringify(all, null, 2), 'utf8');
  } catch (e) {}
}

/**
 * Ensures the hotel record exists in public.hotels table in Supabase
 * so foreign key constraint public.saved_hotels.hotel_id -> public.hotels.id is satisfied.
 */
async function ensureHotelExistsInDb(hotelId: string, supabaseAdmin: any): Promise<void> {
  try {
    const { data: existing } = await supabaseAdmin
      .from('hotels')
      .select('id')
      .eq('id', hotelId)
      .maybeSingle();

    if (!existing) {
      const registryHotels = getActiveHotelsRegistry();
      const found = registryHotels.find((h) => h.id === hotelId);
      const name = found?.name || `Hotel ${hotelId}`;
      const destination = found?.destination || found?.location || 'Orlando, FL';

      await supabaseAdmin.from('hotels').insert({
        id: hotelId,
        name,
        destination,
        location: found?.location || destination,
        category: found?.category || 'Resort',
        status: 'Active',
        starting_price: found?.starting_price || 350,
        rating: found?.rating || 4.7,
        kids_club_age_range: found?.kids_club_age_range || null,
        infant_care_status: found?.infant_care_status || null,
        connecting_rooms_status: found?.connecting_rooms_status || null,
      });
    }
  } catch (e) {
    // Non-fatal if DB insert fails
  }
}

/**
 * GET /api/user/saved-hotels
 * Returns saved hotels for the authenticated user.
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

    const registryHotels = getActiveHotelsRegistry();
    const diskItems = loadDiskSavedHotels(user.id);

    let dbItems: any[] = [];
    try {
      const adminClient = createAdminClient();
      const { data, error } = adminClient ? await adminClient
        .from('saved_hotels')
        .select('*, hotels(*)')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }) : { data: null, error: null };

      if (!error && Array.isArray(data)) {
        dbItems = data;
      }
    } catch (e) {}

    // Merge DB records and durable disk store
    const itemMap = new Map<string, any>();

    for (const d of diskItems) {
      if (d && d.hotel_id) {
        const foundHotel = registryHotels.find((h) => h.id === d.hotel_id);
        itemMap.set(d.hotel_id, {
          id: d.id,
          hotel_id: d.hotel_id,
          user_id: user.id,
          notes: d.notes,
          created_at: d.created_at,
          hotels: foundHotel || d.hotel_data || null,
        });
      }
    }

    for (const db of dbItems) {
      if (db && db.hotel_id) {
        const foundHotel = registryHotels.find((h) => h.id === db.hotel_id);
        itemMap.set(db.hotel_id, {
          id: db.id,
          hotel_id: db.hotel_id,
          user_id: user.id,
          notes: db.notes,
          created_at: db.created_at,
          hotels: db.hotels || foundHotel || null,
        });
      }
    }

    const savedHotels = Array.from(itemMap.values());
    return NextResponse.json({ success: true, savedHotels });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * POST /api/user/saved-hotels
 * Saves a hotel for the authenticated user.
 */
export async function POST(req: NextRequest) {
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

    const body = await req.json();
    const { hotelId, notes, hotelData } = body;

    if (!hotelId || typeof hotelId !== 'string') {
      return NextResponse.json({ success: false, error: 'hotelId is required.' }, { status: 400 });
    }

    const registryHotels = getActiveHotelsRegistry();
    const foundHotel = registryHotels.find((h) => h.id === hotelId) || hotelData;

    // 1. Save to durable disk store immediately
    const diskItems = loadDiskSavedHotels(user.id);
    const existingIndex = diskItems.findIndex((item) => item.hotel_id === hotelId);
    const savedEntry: DiskSavedHotel = {
      id: `saved-${Date.now()}`,
      user_id: user.id,
      hotel_id: hotelId,
      notes: notes || `Saved hotel: ${foundHotel?.name || hotelId}`,
      hotel_data: foundHotel || null,
      created_at: new Date().toISOString(),
    };

    if (existingIndex >= 0) {
      diskItems[existingIndex] = savedEntry;
    } else {
      diskItems.unshift(savedEntry);
    }
    saveDiskSavedHotels(user.id, diskItems);

    // 2. Persist to Supabase if available
    try {
      const adminClient = createAdminClient();
      await ensureHotelExistsInDb(hotelId, adminClient);

      if (adminClient) await adminClient.from('saved_hotels').upsert(
        {
          user_id: user.id,
          hotel_id: hotelId,
          notes: savedEntry.notes,
        },
        { onConflict: 'user_id,hotel_id' }
      );
    } catch (e) {
      // Disk store guarantees persistence if DB is unavailable
    }

    return NextResponse.json({ success: true, saved: savedEntry });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * DELETE /api/user/saved-hotels
 * Removes a saved hotel for the authenticated user.
 */
export async function DELETE(req: NextRequest) {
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

    const searchParams = req.nextUrl.searchParams;
    const hotelId = searchParams.get('hotelId');

    if (!hotelId) {
      return NextResponse.json({ success: false, error: 'hotelId is required.' }, { status: 400 });
    }

    // 1. Remove from durable disk store
    const diskItems = loadDiskSavedHotels(user.id).filter((item) => item.hotel_id !== hotelId);
    saveDiskSavedHotels(user.id, diskItems);

    // 2. Remove from Supabase
    try {
      const adminClient = createAdminClient();
      if (adminClient) await adminClient
        .from('saved_hotels')
        .delete()
        .eq('user_id', user.id)
        .eq('hotel_id', hotelId);
    } catch (e) {}

    return NextResponse.json({ success: true, message: 'Hotel removed from saved list.' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
