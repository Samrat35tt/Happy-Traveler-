export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireResearchAdmin } from '@/lib/hotels/research-admin-auth';
import {
  validateHotelEvidenceDraft,
  type ResearchTaskPriority,
  type ResearchTaskStatus,
} from '@/lib/hotels/verification-domain';

const TASK_STATUSES: ResearchTaskStatus[] = ['OPEN', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED'];
const TASK_PRIORITIES: ResearchTaskPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const MAX_PAGE_SIZE = 100;

function badRequest(message: string, details?: string[]) {
  return NextResponse.json({ success: false, error: message, ...(details ? { details } : {}) }, { status: 400 });
}

function validDateOrNull(value: unknown): value is string | null | undefined {
  return value === undefined || value === null ||
    (typeof value === 'string' && !Number.isNaN(Date.parse(value)));
}

export async function GET(req: NextRequest) {
  const identity = await requireResearchAdmin();
  if (!identity) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

  const params = req.nextUrl.searchParams;
  const resource = params.get('resource') || 'tasks';
  const hotelId = params.get('hotel_id');
  const attributeKey = params.get('attribute_key');
  const requestedLimit = Number(params.get('limit') || 50);
  const requestedOffset = Number(params.get('offset') || 0);
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), MAX_PAGE_SIZE) : 50;
  const offset = Number.isInteger(requestedOffset) ? Math.min(Math.max(requestedOffset, 0), 1000000) : 0;
  const tables: Record<string, string> = {
    tasks: 'hotel_research_tasks',
    evidence: 'hotel_evidence',
    verifications: 'hotel_attribute_verifications',
    history: 'hotel_verification_history',
  };
  const table = tables[resource];
  if (!table) return badRequest('resource must be tasks, evidence, verifications, or history.');

  try {
    const supabase = createAdminClient();
    let query = supabase.from(table).select('*');
    if (hotelId) query = query.eq('hotel_id', hotelId);
    if (attributeKey) query = query.eq('attribute_key', attributeKey);

    // Offset pagination requires a total ordering. Timestamp columns can tie,
    // so append a unique/stable key before applying the requested range.
    if (resource === 'tasks') {
      const status = params.get('status');
      const priority = params.get('priority');
      if (status) {
        if (!TASK_STATUSES.includes(status as ResearchTaskStatus)) return badRequest('Invalid task status filter.');
        query = query.eq('status', status);
      }
      if (priority) {
        if (!TASK_PRIORITIES.includes(priority as ResearchTaskPriority)) return badRequest('Invalid task priority filter.');
        query = query.eq('priority', priority);
      }
      query = query.order('created_at', { ascending: false }).order('id', { ascending: true });
    } else if (resource === 'evidence') {
      query = query.order('retrieved_at', { ascending: false }).order('id', { ascending: true });
    } else if (resource === 'history') {
      query = query.order('decided_at', { ascending: false }).order('id', { ascending: true });
    } else {
      query = query.order('updated_at', { ascending: false })
        .order('hotel_id', { ascending: true })
        .order('attribute_key', { ascending: true });
    }

    query = query.range(offset, offset + limit - 1);
    const { data, error } = await query;
    if (error) {
      console.error('[research GET]', error.message);
      return NextResponse.json({ success: false, error: 'Unable to load research records.' }, { status: 500 });
    }
    const records = data || [];
    return NextResponse.json({
      success: true,
      resource,
      records,
      limit,
      offset,
      nextOffset: records.length === limit ? offset + limit : null,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[research GET]', error);
    return NextResponse.json({ success: false, error: 'Unable to load research records.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const identity = await requireResearchAdmin();
  if (!identity) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return badRequest('Request body must be valid JSON.'); }

  const supabase = createAdminClient();

  if (body.action === 'create_evidence') {
    const validation = validateHotelEvidenceDraft(body.evidence);
    if (!validation.valid || !validation.value) return badRequest('Evidence validation failed.', validation.errors);
    const evidence = validation.value;
    const { data, error } = await supabase.from('hotel_evidence').insert({
      hotel_id: evidence.hotelId,
      attribute_key: evidence.attributeKey,
      claim_value: evidence.claimValue,
      source_type: evidence.sourceType,
      source_url: evidence.sourceUrl,
      source_name: evidence.sourceName,
      source_published_at: evidence.sourcePublishedAt,
      excerpt_or_observation: evidence.excerptOrObservation,
      evidence_status: evidence.evidenceStatus,
      confidence_score: evidence.confidenceScore,
      created_by: identity.userId,
    }).select('*').single();

    if (error) {
      console.error('[research create evidence]', error.message);
      return NextResponse.json({ success: false, error: 'Unable to save evidence. Confirm the hotel and schema are available.' }, { status: 500 });
    }
    return NextResponse.json({ success: true, evidence: data }, { status: 201 });
  }

  if (body.action === 'decide_verification') {
    const hotelId = typeof body.hotelId === 'string' ? body.hotelId.trim() : '';
    const attributeKey = typeof body.attributeKey === 'string' ? body.attributeKey.trim() : '';
    const status = typeof body.status === 'string' ? body.status : '';
    const rationale = typeof body.rationale === 'string' ? body.rationale.trim() : '';
    const method = body.method == null ? null : typeof body.method === 'string' ? body.method.trim() : undefined;
    const evidenceIds = body.evidenceIds === undefined ? [] : body.evidenceIds;
    const nextReviewAt = body.nextReviewAt === undefined ? null : body.nextReviewAt;
    const verificationStatuses = ['UNVERIFIED', 'IN_RESEARCH', 'PENDING_REVIEW', 'VERIFIED', 'CONFLICT', 'EXPIRED', 'REJECTED'];

    if (!hotelId || !attributeKey || !rationale) {
      return badRequest('hotelId, attributeKey, and rationale are required.');
    }
    if (!verificationStatuses.includes(status)) return badRequest('Invalid verification status.');
    if (method === undefined) return badRequest('method must be a string or null.');
    if (!Array.isArray(evidenceIds) || evidenceIds.some((value) =>
      typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    )) {
      return badRequest('evidenceIds must be an array of UUIDs.');
    }
    if (!validDateOrNull(nextReviewAt)) return badRequest('nextReviewAt must be a valid date or null.');

    const { data, error } = await supabase.rpc('record_hotel_verification_decision', {
      p_hotel_id: hotelId,
      p_attribute_key: attributeKey,
      p_new_status: status,
      p_reviewer_id: identity.userId,
      p_reviewer_email: identity.email,
      p_verification_method: method,
      p_decision_rationale: rationale,
      p_evidence_ids: evidenceIds,
      p_next_review_at: nextReviewAt,
    });

    if (error) {
      console.error('[research verification decision]', error.message);
      return NextResponse.json(
        { success: false, error: error.message.includes('requires') || error.message.includes('prevents') || error.message.includes('must exist')
          ? error.message
          : 'Unable to record verification decision.' },
        { status: 400 }
      );
    }
    return NextResponse.json({ success: true, historyId: data }, { status: 201 });
  }

  if (body.action === 'create_task') {
    const hotelId = typeof body.hotelId === 'string' ? body.hotelId.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const attributeKey = body.attributeKey == null ? null :
      typeof body.attributeKey === 'string' ? body.attributeKey.trim() : undefined;
    const priority = body.priority === undefined ? 'NORMAL' : body.priority;
    const dueAt = body.dueAt === undefined ? null : body.dueAt;
    const assignedTo = body.assignedTo === undefined || body.assignedTo === null ? null :
      typeof body.assignedTo === 'string' ? body.assignedTo : undefined;

    if (!hotelId || !reason) return badRequest('hotelId and reason are required.');
    if (attributeKey === undefined || (attributeKey !== null && !attributeKey)) return badRequest('attributeKey must be a non-empty string or null.');
    if (!TASK_PRIORITIES.includes(priority as ResearchTaskPriority)) return badRequest('Invalid task priority.');
    if (!validDateOrNull(dueAt)) return badRequest('dueAt must be a valid date or null.');
    if (assignedTo === undefined) return badRequest('assignedTo must be a user ID or null.');

    const { data, error } = await supabase.from('hotel_research_tasks').insert({
      hotel_id: hotelId,
      attribute_key: attributeKey,
      reason,
      priority,
      due_at: dueAt,
      assigned_to: assignedTo,
      created_by: identity.userId,
    }).select('*').single();

    if (error) {
      console.error('[research create task]', error.message);
      return NextResponse.json({ success: false, error: 'Unable to create task. Confirm the hotel and schema are available.' }, { status: 500 });
    }
    return NextResponse.json({ success: true, task: data }, { status: 201 });
  }

  return badRequest('Unsupported action. Use create_evidence or create_task.');
}

export async function PATCH(req: NextRequest) {
  const identity = await requireResearchAdmin();
  if (!identity) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return badRequest('Request body must be valid JSON.'); }
  if (body.action !== 'update_task') return badRequest('Unsupported action. Use update_task.');

  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!id) return badRequest('Task id is required.');

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.status !== undefined) {
    if (!TASK_STATUSES.includes(body.status as ResearchTaskStatus)) return badRequest('Invalid task status.');
    updates.status = body.status;
    updates.completed_at = body.status === 'COMPLETED' ? new Date().toISOString() : null;
  }
  if (body.priority !== undefined) {
    if (!TASK_PRIORITIES.includes(body.priority as ResearchTaskPriority)) return badRequest('Invalid task priority.');
    updates.priority = body.priority;
  }
  if (body.assignedTo !== undefined) {
    if (body.assignedTo !== null && typeof body.assignedTo !== 'string') return badRequest('assignedTo must be a user ID or null.');
    updates.assigned_to = body.assignedTo;
  }
  if (body.dueAt !== undefined) {
    if (!validDateOrNull(body.dueAt)) return badRequest('dueAt must be a valid date or null.');
    updates.due_at = body.dueAt;
  }
  if (body.completionNotes !== undefined) {
    if (body.completionNotes !== null && typeof body.completionNotes !== 'string') return badRequest('completionNotes must be a string or null.');
    updates.completion_notes = body.completionNotes;
  }
  if (Object.keys(updates).length === 1) return badRequest('No task fields supplied to update.');

  const supabase = createAdminClient();
  const { data, error } = await supabase.from('hotel_research_tasks')
    .update(updates).eq('id', id).select('*').maybeSingle();

  if (error) {
    console.error('[research update task]', error.message);
    return NextResponse.json({ success: false, error: 'Unable to update research task.' }, { status: 500 });
  }
  if (!data) return NextResponse.json({ success: false, error: 'Research task not found.' }, { status: 404 });
  return NextResponse.json({ success: true, task: data });
}
