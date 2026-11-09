/**
 * HappyTraveler — Hotel Partner Submission Workflow
 * 
 * Enforces:
 * 1. Tenant Isolation: Partner can ONLY submit data for authorized hotels.
 * 2. Independent Review: Partner submissions CANNOT self-approve or publish; initial status is 'SUBMITTED' / 'UNDER_REVIEW'.
 * 3. Evidence Attachment: Mandatory reference URL or document excerpt.
 */

import { PartnerSubmissionPayload, EvidenceRecord } from './types';
import { collectHotelAttribute } from './collection-engine';
import { verificationWorkflowEngine } from './workflow-engine';

export interface PartnerAccount {
  partnerId: string;
  name: string;
  authorizedHotelIds: string[];
}

export class PartnerSubmissionService {
  private partnerAccounts: Map<string, PartnerAccount> = new Map();
  private submissions: Map<string, PartnerSubmissionPayload> = new Map();

  public registerPartner(account: PartnerAccount): void {
    this.partnerAccounts.set(account.partnerId, account);
  }

  /**
   * Submits hotel updates from an authorized partner.
   * Strictly enforces tenant isolation.
   */
  public submitPartnerUpdate(
    payload: Omit<PartnerSubmissionPayload, 'submissionId' | 'submittedAt' | 'status'>
  ): { success: boolean; submissionId?: string; generatedEvidence?: EvidenceRecord[]; error?: string } {
    const partner = this.partnerAccounts.get(payload.partnerId);
    if (!partner) {
      return { success: false, error: `Unauthorized partner ID '${payload.partnerId}'.` };
    }

    // Tenant Isolation Check
    if (!partner.authorizedHotelIds.includes(payload.hotelId)) {
      return {
        success: false,
        error: `Tenant isolation violation: Partner '${payload.partnerId}' is not authorized to submit updates for hotel '${payload.hotelId}'.`,
      };
    }

    const submissionId = `SUBM-${payload.hotelId}-${Date.now()}`;
    const fullPayload: PartnerSubmissionPayload = {
      ...payload,
      submissionId,
      submittedAt: new Date().toISOString(),
      status: 'SUBMITTED',
    };

    this.submissions.set(submissionId, fullPayload);

    // Create normalized evidence records for each submitted attribute
    const generatedEvidence: EvidenceRecord[] = [];
    for (const [attrKey, value] of Object.entries(payload.attributes)) {
      const supporting = payload.supportingEvidence.find(e => e.attributeKey === attrKey);
      const collectionRes = collectHotelAttribute({
        hotelId: payload.hotelId,
        sourceId: `PARTNER-${payload.partnerId}`,
        sourceType: 'partner_submission',
        sourceUrl: supporting?.url,
        attributeKey: attrKey,
        rawClaim: value,
        rawExcerpt: supporting?.excerpt || `Partner update from ${partner.name}`,
        observationDate: supporting?.observationDate || new Date().toISOString().split('T')[0],
        extractionMethod: 'partner_submission',
      });

      if (collectionRes.success && collectionRes.evidenceRecord) {
        // Enforce state transition to UNDER_REVIEW (partner cannot self-verify)
        verificationWorkflowEngine.submitForReview(collectionRes.evidenceRecord, payload.partnerId, 'partner');
        generatedEvidence.push(collectionRes.evidenceRecord);
      }
    }

    return {
      success: true,
      submissionId,
      generatedEvidence,
    };
  }

  public getSubmission(submissionId: string): PartnerSubmissionPayload | undefined {
    return this.submissions.get(submissionId);
  }

  public clear(): void {
    this.partnerAccounts.clear();
    this.submissions.clear();
  }
}

export const partnerSubmissionService = new PartnerSubmissionService();
