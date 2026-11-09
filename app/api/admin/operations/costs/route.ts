export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth } from '@/lib/operations/admin-auth';
import {
  getCostTrackingSummary,
  recordCost,
} from '@/lib/operations/cost-intelligence-service';

export async function GET(req: NextRequest) {
  const isAuthorized = await checkAdminAuth(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized. Admin credentials required.' },
      { status: 401 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const days = parseInt(searchParams.get('days') || '30', 10);
    const summary = getCostTrackingSummary(days);

    return NextResponse.json({ success: true, summary });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Cost summary error' },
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
    const body = await req.json();
    if (!body.serviceName || !body.usageType || body.costUsd === undefined || !body.costNature) {
      return NextResponse.json(
        { success: false, error: 'Missing required cost fields: serviceName, usageType, costUsd, costNature.' },
        { status: 400 }
      );
    }

    const record = await recordCost(body);
    return NextResponse.json({ success: true, record }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Cost record creation error' },
      { status: 400 }
    );
  }
}
