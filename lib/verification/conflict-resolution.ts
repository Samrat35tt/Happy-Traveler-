/**
 * HappyTraveler — Conflict Resolution Engine
 * 
 * Responsibilities:
 * 1. Explicitly records conflicts when multiple sources produce contradictory claims.
 * 2. Preserves all competing claims, source references, and timestamps without overwriting history.
 * 3. Enforces deterministic conflict states:
 *    - Unresolved conflicts strictly remain in state 'CONFLICT'.
 *    - Resolving a conflict requires documented reviewer rationale and identity.
 *    - Downstream systems must never present CONFLICT as a settled positive fact.
 */

import { ConflictRecord, EvidenceRecord } from './types';

export class ConflictResolutionEngine {
  private conflicts: Map<string, ConflictRecord> = new Map();

  /**
   * Registers a newly detected conflict between two or more evidence records.
   */
  public registerConflict(
    hotelId: string,
    attributeKey: string,
    evidenceItems: EvidenceRecord[],
    conflictReason: string
  ): ConflictRecord {
    const conflictId = `CONF-${hotelId}-${attributeKey}-${Date.now()}`;
    const record: ConflictRecord = {
      id: conflictId,
      hotelId,
      attributeKey,
      conflictingEvidenceIds: evidenceItems.map(e => e.id),
      conflictReason,
      detectedAt: new Date().toISOString(),
      resolutionStatus: 'UNRESOLVED',
    };

    this.conflicts.set(conflictId, record);

    // Update the evidence items lifecycle status to CONFLICT
    for (const item of evidenceItems) {
      item.lifecycleStatus = 'CONFLICT';
    }

    return record;
  }

  /**
   * Resolves a conflict with mandatory reviewer identity and rationale.
   * Invariant: Never overwrites evidence; updates conflict status and references winning evidence.
   */
  public resolveConflict(
    conflictId: string,
    winningEvidenceId: string,
    reviewerId: string,
    rationale: string,
    resolutionType: 'RESOLVED_BY_AUTHORITY' | 'RESOLVED_BY_RECENCY' | 'RESOLVED_BY_REVIEWER'
  ): { success: boolean; conflictRecord?: ConflictRecord; error?: string } {
    const conflict = this.conflicts.get(conflictId);
    if (!conflict) {
      return { success: false, error: `Conflict record ${conflictId} not found.` };
    }

    if (!reviewerId || !rationale || rationale.trim().length < 10) {
      return {
        success: false,
        error: 'Conflict resolution requires an authorized reviewer ID and documented rationale (min 10 chars).',
      };
    }

    if (!conflict.conflictingEvidenceIds.includes(winningEvidenceId)) {
      return {
        success: false,
        error: `Winning evidence ID ${winningEvidenceId} is not part of conflicting evidence pool.`,
      };
    }

    conflict.resolutionStatus = resolutionType;
    conflict.resolutionRationale = rationale.trim();
    conflict.resolvedBy = reviewerId;
    conflict.resolvedAt = new Date().toISOString();

    return {
      success: true,
      conflictRecord: conflict,
    };
  }

  public getConflict(conflictId: string): ConflictRecord | undefined {
    return this.conflicts.get(conflictId);
  }

  public getUnresolvedConflictsForHotel(hotelId: string): ConflictRecord[] {
    return Array.from(this.conflicts.values()).filter(
      c => c.hotelId === hotelId && c.resolutionStatus === 'UNRESOLVED'
    );
  }

  public clear(): void {
    this.conflicts.clear();
  }
}

export const conflictResolutionEngine = new ConflictResolutionEngine();
