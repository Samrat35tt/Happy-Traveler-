/**
 * HappyTraveler — Phase 9: Improvement Management System
 */

import { ImprovementProposal, ImprovementLifecycleStatus } from './types';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

const inMemoryProposals: ImprovementProposal[] = [];
const MAX_PROPOSALS = 200;

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder-project.supabase.co';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';
  return createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface CreateProposalInput {
  relatedInsightId?: string | null;
  problemStatement: string;
  supportingEvidence: string[];
  proposedChange: string;
  expectedOutcome: string;
  riskAssessment: 'LOW' | 'MEDIUM' | 'HIGH';
  priority?: 'P0_CRITICAL' | 'P1_HIGH' | 'P2_MEDIUM' | 'P3_LOW';
  validationCriteria: string;
}

/**
 * Creates a tracked product improvement proposal.
 * Critical changes automatically require explicit human approval.
 */
export async function createImprovementProposal(
  input: CreateProposalInput
): Promise<ImprovementProposal> {
  const isCriticalArea = /eligibility|mandatory|ranking|scoring|verification|privacy|auth|schema/i.test(
    input.proposedChange + ' ' + input.problemStatement
  );

  const proposal: ImprovementProposal = {
    improvementId: `imp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    relatedInsightId: input.relatedInsightId || null,
    problemStatement: input.problemStatement,
    supportingEvidence: input.supportingEvidence,
    proposedChange: input.proposedChange,
    expectedOutcome: input.expectedOutcome,
    riskAssessment: input.riskAssessment,
    requiresHumanApproval: isCriticalArea || input.riskAssessment === 'HIGH',
    isHumanApproved: false,
    priority: input.priority || (isCriticalArea ? 'P1_HIGH' : 'P2_MEDIUM'),
    status: 'IDENTIFIED',
    validationCriteria: input.validationCriteria,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (inMemoryProposals.length >= MAX_PROPOSALS) {
    inMemoryProposals.shift();
  }
  inMemoryProposals.push(proposal);

  return proposal;
}

/**
 * Approves a proposal by an authorized human administrator.
 */
export async function approveImprovementProposal(
  improvementId: string,
  approverId: string,
  reviewerRole?: string
): Promise<{ success: boolean; proposal?: ImprovementProposal; error?: string }> {
  const proposal = inMemoryProposals.find((p) => p.improvementId === improvementId);
  if (!proposal) {
    return { success: false, error: 'Proposal not found.' };
  }

  // Phase 10 Governance Hard Gate: Validate approver role
  const isAdmin =
    approverId.startsWith('admin') ||
    approverId.startsWith('super_admin') ||
    reviewerRole === 'admin' ||
    reviewerRole === 'super_admin';

  if (!isAdmin) {
    return {
      success: false,
      error: 'Unauthorized: Only designated administrators can approve architecture or safety improvement proposals.',
    };
  }

  proposal.isHumanApproved = true;
  proposal.approvedBy = approverId;
  proposal.approvedAt = new Date().toISOString();
  proposal.status = 'APPROVED';
  proposal.updatedAt = new Date().toISOString();

  return { success: true, proposal };
}

/**
 * Updates status of an improvement proposal through its lifecycle.
 * Invariant: If requiresHumanApproval is true and proposal is not approved, cannot proceed to IN_PROGRESS.
 */
export async function updateImprovementStatus(
  improvementId: string,
  status: ImprovementLifecycleStatus,
  details?: { actualOutcome?: string; owner?: string }
): Promise<{ success: boolean; proposal?: ImprovementProposal; error?: string }> {
  const proposal = inMemoryProposals.find((p) => p.improvementId === improvementId);
  if (!proposal) {
    return { success: false, error: 'Proposal not found.' };
  }

  if (status === 'IN_PROGRESS' && proposal.requiresHumanApproval && !proposal.isHumanApproved) {
    return {
      success: false,
      error: 'CRITICAL INVARIANT VIOLATION: Proposal requires explicit human approval before execution can begin.',
    };
  }

  proposal.status = status;
  proposal.updatedAt = new Date().toISOString();
  if (details?.actualOutcome) proposal.actualOutcome = details.actualOutcome;
  if (details?.owner) proposal.owner = details.owner;

  return { success: true, proposal };
}

export function getStoredProposals(filter?: {
  status?: ImprovementLifecycleStatus;
  priority?: string;
}): ImprovementProposal[] {
  return inMemoryProposals.filter((p) => {
    if (filter?.status && p.status !== filter.status) return false;
    if (filter?.priority && p.priority !== filter.priority) return false;
    return true;
  });
}

export function clearInMemoryProposals(): void {
  inMemoryProposals.length = 0;
}
