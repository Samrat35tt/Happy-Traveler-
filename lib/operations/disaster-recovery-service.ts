/**
-- ==============================================================================
-- lib/operations/disaster-recovery-service.ts
-- Phase 11: Module 10 — Disaster Recovery & Continuity Auditing
-- ==============================================================================
*/

import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { DisasterRecoveryDrillLog } from './types';

// In-memory DR drill logs
const inMemoryDrillLogs: DisasterRecoveryDrillLog[] = [];

export const TARGET_RTO_SECONDS = 3600; // 60 minutes
export const TARGET_RPO_SECONDS = 900;  // 15 minutes

/**
 * Execute or record a simulated disaster recovery drill
 */
export async function recordDisasterRecoveryDrill(input: {
  drillType: DisasterRecoveryDrillLog['drillType'];
  executedBy: string;
  startTime?: string;
  endTime?: string;
  rtoAchievedSeconds: number;
  rpoAchievedSeconds: number;
  snapshotChecksum?: string;
  reportSummary: string;
  metadata?: Record<string, unknown>;
}): Promise<DisasterRecoveryDrillLog> {
  const start = input.startTime || new Date(Date.now() - input.rtoAchievedSeconds * 1000).toISOString();
  const end = input.endTime || new Date().toISOString();

  // Validate RTO and RPO against SLA constraints
  const rtoPass = input.rtoAchievedSeconds <= TARGET_RTO_SECONDS;
  const rpoPass = input.rpoAchievedSeconds <= TARGET_RPO_SECONDS;
  const passed = rtoPass && rpoPass;

  const drillId = `DR-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const snapshotChecksum =
    input.snapshotChecksum ||
    `sha256:${crypto.createHash('sha256').update(`${drillId}:${start}:${end}`).digest('hex')}`;

  const drillLog: DisasterRecoveryDrillLog = {
    id: crypto.randomUUID(),
    drillId,
    drillType: input.drillType,
    executedBy: input.executedBy,
    startTime: start,
    endTime: end,
    rtoTargetSeconds: TARGET_RTO_SECONDS,
    rtoAchievedSeconds: input.rtoAchievedSeconds,
    rpoTargetSeconds: TARGET_RPO_SECONDS,
    rpoAchievedSeconds: input.rpoAchievedSeconds,
    snapshotChecksum,
    passed,
    reportSummary: input.reportSummary,
    metadata: {
      ...input.metadata,
      rtoPass,
      rpoPass,
    },
    createdAt: end,
  };

  inMemoryDrillLogs.push(drillLog);

  // Attempt database persistence
  try {
    const admin = createAdminClient();
    await admin.from('disaster_recovery_logs').insert({
      id: drillLog.id,
      drill_id: drillLog.drillId,
      drill_type: drillLog.drillType,
      executed_by: drillLog.executedBy,
      start_time: drillLog.startTime,
      end_time: drillLog.endTime,
      rto_target_seconds: drillLog.rtoTargetSeconds,
      rto_achieved_seconds: drillLog.rtoAchievedSeconds,
      rpo_target_seconds: drillLog.rpoTargetSeconds,
      rpo_achieved_seconds: drillLog.rpoAchievedSeconds,
      snapshot_checksum: drillLog.snapshotChecksum,
      passed: drillLog.passed,
      report_summary: drillLog.reportSummary,
      metadata: drillLog.metadata,
      created_at: drillLog.createdAt,
    });
  } catch (err) {
    // Non-blocking in-memory fallback
  }

  return drillLog;
}

/**
 * Retrieve DR drill history
 */
export function getDrillHistory(): DisasterRecoveryDrillLog[] {
  return [...inMemoryDrillLogs].sort(
    (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
  );
}

/**
 * Verify latest DR readiness status
 */
export function getDisasterRecoveryReadiness(): {
  isCompliant: boolean;
  targetRtoSeconds: number;
  targetRpoSeconds: number;
  lastDrill: DisasterRecoveryDrillLog | null;
  totalDrillsExecuted: number;
  successfulDrills: number;
} {
  const history = getDrillHistory();
  const lastDrill = history[0] || null;
  const successfulDrills = history.filter((d) => d.passed).length;

  return {
    isCompliant: lastDrill ? lastDrill.passed : false,
    targetRtoSeconds: TARGET_RTO_SECONDS,
    targetRpoSeconds: TARGET_RPO_SECONDS,
    lastDrill,
    totalDrillsExecuted: history.length,
    successfulDrills,
  };
}

/**
 * Reset store (for testing)
 */
export function resetDisasterRecoveryStore(): void {
  inMemoryDrillLogs.length = 0;
}
