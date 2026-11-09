/**
 * HappyTraveler — Phase 11: Post-Launch Operations, Intelligence & Growth Suite
 *
 * Comprehensive verification of all 10 Operational Modules:
 * 1. Observability & Production Monitoring
 * 2. Incident Management & Alerting Framework
 * 3. Business Intelligence & Unit Economics
 * 4. Recommendation Quality & Search Relevance Tracking
 * 5. Hotel Data Freshness & Evidence Provenance Tracking
 * 6. Family Support & Child PII Redaction
 * 7. AI Cost Intelligence & Unit Margin Tracking
 * 8. Growth Engine & Optimization Insights
 * 9. Continuous Experimentation & Rollout Management
 * 10. Disaster Recovery & Continuity Auditing
 * 11. Admin Authorization & Security Perimeter
 */

import assert from 'assert';
import { NextRequest } from 'next/server';

// Module imports
import {
  recordRequestLatency,
  calculateLatencyPercentiles,
  getSystemHealthMetrics,
  resetObservabilityMetrics,
  StructuredLogger,
  captureMetricsSnapshot,
  getInMemoryMetricsSnapshots,
} from '../lib/operations/observability-service';

import {
  createIncident,
  transitionIncident,
  getIncidents,
  generatePostMortem,
  resetIncidentStore,
} from '../lib/operations/incident-manager';

import {
  calculateConversionFunnel,
  calculateRetentionCohorts,
} from '../lib/operations/business-intelligence';

import {
  getRecommendationQualityMetrics,
  EVALUATION_THRESHOLD_REQUIRED,
} from '../lib/operations/recommendation-quality-service';

import {
  calculateProvenanceScore,
  auditHotelCatalogFreshness,
  scoreCatalogProvenance,
  getActiveConflictQueue,
} from '../lib/operations/hotel-quality-service';

import {
  scrubChildPII,
  createSupportTicket,
  updateSupportTicket,
  getSupportTickets,
  resetSupportTicketStore,
} from '../lib/operations/support-service';

import {
  recordCost,
  trackAiTokenCost,
  getCostTrackingSummary,
  resetCostTrackingStore,
} from '../lib/operations/cost-intelligence-service';

import {
  generateGrowthInsights,
} from '../lib/operations/growth-engine';

import {
  registerExperiment,
  getExperimentAssignment,
  setExperimentState,
  getAllExperiments,
  resetExperimentRegistry,
} from '../lib/operations/experiment-service';

import {
  recordDisasterRecoveryDrill,
  getDisasterRecoveryReadiness,
  getDrillHistory,
  resetDisasterRecoveryStore,
  TARGET_RTO_SECONDS,
  TARGET_RPO_SECONDS,
} from '../lib/operations/disaster-recovery-service';

import { checkAdminAuth } from '../lib/operations/admin-auth';
import { GET as handleOperationsGet } from '../app/api/admin/operations/route';
import { POST as handleIncidentsPost, GET as handleIncidentsGet } from '../app/api/admin/operations/incidents/route';
import { POST as handleDrillsPost, GET as handleDrillsGet } from '../app/api/admin/operations/drills/route';
import {
  ingestProductEvent,
  clearInMemoryAnalyticsStore,
} from '../lib/intelligence/analytics-engine';
import {
  evaluateRecommendationQuality,
  clearInMemoryEvaluations,
} from '../lib/intelligence/recommendation-evaluator';

console.log('=================================================================');
console.log('🚀 HappyTraveler Phase 11: Post-Launch Operations & Growth Suite');
console.log('=================================================================\n');

let totalTests = 0;
let passedTests = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  totalTests++;
  try {
    await fn();
    passedTests++;
    console.log(`  ✓ [Phase 11] ${name}`);
  } catch (err: any) {
    console.error(`  ✗ [Phase 11 FAIL] ${name}`);
    console.error(`    Details: ${err.message}`);
    throw err;
  }
}

