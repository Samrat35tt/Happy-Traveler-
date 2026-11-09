export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth } from '@/lib/operations/admin-auth';
import {
  createSupportTicket,
  updateSupportTicket,
  getSupportTickets,
} from '@/lib/operations/support-service';
import { TicketPriority, TicketStatus } from '@/lib/operations/types';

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
    const status = searchParams.get('status') as TicketStatus | undefined;
    const priority = searchParams.get('priority') as TicketPriority | undefined;

    const tickets = getSupportTickets({ status, priority });
    return NextResponse.json({ success: true, tickets });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Support ticket retrieval error' },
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
    if (!body.category || !body.priority || !body.subject || !body.description) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields: category, priority, subject, description.' },
        { status: 400 }
      );
    }

    const ticket = await createSupportTicket(body);
    return NextResponse.json({ success: true, ticket }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Support ticket creation error' },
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
    if (!body.ticketId) {
      return NextResponse.json(
        { success: false, error: 'Missing ticketId.' },
        { status: 400 }
      );
    }

    const updated = await updateSupportTicket(body.ticketId, body);
    return NextResponse.json({ success: true, ticket: updated });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Support ticket update error' },
      { status: 400 }
    );
  }
}
