/**
 * HappyTraveler — Data Freshness Engine
 * 
 * Responsibilities:
 * 1. Computes freshness status based on observation date, verification timestamp, and policy TTL.
 * 2. Statuses:
 *    - CURRENT: age <= 0.8 * TTL
 *    - APPROACHING_EXPIRY: 0.8 * TTL < age <= TTL
 *    - STALE: TTL < age <= 1.5 * TTL
 *    - EXPIRED: age > 1.5 * TTL
 *    - UNKNOWN: missing or invalid dates
 * 3. Identifies stale or expiring claims and generates reverification tasks.
 */

import { FreshnessStatus, EvidenceRecord, ResearchTask } from './types';
import { getVerificationPolicy } from './policy-engine';

export interface FreshnessAssessment {
  status: FreshnessStatus;
  ageDays: number;
  ttlDays: number;
  isStaleOrExpired: boolean;
  reverificationDueDate: string;
  notes?: string;
}

/**
 * Calculates freshness assessment for a given evidence record or attribute timestamp.
 */
export function assessFreshness(
  attributeKey: string,
  observationOrVerifiedDate: string | null | undefined,
  currentDateMs: number = Date.now()
): FreshnessAssessment {
  const policy = getVerificationPolicy(attributeKey);
  const ttlDays = policy.freshnessTtlDays;

  if (!observationOrVerifiedDate) {
    return {
      status: 'UNKNOWN',
      ageDays: -1,
      ttlDays,
      isStaleOrExpired: true,
      reverificationDueDate: new Date(currentDateMs).toISOString().split('T')[0],
      notes: 'No observation or verification date recorded.',
    };
  }

  const parsedDate = new Date(observationOrVerifiedDate).getTime();
  if (isNaN(parsedDate)) {
    return {
      status: 'UNKNOWN',
      ageDays: -1,
      ttlDays,
      isStaleOrExpired: true,
      reverificationDueDate: new Date(currentDateMs).toISOString().split('T')[0],
      notes: 'Invalid date format.',
    };
  }

  const ageMs = Math.max(0, currentDateMs - parsedDate);
  const ageDays = Math.floor(ageMs / (24 * 60 * 60 * 1000));
  const dueTimestamp = parsedDate + ttlDays * 24 * 60 * 60 * 1000;
  const reverificationDueDate = new Date(dueTimestamp).toISOString().split('T')[0];

  let status: FreshnessStatus = 'CURRENT';
  if (ageDays > 1.5 * ttlDays) {
    status = 'EXPIRED';
  } else if (ageDays > ttlDays) {
    status = 'STALE';
  } else if (ageDays > 0.8 * ttlDays) {
    status = 'APPROACHING_EXPIRY';
  } else {
    status = 'CURRENT';
  }

  const isStaleOrExpired = status === 'STALE' || status === 'EXPIRED';

  return {
    status,
    ageDays,
    ttlDays,
    isStaleOrExpired,
    reverificationDueDate,
  };
}

/**
 * Scans a list of evidence records and returns required reverification tasks.
 */
export function identifyReverificationTasks(
  records: EvidenceRecord[],
  hotelNameMap: Record<string, string> = {}
): ResearchTask[] {
  const tasks: ResearchTask[] = [];
  const now = Date.now();

  for (const record of records) {
    const freshness = assessFreshness(record.attributeKey, record.observationDate, now);
    if (freshness.isStaleOrExpired) {
      tasks.push({
        taskId: `TASK-REVERIFY-${record.hotelId}-${record.attributeKey}-${now}`,
        hotelId: record.hotelId,
        hotelName: hotelNameMap[record.hotelId] || record.hotelId,
        attributeKeys: [record.attributeKey],
        priority: freshness.status === 'EXPIRED' ? 'HIGH' : 'MEDIUM',
        status: 'PENDING',
        notes: `Attribute is ${freshness.status} (Age: ${freshness.ageDays} days vs TTL: ${freshness.ttlDays} days). Re-verify via official source.`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return tasks;
}
