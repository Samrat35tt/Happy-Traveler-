/**
 * HappyTraveler — Publication Gateway
 * 
 * Gatekeeper between internal verification workflows and public retrieval / recommendations.
 * 
 * Invariants:
 * 1. ONLY claims in state 'APPROVED_FOR_PUBLICATION' or 'PUBLISHED' with FreshnessStatus = 'CURRENT' or 'APPROACHING_EXPIRY' are published.
 * 2. Unverified, rejected, expired, stale, or conflicting claims are strictly blocked from being presented as verified facts.
 * 3. Never allows unsupported LLM-generated facts to enter published inventory.
 * 4. Produces strongly-typed PublishedAttribute records with full audit provenance.
 */

import {
  EvidenceRecord,
  PublishedAttribute,
  TrustMetadata,
} from './types';
import { assessFreshness } from './freshness-engine';
import { verificationWorkflowEngine } from './workflow-engine';

export interface PublicationGateResult {
  isPublishable: boolean;
  publishedAttribute?: PublishedAttribute;
  blockingReasons: string[];
}

export class PublicationGateway {
  private publishedRegistry: Map<string, PublishedAttribute> = new Map();

  /**
   * Evaluates an evidence record for publication eligibility.
   * If eligible, marks it as PUBLISHED and registers the published attribute.
   */
  public evaluateAndPublish(
    evidence: EvidenceRecord,
    trustMetadata: TrustMetadata,
    publisherId: string = 'system_gateway'
  ): PublicationGateResult {
    const blockingReasons: string[] = [];

    // 1. Status Check: Must be APPROVED_FOR_PUBLICATION or already PUBLISHED
    if (evidence.lifecycleStatus !== 'APPROVED_FOR_PUBLICATION' && evidence.lifecycleStatus !== 'PUBLISHED') {
      blockingReasons.push(
        `Lifecycle status '${evidence.lifecycleStatus}' is not eligible for publication. Required: 'APPROVED_FOR_PUBLICATION'.`
      );
    }

    // 2. Conflict Check: Cannot publish claims that are in conflict
    if (evidence.lifecycleStatus === 'CONFLICT' || trustMetadata.verificationStatus === 'CONFLICT' || trustMetadata.conflictCount > 0) {
      blockingReasons.push('Claim has unresolved conflicts and cannot be published as a verified fact.');
    }

    // 3. Freshness Check: Cannot publish STALE or EXPIRED claims as verified
    const freshness = assessFreshness(evidence.attributeKey, evidence.observationDate);
    if (freshness.isStaleOrExpired) {
      blockingReasons.push(
        `Claim freshness is '${freshness.status}' (Age: ${freshness.ageDays} days vs TTL: ${freshness.ttlDays} days). Stale or expired claims cannot be published.`
      );
    }

    // 4. Source Check: Must have a verifiable source URL or authoritative reference
    if (!evidence.sourceUrl && evidence.sourceType !== 'facility_document' && evidence.sourceType !== 'research_team') {
      blockingReasons.push('Claim lacks verifiable source reference or official URL.');
    }

    if (blockingReasons.length > 0) {
      return {
        isPublishable: false,
        blockingReasons,
      };
    }

    // Transition to PUBLISHED if it was in APPROVED_FOR_PUBLICATION
    if (evidence.lifecycleStatus === 'APPROVED_FOR_PUBLICATION') {
      verificationWorkflowEngine.markAsPublished(evidence, publisherId);
    }

    const publishedKey = `${evidence.hotelId}:${evidence.attributeKey}`;
    const publishedAttr: PublishedAttribute = {
      hotelId: evidence.hotelId,
      attributeKey: evidence.attributeKey,
      value: evidence.claimValue,
      verificationStatus: 'VERIFIED',
      evidenceReference: evidence.sourceUrl || `Evidence ID: ${evidence.id}`,
      sourceType: evidence.sourceType,
      sourceAuthority: evidence.sourceAuthority,
      lastVerifiedTimestamp: evidence.observationDate,
      freshnessStatus: freshness.status,
      trustMetadata: {
        ...trustMetadata,
        verificationStatus: 'VERIFIED',
        freshnessStatus: freshness.status,
      },
    };

    this.publishedRegistry.set(publishedKey, publishedAttr);

    return {
      isPublishable: true,
      publishedAttribute: publishedAttr,
      blockingReasons: [],
    };
  }

  /**
   * Retrieves a published, verified attribute for a hotel.
   * Returns null if unverified, missing, or blocked.
   */
  public getPublishedAttribute(hotelId: string, attributeKey: string): PublishedAttribute | null {
    const key = `${hotelId}:${attributeKey}`;
    const attr = this.publishedRegistry.get(key);
    if (!attr) return null;

    // Double-check real-time freshness
    const currentFreshness = assessFreshness(attr.attributeKey, attr.lastVerifiedTimestamp);
    if (currentFreshness.isStaleOrExpired) {
      return null; // Expired claim automatically disappears from published verified attributes
    }

    return attr;
  }

  public getAllPublishedAttributesForHotel(hotelId: string): PublishedAttribute[] {
    const results: PublishedAttribute[] = [];
    for (const [key, attr] of this.publishedRegistry.entries()) {
      if (attr.hotelId === hotelId) {
        const freshness = assessFreshness(attr.attributeKey, attr.lastVerifiedTimestamp);
        if (!freshness.isStaleOrExpired) {
          results.push(attr);
        }
      }
    }
    return results;
  }

  public clear(): void {
    this.publishedRegistry.clear();
  }
}

export const publicationGateway = new PublicationGateway();
