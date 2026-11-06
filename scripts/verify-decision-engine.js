/**
 * scripts/verify-decision-engine.js
 * Verification Suite for Feature 6: Live Supabase Hotel Decision Engine Fidelity (ORIGINAL_REQUEST §R6)
 *
 * Covers:
 * - Tier 1: Zero demo data elimination, status='Active' live catalog filtering, multi-tier query flow,
 *           dynamic hotel synchronization in engine registry, concierge reply synthesis on empty matches.
 * - Tier 2: Database offline/unreachable zero-fake-hotel resilience, SQL injection & input sanitization,
 *           budget boundary matching, en-dash unicode age range matching, Bengali multilingual synthesis.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { assert, TestSuite } = require('./test-utils');

const PROJECT_ROOT = path.resolve(__dirname, '..');

/**
 * Helper to run TypeScript engine snippets in-process via npx tsx
 */
function runEngineSnippet(tsCode) {
  try {
    const output = execSync('npx tsx', {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
      input: tsCode,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return output.trim();
  } catch (err) {
    throw new Error(`Engine snippet execution failed: ${err.stderr || err.stdout || err.message}`);
  }
}

function createDecisionEngineTestSuite() {
  const suite = new TestSuite('Live Supabase Hotel Decision Engine Fidelity', 'F6');

  // =========================================================================
  // TIER 1: Core Functional & Specification Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F6-T1-01',
    tier: 1,
    name: 'Zero Demo Hotel Elimination & Codebase Fallback Removal Invariant',
    run: async () => {
      // 1. Static codebase audit: verify FALLBACK_OFFLINE_HOTELS, BASELINE_VERIFIED_HOTELS, and mock IDs are completely absent
      const enginePath = path.join(PROJECT_ROOT, 'lib/engine/decision-engine.ts');
      const engineSource = fs.readFileSync(enginePath, 'utf8');

      assert.strictEqual(
        engineSource.includes('FALLBACK_OFFLINE_HOTELS'),
        false,
        'FALLBACK_OFFLINE_HOTELS array must be completely removed from lib/engine/decision-engine.ts'
      );
      assert.strictEqual(
        engineSource.includes('BASELINE_VERIFIED_HOTELS'),
        false,
        'BASELINE_VERIFIED_HOTELS array must be completely removed from lib/engine/decision-engine.ts'
      );

      const mockHotelIds = ['HT-0001', 'HT-0002', 'HT-0003', 'HT-0004'];
      for (const id of mockHotelIds) {
        assert.strictEqual(
          engineSource.includes(id),
          false,
          `Mock hotel ID ${id} must not appear anywhere in lib/engine/decision-engine.ts`
        );
      }

      // 2. Dynamic runtime tests: Exotic destinations and Orlando queries with empty database/catalog
      const snippet = `
        import { runHappyTravelerEngine } from './lib/engine/decision-engine';
        async function runChecks() {
          const queries = [
            'Looking for family resorts in Orlando',
            'Antarctica',
            'Atlantis',
            'Moon',
            'Looking for a hotel on the Moon',
            'Help me plan a family trip',
            'Looking for a family resort in Reykjavik, Iceland under $100'
          ];
          const results = [];
          for (const q of queries) {
            const res = await runHappyTravelerEngine(q);
            results.push({
              query: q,
              count: res.recommendedHotels.length,
              hasMockId: res.recommendedHotels.some(h => ['HT-0001','HT-0002','HT-0003','HT-0004'].includes(h.id)),
              reply: res.reply
            });
          }
          console.log(JSON.stringify(results));
        }
        runChecks();
      `;
      const results = JSON.parse(runEngineSnippet(snippet));

      for (const r of results) {
        assert.strictEqual(
          r.count,
          0,
          `Query "${r.query}" must return strictly 0 recommended hotels when catalog is empty, got ${r.count}`
        );
        assert.strictEqual(
          r.hasMockId,
          false,
          `Query "${r.query}" must not return any mock hotel IDs`
        );
        assert.strictEqual(
          r.reply.includes('Loews Royal Pacific'),
          false,
          `Reply for "${r.query}" must not mention fallback demo hotel Loews Royal Pacific`
        );
        assert.strictEqual(
          r.reply.includes('Grand Floridian'),
          false,
          `Reply for "${r.query}" must not mention fallback demo hotel Disney Grand Floridian`
        );
      }
    },
  });

  suite.addTest({
    id: 'F6-T1-02',
    tier: 1,
    name: 'Live Catalog Active Status Filter Invariant (status = Active)',
    run: async () => {
      // Check query in decision-engine.ts
      const enginePath = path.join(PROJECT_ROOT, 'lib/engine/decision-engine.ts');
      const engineSource = fs.readFileSync(enginePath, 'utf8');

      assert.ok(
        engineSource.includes(".eq('status', 'Active')"),
        'Decision engine Supabase query must strictly filter by status = "Active"'
      );

      // Verify that inactive hotels are excluded from the active registry
      const snippet = `
        import { syncAddedHotel, syncUpdatedHotelStatus, getActiveHotelsRegistry } from './lib/engine/decision-engine';
        syncAddedHotel({ id: 'HT-STATUS-TEST', name: 'Inactive Resort', status: 'Active' });
        syncUpdatedHotelStatus('HT-STATUS-TEST', 'Inactive');
        const active = getActiveHotelsRegistry();
        console.log(JSON.stringify({ isPresent: active.some(h => h.id === 'HT-STATUS-TEST') }));
      `;
      const result = JSON.parse(runEngineSnippet(snippet));
      assert.strictEqual(result.isPresent, false, 'Inactive hotel must be removed from active registry');
    },
  });

  suite.addTest({
    id: 'F6-T1-03',
    tier: 1,
    name: 'Multi-Tier Catalog Query Architecture Conformance',
    run: async () => {
      const enginePath = path.join(PROJECT_ROOT, 'lib/engine/decision-engine.ts');
      const source = fs.readFileSync(enginePath, 'utf8');

      // Verify Tier 1 targeted query exists
      assert.ok(source.includes('Tier 1: Targeted Query'), 'Must define Tier 1 targeted query');
      // Verify Tier 2 relaxed query exists
      assert.ok(source.includes('Tier 2: Relaxed Destination Query'), 'Must define Tier 2 relaxed destination query');
      // Verify Tier 3 catalog query exists
      assert.ok(source.includes('Tier 3: All Active Catalog Query'), 'Must define Tier 3 active catalog query');
    },
  });

  suite.addTest({
    id: 'F6-T1-04',
    tier: 1,
    name: 'Dynamic Live Hotel Ingestion & Real-Time Recommendation Sync',
    run: async () => {
      const snippet = `
        import { syncAddedHotel, syncDeletedHotel, runHappyTravelerEngine, getActiveHotelsRegistry } from './lib/engine/decision-engine';

        // 1. Add hotel
        syncAddedHotel({
          id: 'HT-LIVE-NEW-01',
          name: 'Grand Horizon Family Beach Resort',
          destination: 'Miami, FL',
          location: 'Miami, FL',
          category: 'Resort',
          rating: 4.9,
          starting_price: 320,
          kids_club_age_range: 'Ages 3–12',
          infant_care_status: 'Available',
          connecting_rooms_status: 'Guaranteed at booking',
          amenities: ['Pool', 'Kids Club', 'Private Beach']
        });

        // 2. Query engine
        runHappyTravelerEngine('Family resort in Miami with private beach under $400 for 5 year old').then(res => {
          const topRec = res.recommendedHotels[0];
          const topId = topRec ? topRec.id : null;

          // 3. Delete hotel
          syncDeletedHotel('HT-LIVE-NEW-01');
          const stillThere = getActiveHotelsRegistry().some(h => h.id === 'HT-LIVE-NEW-01');

          console.log(JSON.stringify({ topId, stillThere, score: topRec ? topRec.matchScore : 0 }));
        });
      `;
      const result = JSON.parse(runEngineSnippet(snippet));

      assert.strictEqual(
        result.topId,
        'HT-LIVE-NEW-01',
        'Dynamically ingested live hotel must immediately be recommended by decision engine'
      );
      assert.ok(result.score >= 80, 'Match score should be high for matching requirements');
      assert.strictEqual(result.stillThere, false, 'Deleted hotel must be immediately removed from registry');
    },
  });

  suite.addTest({
    id: 'F6-T1-05',
    tier: 1,
    name: 'Concierge Fallback Reply on Empty Search Match',
    run: async () => {
      const snippet = `
        import { runHappyTravelerEngine } from './lib/engine/decision-engine';
        runHappyTravelerEngine('I need a hotel in the Sahara Desert with snow skiing').then(res => {
          console.log(JSON.stringify({
            count: res.recommendedHotels.length,
            reply: res.reply,
            suggestionsCount: res.followUpSuggestions.length,
          }));
        });
      `;
      const result = JSON.parse(runEngineSnippet(snippet));

      assert.strictEqual(result.count, 0, 'No hotel cards returned');
      assert.ok(
        result.reply.toLowerCase().includes('live verified hotel catalog') ||
        result.reply.toLowerCase().includes('couldn\'t find an exact match'),
        'Reply must contextually explain live catalog search without matches'
      );
      assert.ok(result.suggestionsCount > 0, 'Follow up suggestions must provide alternative search avenues');
    },
  });

  // =========================================================================
  // TIER 2: Boundary, Invariant & Robustness Tests (5 tests)
  // =========================================================================

  suite.addTest({
    id: 'F6-T2-01',
    tier: 2,
    name: 'Database Disconnection Resilience (Zero Fake Hotels Returned)',
    run: async () => {
      // Simulate missing DB credentials / unreachable DB by setting placeholder
      const snippet = `
        process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://placeholder-project.supabase.co';
        import { runHappyTravelerEngine } from './lib/engine/decision-engine';
        async function runOfflineChecks() {
          const r1 = await runHappyTravelerEngine('Luxury hotel in Honolulu Hawaii');
          const r2 = await runHappyTravelerEngine('Looking for family resorts in Orlando, FL');
          const r3 = await runHappyTravelerEngine('Help me plan a family trip');
          const r4 = await runHappyTravelerEngine('Moon');
          console.log(JSON.stringify({
            count1: r1.recommendedHotels.length,
            count2: r2.recommendedHotels.length,
            count3: r3.recommendedHotels.length,
            count4: r4.recommendedHotels.length,
            mockCheck: [...r1.recommendedHotels, ...r2.recommendedHotels, ...r3.recommendedHotels, ...r4.recommendedHotels].some(h => ['HT-0001','HT-0002','HT-0003','HT-0004'].includes(h.id))
          }));
        }
        runOfflineChecks();
      `;
      const result = JSON.parse(runEngineSnippet(snippet));

      assert.strictEqual(result.count1, 0, 'Honolulu query must return 0 hotels on empty DB');
      assert.strictEqual(result.count2, 0, 'Orlando query must return 0 hotels on empty DB');
      assert.strictEqual(result.count3, 0, 'Generic family trip query must return 0 hotels on empty DB');
      assert.strictEqual(result.count4, 0, 'Moon query must return 0 hotels on empty DB');
      assert.strictEqual(
        result.mockCheck,
        false,
        'Engine must NEVER return hardcoded fallback hotel IDs (HT-0001..HT-0004) on DB failure'
      );
    },
  });

  suite.addTest({
    id: 'F6-T2-02',
    tier: 2,
    name: 'Adversarial Input & SQL Injection Sanitization',
    run: async () => {
      const snippet = `
        import { inspectSecurityThreat } from './lib/engine/security-guard';
        import { fallbackRuleBasedParser } from './lib/engine/openai';

        const probe1 = inspectSecurityThreat('Orlando\\' OR \\'1\\'=\\'1');
        const probe2 = inspectSecurityThreat('SELECT * FROM hotels; DROP TABLE hotels;');
        const safeQuery = inspectSecurityThreat('Please select a hotel in Orlando for my 2 kids');

        console.log(JSON.stringify({
          probe1Blocked: !probe1.isSafe,
          probe2Blocked: !probe2.isSafe,
          safeAllowed: safeQuery.isSafe,
        }));
      `;
      const result = JSON.parse(runEngineSnippet(snippet));

      assert.strictEqual(result.probe1Blocked, true, 'SQL injection probe 1 must be blocked');
      assert.strictEqual(result.probe2Blocked, true, 'SQL drop table probe must be blocked');
      assert.strictEqual(result.safeAllowed, true, 'Natural language query with "select" must not be false-positive');
    },
  });

  suite.addTest({
    id: 'F6-T2-03',
    tier: 2,
    name: 'Budget Boundary Filtering (Exact Boundary, Extreme Values)',
    run: async () => {
      const snippet = `
        import { evaluateHotelRAG } from './lib/engine/rag-engine';

        const hotel = {
          id: 'HT-BUDGET',
          name: 'Budget Test Resort',
          destination: 'Orlando, FL',
          location: 'Orlando, FL',
          category: 'Resort',
          rating: 4.5,
          review_count: 100,
          starting_price: 300,
          kids_club_age_range: 'Ages 4–12',
          infant_care_status: 'Available',
          connecting_rooms_status: 'Available',
          image_url: 'http://example.com/img.jpg',
          amenities: ['Pool']
        };

        // Case A: Exact match (budget $300)
        const evalA = evaluateHotelRAG(hotel, {
          destination: 'Orlando, FL',
          maxBudgetPerNight: 300,
          minRating: null,
          kidsAges: [],
          requiresInfantCare: false,
          requiresConnectingRooms: false,
          preferredCategory: null,
          keyAmenities: [],
          summaryOfIntent: 'Test'
        });

        // Case B: Under budget (budget $250)
        const evalB = evaluateHotelRAG(hotel, {
          destination: 'Orlando, FL',
          maxBudgetPerNight: 250,
          minRating: null,
          kidsAges: [],
          requiresInfantCare: false,
          requiresConnectingRooms: false,
          preferredCategory: null,
          keyAmenities: [],
          summaryOfIntent: 'Test'
        });

        console.log(JSON.stringify({
          exactMatch: evalA.criteria.budgetMatch,
          underMatch: evalB.criteria.budgetMatch,
        }));
      `;
      const result = JSON.parse(runEngineSnippet(snippet));

      assert.strictEqual(result.exactMatch, true, 'Starting price of $300 must match budget of $300');
      assert.strictEqual(result.underMatch, false, 'Starting price of $300 must not match budget of $250');
    },
  });

  suite.addTest({
    id: 'F6-T2-04',
    tier: 2,
    name: 'En-Dash Unicode in Kids Club Age Range Matching (\\u2013)',
    run: async () => {
      const snippet = `
        import { evaluateHotelRAG } from './lib/engine/rag-engine';

        const hotel = {
          id: 'HT-DASH',
          name: 'En Dash Resort',
          destination: 'Orlando, FL',
          location: 'Orlando, FL',
          category: 'Resort',
          rating: 4.5,
          review_count: 50,
          starting_price: 250,
          kids_club_age_range: 'Ages 4\\u201312', // Notice en-dash
          infant_care_status: 'Not Available',
          connecting_rooms_status: 'Available',
          image_url: '',
          amenities: []
        };

        // Query with kid age 7 (in range)
        const matchKid = evaluateHotelRAG(hotel, {
          destination: 'Orlando, FL',
          maxBudgetPerNight: null,
          minRating: null,
          kidsAges: [7],
          requiresInfantCare: false,
          requiresConnectingRooms: false,
          preferredCategory: null,
          keyAmenities: [],
          summaryOfIntent: ''
        });

        // Query with kid age 15 (out of range)
        const outKid = evaluateHotelRAG(hotel, {
          destination: 'Orlando, FL',
          maxBudgetPerNight: null,
          minRating: null,
          kidsAges: [15],
          requiresInfantCare: false,
          requiresConnectingRooms: false,
          preferredCategory: null,
          keyAmenities: [],
          summaryOfIntent: ''
        });

        console.log(JSON.stringify({
          inRangeMatch: matchKid.criteria.kidsClubMatch,
          outRangeMatch: outKid.criteria.kidsClubMatch,
        }));
      `;
      const result = JSON.parse(runEngineSnippet(snippet));

      assert.strictEqual(result.inRangeMatch, true, 'Kid age 7 must match range "Ages 4–12" with en-dash');
      assert.strictEqual(result.outRangeMatch, false, 'Kid age 15 must not match range "Ages 4–12"');
    },
  });

  suite.addTest({
    id: 'F6-T2-05',
    tier: 2,
    name: 'Multilingual Intent Extraction & Synthesis (Bengali Numerals & Text)',
    run: async () => {
      const snippet = `
        import { fallbackRuleBasedParser } from './lib/engine/openai';
        import { runHappyTravelerEngine } from './lib/engine/decision-engine';

        // 1. Intent extraction
        const intent = fallbackRuleBasedParser(
          'আমাদের দুইটা বাচ্চা আছে, একজনের বয়স ৪ বছর আরেকজনের ১ বছর। আমরা অরল্যান্ডো যেতে চাই, বাজেট রাতের জন্য ৪০০ ডলার।',
          []
        );

        // 2. Reply synthesis
        runHappyTravelerEngine('আমাদের ২ বছর ও ৭ বছরের বাচ্চা নিয়ে অরল্যান্ডো যেতে চাই, বাজেট ৪০০ ডলার').then(res => {
          console.log(JSON.stringify({
            destination: intent.destination,
            budget: intent.maxBudgetPerNight,
            hasBengaliText: /[\\u0980-\\u09FF]/.test(res.reply),
            suggestionsHaveBengali: res.followUpSuggestions.length > 0 && /[\\u0980-\\u09FF]/.test(res.followUpSuggestions[0]),
          }));
        });
      `;
      const result = JSON.parse(runEngineSnippet(snippet));

      assert.strictEqual(result.destination, 'Orlando, FL');
      assert.strictEqual(result.budget, 400);
      assert.strictEqual(result.hasBengaliText, true, 'Reply must be generated in Bengali script');
      assert.strictEqual(result.suggestionsHaveBengali, true, 'Follow-up suggestions must be in Bengali');
    },
  });

  return suite;
}

if (require.main === module) {
  createDecisionEngineTestSuite()
    .execute()
    .then((result) => {
      process.exit(result.success ? 0 : 1);
    })
    .catch((err) => {
      console.error('Fatal error during decision engine verification:', err);
      process.exit(1);
    });
}

module.exports = { createDecisionEngineTestSuite };
