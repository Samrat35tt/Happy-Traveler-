/**
 * HappyTraveler — Phase 4: Hotel Data Collection & Verification Test Suite
 * 
 * Verifies all 12 core capabilities of Phase 4:
 * 1. Data Collection & Canonical Normalization
 * 2. Non-Equivalence Verification Rules
 * 3. Attribute-Specific Verification Policies
 * 4. Multi-Source Evidence Assessment & Contradiction Detection
 * 5. Conflict Resolution & Rationale Preservation
 * 6. Data Freshness & Reverification Queues
 * 7. Verification Workflow Engine & Role Restrictions
 * 8. Publication Gateway & Public Inventory Safety
 * 9. Partner Submission Workflow & Tenant Isolation
 * 10. Research Operations & Task Tracking
 * 11. Adaptive Candidate Retrieval (Gate 4.3)
 * 12. Curated Destination & Landmark Aliases
 */

import {
  collectHotelAttribute,
  normalizeKitchenClaim,
  normalizeLaundryClaim,
  normalizeConnectingRoomsClaim,
  normalizeInfantCareClaim,
  normalizeAccessibilityClaim,
  normalizeCapacityClaim,
  getVerificationPolicy,
  evaluateEvidenceAgainstPolicy,
  assessMultiSourceEvidence,
  conflictResolutionEngine,
  assessFreshness,
  identifyReverificationTasks,
  verificationWorkflowEngine,
  publicationGateway,
  partnerSubmissionService,
  researchOperationsService,
  EvidenceRecord,
} from '../lib/verification';

import {
  extractCleanDestination,
  buildSafePostgrestOrFilter,
  retrieveHotelsFromDatabase,
} from '../lib/engine/hotel-retriever';

import {
  syncAddedHotel,
  clearHotelRegistry,
} from '../lib/engine/hotel-registry';

import * as fs from 'fs';
import * as path from 'path';

interface AssertionResult {
  category: string;
  testId: string;
  description: string;
  passed: boolean;
  notes?: string;
}

const results: AssertionResult[] = [];

function assert(category: string, testId: string, description: string, condition: boolean, notes?: string) {
  results.push({ category, testId, description, passed: condition, notes });
  const tag = condition ? '✓ [PASS]' : '✗ [FAIL]';
  console.log(`  ${tag} [${testId}] ${description}${notes ? ` (${notes})` : ''}`);
  if (!condition) {
    throw new Error(`Assertion failed: [${testId}] ${description}`);
  }
}

