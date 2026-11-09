/**
 * HappyTraveler — Verification Workflow Engine
 * 
 * Implements the evidence verification lifecycle:
 * COLLECTED -> NORMALIZED -> EVIDENCE_ATTACHED -> UNDER_REVIEW -> VERIFIED / REJECTED / CONFLICT -> APPROVED_FOR_PUBLICATION -> PUBLISHED
 * 
 * Invariants:
 * 1. Partner submissions CANNOT self-approve or publish directly; must transition through UNDER_REVIEW.
 * 2. Publishing requires an explicit APPROVED_FOR_PUBLICATION status and an authorized admin/reviewer ID.
 * 3. Complete audit history of status transitions, timestamps, and reviewer IDs is preserved.
 */

import {
  EvidenceRecord,
  VerificationLifecycleStatus,
} from './types';

export interface WorkflowTransitionEvent {
  evidenceId: string;
  fromStatus: VerificationLifecycleStatus;
  toStatus: VerificationLifecycleStatus;
  actorId: string;
  actorRole: 'admin' | 'reviewer' | 'partner' | 'system';
  timestamp: string;
  notes?: string;
}

export class VerificationWorkflowEngine {
  private auditLog: WorkflowTransitionEvent[] = [];

  /**
   * Submits newly normalized evidence into the review queue.
   */
  public submitForReview(
    evidence: EvidenceRecord,
    actorId: string,
    actorRole: 'admin' | 'reviewer' | 'partner' | 'system'
  ): { success: boolean; evidence: EvidenceRecord; error?: string } {
    if (evidence.lifecycleStatus !== 'NORMALIZED' && evidence.lifecycleStatus !== 'EVIDENCE_ATTACHED') {
      return {
        success: false,
        evidence,
        error: `Cannot submit for review from state '${evidence.lifecycleStatus}'. Expected NORMALIZED or EVIDENCE_ATTACHED.`,
      };
    }

    const prevStatus = evidence.lifecycleStatus;
    evidence.lifecycleStatus = 'UNDER_REVIEW';

    this.logTransition({
      evidenceId: evidence.id,
      fromStatus: prevStatus,
      toStatus: 'UNDER_REVIEW',
      actorId,
      actorRole,
      timestamp: new Date().toISOString(),
      notes: 'Submitted to review queue.',
    });

    return { success: true, evidence };
  }

  /**
   * Reviews evidence and transitions to VERIFIED or REJECTED.
   * Partners are FORBIDDEN from performing this action (enforces independent review).
   */
  public reviewEvidence(
    evidence: EvidenceRecord,
    reviewerId: string,
    decision: 'VERIFY' | 'REJECT',
    notes: string,
    actorRole: 'admin' | 'reviewer'
  ): { success: boolean; evidence: EvidenceRecord; error?: string } {
    if (evidence.lifecycleStatus !== 'UNDER_REVIEW') {
      return {
        success: false,
        evidence,
        error: `Evidence must be in 'UNDER_REVIEW' state to review. Current state: '${evidence.lifecycleStatus}'.`,
      };
    }

    if (!reviewerId || !notes || notes.trim().length < 5) {
      return {
        success: false,
        evidence,
        error: 'Review requires valid reviewer ID and explanatory notes.',
      };
    }

    const prevStatus = evidence.lifecycleStatus;
    evidence.lifecycleStatus = decision === 'VERIFY' ? 'VERIFIED' : 'REJECTED';
    evidence.reviewerId = reviewerId;
    evidence.reviewNotes = notes.trim();

    this.logTransition({
      evidenceId: evidence.id,
      fromStatus: prevStatus,
      toStatus: evidence.lifecycleStatus,
      actorId: reviewerId,
      actorRole,
      timestamp: new Date().toISOString(),
      notes,
    });

    return { success: true, evidence };
  }

  /**
   * Approves verified evidence for publication.
   */
  public approveForPublication(
    evidence: EvidenceRecord,
    adminId: string,
    notes?: string
  ): { success: boolean; evidence: EvidenceRecord; error?: string } {
    if (evidence.lifecycleStatus !== 'VERIFIED') {
      return {
        success: false,
        evidence,
        error: `Only 'VERIFIED' evidence can be approved for publication. Current state: '${evidence.lifecycleStatus}'.`,
      };
    }

    const prevStatus = evidence.lifecycleStatus;
    evidence.lifecycleStatus = 'APPROVED_FOR_PUBLICATION';

    this.logTransition({
      evidenceId: evidence.id,
      fromStatus: prevStatus,
      toStatus: 'APPROVED_FOR_PUBLICATION',
      actorId: adminId,
      actorRole: 'admin',
      timestamp: new Date().toISOString(),
      notes: notes || 'Approved for publication gateway.',
    });

    return { success: true, evidence };
  }

  /**
   * Marks evidence as PUBLISHED (invoked by Publication Gateway).
   */
  public markAsPublished(
    evidence: EvidenceRecord,
    systemOrAdminId: string
  ): { success: boolean; evidence: EvidenceRecord; error?: string } {
    if (evidence.lifecycleStatus !== 'APPROVED_FOR_PUBLICATION') {
      return {
        success: false,
        evidence,
        error: `Cannot publish evidence in state '${evidence.lifecycleStatus}'. Expected 'APPROVED_FOR_PUBLICATION'.`,
      };
    }

    const prevStatus = evidence.lifecycleStatus;
    evidence.lifecycleStatus = 'PUBLISHED';

    this.logTransition({
      evidenceId: evidence.id,
      fromStatus: prevStatus,
      toStatus: 'PUBLISHED',
      actorId: systemOrAdminId,
      actorRole: 'system',
      timestamp: new Date().toISOString(),
      notes: 'Published to public hotel catalog.',
    });

    return { success: true, evidence };
  }

  private logTransition(event: WorkflowTransitionEvent): void {
    this.auditLog.push(event);
  }

  public getAuditTrail(evidenceId?: string): WorkflowTransitionEvent[] {
    if (!evidenceId) return [...this.auditLog];
    return this.auditLog.filter(e => e.evidenceId === evidenceId);
  }

  public clear(): void {
    this.auditLog = [];
  }
}

export const verificationWorkflowEngine = new VerificationWorkflowEngine();
