export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth } from '@/lib/operations/admin-auth';
import {
  createIncident,
  transitionIncident,
  getIncidents,
  generatePostMortem,
} from '@/lib/operations/incident-manager';
import { IncidentSeverity, IncidentStatus } from '@/lib/operations/types';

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
    const status = searchParams.get('status') as IncidentStatus | undefined;
    const severity = searchParams.get('severity') as IncidentSeverity | undefined;
    const postMortemId = searchParams.get('postMortemId');

    if (postMortemId) {
      const markdown = generatePostMortem(postMortemId);
      return NextResponse.json({ success: true, postMortemMarkdown: markdown });
    }

    const incidents = getIncidents({ status, severity });
    return NextResponse.json({ success: true, incidents });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Incident list error' },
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
    if (!body.title || !body.severity || !body.affectedSubsystem) {
      return NextResponse.json(
        { success: false, error: 'Missing required incident fields: title, severity, affectedSubsystem.' },
        { status: 400 }
      );
    }

    const incident = await createIncident(body);
    return NextResponse.json({ success: true, incident }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Incident creation error' },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const isAuthorized = await checkAdminAuth(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized. Admin credentials required.' },
      { status: 401 }
    );
  }

  try {
    const body = await req.json();
    if (!body.incidentId || !body.targetStatus) {
      return NextResponse.json(
        { success: false, error: 'Missing incidentId or targetStatus.' },
        { status: 400 }
      );
    }

    const updated = await transitionIncident(body);
    return NextResponse.json({ success: true, incident: updated });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Incident transition error' },
      { status: 400 }
    );
  }
}
