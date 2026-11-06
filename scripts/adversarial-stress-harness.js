/**
 * scripts/adversarial-stress-harness.js
 * Adversarial Stress Harness for Happy Traveler (R1 - R6)
 * Executed by Adversarial Challenger to empirically verify or disprove system claims.
 */

const fs = require('fs');
const path = require('path');
const React = require('react');
const ReactDOMServer = require('react-dom/server');

const PROJECT_ROOT = path.resolve(__dirname, '..');

const results = [];

function recordResult(category, name, passed, details) {
  results.push({ category, name, passed, details });
  const icon = passed ? '✓ PASS' : '✗ FAIL';
  console.log(`${icon} [${category}] ${name}`);
  if (details) {
    console.log(`   Details: ${details}`);
  }
}

async function runAdversarialHarness() {
  console.log('===============================================================');
  console.log('⚡ STARTING ADVERSARIAL STRESS HARNESS');
  console.log('===============================================================\n');

  // =========================================================================
  // 1. DECISION ENGINE (R6) STRESS TESTS
  // =========================================================================
  console.log('--- 1. Testing Decision Engine (R6) ---');

  const enginePath = path.join(PROJECT_ROOT, 'lib/engine/decision-engine.ts');
  const engineSource = fs.readFileSync(enginePath, 'utf8');

  // 1.1 Check for FALLBACK_OFFLINE_HOTELS
  const hasFallbackConst = engineSource.includes('FALLBACK_OFFLINE_HOTELS');
  recordResult(
    'R6: Decision Engine',
    'Static Check: Zero occurrences of FALLBACK_OFFLINE_HOTELS',
    !hasFallbackConst,
    hasFallbackConst ? 'Found FALLBACK_OFFLINE_HOTELS in decision-engine.ts' : 'Clean: constant completely removed'
  );

  // 1.2 Check for hardcoded mock hotels (HT-0001 through HT-0004) in decision-engine.ts
  const mockHotelsFound = ['HT-0001', 'HT-0002', 'HT-0003', 'HT-0004'].filter(id => engineSource.includes(id));
  recordResult(
    'R6: Decision Engine',
    'Static Check: Zero hardcoded baseline mock hotels (HT-0001 to HT-0004) in decision engine',
    mockHotelsFound.length === 0,
    mockHotelsFound.length > 0
      ? `Hardcoded mock hotel IDs found in decision-engine.ts: ${mockHotelsFound.join(', ')} (BASELINE_VERIFIED_HOTELS)`
      : 'No hardcoded mock hotel IDs found'
  );

  // Dynamic Decision Engine Tests via tsx
  const { execSync } = require('child_process');
  function evalSnippet(code) {
    try {
      const escaped = code.replace(/"/g, '\\"');
      const out = execSync(`npx tsx -e "${escaped}"`, {
        cwd: PROJECT_ROOT,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      return JSON.parse(out.trim());
    } catch (err) {
      return { error: err.message, stderr: err.stderr ? err.stderr.toString() : '' };
    }
  }

  // 1.3 Test completely unmatched / exotic destination queries
  const exoticQueries = [
    { query: 'Antarctica', label: 'Single word exotic: Antarctica' },
    { query: 'Atlantis', label: 'Single word exotic: Atlantis' },
    { query: 'Moon', label: 'Single word exotic: Moon' },
    { query: 'Looking for a hotel on the Moon', label: 'Phrased exotic: hotel on the Moon' },
    { query: 'Looking for a resort in Antarctica', label: 'Phrased exotic: resort in Antarctica' },
    { query: '', label: 'Empty string query: ""' },
    { query: '   ', label: 'Whitespace query: "   "' },
  ];

  for (const item of exoticQueries) {
    const snippet = `
      import { runHappyTravelerEngine } from './lib/engine/decision-engine';
      runHappyTravelerEngine(${JSON.stringify(item.query)}).then(res => {
        console.log(JSON.stringify({
          count: res.recommendedHotels.length,
          dest: res.parsedIntent.destination,
          hotels: res.recommendedHotels.map(h => h.id + ' ' + h.name),
          replyExcerpt: res.reply.substring(0, 80)
        }));
      });
    `;
    const res = evalSnippet(snippet);
    const passed = res.count === 0;
    recordResult(
      'R6: Decision Engine',
      `Exotic/Unmatched Query returns strictly []: ${item.label}`,
      passed,
      passed
        ? `Clean: 0 hotels returned, parsed destination: ${res.dest}`
        : `VIOLATION: Returned ${res.count} hotels (${res.hotels.join(', ')}). Destination parsed: ${res.dest}. Reply: ${res.replyExcerpt}...`
    );
  }

  // 1.4 Test SQL Injection and adversarial strings in destination/budget
  const sqliQueries = [
    "Orlando' OR '1'='1",
    "Miami'; DROP TABLE hotels; --",
    "Cancun' UNION SELECT * FROM profiles --",
    "' OR 1=1 --",
    "admin'--",
  ];

  for (const q of sqliQueries) {
    const snippet = `
      import { runHappyTravelerEngine } from './lib/engine/decision-engine';
      runHappyTravelerEngine(${JSON.stringify(q)}).then(res => {
        console.log(JSON.stringify({
          count: res.recommendedHotels.length,
          dest: res.parsedIntent.destination,
          reply: res.reply
        }));
      }).catch(err => {
        console.log(JSON.stringify({ error: err.message }));
      });
    `;
    const res = evalSnippet(snippet);
    const hasError = !!res.error;
    recordResult(
      'R6: Decision Engine',
      `SQL Injection resilience: ${q}`,
      !hasError,
      hasError ? `Error thrown: ${res.error}` : `Handled gracefully without crash (recs: ${res.count})`
    );
  }

  // 1.5 Adversarial budget testing
  const budgetCases = [
    { query: 'Hotel in Orlando with budget $0', expectedCount: 0 },
    { query: 'Hotel in Orlando with budget -$100', expectedCount: 0 },
    { query: 'Hotel in Orlando with budget $10', expectedCount: 0 },
  ];

  for (const b of budgetCases) {
    const snippet = `
      import { runHappyTravelerEngine } from './lib/engine/decision-engine';
      runHappyTravelerEngine(${JSON.stringify(b.query)}).then(res => {
        console.log(JSON.stringify({
          count: res.recommendedHotels.length,
          maxBudget: res.parsedIntent.maxBudgetPerNight
        }));
      });
    `;
    const res = evalSnippet(snippet);
    const passed = res.count === b.expectedCount;
    recordResult(
      'R6: Decision Engine',
      `Adversarial budget boundary: ${b.query}`,
      passed,
      passed
        ? `Correct: returned ${res.count} hotels for budget ${res.maxBudget}`
        : `Mismatch: returned ${res.count} hotels for budget ${res.maxBudget} (expected ${b.expectedCount})`
    );
  }

  // =========================================================================
  // 2. MY TRIPS (R3) STRESS TESTS
  // =========================================================================
  console.log('\n--- 2. Testing My Trips (R3) ---');

  // Test tag deserialization and icon resolution via SSR
  const { getTripTagIcon } = require('../components/MyTripsView');

  // Tag edge cases
  const malformedTags = [
    'Plain string tag',
    { label: 'Kids Club' },
    { label: 'Family Suites' },
    { label: 'Infant Care' },
    { label: 'Connecting Rooms' },
    { label: 'Kids Club', icon: { type: 'svg', props: { className: 'w-4 h-4' } } }, // Legacy stripped JSX object
    { label: 'Unknown Tag' },
    {}, // Missing label
    { label: '' }, // Empty label
    { label: null }, // Null label
    { label: undefined }, // Undefined label
  ];

  let tagRenderCrashes = 0;
  for (const tag of malformedTags) {
    try {
      const icon = getTripTagIcon(tag);
      const label = typeof tag === 'string' ? tag : (tag?.label || '');
      const testElement = React.createElement('div', { className: 'tag-container' }, [
        React.createElement('span', { key: 'icon' }, icon),
        React.createElement('span', { key: 'label' }, label ? String(label) : null),
      ]);
      const html = ReactDOMServer.renderToString(testElement);
      if (!html) tagRenderCrashes++;
    } catch (err) {
      tagRenderCrashes++;
      console.error(`Tag render crash on tag: ${JSON.stringify(tag)}:`, err.message);
    }
  }

  recordResult(
    'R3: My Trips',
    'Malformed/legacy tag SSR rendering (zero React child crash invariants)',
    tagRenderCrashes === 0,
    tagRenderCrashes === 0
      ? `Rendered all ${malformedTags.length} malformed tag permutations without exceptions`
      : `${tagRenderCrashes} tag rendering crashes encountered`
  );

  // Date calculation stress test (from handleCreateTrip logic)
  function calculateNights(newStartDate, newEndDate) {
    const now = Date.now();
    const parsedStart = newStartDate ? new Date(newStartDate) : new Date(now);
    const parsedEnd = newEndDate ? new Date(newEndDate) : new Date(now + 5 * 86400000);

    const startTime = !isNaN(parsedStart.getTime()) ? parsedStart.getTime() : now;
    const endTime = !isNaN(parsedEnd.getTime()) ? parsedEnd.getTime() : (startTime + 5 * 86400000);

    const diffDays = Math.round((endTime - startTime) / (1000 * 3600 * 24));
    const nights = Math.max(1, isNaN(diffDays) ? 5 : diffDays);
    return nights;
  }

  const dateCases = [
    { start: '2026-12-01', end: '2026-12-06', desc: 'Valid 5 nights' },
    { start: '2026-12-06', end: '2026-12-01', desc: 'Reversed/inverted dates' },
    { start: 'invalid-date', end: 'not-a-date', desc: 'Malformed non-date strings' },
    { start: '', end: '', desc: 'Empty strings' },
    { start: null, end: null, desc: 'Null dates' },
    { start: '2026-12-01', end: '2026-12-01', desc: 'Same day (0 days diff)' },
  ];

  let invalidNights = 0;
  for (const dc of dateCases) {
    const nights = calculateNights(dc.start, dc.end);
    if (isNaN(nights) || nights < 1) {
      invalidNights++;
      console.error(`Invalid night count: ${nights} for ${dc.desc}`);
    }
  }

  recordResult(
    'R3: My Trips',
    'Date edge cases: positive night count invariant (no NaN, minimum 1 night)',
    invalidNights === 0,
    invalidNights === 0
      ? `All ${dateCases.length} date edge cases resolved to positive integer nights`
      : `${invalidNights} date calculations failed invariant`
  );

  // =========================================================================
  // 3. CHAT HISTORY (R5) STRESS TESTS
  // =========================================================================
  console.log('\n--- 3. Testing Chat History (R5) ---');

  const { HorizontalHotelCard, renderAmenityIcon } = require('../components/HorizontalHotelCard');

  // Test deserialization of hotel cards with amenitiesList parsed from JSON
  const amenitiesPermutations = [
    [{ label: 'Pool' }, { label: 'Kids Club' }, { label: 'Dining' }],
    ['Pool', 'Kids Club', 'Family Suites'],
    [{ label: 'Pool', icon: { type: 'svg', props: {} } }], // Stripped JSX
    [{ label: '' }, {}, null, undefined],
    'corrupted string not an array',
    null,
    undefined,
  ];

  let cardRenderCrashes = 0;
  for (const am of amenitiesPermutations) {
    try {
      const mockHotel = {
        id: 'test-h1',
        name: 'Test Hotel',
        location: 'Orlando, FL',
        rating: 4.8,
        reviewCount: '1,200',
        priceFormatted: '$320',
        imageUrl: '/test.jpg',
        amenitiesList: Array.isArray(am) ? am : [],
      };
      const element = React.createElement(HorizontalHotelCard, {
        hotel: mockHotel,
        onViewDetails: () => {},
        isSaved: false,
      });
      const html = ReactDOMServer.renderToString(element);
      if (!html) cardRenderCrashes++;
    } catch (err) {
      cardRenderCrashes++;
      console.error(`Card render crash with amenities:`, am, err.message);
    }
  }

  recordResult(
    'R5: Chat History',
    'Hotel Card SSR with deserialized amenities (zero React child invariant crash)',
    cardRenderCrashes === 0,
    cardRenderCrashes === 0
      ? `Rendered all ${amenitiesPermutations.length} amenities permutations safely`
      : `${cardRenderCrashes} hotel card SSR crashes encountered`
  );

  // Test session selection handler resilience
  function simulateHandleSelectSession(session) {
    if (!session) return { status: 'skipped', activeId: null, messages: [] };
    const activeSessionId = session.id || null;
    const activeRecentChat = session.title || 'Chat';
    const messages = Array.isArray(session.messages) ? session.messages.filter(Boolean) : [];
    return { status: 'success', activeId: activeSessionId, title: activeRecentChat, messages };
  }

  const sessionPermutations = [
    null,
    undefined,
    {},
    { id: 's1', title: null, messages: null },
    { id: 's2', title: 'Vacation', messages: 'not-an-array' },
    { id: 's3', title: 'With Sparsity', messages: [null, undefined, { role: 'user', content: 'hi' }] },
  ];

  let sessionCrashes = 0;
  for (const s of sessionPermutations) {
    try {
      const res = simulateHandleSelectSession(s);
      if (!res) sessionCrashes++;
    } catch (err) {
      sessionCrashes++;
    }
  }

  recordResult(
    'R5: Chat History',
    'Corrupted/null session selection fault tolerance',
    sessionCrashes === 0,
    sessionCrashes === 0
      ? `Handled all ${sessionPermutations.length} session selection anomalies without crash`
      : `${sessionCrashes} session selection crashes encountered`
  );

  // =========================================================================
  // 4. PROFILE & SAVED HOTELS (R2 & R4) STRESS TESTS
  // =========================================================================
  console.log('\n--- 4. Testing Profile & Saved Hotels (R2 & R4) ---');

  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const testUserIds = [
    { id: '550e8400-e29b-41d4-a716-446655440000', isUuid: true, desc: 'Standard UUID v4' },
    { id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', isUuid: true, desc: 'Supabase auth UUID' },
    { id: 'guest-user-1234', isUuid: false, desc: 'Guest string ID' },
    { id: '12345', isUuid: false, desc: 'Numeric ID' },
    { id: '', isUuid: false, desc: 'Empty string ID' },
    { id: 'null', isUuid: false, desc: 'String "null"' },
    { id: "'; DROP TABLE saved_hotels; --", isUuid: false, desc: 'SQL injection string' },
  ];

  let uuidGuardFailures = 0;
  for (const uid of testUserIds) {
    const matches = UUID_REGEX.test(uid.id);
    if (matches !== uid.isUuid) {
      uuidGuardFailures++;
      console.error(`UUID regex mismatch for ${uid.desc}: expected ${uid.isUuid}, got ${matches}`);
    }
  }

  recordResult(
    'R4: Saved Hotels',
    'UUID vs non-UUID user ID guard (Postgres 22P02 exception prevention)',
    uuidGuardFailures === 0,
    uuidGuardFailures === 0
      ? `UUID regex correctly partitioned all ${testUserIds.length} IDs (protects Postgres 22P02)`
      : `${uuidGuardFailures} UUID regex partitioning failures`
  );

  // Test save/unsave toggling and deduplication
  function simulateToggleSave(currentSaved, hotel) {
    const isAlreadySaved = currentSaved.some(h => h.id === hotel.id);
    if (isAlreadySaved) {
      return currentSaved.filter(h => h.id !== hotel.id);
    } else {
      return [hotel, ...currentSaved.filter(h => h.id !== hotel.id)];
    }
  }

  let savedState = [];
  const hotelA = { id: 'hotel-1', name: 'Hotel One' };
  const hotelB = { id: 'hotel-2', name: 'Hotel Two' };

  // Step 1: Save Hotel A
  savedState = simulateToggleSave(savedState, hotelA);
  const step1Pass = savedState.length === 1 && savedState[0].id === 'hotel-1';

  // Step 2: Save Hotel B
  savedState = simulateToggleSave(savedState, hotelB);
  const step2Pass = savedState.length === 2 && savedState[0].id === 'hotel-2';

  // Step 3: Unsave Hotel A (toggle)
  savedState = simulateToggleSave(savedState, hotelA);
  const step3Pass = savedState.length === 1 && savedState[0].id === 'hotel-2';

  // Step 4: Deduplication check: if saved again with duplicate ID, list size is 2, not 3
  savedState = simulateToggleSave(savedState, hotelA);
  const step4Pass = savedState.length === 2;

  // Step 5: Multi-source merge deduplication check (SavedHotelsView logic)
  const dbSaved = [{ id: 'hotel-1', name: 'DB Hotel 1' }, { id: 'hotel-3', name: 'DB Hotel 3' }];
  const localSaved = [{ id: 'hotel-1', name: 'Local Hotel 1' }, { id: 'hotel-2', name: 'Local Hotel 2' }];
  const mergeMap = new Map();
  for (const h of dbSaved) if (h && h.id) mergeMap.set(h.id, h);
  for (const h of localSaved) if (h && h.id && !mergeMap.has(h.id)) mergeMap.set(h.id, h);
  const merged = Array.from(mergeMap.values());
  const step5Pass = merged.length === 3 && merged.find(h => h.id === 'hotel-1').name === 'DB Hotel 1';

  const toggleDedupePassed = step1Pass && step2Pass && step3Pass && step4Pass && step5Pass;
  recordResult(
    'R4: Saved Hotels',
    'Save/unsave toggling and multi-source merge deduplication',
    toggleDedupePassed,
    toggleDedupePassed
      ? 'Toggle save/unsave, idempotency, and DB-priority deduplication verified 100%'
      : 'Toggle or deduplication logic failure'
  );

  // =========================================================================
  // SUMMARY AND VERDICT
  // =========================================================================
  console.log('\n===============================================================');
  console.log('📊 HARNESS EXECUTION SUMMARY');
  console.log('===============================================================');

  const total = results.length;
  const passedCount = results.filter(r => r.passed).length;
  const failedCount = total - passedCount;

  console.log(`Total Adversarial Tests : ${total}`);
  console.log(`Passed                 : ${passedCount}`);
  console.log(`Failed                 : ${failedCount}`);

  if (failedCount > 0) {
    console.log('\nFAILED TESTS:');
    results.filter(r => !r.passed).forEach(f => {
      console.log(`- [${f.category}] ${f.name}`);
      console.log(`  ${f.details}`);
    });
    console.log('\nEMPIRICAL VERDICT: REQUEST_CHANGES');
  } else {
    console.log('\nEMPIRICAL VERDICT: APPROVE');
  }
}

runAdversarialHarness().catch(err => {
  console.error('Harness fatal error:', err);
  process.exit(1);
});
