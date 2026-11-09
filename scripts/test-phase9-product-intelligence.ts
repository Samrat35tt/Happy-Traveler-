import assert from 'assert';
import { validateAndSanitizeEvent } from '../lib/intelligence/event-schemas';
import { ingestProductEvent, clearInMemoryAnalyticsStore, getInMemoryEvents } from '../lib/intelligence/analytics-engine';
import { evaluateRecommendationQuality, clearInMemoryEvaluations } from '../lib/intelligence/recommendation-evaluator';
import { submitUserFeedback, updateFeedbackStatus, clearInMemoryFeedbackStore } from '../lib/intelligence/feedback-engine';
import { evaluateHotelDataQuality, getDestinationCoverageSummary } from '../lib/intelligence/data-quality-engine';
import { generateProductInsights, clearInMemoryInsights } from '../lib/intelligence/insight-engine';
import { createImprovementProposal, approveImprovementProposal, updateImprovementStatus, clearInMemoryProposals } from '../lib/intelligence/improvement-manager';
import { getExperimentVariant, evaluateExperimentResults } from '../lib/intelligence/experiment-manager';

console.log('=================================================================');
console.log('🚀 Phase 9: Product Intelligence & Improvement Automated Suite');
console.log('=================================================================');

let totalTests = 0;
let passedTests = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  totalTests++;
  try {
    await fn();
    passedTests++;
    console.log(`  ✓ [Phase 9] ${name}`);
  } catch (err: any) {
    console.error(`  ✗ [Phase 9 FAIL] ${name}`);
    console.error(`    ${err.message}`);
  }
}

