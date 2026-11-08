/**
 * scripts/test-security-and-reliability-suite.ts
 *
 * Independent Automated Verification Suite for:
 * 1. Admin API Authorization & Referer Header Bypass Removal
 * 2. Signup Role Self-Escalation Neutralization
 * 3. Middleware Route Protection
 * 4. Deterministic Matching & Preference Bonus Invariants
 * 5. OpenAI Client Timeout & Retry Configuration
 */

import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { GET as adminGet, POST as adminPost } from '../app/api/admin/data/route';
import { middleware } from '../middleware';
import { rankHotelsForFamily } from '../lib/engine/decision-engine';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';
import { openaiClient } from '../lib/engine/openai';
import { OpenAIAdapter } from '../lib/engine/adapters/openai-adapter';

let passed = 0;
let failed = 0;

function assert(id: string, description: string, condition: boolean, notes?: string) {
  if (condition) {
    console.log(`  ✓ [PASS] [${id}] ${description}`);
    if (notes) console.log(`      Notes: ${notes}`);
    passed++;
  } else {
    console.error(`  ❌ [FAIL] [${id}] ${description}`);
    if (notes) console.error(`      Notes: ${notes}`);
    failed++;
  }
}

async function runSecurityTests() {
  console.log('\n========================================================================');
  console.log('🔒 SECTION 1: ADMIN API AUTHORIZATION & SPOOFING RESILIENCE');
  console.log('========================================================================');

  // Test 1: Request with forged Referer header containing "/admin" must be REJECTED (401)
  const spoofedRefererReq = new NextRequest('http://localhost:3000/api/admin/data', {
    method: 'GET',
    headers: {
      'referer': 'https://evil-attacker.com/admin/dashboard',
      'user-agent': 'Mozilla/5.0'
    }
  });

  const res1 = await adminGet(spoofedRefererReq);
  const json1 = await res1.json();
  assert(
    'SEC-01',
    'Rejects request with forged Referer header containing "/admin" (401 Unauthorized)',
    res1.status === 401 && json1.success === false,
    `Status: ${res1.status}, Error: ${json1.error}`
  );

  // Test 2: Unauthenticated POST request with Referer header must be REJECTED (401)
  const spoofedRefererPost = new NextRequest('http://localhost:3000/api/admin/data', {
    method: 'POST',
    headers: {
      'referer': 'http://localhost:3000/admin',
      'content-type': 'application/json'
    },
    body: JSON.stringify({ action: 'delete_hotel', id: 'HT-1001' })
  });

  const res2 = await adminPost(spoofedRefererPost);
  const json2 = await res2.json();
  assert(
    'SEC-02',
    'Rejects POST mutation with forged Referer header (401 Unauthorized)',
    res2.status === 401 && json2.success === false,
    `Status: ${res2.status}, Error: ${json2.error}`
  );

  // Test 3: Unauthenticated request with random authorization header must be REJECTED (401)
  const randomAuthReq = new NextRequest('http://localhost:3000/api/admin/data', {
    method: 'GET',
    headers: {
      'authorization': 'Bearer some-invalid-token'
    }
  });
  const res3 = await adminGet(randomAuthReq);
  assert(
    'SEC-03',
    'Rejects request with invalid Bearer token (401 Unauthorized)',
    res3.status === 401
  );

  // Test 3b: Middleware redirects unauthenticated /admin access to /admin/login
  const unauthAdminReq = new NextRequest('http://localhost:3000/admin');
  const mwRes1 = await middleware(unauthAdminReq);
  const location = mwRes1.headers.get('location');
  assert(
    'SEC-03b',
    'Middleware redirects unauthenticated access to /admin directly to /admin/login',
    mwRes1.status === 307 && Boolean(location && location.includes('/admin/login')),
    `Status: ${mwRes1.status}, Redirect Location: ${location}`
  );

  // Test 3c: Middleware permits unauthenticated access to /admin/login
  const loginReq = new NextRequest('http://localhost:3000/admin/login');
  const mwRes2 = await middleware(loginReq);
  assert(
    'SEC-03c',
    'Middleware permits access to /admin/login without redirection',
    mwRes2.status === 200 && !mwRes2.headers.get('location')
  );

  // Test 3d: Middleware permits access to /admin with valid admin_session cookie
  const authAdminReq = new NextRequest('http://localhost:3000/admin', {
    headers: {
      'cookie': 'admin_session=authenticated_super_admin'
    }
  });
  const mwRes3 = await middleware(authAdminReq);
  assert(
    'SEC-03d',
    'Middleware permits access to /admin when admin_session cookie is present',
    mwRes3.status === 200 && !mwRes3.headers.get('location')
  );

  console.log('\n========================================================================');
  console.log('🛡️ SECTION 2: SIGNUP PRIVILEGE ESCALATION NEUTRALIZATION');
  console.log('========================================================================');

  // Test 4: Inspect supabase/schema.sql to confirm role is hardcoded to 'traveler'
  const schemaPath = path.resolve(__dirname, '../supabase/schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const triggerIndex = schemaSql.indexOf('FUNCTION public.handle_new_user()');
  const triggerBlock = schemaSql.slice(triggerIndex, triggerIndex + 500);
  const codeLines = triggerBlock.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');

  const hasClientMetadataRole = codeLines.includes("raw_user_meta_data->>'role'");
  const hasHardcodedTraveler = codeLines.includes("'traveler'") && !hasClientMetadataRole;

  assert(
    'SEC-04',
    'handle_new_user() trigger in schema.sql NEVER reads role from raw_user_meta_data',
    !hasClientMetadataRole,
    'Client-supplied metadata is ignored during user signup trigger.'
  );

  assert(
    'SEC-05',
    'handle_new_user() unconditionally hardcodes role to traveler',
    hasHardcodedTraveler,
    'All newly registered profiles default to role: traveler.'
  );

  console.log('\n========================================================================');
  console.log('⚡ SECTION 3: OPENAI CLIENT TIMEOUT & RETRY CONFIGURATION');
  console.log('========================================================================');

  // Test 6: Verify lib/engine/openai.ts source code enforces timeout: 8000 and maxRetries: 2
  const openaiCode = fs.readFileSync(path.resolve(__dirname, '../lib/engine/openai.ts'), 'utf8');
  assert(
    'REL-01',
    'lib/engine/openai.ts configures timeout: 8000 on OpenAI client initializer',
    openaiCode.includes('timeout: 8000')
  );
  assert(
    'REL-02',
    'lib/engine/openai.ts configures maxRetries: 2 on OpenAI client initializer',
    openaiCode.includes('maxRetries: 2')
  );

  // Test 7: Verify lib/engine/adapters/openai-adapter.ts enforces timeout & retries
  const adapterCode = fs.readFileSync(path.resolve(__dirname, '../lib/engine/adapters/openai-adapter.ts'), 'utf8');
  assert(
    'REL-03',
    'OpenAIAdapter configures timeout: 8000',
    adapterCode.includes('timeout: 8000')
  );
  assert(
    'REL-04',
    'OpenAIAdapter configures maxRetries: 2',
    adapterCode.includes('maxRetries: 2')
  );

  console.log('\n========================================================================');
  console.log('🏨 SECTION 4: MATCHING ENGINE PREFERRED CATEGORY SCORING');
  console.log('========================================================================');

  const sampleHotel1: HotelRecord = {
    id: 'HT-TEST-01',
    name: 'Orlando Resort & Suites',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort',
    room_setup: 'Family suite sleeps up to 6 guests',
    kitchen_type: 'Full kitchen with stove and oven',
    laundry_type: 'In-suite washer and dryer',
    amenities: ['Pool', 'Kitchen', 'In-Suite Laundry']
  };

  const sampleHotel2: HotelRecord = {
    id: 'HT-TEST-02',
    name: 'Orlando Vacation Villa',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Villa',
    room_setup: 'Villa sleeps up to 6 guests',
    kitchen_type: 'Full kitchen with stove and oven',
    laundry_type: 'In-suite washer and dryer',
    amenities: ['Pool', 'Kitchen', 'In-Suite Laundry']
  };

  const intentNoPref: ParsedTripIntent = {
    destination: 'Orlando, FL',
    adultsCount: 2,
    childrenCount: 2,
    kidsAges: [6, 8],
    totalGuests: 4,
    minRoomCapacity: 4,
    preferredCategory: 'All',
    requiresInfantCare: false,
    requiresConnectingRooms: false,
    maxBudgetPerNight: null,
    minRating: null,
    keyAmenities: [],
    summaryOfIntent: 'Family vacation in Orlando',
  };

  const intentResortPref: ParsedTripIntent = {
    ...intentNoPref,
    preferredCategory: 'Resort'
  };

  const rankedNoPref = rankHotelsForFamily([sampleHotel1, sampleHotel2], intentNoPref);
  const rankedResortPref = rankHotelsForFamily([sampleHotel1, sampleHotel2], intentResortPref);

  const resortNoPref = rankedNoPref.find(h => h.id === 'HT-TEST-01')!;
  const resortWithPref = rankedResortPref.find(h => h.id === 'HT-TEST-01')!;

  assert(
    'RET-01',
    'Awards +5 matchScore bonus to hotel matching preferredCategory',
    resortWithPref.matchScore === resortNoPref.matchScore + 5,
    `NoPref: ${resortNoPref.matchScore}, WithPref: ${resortWithPref.matchScore}`
  );

  // Critical Invariant: Non-matching category is NEVER disqualified
  const villaWithPref = rankedResortPref.find(h => h.id === 'HT-TEST-02')!;
  assert(
    'RET-02',
    'Non-matching category hotel remains qualified and eligible (not eliminated)',
    villaWithPref !== undefined && (villaWithPref.evaluationDetail?.overallQualified ?? true)
  );

  // Mandatory Constraint Failure Invariant: Failing mandatory constraint CANNOT be salvaged by category bonus
  const failingHotel: HotelRecord = {
    id: 'HT-FAIL-01',
    name: 'Small Luxury Resort',
    destination: 'Orlando, FL',
    location: 'Orlando, FL',
    category: 'Resort', // Matches preference
    room_setup: 'Standard room sleeps max 2 guests', // FAILS capacity for 4
    kitchen_type: 'Mini-fridge only', // FAILS full kitchen
  };

  const intentKitchenMandatory: ParsedTripIntent = {
    ...intentResortPref,
    requiresFullKitchen: true
  };

  const rankedMandatory = rankHotelsForFamily([failingHotel], intentKitchenMandatory);
  assert(
    'RET-03',
    'Failing hotel is excluded from ranked recommendations even if it matches preferredCategory',
    rankedMandatory.length === 0,
    'Deterministic eligibility strictly enforces mandatory PASS constraint before any preference ranking.'
  );

  console.log('\n========================================================================');
  console.log(`📊 SUITE RESULT: ${passed} PASSED, ${failed} FAILED (Total: ${passed + failed})`);
  console.log('========================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runSecurityTests().catch(e => {
  console.error('Fatal error running suite:', e);
  process.exit(1);
});
