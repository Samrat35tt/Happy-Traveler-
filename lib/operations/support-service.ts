/**
-- ==============================================================================
-- lib/operations/support-service.ts
-- Phase 11: Module 6 — Family Support & Escalation System
-- ==============================================================================
*/

import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  SupportTicket,
  TicketCreateInput,
  TicketPriority,
  TicketStatus,
} from './types';

// In-memory support tickets store
const inMemoryTickets: Map<string, SupportTicket> = new Map();

/**
 * PII Sanitization Patterns for Child & Sensitive Family Information
 */
const CHILD_NAME_PATTERNS = [
  /\b(?:(?:my|for|our|the)\s+)?(?:son|daughter|child|kid|baby|toddler|infant)\s+([A-Z][a-z]+)/gi,
  /\b(?:child(?:'s)?\s+name\s*[:=]\s*)([A-Z][a-z]+)/gi,
  /\b(?:kid(?:'s)?\s+name\s*[:=]\s*)([A-Z][a-z]+)/gi,
];

const PASSPORT_PATTERN = /\b[A-Z]{1,2}[0-9]{6,9}\b/g;
const SSN_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/g;
const CREDIT_CARD_PATTERN = /\b(?:\d{4}[ -]?){3}\d{4}\b/g;
const DOB_PATTERN = /\b(?:dob|date\s+of\s+birth|born)\s*[:=]?\s*\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\b/gi;

/**
 * Scrub sensitive child PII and identity documents from user-supplied text
 */
export function scrubChildPII(text: string): { scrubbedText: string; hadPII: boolean } {
  if (!text) return { scrubbedText: '', hadPII: false };

  let scrubbed = text;
  let hadPII = false;

  // Scrub credit card numbers
  if (CREDIT_CARD_PATTERN.test(scrubbed)) {
    scrubbed = scrubbed.replace(CREDIT_CARD_PATTERN, '[REDACTED_PAYMENT_CARD]');
    hadPII = true;
  }

  // Scrub SSN
  if (SSN_PATTERN.test(scrubbed)) {
    scrubbed = scrubbed.replace(SSN_PATTERN, '[REDACTED_GOV_ID]');
    hadPII = true;
  }

  // Scrub Passport
  if (PASSPORT_PATTERN.test(scrubbed)) {
    scrubbed = scrubbed.replace(PASSPORT_PATTERN, '[REDACTED_PASSPORT]');
    hadPII = true;
  }

  // Scrub DOB
  if (DOB_PATTERN.test(scrubbed)) {
    scrubbed = scrubbed.replace(DOB_PATTERN, '[REDACTED_DOB]');
    hadPII = true;
  }

  // Scrub Child Names
  for (const pattern of CHILD_NAME_PATTERNS) {
    if (pattern.test(scrubbed)) {
      scrubbed = scrubbed.replace(pattern, (match) => {
        hadPII = true;
        return match.replace(/([A-Z][a-z]+)$/i, '[REDACTED_CHILD_NAME]');
      });
    }
  }

  return { scrubbedText: scrubbed, hadPII };
}

/**
 * Create a new support ticket with automatic child PII scrubbing
 */
export async function createSupportTicket(input: TicketCreateInput): Promise<SupportTicket> {
  const { scrubbedText: cleanSubject } = scrubChildPII(input.subject);
  const { scrubbedText: cleanDesc } = scrubChildPII(input.description);
  const { scrubbedText: cleanNotes } = scrubChildPII(input.internalNotes || '');

  const now = new Date().toISOString();
  const ticketId = `TIK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const ticket: SupportTicket = {
    id: crypto.randomUUID(),
    ticketId,
    userId: input.userId,
    anonymousSessionId: input.anonymousSessionId,
    category: input.category,
    priority: input.priority,
    status: 'OPEN',
    subject: cleanSubject,
    description: cleanDesc,
    internalNotes: cleanNotes,
    isChildPiiScrubbed: true,
    createdAt: now,
    updatedAt: now,
  };

  inMemoryTickets.set(ticket.ticketId, ticket);

  // Attempt database persistence
  try {
    const admin = createAdminClient();
    await admin.from('support_tickets').insert({
      id: ticket.id,
      ticket_id: ticket.ticketId,
      user_id: ticket.userId,
      anonymous_session_id: ticket.anonymousSessionId,
      category: ticket.category,
      priority: ticket.priority,
      status: ticket.status,
      subject: ticket.subject,
      description: ticket.description,
      internal_notes: ticket.internalNotes,
      is_child_pii_scrubbed: ticket.isChildPiiScrubbed,
      created_at: ticket.createdAt,
      updated_at: ticket.updatedAt,
    });
  } catch (err) {
    // Non-blocking in-memory fallback
  }

  return ticket;
}

/**
 * Update support ticket status and resolution notes
 */
export async function updateSupportTicket(
  ticketId: string,
  updates: {
    status?: TicketStatus;
    priority?: TicketPriority;
    internalNotes?: string;
    resolutionSummary?: string;
  }
): Promise<SupportTicket> {
  const ticket = inMemoryTickets.get(ticketId);
  if (!ticket) {
    throw new Error(`Ticket not found: ${ticketId}`);
  }

  const now = new Date().toISOString();
  if (updates.status) ticket.status = updates.status;
  if (updates.priority) ticket.priority = updates.priority;
  if (updates.internalNotes) {
    const { scrubbedText } = scrubChildPII(updates.internalNotes);
    ticket.internalNotes = (ticket.internalNotes ? ticket.internalNotes + '\n' : '') + scrubbedText;
  }
  if (updates.resolutionSummary) {
    const { scrubbedText } = scrubChildPII(updates.resolutionSummary);
    ticket.resolutionSummary = scrubbedText;
  }

  if (updates.status === 'RESOLVED' || updates.status === 'CLOSED') {
    ticket.resolvedAt = now;
  }

  ticket.updatedAt = now;
  inMemoryTickets.set(ticket.ticketId, ticket);

  // Sync to database
  try {
    const admin = createAdminClient();
    await admin
      .from('support_tickets')
      .update({
        status: ticket.status,
        priority: ticket.priority,
        internal_notes: ticket.internalNotes,
        resolution_summary: ticket.resolutionSummary,
        resolved_at: ticket.resolvedAt,
        updated_at: ticket.updatedAt,
      })
      .eq('ticket_id', ticket.ticketId);
  } catch (err) {
    // Non-blocking fallback
  }

  return ticket;
}

/**
 * List support tickets with optional filters
 */
export function getSupportTickets(filter?: { status?: TicketStatus; priority?: TicketPriority }): SupportTicket[] {
  let list = Array.from(inMemoryTickets.values());
  if (filter?.status) {
    list = list.filter((t) => t.status === filter.status);
  }
  if (filter?.priority) {
    list = list.filter((t) => t.priority === filter.priority);
  }
  return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Reset memory store (for testing)
 */
export function resetSupportTicketStore(): void {
  inMemoryTickets.clear();
}
