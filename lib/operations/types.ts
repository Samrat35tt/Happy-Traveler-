/**
-- ==============================================================================
-- lib/operations/types.ts
-- Phase 11 — Post-Launch Operations, Intelligence & Growth
-- Master Type Contracts and Interfaces
-- ==============================================================================
*/

// ─────────────────────────────────────────────────────────────────────────────
// 1. OBSERVABILITY & PRODUCTION MONITORING
// ─────────────────────────────────────────────────────────────────────────────

export interface LatencyPercentiles {
  p50: number;
  p95: number;
  p99: number;
  min: number;
  max: number;
  sampleCount: number;
}

export interface SystemHealthMetrics {
  status: 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY';
  uptimeSeconds: number;
  errorRatePercent: number;
  latencies: LatencyPercentiles;
  queueDepth: number;
  dlqCount: number;
  diskSpoolDepth: number;
  activeDbConnections: number;
  memoryUsageMb: number;
  cpuUsagePercent: number;
  timestamp: string;
}

export interface StructuredLogEntry {
  correlationId: string;
  userId?: string;
  anonymousSessionId?: string;
  subsystem: string;
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';
  message: string;
  durationMs?: number;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

export interface OperationalMetricsSnapshot {
  snapshotId: string;
  windowStart: string;
  windowEnd: string;
  serviceLatencies: LatencyPercentiles;
  errorRatePercent: number;
  queueBacklogDepth: number;
  queueDlqCount: number;
  diskSpoolDepth: number;
  activeConnections: number;
  memoryUsageMb: number;
  cpuUsagePercent: number;
  metadata: Record<string, unknown>;
  createdAt: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. INCIDENT MANAGEMENT & ALERTING FRAMEWORK
// ─────────────────────────────────────────────────────────────────────────────

export type IncidentSeverity = 'SEV-1' | 'SEV-2' | 'SEV-3' | 'SEV-4';
export type IncidentStatus = 'DETECTED' | 'TRIAGED' | 'MITIGATING' | 'RESOLVED';

export interface OperationalIncident {
  id: string;
  incidentId: string;
  title: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  affectedSubsystem: string;
  rootCause?: string;
  mitigationSteps?: string;
  postMortemUrl?: string;
  metadata: Record<string, unknown>;
  detectedAt: string;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IncidentCreateInput {
  title: string;
  severity: IncidentSeverity;
  affectedSubsystem: string;
  rootCause?: string;
  mitigationSteps?: string;
  metadata?: Record<string, unknown>;
}

export interface IncidentTransitionInput {
  incidentId: string;
  targetStatus: IncidentStatus;
  notes?: string;
  rootCause?: string;
  mitigationSteps?: string;
  postMortemUrl?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. BUSINESS INTELLIGENCE & UNIT ECONOMICS REPORTING
// ─────────────────────────────────────────────────────────────────────────────

export interface ConversionFunnelMetrics {
  totalSearches: number;
  clarificationsRequested: number;
  recommendationsDelivered: number;
  hotelDetailsInspected: number;
  hotelsSaved: number;
  outboundBookingClicks: number;
  // Rates
  clarificationRatePercent: number;
  recommendationYieldRatePercent: number;
  detailEngagementRatePercent: number;
  saveRatePercent: number;
  outboundClickRatePercent: number;
  attributionStatus: 'GROUNDED_TELEMETRY' | 'ATTRIBUTION_UNAVAILABLE' | 'ESTIMATED';
}

export interface CohortRetentionMetric {
  cohortDate: string; // YYYY-MM
  cohortSize: number;
  day1RetentionPercent: number;
  day7RetentionPercent: number;
  day30RetentionPercent: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. RECOMMENDATION QUALITY & SEARCH RELEVANCE TRACKING
// ─────────────────────────────────────────────────────────────────────────────

export type MetricConfidenceStatus = 'CALCULATED' | 'INSUFFICIENT_DATA';

export interface RecommendationQualityMetrics {
  totalEvaluations: number;
  hardSafetyPassRate: number | null;
  hardSafetyStatus: MetricConfidenceStatus;
  averageQualityScore: number | null;
  averageQualityStatus: MetricConfidenceStatus;
  zeroResultRatePercent: number | null;
  zeroResultStatus: MetricConfidenceStatus;
  clarificationTriggerRatePercent: number | null;
  clarificationStatus: MetricConfidenceStatus;
  evaluationThresholdRequired: number;
  windowDays: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. HOTEL DATA FRESHNESS & EVIDENCE PROVENANCE TRACKING
// ─────────────────────────────────────────────────────────────────────────────

export interface StaleHotelRecord {
  hotelId: string;
  hotelName: string;
  destination: string;
  lastVerifiedAt: string;
  daysSinceVerification: number;
  isStale: boolean; // true if > 90 days
  staleAmenities: string[];
}

export interface ProvenanceScoreRecord {
  hotelId: string;
  hotelName: string;
  provenanceScore: number; // 0.0 - 1.0 based on evidence sources
  verificationSources: string[];
  hasFirstPartyAudit: boolean;
  hasDirectConfirmation: boolean;
  hasUserEvidence: boolean;
  hasWebCitationOnly: boolean;
}

export interface ConflictQueueItem {
  hotelId: string;
  hotelName: string;
  field: string;
  conflictingSources: string[];
  detectedAt: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  resolutionStatus: 'PENDING_AUDIT' | 'RESOLVED';
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. FAMILY SUPPORT & ESCALATION SYSTEM
// ─────────────────────────────────────────────────────────────────────────────

export type TicketPriority = 'P1' | 'P2' | 'P3' | 'P4';
export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED';

export interface SupportTicket {
  id: string;
  ticketId: string;
  userId?: string;
  anonymousSessionId?: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  subject: string;
  description: string;
  internalNotes?: string;
  resolutionSummary?: string;
  isChildPiiScrubbed: boolean;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
}

export interface TicketCreateInput {
  userId?: string;
  anonymousSessionId?: string;
  category: string;
  priority: TicketPriority;
  subject: string;
  description: string;
  internalNotes?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. AI COST INTELLIGENCE & UNIT MARGIN TRACKING
// ─────────────────────────────────────────────────────────────────────────────

export type CostNature = 'ACTUAL_INVOICE' | 'ESTIMATED_CALCULATION';

export interface CostRecord {
  id: string;
  recordId: string;
  recordDate: string;
  serviceName: 'GEMINI_AI' | 'CLAUDE_AI' | 'SUPABASE_POSTGRES' | 'RENDER_HOSTING' | 'STORAGE_BLOBS';
  usageType: string;
  usageAmount: number;
  costUsd: number;
  costNature: CostNature;
  currency: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CostTrackingSummary {
  periodDays: number;
  totalCostUsd: number;
  aiCostUsd: number;
  infrastructureCostUsd: number;
  costPerSearchUsd: number | null;
  costPerRecommendationUsd: number | null;
  breakdownByService: Record<string, { costUsd: number; costNature: CostNature }>;
  status: 'AUDITED' | 'ESTIMATED';
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. GROWTH ENGINE & OPTIMIZATION INSIGHTS
// ─────────────────────────────────────────────────────────────────────────────

export interface GrowthInsight {
  insightId: string;
  category: 'FUNNEL_BOTTLENECK' | 'DEMAND_GAP' | 'RETENTION_OPPORTUNITY' | 'CATALOG_EXPANSION';
  title: string;
  description: string;
  potentialImpact: 'HIGH' | 'MEDIUM' | 'LOW';
  evidenceTelemetry: string;
  actionableRecommendation: string;
  detectedAt: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. CONTINUOUS EXPERIMENTATION & ROLLOUT MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────

export type ExperimentState = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED';

export interface ExperimentVariant {
  variantId: string;
  name: string;
  weightPercent: number;
  payload: Record<string, unknown>;
}

export interface ExperimentDefinition {
  experimentId: string;
  key: string;
  name: string;
  description: string;
  state: ExperimentState;
  variants: ExperimentVariant[];
  targetAudience?: string;
  safetyInvariantGuard: string; // e.g. "CANNOT_BYPASS_SAFETY_FILTER"
  startDate?: string;
  endDate?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 10. DISASTER RECOVERY & CONTINUITY AUDITING
// ─────────────────────────────────────────────────────────────────────────────

export interface DisasterRecoveryDrillLog {
  id: string;
  drillId: string;
  drillType: 'SIMULATED_FAILOVER' | 'SNAPSHOT_INTEGRITY_AUDIT' | 'RESTORE_SIMULATION';
  executedBy: string;
  startTime: string;
  endTime: string;
  rtoTargetSeconds: number; // Max allowable: 3600s (60m)
  rtoAchievedSeconds: number;
  rpoTargetSeconds: number; // Max allowable: 900s (15m)
  rpoAchievedSeconds: number;
  snapshotChecksum: string;
  passed: boolean;
  reportSummary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}
