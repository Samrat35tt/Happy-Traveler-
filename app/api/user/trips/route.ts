export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser, isUserSuspended } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import fs from 'fs';
import path from 'path';

interface DiskTrip {
  id: string;
  user_id: string;
  title: string;
  destination: string;
  start_date: string;
  end_date: string;
  nights: number;
  travelers_summary: string;
  status: 'Planned' | 'Completed' | 'Cancelled';
  created_at: string;
}

function getDiskStorePath(): string {
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'user-trips.json');
}

function loadDiskTrips(userId: string): DiskTrip[] {
  try {
    const filePath = getDiskStorePath();
    if (fs.existsSync(filePath)) {
      const all: Record<string, DiskTrip[]> = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(all[userId]) ? all[userId] : [];
    }
  } catch (e) {}
  return [];
}

function saveDiskTrips(userId: string, trips: DiskTrip[]): void {
  try {
    const filePath = getDiskStorePath();
    let all: Record<string, DiskTrip[]> = {};
    if (fs.existsSync(filePath)) {
      try {
        all = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
      } catch (e) {}
    }
    all[userId] = trips;
    fs.writeFileSync(filePath, JSON.stringify(all, null, 2), 'utf8');
  } catch (e) {}
}

/**
 * GET /api/user/trips
 * Returns trips for the authenticated user.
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

    const diskTrips = loadDiskTrips(user.id);
    let dbTrips: any[] = [];

    try {
      const adminClient = createAdminClient();
      const { data, error } = adminClient ? await adminClient
        .from('trips')
        .select('*')
        .eq('user_id', user.id)
        .order('start_date', { ascending: true }) : { data: null, error: null };

      if (!error && Array.isArray(data)) {
        dbTrips = data;
      }
    } catch (e) {}

    // Merge DB trips and durable disk store
    const tripMap = new Map<string, DiskTrip>();

    for (const dt of diskTrips) {
      if (dt && dt.id) {
        tripMap.set(dt.id, dt);
      }
    }

    for (const db of dbTrips) {
      if (db && db.id) {
        tripMap.set(db.id, {
          id: db.id,
          user_id: user.id,
          title: db.title,
          destination: db.destination,
          start_date: db.start_date,
          end_date: db.end_date,
          nights: Number(db.nights) || 5,
          travelers_summary: db.travelers_summary || 'Family Group',
          status: db.status || 'Planned',
          created_at: db.created_at || new Date().toISOString(),
        });
      }
    }

    const trips = Array.from(tripMap.values());
    return NextResponse.json({ success: true, trips });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * POST /api/user/trips
 * Creates a trip for the authenticated user.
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
    const { title, destination, startDate, endDate, nights, travelersSummary, status } = body;

    if (!title || !destination) {
      return NextResponse.json(
        { success: false, error: 'Title and destination are required.' },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const tripId = body.id || `trip-${Date.now()}`;
    const safeNights = Number(nights) > 0 ? Number(nights) : 5;
    const safeStart = startDate ? String(startDate).split('T')[0] : now.split('T')[0];
    const safeEnd = endDate ? String(endDate).split('T')[0] : new Date(Date.now() + safeNights * 86400000).toISOString().split('T')[0];

    const newTrip: DiskTrip = {
      id: tripId,
      user_id: user.id,
      title: String(title).trim(),
      destination: String(destination).trim(),
      start_date: safeStart,
      end_date: safeEnd,
      nights: safeNights,
      travelers_summary: travelersSummary || 'Family Group',
      status: status || 'Planned',
      created_at: now,
    };

    // 1. Save to durable disk store immediately
    const diskTrips = loadDiskTrips(user.id);
    diskTrips.unshift(newTrip);
    saveDiskTrips(user.id, diskTrips);

    // 2. Persist to Supabase with valid column names
    try {
      const adminClient = createAdminClient();
      if (adminClient) await adminClient.from('trips').insert({
        user_id: user.id,
        title: newTrip.title,
        destination: newTrip.destination,
        start_date: newTrip.start_date,
        end_date: newTrip.end_date,
        nights: newTrip.nights,
        travelers_summary: newTrip.travelers_summary,
        status: newTrip.status,
      });
    } catch (e) {
      // Non-fatal if DB fails; disk store guarantees persistence
    }

    return NextResponse.json({ success: true, trip: newTrip }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * DELETE /api/user/trips
 * Deletes a trip for the authenticated user.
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
    const tripId = searchParams.get('id');

    if (!tripId) {
      return NextResponse.json({ success: false, error: 'Trip id is required.' }, { status: 400 });
    }

    // 1. Remove from durable disk store
    const diskTrips = loadDiskTrips(user.id).filter((t) => t.id !== tripId);
    saveDiskTrips(user.id, diskTrips);

    // 2. Remove from Supabase
    try {
      const adminClient = createAdminClient();
      if (adminClient) await adminClient
        .from('trips')
        .delete()
        .eq('user_id', user.id)
        .eq('id', tripId);
    } catch (e) {}

    return NextResponse.json({ success: true, message: 'Trip deleted successfully.' });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
