export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth } from '@/lib/operations/admin-auth';
import {
  getDisasterRecoveryReadiness,
  getDrillHistory,
  recordDisasterRecoveryDrill,
} from '@/lib/operations/disaster-recovery-service';

export async function GET(req: NextRequest) {
  const isAuthorized = await checkAdminAuth(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized. Admin credentials required.' },
      { status: 401 }
    );
  }

  try {
    const readiness = getDisasterRecoveryReadiness();
    const history = getDrillHistory();

    return NextResponse.json({
      success: true,
      readiness,
      history,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Disaster recovery audit error' },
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
    if (!body.drillType || !body.executedBy || body.rtoAchievedSeconds === undefined || body.rpoAchievedSeconds === undefined || !body.reportSummary) {
      return NextResponse.json(
        { success: false, error: 'Missing required drill fields: drillType, executedBy, rtoAchievedSeconds, rpoAchievedSeconds, reportSummary.' },
        { status: 400 }
      );
    }

    const drill = await recordDisasterRecoveryDrill(body);
    return NextResponse.json({ success: true, drill }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Drill logging error' },
      { status: 400 }
    );
  }
}
