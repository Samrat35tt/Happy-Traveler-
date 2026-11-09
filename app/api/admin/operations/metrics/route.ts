export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth } from '@/lib/operations/admin-auth';
import {
  getSystemHealthMetrics,
  captureMetricsSnapshot,
  getInMemoryMetricsSnapshots,
} from '@/lib/operations/observability-service';

export async function GET(req: NextRequest) {
  const isAuthorized = await checkAdminAuth(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized. Admin credentials required.' },
      { status: 401 }
    );
  }

  try {
    const health = getSystemHealthMetrics();
    const snapshots = getInMemoryMetricsSnapshots();

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      health,
      snapshots: snapshots.slice(-20),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Metrics retrieval error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const isAuthorized = await checkAdminAuth(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized. Admin credentials required.' },
      { status: 401 }
    );
  }

  try {
    const snapshot = await captureMetricsSnapshot();
    return NextResponse.json({
      success: true,
      snapshot,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Snapshot capture error' },
      { status: 500 }
    );
  }
}
