/**
 * scripts/test-phase5-chat-integration.ts
 *
 * Verifies Phase 5 Family & Traveler Management integration into the live
 * conversational search flow (`runHappyTravelerEngine`):
 * 1. Saved Phase 5 travelers (with self/adult/child/infant) hydrate party size & room capacity.
 * 2. Primary adult is not double-counted when Phase 5 `travelers` includes `self`/`adult`.
 * 3. Legacy `family_members` (partner + kids) still counts primary user (+1).
 * 4. Traveler-level accessibility & accommodation requirements propagate to `parsedIntent`.
 * 5. Saved `userPreferences` (kitchen, laundry, accessibility) reconcile cleanly.
 * 6. Explicit `"Adults only, no kids"` message overrides saved family members.
 */

import assert from 'assert';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import { UserFamilyContext } from '../lib/engine/types';

async function runPhase5ChatIntegrationTests() {
  console.log('========================================================================');
  console.log('🧪 TESTING PHASE 5 FAMILY & TRAVELER -> CONVERSATIONAL SEARCH WIRING');
  console.log('========================================================================\n');

  let passed = 0;
  function pass(msg: string) {
    console.log(`  ✓ [PASS] ${msg}`);
    passed++;
  }

  // Test 1: Phase 5 travelers (including explicit adult 'self' + partner + 2 kids)
  console.log('--- Test 1: Phase 5 Travelers Hydrate Party Size & Mandatory Room Capacity ---');
  const phase5Context: UserFamilyContext = {
    homeLocation: 'Austin, TX',
    travelStyle: 'Family Adventure',
    familyMembers: [
      { id: 't-1', name: 'Sam', relationship: 'self', category: 'adult', age: 36 },
      { id: 't-2', name: 'Alex', relationship: 'partner', category: 'adult', age: 35 },
      {
        id: 't-3',
        name: 'Maya',
        relationship: 'child',
        category: 'child',
        age: 7,
        accessibilityRequirements: ['step_free'],
      },
      {
        id: 't-4',
        name: 'Leo',
        relationship: 'infant',
        category: 'infant',
        age: 1,
        accommodationRequirements: ['crib'],
      },
    ],
    userPreferences: {
      kitchenPreference: 'full_kitchen',
      laundryPreference: 'in_suite',
      prefLevels: {
        kitchen: 'MANDATORY',
        laundry: 'MANDATORY',
      },
    },
  };

  const res1 = await runHappyTravelerEngine('Find matching hotels in Orlando', phase5Context);
  assert.strictEqual(res1.parsedIntent.adultsCount, 2, 'Should count 2 adults without double-counting self');
  assert.strictEqual((res1.parsedIntent.childrenCount || 0) + (res1.parsedIntent.infantsCount || 0), 2, 'Should count 2 minors total (1 child + 1 infant)');
  assert.strictEqual(res1.parsedIntent.infantsCount, 1, 'Should count 1 infant');
  assert.deepStrictEqual(res1.parsedIntent.kidsAges, [7, 1], 'Should preserve kids ages [7, 1]');
  assert.strictEqual(res1.parsedIntent.totalGuests, 4, 'Total guests should be 4');
  assert.strictEqual(res1.parsedIntent.minRoomCapacity, 4, 'minRoomCapacity should enforce saved family size 4');
  assert.strictEqual(res1.parsedIntent.hasMandatoryCapacity, true, 'hasMandatoryCapacity should be true');
  assert.strictEqual(res1.parsedIntent.requiresStepFreeAreas, true, 'Traveler accessibility step_free propagated');
  assert.strictEqual(res1.parsedIntent.requiresCrib, true, 'Traveler accommodation crib propagated');
  assert.strictEqual(res1.parsedIntent.requiresFullKitchenOnly, true, 'Saved full kitchen preference propagated');
  assert.strictEqual(res1.parsedIntent.requiresInSuiteLaundry, true, 'Saved in-suite laundry preference propagated');
  assert.ok(res1.recommendedHotels.length > 0, 'Should retrieve matching Orlando hotels for saved family');
  pass('Phase 5 travelers + preferences cleanly hydrate conversational search and retrieve matching hotels');

  // Test 2: Legacy family_members (only partner + 1 child, no 'self' record)
  console.log('\n--- Test 2: Legacy family_members Format Compatibility ---');
  const legacyContext: UserFamilyContext = {
    familyMembers: [
      { id: 'm-1', name: 'Partner', relationship: 'partner', age: 34 },
      { id: 'm-2', name: 'Kid', relationship: 'child', age: 9 },
    ],
  };
  const res2 = await runHappyTravelerEngine('Find hotels in Orlando', legacyContext);
  assert.strictEqual(res2.parsedIntent.adultsCount, 2, 'Legacy format adds +1 for primary user (2 adults total)');
  assert.strictEqual(res2.parsedIntent.childrenCount, 1, 'Legacy format counts 1 child');
  assert.strictEqual(res2.parsedIntent.totalGuests, 3, 'Legacy format totalGuests = 3');
  assert.strictEqual(res2.parsedIntent.minRoomCapacity, 3, 'Legacy format minRoomCapacity = 3');
  pass('Legacy family_members format remains 100% compatible');

  // Test 3: Explicit chat override ("Adults only, no kids")
  console.log('\n--- Test 3: Explicit Chat Override ("Adults only, no kids") ---');
  const res3 = await runHappyTravelerEngine('Find hotels in Orlando for 2 adults only, no kids', phase5Context);
  assert.strictEqual(res3.parsedIntent.childrenCount, 0, 'Explicit no-kids override clears childrenCount');
  assert.deepStrictEqual(res3.parsedIntent.kidsAges, [], 'Explicit no-kids override clears kidsAges');
  pass('Explicit chat override supersedes saved family profile');

  console.log('\n========================================================================');
  console.log(`📊 ALL PHASE 5 CHAT INTEGRATION TESTS PASSED: ${passed} / ${passed}`);
  console.log('========================================================================\n');
}

runPhase5ChatIntegrationTests().catch(err => {
  console.error('\n❌ Phase 5 Chat Integration Test Failed:', err);
  process.exit(1);
});