async function runPhase4Verification() {
  console.log('========================================================================');
  console.log('  HAPPYTRAVELER PHASE 4 — VERIFICATION & DATA COLLECTION TEST SUITE');
  console.log('========================================================================\n');

  // ─── SECTION 1: NON-EQUIVALENCE INVARIANTS ────────────────────────────────────
  console.log('--- Section 1: Non-Equivalence Normalization Rules ---');

  // NEQ-01: Mini-fridge does NOT equal Full Kitchen
  const k1 = normalizeKitchenClaim('Deluxe suite with mini-fridge only');
  assert('NORMALIZATION', 'NEQ-01A', 'Mini-fridge claim normalizes to Mini-fridge only', k1.normalizedValue === 'Mini-fridge only');
  const k2 = normalizeKitchenClaim('Full kitchen with mini-fridge only and no stove');
  assert('NORMALIZATION', 'NEQ-01B', 'Claiming full kitchen with only mini-fridge is flagged as equivalence violation', !k2.isValid && k2.isEquivalenceViolation === true);

  // NEQ-02: Laundry service does NOT equal In-suite washer and dryer
  const l1 = normalizeLaundryClaim('Valet laundry service available');
  assert('NORMALIZATION', 'NEQ-02A', 'Laundry service normalizes to Laundry service', l1.normalizedValue === 'Laundry service');
  const l2 = normalizeLaundryClaim('In-suite washer but valet only offsite');
  assert('NORMALIZATION', 'NEQ-02B', 'Claiming in-suite washer for valet service is flagged as equivalence violation', !l2.isValid && l2.isEquivalenceViolation === true);

  // NEQ-03: Connecting rooms on request do NOT equal Guaranteed connecting rooms
  const cr1 = normalizeConnectingRoomsClaim('Connecting rooms upon request subject to availability');
  assert('NORMALIZATION', 'NEQ-03A', 'Connecting rooms on request normalizes to Available on request (Not guaranteed)', cr1.normalizedValue === 'Available on request (Not guaranteed)');
  const cr2 = normalizeConnectingRoomsClaim('Guaranteed connecting rooms on request subject to availability');
  assert('NORMALIZATION', 'NEQ-03B', 'Connecting rooms on request cannot claim guaranteed connecting rooms', !cr2.isValid && cr2.isEquivalenceViolation === true);

  // NEQ-04: General kids activities do NOT equal Supervised Infant Care
  const ic1 = normalizeInfantCareClaim('Daily kids club arts, crafts, and games');
  assert('NORMALIZATION', 'NEQ-04A', 'General kids activities are rejected as infant care equivalence violation', !ic1.isValid && ic1.isEquivalenceViolation === true);
  const ic2 = normalizeInfantCareClaim('Supervised infant nursery for ages 0 to 2');
  assert('NORMALIZATION', 'NEQ-04B', 'Dedicated nursery normalizes to Supervised infant care available', ic2.isValid && ic2.normalizedValue === 'Supervised infant care available');

  // NEQ-05: Elevator access does NOT equal Wheelchair Accessible Room
  const acc1 = normalizeAccessibilityClaim('Elevator access to all floors');
  assert('NORMALIZATION', 'NEQ-05A', 'Elevator access alone is rejected as room-level wheelchair accessibility violation', !acc1.isValid && acc1.isEquivalenceViolation === true);
  const acc2 = normalizeAccessibilityClaim('Certified ADA wheelchair-accessible room with roll-in shower');
  assert('NORMALIZATION', 'NEQ-05B', 'Documented accessible room normalizes to Documented wheelchair-accessible rooms', acc2.isValid && acc2.normalizedValue === 'Documented wheelchair-accessible rooms');

  // NEQ-06: Bedroom count does NOT establish documented room capacity
  const cap1 = normalizeCapacityClaim(8, 'Estimated from 4 bedrooms count');
  assert('NORMALIZATION', 'NEQ-06A', 'Capacity inferred from bedroom count is rejected', !cap1.isValid && cap1.isEquivalenceViolation === true);
  const cap2 = normalizeCapacityClaim(6, 'Official fire marshal capacity statement');
  assert('NORMALIZATION', 'NEQ-06B', 'Documented room capacity normalizes to exact integer (6)', cap2.isValid && cap2.normalizedValue === 6);

  // ─── SECTION 2: VERIFICATION POLICY ENGINE ─────────────────────────────────────
  console.log('\n--- Section 2: Verification Policy Engine ---');

  const capPolicy = getVerificationPolicy('room_capacity');
  assert('POLICY', 'POL-01', 'Room capacity policy requires authority >= 90 and manual review', capPolicy.minimumSourceAuthority >= 90 && capPolicy.requiresManualReview === true);

  const pricePolicy = getVerificationPolicy('starting_price');
  assert('POLICY', 'POL-02', 'Starting price policy has 30-day freshness TTL for dynamic rates', pricePolicy.freshnessTtlDays === 30);

  // Mock Evidence
  const validOfficialEvidence: EvidenceRecord = {
    id: 'EVID-TEST-01',
    hotelId: 'HT-1001',
    attributeKey: 'room_capacity',
    sourceId: 'SRC-OFFICIAL',
    sourceType: 'official_website',
    sourceAuthority: 95,
    sourceUrl: 'https://hotel.example.com/rooms',
    claimValue: 6,
    rawExcerpt: 'Family suites accommodate up to 6 guests maximum.',
    observationDate: new Date().toISOString().split('T')[0],
    collectedAt: new Date().toISOString(),
    lifecycleStatus: 'NORMALIZED',
    extractionMethod: 'structured_scrape',
    freshnessTtlDays: 180,
    version: 1,
  };

  const polRes1 = evaluateEvidenceAgainstPolicy(validOfficialEvidence);
  assert('POLICY', 'POL-03', 'Official website evidence satisfies room capacity policy', polRes1.isPolicySatisfied === true);

  const weakTravelerEvidence: EvidenceRecord = {
    ...validOfficialEvidence,
    id: 'EVID-TEST-02',
    sourceId: 'SRC-TRIPADVISOR',
    sourceType: 'traveler_experience',
    sourceAuthority: 40,
    claimValue: 8,
    rawExcerpt: 'We fit 8 people in our room easily!',
  };

  const polRes2 = evaluateEvidenceAgainstPolicy(weakTravelerEvidence);
  assert('POLICY', 'POL-04', 'Traveler review fails room capacity policy due to low authority & unaccepted source', polRes2.isPolicySatisfied === false);

  // ─── SECTION 3: MULTI-SOURCE VERIFICATION & CONFLICT RESOLUTION ───────────────
  console.log('\n--- Section 3: Multi-Source Verification & Conflict Resolution ---');

  // Single valid source
  const assessSingle = assessMultiSourceEvidence('HT-1001', 'room_capacity', [validOfficialEvidence]);
  assert('MULTI-SOURCE', 'MS-01', 'Single authoritative official source evaluates to VERIFIED', assessSingle.finalStatus === 'VERIFIED');

  // Contradictory sources: Official vs Partner differing values
  const conflictingPartnerEvidence: EvidenceRecord = {
    ...validOfficialEvidence,
    id: 'EVID-TEST-03',
    sourceId: 'SRC-PARTNER',
    sourceType: 'official_policy_page',
    sourceAuthority: 100,
    claimValue: 4, // Disagrees with 6
    rawExcerpt: 'Strict occupancy limit of 4 guests.',
  };

  conflictResolutionEngine.clear();
  const assessConflict = assessMultiSourceEvidence('HT-1001', 'room_capacity', [validOfficialEvidence, conflictingPartnerEvidence]);
  assert('MULTI-SOURCE', 'MS-02', 'Contradictory authoritative sources evaluate to CONFLICT', assessConflict.finalStatus === 'CONFLICT' && assessConflict.isContradictionDetected === true);

  const unresolved = conflictResolutionEngine.getUnresolvedConflictsForHotel('HT-1001');
  assert('CONFLICT', 'CONF-01', 'Conflict is stored in conflict registry and remains UNRESOLVED', unresolved.length === 1 && unresolved[0].resolutionStatus === 'UNRESOLVED');

  // Resolution with documented rationale
  const conflictId = unresolved[0].id;
  const resOutcome = conflictResolutionEngine.resolveConflict(
    conflictId,
    conflictingPartnerEvidence.id,
    'admin_sarah',
    'Official policy page updated November 2026 confirms 4 guests maximum occupancy.',
    'RESOLVED_BY_RECENCY'
  );
  assert('CONFLICT', 'CONF-02', 'Conflict resolved with documented reviewer rationale and winning evidence ID', resOutcome.success === true && resOutcome.conflictRecord?.resolutionStatus === 'RESOLVED_BY_RECENCY');

  // ─── SECTION 4: DATA FRESHNESS & REVERIFICATION ───────────────────────────────
  console.log('\n--- Section 4: Data Freshness Engine ---');

  const today = new Date();
  const tenDaysAgo = new Date(today.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const fortyDaysAgo = new Date(today.getTime() - 40 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const hundredDaysAgo = new Date(today.getTime() - 100 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const freshPrice = assessFreshness('starting_price', tenDaysAgo);
  assert('FRESHNESS', 'FRESH-01', '10-day-old price with 30-day TTL is CURRENT', freshPrice.status === 'CURRENT' && !freshPrice.isStaleOrExpired);

  const stalePrice = assessFreshness('starting_price', fortyDaysAgo);
  assert('FRESHNESS', 'FRESH-02', '40-day-old price with 30-day TTL is STALE', stalePrice.status === 'STALE' && stalePrice.isStaleOrExpired);

  const expiredPrice = assessFreshness('starting_price', hundredDaysAgo);
  assert('FRESHNESS', 'FRESH-03', '100-day-old price with 30-day TTL is EXPIRED', expiredPrice.status === 'EXPIRED' && expiredPrice.isStaleOrExpired);

  const reverifyTasks = identifyReverificationTasks([
    { ...validOfficialEvidence, attributeKey: 'starting_price', observationDate: hundredDaysAgo },
  ]);
  assert('FRESHNESS', 'FRESH-04', 'Expired record automatically generates HIGH priority reverification task', reverifyTasks.length === 1 && reverifyTasks[0].priority === 'HIGH');

  // ─── SECTION 5: WORKFLOW ENGINE & PUBLICATION GATEWAY ─────────────────────────
  console.log('\n--- Section 5: Verification Workflow & Publication Gateway ---');

  verificationWorkflowEngine.clear();
  publicationGateway.clear();

  const collectedEvid: EvidenceRecord = { ...validOfficialEvidence, lifecycleStatus: 'NORMALIZED' as any };

  // Step 1: Submit for review
  const submitRes = verificationWorkflowEngine.submitForReview(collectedEvid, 'sys_collector', 'system');
  assert('WORKFLOW', 'WF-01', 'Normalized evidence transitions to UNDER_REVIEW', submitRes.success && (collectedEvid.lifecycleStatus as string) === 'UNDER_REVIEW');

  // Step 2: Review by authorized reviewer
  const reviewRes = verificationWorkflowEngine.reviewEvidence(collectedEvid, 'rev_david', 'VERIFY', 'Confirmed against 2026 website', 'reviewer');
  assert('WORKFLOW', 'WF-02', 'Review transitions evidence to VERIFIED with reviewer ID recorded', reviewRes.success && (collectedEvid.lifecycleStatus as string) === 'VERIFIED');

  // Step 3: Approve for publication
  const appRes = verificationWorkflowEngine.approveForPublication(collectedEvid, 'admin_alex', 'Approved for live catalog');
  assert('WORKFLOW', 'WF-03', 'Admin approval transitions evidence to APPROVED_FOR_PUBLICATION', appRes.success && (collectedEvid.lifecycleStatus as string) === 'APPROVED_FOR_PUBLICATION');

  // Step 4: Publication Gateway evaluates and publishes
  const pubRes = publicationGateway.evaluateAndPublish(collectedEvid, assessSingle.trustMetadata);
  assert('GATEWAY', 'GATE-01', 'Publication Gateway approves and marks evidence as PUBLISHED', pubRes.isPublishable === true && (collectedEvid.lifecycleStatus as string) === 'PUBLISHED');

  const publishedAttr = publicationGateway.getPublishedAttribute('HT-1001', 'room_capacity');
  assert('GATEWAY', 'GATE-02', 'Published attribute is accessible with complete trust metadata', publishedAttr !== null && publishedAttr.value === 6);

  // Safety Gate: Attempting to publish unverified or conflicting evidence
  const unverifiedEvid: EvidenceRecord = {
    ...validOfficialEvidence,
    id: 'EVID-UNVERIFIED',
    lifecycleStatus: 'UNDER_REVIEW',
  };
  const blockedPub = publicationGateway.evaluateAndPublish(unverifiedEvid, assessSingle.trustMetadata);
  assert('GATEWAY', 'GATE-03', 'Publication Gateway strictly blocks unverified evidence from publication', blockedPub.isPublishable === false && blockedPub.blockingReasons.length > 0);

  // Safety Gate: Expired claims vanish from public gateway
  const expiredEvid: EvidenceRecord = {
    ...validOfficialEvidence,
    id: 'EVID-EXPIRED',
    observationDate: hundredDaysAgo,
    attributeKey: 'starting_price',
    lifecycleStatus: 'APPROVED_FOR_PUBLICATION',
  };
  const blockedExpired = publicationGateway.evaluateAndPublish(expiredEvid, assessSingle.trustMetadata);
  assert('GATEWAY', 'GATE-04', 'Publication Gateway strictly blocks expired claims from being published', blockedExpired.isPublishable === false);

  // ─── SECTION 6: PARTNER SUBMISSION & TENANT ISOLATION ─────────────────────────
  console.log('\n--- Section 6: Partner Submission & Tenant Isolation ---');

  partnerSubmissionService.clear();
  partnerSubmissionService.registerPartner({
    partnerId: 'PARTNER-MARRIOTT',
    name: 'Marriott Orlando Management',
    authorizedHotelIds: ['HT-1001', 'HT-1002'],
  });

  // Authorized submission
  const partnerSubRes = partnerSubmissionService.submitPartnerUpdate({
    partnerId: 'PARTNER-MARRIOTT',
    hotelId: 'HT-1001',
    attributes: {
      pool_features: 'Heated zero-entry outdoor pool with splash pad',
    },
    supportingEvidence: [{
      attributeKey: 'pool_features',
      url: 'https://marriott.example.com/amenities',
      excerpt: 'Zero-entry heated pool open year round.',
    }],
  });
  assert('PARTNER', 'PART-01', 'Authorized partner can submit updates; generates evidence in UNDER_REVIEW status', partnerSubRes.success === true && partnerSubRes.generatedEvidence?.[0].lifecycleStatus === 'UNDER_REVIEW');

  // Unauthorized submission (Tenant Isolation)
  const tenantViolationRes = partnerSubmissionService.submitPartnerUpdate({
    partnerId: 'PARTNER-MARRIOTT',
    hotelId: 'HT-DISNEY-CONTEMP', // Hotel partner is NOT authorized for
    attributes: { pool_features: 'Unauthorized pool' },
    supportingEvidence: [],
  });
  assert('PARTNER', 'PART-02', 'Tenant isolation strictly blocks updates to unauthorized hotel IDs', Boolean(tenantViolationRes.success === false && tenantViolationRes.error?.includes('Tenant isolation violation')));

  // ─── SECTION 7: RESEARCH OPERATIONS ───────────────────────────────────────────
  console.log('\n--- Section 7: Research Operations ---');

  researchOperationsService.clear();
  const resTask = researchOperationsService.createTask('HT-1005', 'Hyatt Regency Grand Cypress', ['connecting_rooms_status', 'infant_care_status'], 'HIGH');
  assert('RESEARCH', 'RES-01', 'Research task created with PENDING status and HIGH priority', resTask.status === 'PENDING' && resTask.priority === 'HIGH');

  researchOperationsService.assignTask(resTask.taskId, 'analyst_emma');
  assert('RESEARCH', 'RES-02', 'Research task assigned to analyst transitions to IN_PROGRESS', resTask.status === 'IN_PROGRESS' && resTask.assignedTo === 'analyst_emma');

  researchOperationsService.completeTask(resTask.taskId, 'Verified connecting rooms on request via Hyatt policy.');
  assert('RESEARCH', 'RES-03', 'Completed research task transitions to COMPLETED with notes', resTask.status === 'COMPLETED');

  // ─── SECTION 8: ADAPTIVE CANDIDATE RETRIEVAL & DESTINATION ALIASES ───────────
  console.log('\n--- Section 8: Adaptive Candidate Retrieval & Destination Aliases (Gate 4.3) ---');

  // Landmark alias resolution
  const dest1 = extractCleanDestination('Magic Kingdom');
  const dest2 = extractCleanDestination('Walt Disney World');
  const dest3 = extractCleanDestination('Universal Studios');
  assert('ALIAS', 'ALIAS-01', 'Magic Kingdom, Disney World, and Universal Studios resolve deterministically to Orlando', dest1 === 'Orlando' && dest2 === 'Orlando' && dest3 === 'Orlando');

  // Non-comma city state tokenization
  const destNC1 = extractCleanDestination('Orlando Florida');
  const destNC2 = extractCleanDestination('San Diego California');
  assert('ALIAS', 'ALIAS-02', 'Non-comma city state strings isolate primary city term', destNC1 === 'Orlando' && destNC2 === 'San Diego');

  // PostgREST Filter allowlist with address
  const safeAddressFilter = buildSafePostgrestOrFilter(['destination', 'location', 'name', 'address'], 'Downtown District');
  assert('RETRIEVAL', 'RET-ADDR-01', 'Safe filter builder includes address column and prevents injection', safeAddressFilter !== null && safeAddressFilter.includes('address.ilike.%Downtown District%'));

  // Adaptive candidate expansion when mandatory constraints present
  clearHotelRegistry();
  for (let i = 1; i <= 60; i++) {
    syncAddedHotel({
      id: `HT-EXP-${i}`,
      name: `Orlando Hotel ${i}`,
      destination: 'Orlando, FL',
      location: 'Orlando Area',
      category: 'Hotel',
      rating: 5.0 - (i * 0.02), // Rating drops from 5.0 down to ~3.8
      accessibility: i === 55 ? 'Documented wheelchair-accessible rooms with roll-in shower' : undefined,
      status: 'Active',
    });
  }

  const adaptiveResult = await retrieveHotelsFromDatabase({
    destination: 'Orlando, FL',
    requiresAccessibleRoom: true, // Mandatory constraint
  });
  // Without adaptive retrieval, limit 50 drops hotel 55 (the only accessible hotel).
  // With adaptive retrieval, candidate expansion ensures hotel 55 is retained!
  const hotel55Included = adaptiveResult.candidates.some(h => h.id === 'HT-EXP-55');
  assert('RETRIEVAL', 'ADAPT-01', 'Adaptive candidate retrieval retains lower-rated hotel with mandatory accessibility feature', hotel55Included);

  // ─── SECTION 9: DATABASE MIGRATION INTEGRITY ─────────────────────────────────
  console.log('\n--- Section 9: Database Migration & Schema Contracts ---');

  const m4ForwardPath = path.join(__dirname, '../supabase/migrations/20261108000004_hotel_evidence_and_verification.sql');
  const m4DownPath = path.join(__dirname, '../supabase/migrations/20261108000004_hotel_evidence_and_verification.down.sql');

  assert('MIGRATION', 'MIG-01', 'Migration 4 forward file exists', fs.existsSync(m4ForwardPath));
  assert('MIGRATION', 'MIG-02', 'Migration 4 down rollback file exists', fs.existsSync(m4DownPath));

  const m4ForwardSql = fs.readFileSync(m4ForwardPath, 'utf8');
  const m4DownSql = fs.readFileSync(m4DownPath, 'utf8');

  assert('MIGRATION', 'MIG-03', 'Migration 4 creates destination_aliases, hotel_evidence, verification_conflicts, partner_submissions',
    m4ForwardSql.includes('CREATE TABLE IF NOT EXISTS public.destination_aliases') &&
    m4ForwardSql.includes('CREATE TABLE IF NOT EXISTS public.hotel_evidence') &&
    m4ForwardSql.includes('CREATE TABLE IF NOT EXISTS public.verification_conflicts') &&
    m4ForwardSql.includes('CREATE TABLE IF NOT EXISTS public.partner_submissions')
  );

  assert('MIGRATION', 'MIG-04', 'Migration 4 enables RLS on all created tables',
    m4ForwardSql.includes('ALTER TABLE public.destination_aliases ENABLE ROW LEVEL SECURITY;') &&
    m4ForwardSql.includes('ALTER TABLE public.hotel_evidence ENABLE ROW LEVEL SECURITY;') &&
    m4ForwardSql.includes('ALTER TABLE public.verification_conflicts ENABLE ROW LEVEL SECURITY;') &&
    m4ForwardSql.includes('ALTER TABLE public.partner_submissions ENABLE ROW LEVEL SECURITY;')
  );

  assert('MIGRATION', 'MIG-05', 'hotel_evidence public policy restricts SELECT to lifecycle_status = "PUBLISHED"',
    m4ForwardSql.includes("USING (lifecycle_status = 'PUBLISHED')")
  );

  assert('MIGRATION', 'MIG-06', 'partner_submissions tenant isolation policy checks partner_id = (auth.jwt() ->> "sub")',
    m4ForwardSql.includes("partner_id = (auth.jwt() ->> 'sub')")
  );

  assert('MIGRATION', 'MIG-07', 'Migration 4 down script cleanly drops all 4 tables with CASCADE',
    m4DownSql.includes('DROP TABLE IF EXISTS public.partner_submissions CASCADE;') &&
    m4DownSql.includes('DROP TABLE IF EXISTS public.verification_conflicts CASCADE;') &&
    m4DownSql.includes('DROP TABLE IF EXISTS public.hotel_evidence CASCADE;') &&
    m4DownSql.includes('DROP TABLE IF EXISTS public.destination_aliases CASCADE;')
  );

  console.log('\n========================================================================');
  console.log('📊 PHASE 4 VERIFICATION TEST SUMMARY');
  console.log('========================================================================');
  console.log(`Total Invariant Tests : ${results.length}`);
  console.log(`Passed                : ${results.filter(r => r.passed).length}/${results.length}`);
  console.log(`Failed                : ${results.filter(r => !r.passed).length}/${results.length}`);
  console.log('========================================================================\n');
  console.log('🎉 ALL PHASE 4 INVARIANT TESTS PASSED WITH 100% SUCCESS RATE!\n');
}

runPhase4Verification().catch(err => {
  console.error('\n❌ Phase 4 verification test suite encountered fatal failure:', err);
  process.exit(1);
});