async function main() {
  clearInMemoryAnalyticsStore();
  clearInMemoryEvaluations();
  clearInMemoryFeedbackStore();
  clearInMemoryInsights();
  clearInMemoryProposals();

  // ---------------------------------------------------------------------------
  // Suite 1: Event Ingestion & Privacy Safeguards
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 1: Event Ingestion & Privacy Safeguards ---');

  await runTest('P9-EVT-01: Validates and accepts well-formed product events', async () => {
    const raw = {
      eventName: 'TRAVEL_SEARCH_STARTED',
      eventCategory: 'ACQUISITION_ENTRY',
      eventVersion: '1.0.0',
      properties: {
        destination: 'Orlando, FL',
        resultsCount: 5,
      },
    };
    const res = await ingestProductEvent(raw);
    assert.strictEqual(res.accepted, true);
    assert.strictEqual(res.deduplicated, false);
    assert(Boolean(res.eventId));
  });

  await runTest('P9-EVT-02: Deduplicates identical event IDs', async () => {
    const eventId = `evt_dedup_${Date.now()}`;
    const raw = {
      eventId,
      eventName: 'HOTEL_CARD_VIEWED',
      eventCategory: 'RECOMMENDATION_JOURNEY',
      properties: { hotelId: 'h-1' },
    };

    const first = await ingestProductEvent(raw);
    assert.strictEqual(first.accepted, true);
    assert.strictEqual(first.deduplicated, false);

    const second = await ingestProductEvent(raw);
    assert.strictEqual(second.accepted, true);
    assert.strictEqual(second.deduplicated, true);
  });

  await runTest('P9-EVT-03: Rejects invalid or unsupported event names', async () => {
    const raw = {
      eventName: 'FABRICATED_UNSUPPORTED_ACTION',
      properties: {},
    };
    const res = await ingestProductEvent(raw);
    assert.strictEqual(res.accepted, false);
    assert(res.validationErrors?.some((e) => e.includes('Invalid or unsupported eventName')));
  });

  await runTest('P9-EVT-04: Privacy filter strictly strips children names and sensitive keys', () => {
    const raw = {
      eventName: 'REQUIREMENT_SUBMITTED',
      eventCategory: 'REQUIREMENT_COLLECTION',
      properties: {
        destination: 'Orlando, FL',
        childName: 'Emma',
        birthDate: '2020-04-12',
        roomType: 'SUITE',
      },
    };
    const validation = validateAndSanitizeEvent(raw);
    assert(validation.sanitizedEvent);
    assert.strictEqual(validation.sanitizedEvent.properties.childName, undefined);
    assert.strictEqual(validation.sanitizedEvent.properties.birthDate, undefined);
    assert.strictEqual(validation.sanitizedEvent.properties.roomType, 'SUITE');
    assert.strictEqual(validation.sanitizedEvent.properties.destination, 'Orlando, FL');
  });

  await runTest('P9-EVT-05: Privacy filter rejects credit card numbers and auth tokens in properties', () => {
    const raw = {
      eventName: 'SEARCH_EXPERIENCE_RATED',
      eventCategory: 'FEEDBACK',
      properties: {
        comment: 'Here is my card 4532 0123 4567 8910 to pay',
        rating: 5,
      },
    };
    const validation = validateAndSanitizeEvent(raw);
    assert(validation.errors.some((e) => e.includes('credit card pattern detected')));
  });

  // ---------------------------------------------------------------------------
  // Suite 2: Recommendation Quality Intelligence
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 2: Recommendation Quality Intelligence ---');

  await runTest('P9-REC-01: Correctness Gate: False eligible ranking causes immediate hard safety fail and 0 score', async () => {
    const evalResult = await evaluateRecommendationQuality({
      requestId: 'req_safety_violation',
      phase7Response: {
        status: 'MATCHES_FOUND',
        candidates: [
          {
            hotelId: 'ineligible-hotel',
            rank: 1, // Ranked!
            eligibility: {
              mandatoryPass: false, // Ineligible!
              evaluatedRequirements: [{ priority: 'MANDATORY', status: 'FAIL' }],
            },
          },
        ],
      },
      recommendedHotels: [{ id: 'ineligible-hotel', name: 'Faulty Hotel' }],
    });

    assert.strictEqual(evalResult.hardSafetyPass, false);
    assert.strictEqual(evalResult.qualityScore, 0);
    assert.strictEqual(evalResult.mandatoryCorrectness.falseEligibleDetected, true);
    assert(evalResult.mandatoryCorrectness.notes.some((n) => n.includes('Ineligible candidate')));
  });

  await runTest('P9-REC-02: Compliant recommendation yields high quality score and passed hard safety gate', async () => {
    const evalResult = await evaluateRecommendationQuality({
      requestId: 'req_valid_rec',
      phase6Output: {
        travelIntent: {
          destination: { resolvedDestination: 'Orlando, FL' },
        },
      },
      phase7Response: {
        status: 'MATCHES_FOUND',
        candidates: [
          {
            hotelId: 'valid-hotel',
            rank: 1,
            eligibility: {
              mandatoryPass: true,
              evaluatedRequirements: [{ priority: 'MANDATORY', status: 'PASS' }],
            },
          },
        ],
      },
      recommendedHotels: [
        {
          id: 'valid-hotel',
          name: 'Four Seasons Resort Orlando',
          location: 'Orlando, FL',
          verifiedSource: 'OFFICIAL_HOTEL_PARTNER',
          evaluationDetail: { overallQualified: true, capacityStatus: 'SUFFICIENT' },
        },
      ],
    });

    assert.strictEqual(evalResult.hardSafetyPass, true);
    assert.strictEqual(evalResult.mandatoryCorrectness.falseEligibleDetected, false);
    assert(evalResult.qualityScore >= 80);
    assert.strictEqual(evalResult.evidenceQuality.overallEvidenceConfidence, 'HIGH');
  });

  // ---------------------------------------------------------------------------
  // Suite 3: User Feedback Intelligence
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 3: User Feedback Intelligence ---');

  await runTest('P9-FB-01: Submits feedback with controlled category taxonomy', async () => {
    const res = await submitUserFeedback({
      hotelId: 'hotel-123',
      hotelName: 'Grand Floridian',
      category: 'INCORRECT_HOTEL_INFORMATION',
      comment: 'The kids club age is 4-12, but hotel website says 5-12.',
    });
    assert.strictEqual(res.success, true);
    assert(Boolean(res.feedback?.feedbackId));
    assert.strictEqual(res.feedback?.status, 'SUBMITTED');
    // Hard rule: feedback is investigative signal, never automatic verified evidence!
    assert.strictEqual(res.feedback?.isVerifiedEvidence, false);
  });

  await runTest('P9-FB-02: Rejects invalid feedback category and empty comments', async () => {
    const res1 = await submitUserFeedback({
      category: 'INVALID_CATEGORY' as any,
      comment: 'Valid comment text',
    });
    assert.strictEqual(res1.success, false);

    const res2 = await submitUserFeedback({
      category: 'OTHER',
      comment: '  ',
    });
    assert.strictEqual(res2.success, false);
  });

  await runTest('P9-FB-03: Administrative status lifecycle progression', async () => {
    const sub = await submitUserFeedback({
      hotelId: 'hotel-xyz',
      category: 'MISSING_AMENITY',
      comment: 'They added a microwave in all suites last week.',
    });
    const feedbackId = sub.feedback!.feedbackId;

    const updated = await updateFeedbackStatus(feedbackId, 'UNDER_REVIEW', 'admin-user-1', 'Initiating phone check');
    assert.strictEqual(updated.success, true);
    assert.strictEqual(updated.feedback?.status, 'UNDER_REVIEW');
    assert.strictEqual(updated.feedback?.reviewerId, 'admin-user-1');
  });

  // ---------------------------------------------------------------------------
  // Suite 4: Hotel Data Quality Intelligence
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 4: Hotel Data Quality Intelligence ---');

  await runTest('P9-DQ-01: Detects missing fields, coordinates, and occupancy evidence', () => {
    const incompleteHotel = {
      id: 'h-incomplete',
      name: 'Incomplete Inn',
      destination: 'Orlando, FL',
      // Missing: address, latitude, longitude, officialUrl, pricing, roomSetup
    };
    const result = evaluateHotelDataQuality(incompleteHotel);
    assert(result.missingFields.includes('address'));
    assert(result.missingFields.includes('coordinates'));
    assert(result.missingFields.includes('official_url'));
    assert(result.missingFields.includes('pricing'));
    assert(result.needsAdminReview === true);
    assert(result.dataCompletenessScore < 60);
  });

  await runTest('P9-DQ-02: Penalizes conflicting statements and stale verification (>12 months)', () => {
    const staleConflictedHotel = {
      id: 'h-stale',
      name: 'Conflicted Hotel',
      destination: 'Orlando, FL',
      address: '100 Main St',
      latitude: 28.5,
      longitude: -81.3,
      officialUrl: 'https://example.com',
      pricePerNight: '$250',
      roomSetup: '2 Queen Beds',
      kitchenType: 'FULL_KITCHEN',
      description: 'Hotel offers standard rooms with no cooking or kitchen facilities.',
      lastVerifiedAt: '2024-01-01T00:00:00Z', // > 12 months ago
    };
    const result = evaluateHotelDataQuality(staleConflictedHotel);
    assert(result.conflictingAttributes.includes('kitchen_conflict'));
    assert(result.staleAttributes.includes('verification_older_than_12_months'));
    assert(result.needsAdminReview === true);
  });

  await runTest('P9-DQ-03: Synthetic data is capped at 40% confidence and never rewarded', () => {
    const syntheticHotel = {
      id: 'syn-1',
      name: 'Synthetic Palace',
      destination: 'Miami, FL',
      address: '100 Ocean Dr',
      latitude: 25.7,
      longitude: -80.1,
      officialUrl: 'https://example.com',
      pricePerNight: '$400',
      roomSetup: 'Suite',
      isSynthetic: true,
    };
    const result = evaluateHotelDataQuality(syntheticHotel);
    assert.strictEqual(result.isSynthetic, true);
    assert(result.dataConfidenceScore <= 40, 'Synthetic data must be capped at 40% confidence');
  });

  // ---------------------------------------------------------------------------
  // Suite 5: Product Insight Engine & Improvement Management
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 5: Product Insight Engine & Improvement Proposals ---');

  await runTest('P9-INS-01: Generates grounded discovery coverage insight for searched destination with 0 hotels', async () => {
    // Inject 5 search events for 'Tampa'
    for (let i = 0; i < 5; i++) {
      await ingestProductEvent({
        eventName: 'TRAVEL_SEARCH_STARTED',
        eventCategory: 'ACQUISITION_ENTRY',
        properties: { destination: 'Tampa, FL' },
      });
    }

    const catalog = [
      { id: 'h-1', name: 'Orlando Hotel', destination: 'Orlando, FL' },
      { id: 'h-2', name: 'Miami Hotel', destination: 'Miami, FL' },
    ];

    const insights = await generateProductInsights({ hotels: catalog });
    const coverageInsight = insights.find((i) => i.insightType === 'DISCOVERY_COVERAGE' && i.affectedDestination === 'tampa');
    assert(Boolean(coverageInsight));
    assert(coverageInsight?.summary.includes('0 verified properties'));
    assert.strictEqual(coverageInsight?.severity, 'HIGH');
  });

  await runTest('P9-IMP-01: Improvement proposal for critical matching requires human approval before starting', async () => {
    const proposal = await createImprovementProposal({
      problemStatement: 'Connecting rooms mandatory filter frequently fails due to strict capacity constraint.',
      supportingEvidence: ['eval:safety_check_1', 'events:CLARIFICATION_REQUESTED'],
      proposedChange: 'Adjust deterministic eligibility logic to evaluate connecting room suites.',
      expectedOutcome: 'Increase eligible matching yield by 20%.',
      riskAssessment: 'HIGH',
      validationCriteria: 'Phase 7 matching engine suite passes 146/146 with 0 false eligibles.',
    });

    assert.strictEqual(proposal.requiresHumanApproval, true);
    assert.strictEqual(proposal.isHumanApproved, false);

    // Attempting to move to IN_PROGRESS without approval must fail!
    const attemptedStart = await updateImprovementStatus(proposal.improvementId, 'IN_PROGRESS');
    assert.strictEqual(attemptedStart.success, false);
    assert(attemptedStart.error?.includes('CRITICAL INVARIANT VIOLATION'));

    // Human approves proposal
    const approved = await approveImprovementProposal(proposal.improvementId, 'super_admin_samrat');
    assert.strictEqual(approved.success, true);
    assert.strictEqual(approved.proposal?.status, 'APPROVED');

    // Now transition to IN_PROGRESS succeeds
    const validStart = await updateImprovementStatus(proposal.improvementId, 'IN_PROGRESS');
    assert.strictEqual(validStart.success, true);
    assert.strictEqual(validStart.proposal?.status, 'IN_PROGRESS');
  });

  // ---------------------------------------------------------------------------
  // Suite 6: Controlled Experimentation Framework
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 6: Controlled Experimentation Framework ---');

  await runTest('P9-EXP-01: Deterministic variant assignment is stable for same session ID', () => {
    const sessionId = 'session_traveler_12345';
    const first = getExperimentVariant('exp_onboarding_wording_v1', sessionId);
    const second = getExperimentVariant('exp_onboarding_wording_v1', sessionId);
    assert.strictEqual(first.variant?.variantId, second.variant?.variantId);
  });

  await runTest('P9-EXP-02: Insufficient sample size returns strictly INCONCLUSIVE results', () => {
    const evalRes = evaluateExperimentResults('exp_onboarding_wording_v1');
    assert.strictEqual(evalRes.isInconclusive, true);
    assert.strictEqual(evalRes.isStatisticallySignificant, false);
    assert(evalRes.summary.includes('INCONCLUSIVE'));
  });

  console.log('\n=================================================================');
  console.log(`📊 Phase 9 Test Results: ${passedTests}/${totalTests} Passed (${Math.round((passedTests / totalTests) * 100)}%)`);
  console.log('=================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal Phase 9 test runner error:', err);
  process.exit(1);
});
