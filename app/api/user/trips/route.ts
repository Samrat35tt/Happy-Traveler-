export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';

function unavailableStorage() {
  return NextResponse.json(
    { success: false, error: 'Durable storage is unavailable. Please try again shortly.' },
    { status: 503 }
  );
}

function toDateOnly(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString().slice(0, 10);
}

function nightsBetween(start: string, end: string): number {
  const startMs = Date.parse(`${start}T00:00:00.000Z`);
  const endMs = Date.parse(`${end}T00:00:00.000Z`);
  return Math.max(1, Math.round((endMs - startMs) / 86400000));
}

/** GET /api/user/trips */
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
      .from('trips')
      .select('*')
      .eq('user_id', user.id)
      .order('start_date', { ascending: true });

    if (error) {
      console.error('[API/USER/TRIPS GET DB error]:', error);
      return NextResponse.json(
        { success: false, error: 'Unable to retrieve trips from durable storage.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, trips: data || [] });
  } catch (err: any) {
    console.error('[API/USER/TRIPS GET Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve trips.' },
      { status: 500 }
    );
  }
}

/** POST /api/user/trips */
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
    const { title, destination, startDate, endDate, nights, travelersSummary, status } = body || {};
    if (typeof title !== 'string' || !title.trim() || typeof destination !== 'string' || !destination.trim()) {
      return NextResponse.json(
        { success: false, error: 'Title and destination are required.' },
        { status: 400 }
      );
    }
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return unavailableStorage();

    const today = new Date().toISOString().slice(0, 10);
    const safeStart = toDateOnly(startDate, today);
    const fallbackNights = Number(nights) > 0 ? Math.floor(Number(nights)) : 5;
    const fallbackEnd = new Date(Date.parse(`${safeStart}T00:00:00.000Z`) + fallbackNights * 86400000)
      .toISOString().slice(0, 10);
    const safeEnd = toDateOnly(endDate, fallbackEnd);
    if (safeEnd <= safeStart) {
      return NextResponse.json(
        { success: false, error: 'End date must be after start date.' },
        { status: 400 }
      );
    }

    const dateDerivedNights = nightsBetween(safeStart, safeEnd);
    const safeNights = Number(nights) > 0
      ? Math.floor(Number(nights))
      : dateDerivedNights;

    const admin = createAdminClient();
    const { data, error } = await admin
      .from('trips')
      .insert({
        user_id: user.id,
        title: title.trim(),
        destination: destination.trim(),
        start_date: safeStart,
        end_date: safeEnd,
        nights: safeNights,
        travelers_summary: typeof travelersSummary === 'string' ? travelersSummary : 'Family Group',
        status: ['Planned', 'Completed', 'Cancelled'].includes(status) ? status : 'Planned',
      })
      .select('*')
      .single();

    if (error || !data) {
      console.error('[API/USER/TRIPS POST DB error]:', error);
      return NextResponse.json(
        { success: false, error: 'Unable to create trip in durable storage.' },
        { status: 500 }
      );
    }

    // Return the database UUID, not a separate ephemeral client-generated ID.
    return NextResponse.json({ success: true, trip: data }, { status: 201 });
  } catch (err: any) {
    console.error('[API/USER/TRIPS POST Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to create trip.' },
      { status: 500 }
    );
  }
}

/** DELETE /api/user/trips */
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

    const tripId = req.nextUrl.searchParams.get('id');
    if (!tripId) {
      return NextResponse.json({ success: false, error: 'Trip id is required.' }, { status: 400 });
    }
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return unavailableStorage();

    const admin = createAdminClient();
    const { error } = await admin
      .from('trips')
      .delete()
      .eq('user_id', user.id)
      .eq('id', tripId);

    if (error) {
      console.error('[API/USER/TRIPS DELETE DB error]:', error);
      return NextResponse.json(
        { success: false, error: 'Unable to delete trip from durable storage.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, message: 'Trip deleted successfully.' });
  } catch (err: any) {
    console.error('[API/USER/TRIPS DELETE Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to delete trip.' },
      { status: 500 }
    );
  }
}
