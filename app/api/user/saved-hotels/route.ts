export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { getActiveHotelsRegistry } from '@/lib/engine/hotel-registry';

function unavailableStorage() {
  return NextResponse.json(
    { success: false, error: 'Durable storage is unavailable. Please try again shortly.' },
    { status: 503 }
  );
}

/**
 * Ensures the hotel record exists so saved_hotels.hotel_id can satisfy its FK.
 * Errors are deliberately propagated; a save must never report success if the
 * referenced hotel could not be persisted.
 */
async function ensureHotelExistsInDb(hotelId: string, admin: any, suppliedHotel: any) {
  const { data: existing, error: lookupError } = await admin
    .from('hotels')
    .select('id')
    .eq('id', hotelId)
    .maybeSingle();

  if (lookupError) throw lookupError;
  if (existing) return;

  const registryHotel = getActiveHotelsRegistry().find((hotel) => hotel.id === hotelId);
  const source = registryHotel || suppliedHotel;
  const name = typeof source?.name === 'string' ? source.name.trim() : '';
  const destination = typeof source?.destination === 'string'
    ? source.destination.trim()
    : typeof source?.location === 'string' ? source.location.trim() : '';
  const location = typeof source?.location === 'string' ? source.location.trim() : destination;

  if (!name || !destination || !location) {
    throw new Error('Hotel details are unavailable; cannot create a durable hotel record.');
  }

  const { error: insertError } = await admin.from('hotels').insert({
    id: hotelId,
    name,
    destination,
    location,
    category: source?.category || 'Resort',
    status: 'Active',
    starting_price: Number(source?.starting_price) || 0,
    rating: Number(source?.rating) || 4.5,
    kids_club_age_range: source?.kids_club_age_range || null,
    infant_care_status: source?.infant_care_status || null,
    connecting_rooms_status: source?.connecting_rooms_status || null,
  });

  // A concurrent request may have inserted the same hotel after our lookup.
  if (insertError?.code === '23505') {
    const { data: racedRecord, error: racedLookupError } = await admin
      .from('hotels')
      .select('id')
      .eq('id', hotelId)
      .maybeSingle();
    if (!racedLookupError && racedRecord) return;
  }

  if (insertError) throw insertError;
}

/** GET /api/user/saved-hotels */
export async function GET(req: NextRequest) {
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

    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return unavailableStorage();
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('saved_hotels')
      .select('*, hotels(*)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[API/USER/SAVED-HOTELS GET DB error]:', error);
      return NextResponse.json(
        { success: false, error: 'Unable to retrieve saved hotels from durable storage.' },
        { status: 500 }
      );
    }

    const registryHotels = getActiveHotelsRegistry();
    const savedHotels = (data || []).map((item: any) => ({
      ...item,
      hotels: item.hotels || registryHotels.find((hotel) => hotel.id === item.hotel_id) || null,
    }));

    return NextResponse.json({ success: true, savedHotels });
  } catch (err: any) {
    console.error('[API/USER/SAVED-HOTELS GET Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve saved hotels.' },
      { status: 500 }
    );
  }
}

/** POST /api/user/saved-hotels */
export async function POST(req: NextRequest) {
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

    const body = await req.json();
    const { hotelId, notes, hotelData } = body || {};
    if (!hotelId || typeof hotelId !== 'string' || !hotelId.trim()) {
      return NextResponse.json({ success: false, error: 'hotelId is required.' }, { status: 400 });
    }
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return unavailableStorage();

    const admin = createAdminClient();
    await ensureHotelExistsInDb(hotelId, admin, hotelData);

    const { data, error } = await admin
      .from('saved_hotels')
      .upsert(
        {
          user_id: user.id,
          hotel_id: hotelId,
          notes: typeof notes === 'string' ? notes : null,
        },
        { onConflict: 'user_id,hotel_id' }
      )
      .select('*, hotels(*)')
      .single();

    if (error || !data) {
      console.error('[API/USER/SAVED-HOTELS POST DB error]:', error);
      return NextResponse.json(
        { success: false, error: 'Unable to save this hotel to durable storage.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, saved: data });
  } catch (err: any) {
    console.error('[API/USER/SAVED-HOTELS POST Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to save hotel. Please verify the hotel details and try again.' },
      { status: 500 }
    );
  }
}

/** DELETE /api/user/saved-hotels */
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

    const hotelId = req.nextUrl.searchParams.get('hotelId');
    if (!hotelId) {
      return NextResponse.json({ success: false, error: 'hotelId is required.' }, { status: 400 });
    }
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return unavailableStorage();

    const admin = createAdminClient();
    const { error } = await admin
      .from('saved_hotels')
      .delete()
      .eq('user_id', user.id)
      .eq('hotel_id', hotelId);

    if (error) {
      console.error('[API/USER/SAVED-HOTELS DELETE DB error]:', error);
      return NextResponse.json(
        { success: false, error: 'Unable to remove this hotel from durable storage.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, message: 'Hotel removed from saved list.' });
  } catch (err: any) {
    console.error('[API/USER/SAVED-HOTELS DELETE Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to remove saved hotel.' },
      { status: 500 }
    );
  }
}