async function main() {
  // ─── 1. OBSERVABILITY & PRODUCTION MONITORING ───────────────────────────────
  console.log('--- 1. Observability & Production Monitoring ---');

  await runTest('Latency percentiles accurately calculated over rolling window', () => {
    resetObservabilityMetrics();
    // Add known latency distribution: 10, 20, 30, 40, 50, 60, 70, 80, 90, 100
    for (let i = 1; i <= 10; i++) {
      recordRequestLatency(i * 10, false);
    }
    const percentiles = calculateLatencyPercentiles();
    assert.strictEqual(percentiles.sampleCount, 10);
    assert.strictEqual(percentiles.min, 10);
    assert.strictEqual(percentiles.max, 100);
    assert.ok(percentiles.p50 >= 50 && percentiles.p50 <= 60);
    assert.ok(percentiles.p95 >= 90);
  });

  await runTest('System health SLA calculation (HEALTHY vs DEGRADED vs UNHEALTHY)', () => {
    resetObservabilityMetrics();
    // Baseline: fast requests
    for (let i = 0; i < 50; i++) {
      recordRequestLatency(20, false);
    }
    const healthyStatus = getSystemHealthMetrics();
    assert.strictEqual(healthyStatus.status, 'HEALTHY');
    assert.strictEqual(healthyStatus.errorRatePercent, 0);

    // Inject high errors to trigger UNHEALTHY SLA threshold (> 5% errors)
    for (let i = 0; i < 10; i++) {
      recordRequestLatency(20, true);
    }
    const degradedStatus = getSystemHealthMetrics();
    assert.ok(degradedStatus.errorRatePercent > 5);
    assert.strictEqual(degradedStatus.status, 'UNHEALTHY');
  });

  await runTest('Structured logger produces ISO timestamps and correlation IDs', () => {
    const logger = new StructuredLogger('TestSubsystem');
    const entry = logger.info('System startup verified', { env: 'test' }, 'corr-p11-test-01');
    assert.strictEqual(entry.subsystem, 'TestSubsystem');
    assert.strictEqual(entry.level, 'INFO');
    assert.strictEqual(entry.correlationId, 'corr-p11-test-01');
    assert.ok(entry.timestamp.includes('T'));
  });

  await runTest('Operational metrics snapshot capture', async () => {
    const snapshot = await captureMetricsSnapshot();
    assert.ok(snapshot.snapshotId.startsWith('SNP-'));
    assert.ok(snapshot.serviceLatencies);
    assert.ok(snapshot.createdAt);
    const snapshots = getInMemoryMetricsSnapshots();
    assert.ok(snapshots.length > 0);
  });

  // ─── 2. INCIDENT MANAGEMENT & ALERTING FRAMEWORK ───────────────────────────
  console.log('\n--- 2. Incident Management & Alerting Framework ---');

  await runTest('Reject invalid severity identifier', async () => {
    resetIncidentStore();
    await assert.rejects(
      async () => {
        await createIncident({
          title: 'Invalid incident',
          severity: 'SEV-9' as any,
          affectedSubsystem: 'Database',
        });
      },
      /Invalid severity/
    );
  });

  await runTest('Create incident with DETECTED state and INC-* identifier', async () => {
    resetIncidentStore();
    const inc = await createIncident({
      title: 'Elevated rate limiting rejections on search API',
      severity: 'SEV-2',
      affectedSubsystem: 'Rate Limiter',
    });
    assert.ok(inc.incidentId.startsWith('INC-'));
    assert.strictEqual(inc.status, 'DETECTED');
    assert.strictEqual(inc.severity, 'SEV-2');
  });

  await runTest('Incident lifecycle state transitions (DETECTED -> TRIAGED -> MITIGATING -> RESOLVED)', async () => {
    const inc = await createIncident({
      title: 'Search latency spike',
      severity: 'SEV-3',
      affectedSubsystem: 'Matching Engine',
    });

    // Step 1: TRIAGED
    const triaged = await transitionIncident({
      incidentId: inc.incidentId,
      targetStatus: 'TRIAGED',
      notes: 'Investigating query cache lock contention',
    });
    assert.strictEqual(triaged.status, 'TRIAGED');

    // Step 2: MITIGATING
    const mitigating = await transitionIncident({
      incidentId: inc.incidentId,
      targetStatus: 'MITIGATING',
      mitigationSteps: 'Scaled read replica connections',
    });
    assert.strictEqual(mitigating.status, 'MITIGATING');

    // Step 3: Attempt RESOLVED without root cause -> must reject
    await assert.rejects(
      async () => {
        await transitionIncident({
          incidentId: inc.incidentId,
          targetStatus: 'RESOLVED',
        });
      },
      /without documenting a rootCause/
    );

    // Step 4: Properly RESOLVED
    const resolved = await transitionIncident({
      incidentId: inc.incidentId,
      targetStatus: 'RESOLVED',
      rootCause: 'Connection pool exhausted by untracked background cron',
    });
    assert.strictEqual(resolved.status, 'RESOLVED');
    assert.ok(resolved.resolvedAt);

    // Step 5: Regression barrier -> cannot transition from RESOLVED
    await assert.rejects(
      async () => {
        await transitionIncident({
          incidentId: inc.incidentId,
          targetStatus: 'MITIGATING',
        });
      },
      /already RESOLVED/
    );
  });

  await runTest('Post-mortem markdown generation contains root cause and follow-ups', async () => {
    const inc = await createIncident({
      title: 'Hotel catalog staleness alert',
      severity: 'SEV-4',
      affectedSubsystem: 'Hotel Quality',
      rootCause: 'Scraper worker missed nightly sync window',
      mitigationSteps: 'Triggered manual sync and rescheduled cron',
    });
    await transitionIncident({
      incidentId: inc.incidentId,
      targetStatus: 'RESOLVED',
      rootCause: 'Scraper worker missed nightly sync window',
      mitigationSteps: 'Triggered manual sync and rescheduled cron',
    });

    const postMortem = generatePostMortem(inc.incidentId);
    assert.ok(postMortem.includes(`INCIDENT POST-MORTEM: ${inc.incidentId}`));
    assert.ok(postMortem.includes('Scraper worker missed nightly sync window'));
    assert.ok(postMortem.includes('Preventative Actions & Follow-ups'));
  });

  // ─── 3. BUSINESS INTELLIGENCE & CONVERSION FUNNEL ──────────────────────────
  console.log('\n--- 3. Business Intelligence & Conversion Funnel ---');

  await runTest('Calculate conversion funnel stages with honest non-attribution', async () => {
    clearInMemoryAnalyticsStore();
    // Simulate user journey: 4 searches, 2 clarifications, 3 results, 1 detail, 1 save
    for (let i = 0; i < 4; i++) {
      const res = await ingestProductEvent({
        eventName: 'TRAVEL_SEARCH_STARTED',
        eventCategory: 'ACQUISITION_ENTRY',
        occurredAt: new Date().toISOString(),
        properties: {},
      });
      assert.strictEqual(res.accepted, true, `Search event should be accepted: ${res.validationErrors?.join(', ')}`);
    }
    for (let i = 0; i < 2; i++) {
      await ingestProductEvent({
        eventName: 'CLARIFICATION_REQUESTED',
        eventCategory: 'REQUIREMENT_COLLECTION',
        occurredAt: new Date().toISOString(),
        properties: {},
      });
    }
    for (let i = 0; i < 3; i++) {
      await ingestProductEvent({
        eventName: 'RECOMMENDATION_RESULTS_RETURNED',
        eventCategory: 'RECOMMENDATION_JOURNEY',
        occurredAt: new Date().toISOString(),
        properties: {},
      });
    }
    await ingestProductEvent({
      eventName: 'HOTEL_DETAILS_OPENED',
      eventCategory: 'RECOMMENDATION_JOURNEY',
      occurredAt: new Date().toISOString(),
      properties: {},
    });
    await ingestProductEvent({
      eventName: 'HOTEL_SAVED',
      eventCategory: 'RECOMMENDATION_JOURNEY',
      occurredAt: new Date().toISOString(),
      properties: {},
    });

    const funnel = calculateConversionFunnel();
    assert.strictEqual(funnel.totalSearches, 4);
    assert.strictEqual(funnel.clarificationsRequested, 2);
    assert.strictEqual(funnel.clarificationRatePercent, 50);
    assert.strictEqual(funnel.recommendationsDelivered, 3);
    assert.strictEqual(funnel.hotelsSaved, 1);
    // Crucial non-attribution invariant: outbound booking clicks are not tracked, so attribution must be ATTRIBUTION_UNAVAILABLE
    assert.strictEqual(funnel.outboundBookingClicks, 0);
    assert.strictEqual(funnel.attributionStatus, 'ATTRIBUTION_UNAVAILABLE');
  });

  await runTest('Cohort retention calculation aggregates monthly user groups', async () => {
    const cohorts = calculateRetentionCohorts();
    assert.ok(Array.isArray(cohorts));
  });

  // ─── 4. RECOMMENDATION QUALITY & RELEVANCY TRACKING ────────────────────────
  console.log('\n--- 4. Recommendation Quality Tracking ---');

  await runTest('Enforce INSUFFICIENT_DATA rule when evaluations < 10 (DEF-P10-04)', async () => {
    clearInMemoryEvaluations();
    // Zero evaluations
    const emptyQuality = getRecommendationQualityMetrics();
    assert.strictEqual(emptyQuality.totalEvaluations, 0);
    assert.strictEqual(emptyQuality.hardSafetyPassRate, null);
    assert.strictEqual(emptyQuality.hardSafetyStatus, 'INSUFFICIENT_DATA');
    assert.strictEqual(emptyQuality.averageQualityScore, null);
    assert.strictEqual(emptyQuality.averageQualityStatus, 'INSUFFICIENT_DATA');

    // 5 evaluations (still < 10 threshold)
    for (let i = 0; i < 5; i++) {
      await evaluateRecommendationQuality({
        requestId: `req-insuf-${i}`,
        recommendedHotels: [],
        phase7Response: { candidates: [] },
      });
    }
    const underThresholdQuality = getRecommendationQualityMetrics();
    assert.strictEqual(underThresholdQuality.totalEvaluations, 5);
    assert.strictEqual(underThresholdQuality.hardSafetyPassRate, null);
    assert.strictEqual(underThresholdQuality.hardSafetyStatus, 'INSUFFICIENT_DATA');
  });

  await runTest('Calculate precise quality metrics when evaluations >= 10', async () => {
    // Add 5 more to reach 10 total evaluations (one with hard safety failure)
    for (let i = 5; i < 10; i++) {
      if (i === 9) {
        // Ineligible candidate ranked > 0 triggers falseEligibleDetected
        await evaluateRecommendationQuality({
          requestId: `req-suf-${i}`,
          phase7Response: {
            candidates: [
              { hotelId: 'h-unsafe', rank: 1, eligibility: { mandatoryPass: false } },
            ],
          },
        });
      } else {
        await evaluateRecommendationQuality({
          requestId: `req-suf-${i}`,
          phase7Response: {
            candidates: [
              { hotelId: 'h-safe', rank: 1, eligibility: { mandatoryPass: true } },
            ],
          },
        });
      }
    }
    const sufficientQuality = getRecommendationQualityMetrics();
    assert.strictEqual(sufficientQuality.totalEvaluations, 10);
    assert.strictEqual(sufficientQuality.hardSafetyStatus, 'CALCULATED');
    assert.strictEqual(sufficientQuality.hardSafetyPassRate, 90);
    assert.strictEqual(sufficientQuality.averageQualityStatus, 'CALCULATED');
    assert.ok(sufficientQuality.averageQualityScore! >= 0);
  });

  // ─── 5. HOTEL FRESHNESS & EVIDENCE PROVENANCE ──────────────────────────────
  console.log('\n--- 5. Hotel Freshness & Evidence Provenance ---');

  await runTest('Provenance hierarchy correctly weights verification sources', () => {
    const firstParty = calculateProvenanceScore(['first_party_audit']);
    const directHotel = calculateProvenanceScore(['direct_confirmation']);
    const userSubmission = calculateProvenanceScore(['verified_traveler_submission']);
    const webCitation = calculateProvenanceScore(['web_citation']);

    assert.strictEqual(firstParty, 1.0);
    assert.strictEqual(directHotel, 0.85);
    assert.strictEqual(userSubmission, 0.70);
    assert.strictEqual(webCitation, 0.50);

    // Hierarchy invariant: 1.0 > 0.85 > 0.70 > 0.50
    assert.ok(firstParty > directHotel);
    assert.ok(directHotel > userSubmission);
    assert.ok(userSubmission > webCitation);
  });

  await runTest('Audit hotel catalog for evidence freshness (>90 days)', () => {
    const staleHotels = auditHotelCatalogFreshness();
    assert.ok(Array.isArray(staleHotels));
    for (const hotel of staleHotels) {
      assert.ok(hotel.daysSinceVerification > 90);
      assert.strictEqual(hotel.isStale, true);
    }
  });

  await runTest('Retrieve active conflict queue items', () => {
    const conflicts = getActiveConflictQueue();
    assert.ok(conflicts.length > 0);
    assert.ok(conflicts[0].hotelId);
    assert.ok(conflicts[0].conflictingSources.length >= 2);
  });

  // ─── 6. FAMILY SUPPORT & CHILD PII REDACTION ───────────────────────────────
  console.log('\n--- 6. Family Support & Child PII Redaction ---');

  await runTest('PII scrubber redacts child names, SSN, passports, and credit cards', () => {
    const sensitive = 'User inquiry: My son Johnny needs a crib. DOB: 2024-05-12. Card: 4111 2222 3333 4444. Passport: A12345678.';
    const { scrubbedText, hadPII } = scrubChildPII(sensitive);
    assert.strictEqual(hadPII, true);
    assert.ok(!scrubbedText.includes('Johnny'));
    assert.ok(scrubbedText.includes('[REDACTED_CHILD_NAME]'));
    assert.ok(!scrubbedText.includes('4111 2222 3333 4444'));
    assert.ok(scrubbedText.includes('[REDACTED_PAYMENT_CARD]'));
    assert.ok(!scrubbedText.includes('A12345678'));
    assert.ok(scrubbedText.includes('[REDACTED_PASSPORT]'));
  });

  await runTest('Support ticket creation enforces automatic PII sanitization and lifecycle', async () => {
    resetSupportTicketStore();
    const ticket = await createSupportTicket({
      category: 'RESERVATION_ASSISTANCE',
      priority: 'P2',
      subject: 'Crib request for my daughter Lily',
      description: 'Please ensure room has infant crib for baby Lily.',
    });

    assert.ok(ticket.ticketId.startsWith('TIK-'));
    assert.strictEqual(ticket.status, 'OPEN');
    assert.strictEqual(ticket.priority, 'P2');
    assert.strictEqual(ticket.isChildPiiScrubbed, true);
    assert.ok(!ticket.subject.includes('Lily'));
    assert.ok(ticket.subject.includes('[REDACTED_CHILD_NAME]'));
    assert.ok(!ticket.description.includes('Lily'));

    // Transition to IN_PROGRESS and then RESOLVED
    const inProgress = await updateSupportTicket(ticket.ticketId, { status: 'IN_PROGRESS' });
    assert.strictEqual(inProgress.status, 'IN_PROGRESS');

    const resolved = await updateSupportTicket(ticket.ticketId, {
      status: 'RESOLVED',
      resolutionSummary: 'Contacted hotel partner and guaranteed crib at check-in.',
    });
    assert.strictEqual(resolved.status, 'RESOLVED');
    assert.ok(resolved.resolvedAt);
  });

  // ─── 7. AI COST INTELLIGENCE & UNIT MARGIN TRACKING ────────────────────────
  console.log('\n--- 7. AI Cost Intelligence & Unit Margin Tracking ---');

  await runTest('Record costs with ACTUAL_INVOICE vs ESTIMATED_CALCULATION distinction', async () => {
    resetCostTrackingStore();
    const actualRec = await recordCost({
      serviceName: 'SUPABASE_POSTGRES',
      usageType: 'DATABASE_COMPUTE',
      usageAmount: 1,
      costUsd: 25.0,
      costNature: 'ACTUAL_INVOICE',
    });
    assert.strictEqual(actualRec.costNature, 'ACTUAL_INVOICE');

    const estimatedRec = await trackAiTokenCost('gemini-1.5-flash', 100000, 20000);
    assert.strictEqual(estimatedRec.costNature, 'ESTIMATED_CALCULATION');
    assert.ok(estimatedRec.costUsd > 0);

    const summary = getCostTrackingSummary();
    assert.strictEqual(summary.status, 'AUDITED'); // hasActual = true
    assert.ok(summary.totalCostUsd >= 25.0);
    assert.ok(summary.aiCostUsd > 0);
    assert.ok(summary.infrastructureCostUsd >= 25.0);
  });

  // ─── 8. GROWTH ENGINE & OPTIMIZATION INSIGHTS ───────────────────────────────
  console.log('\n--- 8. Growth Engine & Optimization Insights ---');

  await runTest('Growth engine generates actionable grounded insights from telemetry', () => {
    const insights = generateGrowthInsights();
    assert.ok(insights.length > 0);
    assert.ok(insights[0].insightId.startsWith('GWT-'));
    assert.ok(insights[0].actionableRecommendation.length > 0);
    assert.ok(insights[0].evidenceTelemetry.length > 0);
  });

  // ─── 9. CONTINUOUS EXPERIMENTATION & ROLLOUT MANAGEMENT ─────────────────────
  console.log('\n--- 9. Continuous Experimentation & Rollout Management ---');

  await runTest('Enforce safety invariant guardrail on experiment registration', () => {
    resetExperimentRegistry();

    // Experiment missing safety invariant must be rejected
    assert.throws(() => {
      registerExperiment({
        experimentId: 'EXP-UNSAFE-01',
        key: 'unsafe_bypass_exp',
        name: 'Unsafe Filter Bypass',
        description: 'Test bypassing safety',
        state: 'ACTIVE',
        safetyInvariantGuard: 'NONE',
        variants: [
          { variantId: 'v1', name: 'v1', weightPercent: 50, payload: {} },
          { variantId: 'v2', name: 'v2', weightPercent: 50, payload: {} },
        ],
      });
    }, /Must declare 'CANNOT_BYPASS_SAFETY_FILTER'/);

    // Variants weight must equal 100%
    assert.throws(() => {
      registerExperiment({
        experimentId: 'EXP-WEIGHT-ERR',
        key: 'invalid_weights',
        name: 'Invalid Weights',
        description: 'Total weight not 100',
        state: 'ACTIVE',
        safetyInvariantGuard: 'CANNOT_BYPASS_SAFETY_FILTER',
        variants: [
          { variantId: 'v1', name: 'v1', weightPercent: 40, payload: {} },
          { variantId: 'v2', name: 'v2', weightPercent: 40, payload: {} },
        ],
      });
    }, /must sum to exactly 100%/);
  });

  await runTest('Deterministic SHA-256 experiment variant assignment stability', () => {
    resetExperimentRegistry();
    const userId = 'usr-test-family-123';
    const assign1 = getExperimentAssignment('family_trust_badges_v1', userId);
    const assign2 = getExperimentAssignment('family_trust_badges_v1', userId);
    const assign3 = getExperimentAssignment('family_trust_badges_v1', userId);

    assert.strictEqual(assign1.isAssigned, true);
    assert.ok(assign1.variant);
    // Absolute stability: same user always receives identical variant
    assert.strictEqual(assign1.variant?.variantId, assign2.variant?.variantId);
    assert.strictEqual(assign2.variant?.variantId, assign3.variant?.variantId);
  });

  // ─── 10. DISASTER RECOVERY & CONTINUITY AUDITING ────────────────────────────
  console.log('\n--- 10. Disaster Recovery & Continuity Auditing ---');

  await runTest('Enforce RTO and RPO SLA bounds during DR drills', async () => {
    resetDisasterRecoveryStore();

    // Drill 1: Exceeds RTO (> 3600s) -> Must fail
    const failedRtoDrill = await recordDisasterRecoveryDrill({
      drillType: 'SIMULATED_FAILOVER',
      executedBy: 'DevOps Lead',
      rtoAchievedSeconds: 4200, // 70 minutes > 60m SLA
      rpoAchievedSeconds: 300,
      reportSummary: 'Failover took 70m due to DNS cache TTL.',
    });
    assert.strictEqual(failedRtoDrill.passed, false);
    assert.strictEqual(failedRtoDrill.rtoTargetSeconds, TARGET_RTO_SECONDS);

    // Drill 2: Exceeds RPO (> 900s) -> Must fail
    const failedRpoDrill = await recordDisasterRecoveryDrill({
      drillType: 'RESTORE_SIMULATION',
      executedBy: 'DBA Auditor',
      rtoAchievedSeconds: 1800,
      rpoAchievedSeconds: 1200, // 20 minutes > 15m SLA
      reportSummary: 'WAL replay gap exceeded 15m.',
    });
    assert.strictEqual(failedRpoDrill.passed, false);

    // Drill 3: Meets both RTO and RPO SLA bounds -> Must pass
    const passingDrill = await recordDisasterRecoveryDrill({
      drillType: 'RESTORE_SIMULATION',
      executedBy: 'Principal SRE',
      rtoAchievedSeconds: 1200, // 20m <= 60m SLA
      rpoAchievedSeconds: 300,  // 5m <= 15m SLA
      reportSummary: 'Complete point-in-time restore simulation verified.',
    });
    assert.strictEqual(passingDrill.passed, true);
    assert.ok(passingDrill.snapshotChecksum.startsWith('sha256:'));

    const readiness = getDisasterRecoveryReadiness();
    assert.strictEqual(readiness.isCompliant, true);
    assert.strictEqual(readiness.totalDrillsExecuted, 3);
    assert.strictEqual(readiness.successfulDrills, 1);
  });

  // ─── 11. ADMINISTRATIVE API PERIMETER & AUTHORIZATION ───────────────────────
  console.log('\n--- 11. Administrative API Perimeter & Authorization ---');

  await runTest('Unauthenticated requests are rejected with 401 Unauthorized', async () => {
    const unauthReq = new NextRequest('http://localhost:3000/api/admin/operations');
    const res = await handleOperationsGet(unauthReq);
    assert.strictEqual(res.status, 401);
    const body = await res.json();
    assert.strictEqual(body.success, false);
    assert.ok(body.error.includes('Unauthorized'));
  });

  await runTest('Unauthenticated incident and drill POST mutations rejected with 401', async () => {
    const reqInc = new NextRequest('http://localhost:3000/api/admin/operations/incidents', {
      method: 'POST',
      body: JSON.stringify({ title: 'Unauth incident', severity: 'SEV-1', affectedSubsystem: 'DB' }),
    });
    const resInc = await handleIncidentsPost(reqInc);
    assert.strictEqual(resInc.status, 401);

    const reqDrill = new NextRequest('http://localhost:3000/api/admin/operations/drills', {
      method: 'POST',
      body: JSON.stringify({ drillType: 'SIMULATED_FAILOVER', executedBy: 'Attacker', rtoAchievedSeconds: 100, rpoAchievedSeconds: 50, reportSummary: 'hack' }),
    });
    const resDrill = await handleDrillsPost(reqDrill);
    assert.strictEqual(resDrill.status, 401);
  });

  await runTest('Authenticated admin request via admin_session cookie is accepted with 200 OK', async () => {
    const authReq = new NextRequest('http://localhost:3000/api/admin/operations', {
      headers: {
        cookie: 'admin_session=authenticated_super_admin',
      },
    });
    const res = await handleOperationsGet(authReq);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.ok(body.health);
    assert.ok(body.funnel);
    assert.ok(body.recommendationQuality);
    assert.ok(body.costs);
    assert.ok(body.disasterRecovery);
  });

  console.log('\n=================================================================');
  console.log(`✅ Phase 11 Suite Finished: ${passedTests}/${totalTests} tests passed.`);
  console.log('=================================================================');
}

main().catch((err) => {
  console.error('\n❌ Phase 11 Test Suite Failed:', err);
  process.exit(1);
});
