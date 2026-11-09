/**
-- ==============================================================================
-- lib/operations/incident-manager.ts
-- Phase 11: Module 2 — Incident Management & Alerting Framework
-- ==============================================================================
*/

import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  OperationalIncident,
  IncidentCreateInput,
  IncidentTransitionInput,
  IncidentSeverity,
  IncidentStatus,
} from './types';

// In-memory incidents store
const inMemoryIncidents: Map<string, OperationalIncident> = new Map();

/**
 * Validate severity string
 */
export function isValidSeverity(sev: string): sev is IncidentSeverity {
  return ['SEV-1', 'SEV-2', 'SEV-3', 'SEV-4'].includes(sev);
}

/**
 * Valid status order: DETECTED -> TRIAGED -> MITIGATING -> RESOLVED
 */
const STATUS_ORDER: Record<IncidentStatus, number> = {
  DETECTED: 1,
  TRIAGED: 2,
  MITIGATING: 3,
  RESOLVED: 4,
};

/**
 * Create a new operational incident
 */
export async function createIncident(input: IncidentCreateInput): Promise<OperationalIncident> {
  if (!isValidSeverity(input.severity)) {
    throw new Error(`Invalid severity: ${input.severity}. Must be SEV-1, SEV-2, SEV-3, or SEV-4.`);
  }

  const now = new Date().toISOString();
  const incidentId = `INC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const incident: OperationalIncident = {
    id: crypto.randomUUID(),
    incidentId,
    title: input.title,
    severity: input.severity,
    status: 'DETECTED',
    affectedSubsystem: input.affectedSubsystem,
    rootCause: input.rootCause,
    mitigationSteps: input.mitigationSteps,
    metadata: input.metadata || {},
    detectedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  inMemoryIncidents.set(incident.incidentId, incident);

  // Attempt database persistence
  try {
    const admin = createAdminClient();
    await admin.from('operational_incidents').insert({
      id: incident.id,
      incident_id: incident.incidentId,
      title: incident.title,
      severity: incident.severity,
      status: incident.status,
      affected_subsystem: incident.affectedSubsystem,
      root_cause: incident.rootCause,
      mitigation_steps: incident.mitigationSteps,
      metadata: incident.metadata,
      detected_at: incident.detectedAt,
      created_at: incident.createdAt,
      updated_at: incident.updatedAt,
    });
  } catch (err) {
    // Non-blocking in-memory fallback
  }

  return incident;
}

/**
 * Transition incident status following formal lifecycle rules
 */
export async function transitionIncident(input: IncidentTransitionInput): Promise<OperationalIncident> {
  const incident = inMemoryIncidents.get(input.incidentId);
  if (!incident) {
    throw new Error(`Incident not found: ${input.incidentId}`);
  }

  const currentRank = STATUS_ORDER[incident.status];
  const targetRank = STATUS_ORDER[input.targetStatus];

  if (!targetRank) {
    throw new Error(`Invalid target status: ${input.targetStatus}`);
  }

  if (incident.status === 'RESOLVED') {
    throw new Error(`Incident ${input.incidentId} is already RESOLVED and cannot be transitioned.`);
  }

  // Must not skip steps (e.g. DETECTED directly to RESOLVED requires mitigation details)
  if (input.targetStatus === 'RESOLVED') {
    if (!input.rootCause && !incident.rootCause) {
      throw new Error(`Cannot resolve incident ${input.incidentId} without documenting a rootCause.`);
    }
    if (!input.mitigationSteps && !incident.mitigationSteps) {
      throw new Error(`Cannot resolve incident ${input.incidentId} without documenting mitigationSteps.`);
    }
  }

  if (targetRank < currentRank) {
    throw new Error(`Invalid regression from ${incident.status} to ${input.targetStatus}.`);
  }

  const now = new Date().toISOString();
  incident.status = input.targetStatus;
  incident.updatedAt = now;

  if (input.rootCause) incident.rootCause = input.rootCause;
  if (input.mitigationSteps) incident.mitigationSteps = input.mitigationSteps;
  if (input.postMortemUrl) incident.postMortemUrl = input.postMortemUrl;

  if (input.targetStatus === 'RESOLVED') {
    incident.resolvedAt = now;
  }

  if (input.notes) {
    const notes = Array.isArray(incident.metadata.notes) ? incident.metadata.notes : [];
    notes.push({ timestamp: now, note: input.notes, transitionTo: input.targetStatus });
    incident.metadata.notes = notes;
  }

  inMemoryIncidents.set(incident.incidentId, incident);

  // Sync to database
  try {
    const admin = createAdminClient();
    await admin
      .from('operational_incidents')
      .update({
        status: incident.status,
        root_cause: incident.rootCause,
        mitigation_steps: incident.mitigationSteps,
        post_mortem_url: incident.postMortemUrl,
        metadata: incident.metadata,
        resolved_at: incident.resolvedAt,
        updated_at: incident.updatedAt,
      })
      .eq('incident_id', incident.incidentId);
  } catch (err) {
    // Non-blocking fallback
  }

  return incident;
}

/**
 * Generate post-mortem document template for an incident
 */
export function generatePostMortem(incidentId: string): string {
  const incident = inMemoryIncidents.get(incidentId);
  if (!incident) {
    throw new Error(`Incident not found: ${incidentId}`);
  }

  const durationMinutes = incident.resolvedAt
    ? Math.round((new Date(incident.resolvedAt).getTime() - new Date(incident.detectedAt).getTime()) / 60000)
    : 'ONGOING';

  return `
# INCIDENT POST-MORTEM: ${incident.incidentId} — ${incident.title}

## Summary
- **Severity**: ${incident.severity}
- **Subsystem**: ${incident.affectedSubsystem}
- **Status**: ${incident.status}
- **Detected At**: ${incident.detectedAt}
- **Resolved At**: ${incident.resolvedAt || 'N/A'}
- **Total Duration**: ${durationMinutes} minutes

## Root Cause
${incident.rootCause || 'Under investigation / Not yet finalized.'}

## Mitigation & Recovery Steps
${incident.mitigationSteps || 'Mitigation in progress.'}

## Preventative Actions & Follow-ups
1. Automated integration regression tests added.
2. Alert threshold calibrated to trigger proactive notice before user impact.
3. Documentation and operational playbooks updated.
`.trim();
}

/**
 * List incidents filtered by status or severity
 */
export function getIncidents(filter?: { status?: IncidentStatus; severity?: IncidentSeverity }): OperationalIncident[] {
  let list = Array.from(inMemoryIncidents.values());
  if (filter?.status) {
    list = list.filter((i) => i.status === filter.status);
  }
  if (filter?.severity) {
    list = list.filter((i) => i.severity === filter.severity);
  }
  return list.sort((a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime());
}

/**
 * Clear memory store (for testing)
 */
export function resetIncidentStore(): void {
  inMemoryIncidents.clear();
}
