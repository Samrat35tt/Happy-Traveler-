/**
 * HappyTraveler — Finding 1 Regression Suite:
 * Recommendations API Strict Reverse-Proxy Origin Verification
 *
 * Verifies:
 * 1. Strict production mode + missing origin secret → HTTP 403.
 * 2. Strict production mode + invalid origin secret → HTTP 403.
 * 3. Forged CF-Ray and CF-Connecting-IP without valid origin secret → HTTP 403.
 * 4. Verify request body is NOT processed / parsed on unverified requests.
 * 5. Verify recommendation matching and downstream execution are NOT invoked.
 * 6. Valid origin verification + valid client IP → normal route behavior (bypasses 403).
 * 7. Verification across other API routes calling getTrustedClientIp() (/api/admin/auth, /api/user/consent).
 */

import { NextRequest } from 'next/server';
import { POST as recommendationsPost } from '../app/api/recommendations/route';
import { POST as adminAuthPost } from '../app/api/admin/auth/route';
import { POST as userConsentPost } from '../app/api/user/consent/route';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, testId: string, description: string, detail?: any) {
  totalTests++;
  if (condition) {
    console.log(`  ✓ [PASS] [${testId}] ${description}`);
    passedTests++;
  } else {
    console.error(`  ✗ [FAIL] [${testId}] ${description}`);
    if (detail !== undefined) console.error('      Detail:', detail);
    failedTests++;
  }
}

const TEST_ORIGIN_SECRET = 'correct-origin-secret-token-32-chars';

function createRecommendationsRequest(
  headers: Record<string, string>,
  bodyContent: any = null,
  rawBodyString?: string
): NextRequest {
  const reqHeaders = new Headers(headers);
  if (bodyContent !== null && !reqHeaders.has('content-type')) {
    reqHeaders.set('content-type', 'application/json');
  }

  const init: any = {
    method: 'POST',
    headers: reqHeaders,
  };

  if (rawBodyString !== undefined) {
    init.body = rawBodyString;
  } else if (bodyContent !== null) {
    init.body = JSON.stringify(bodyContent);
  }

  return new NextRequest('http://localhost:3000/api/recommendations', init);
}

async function runFinding1Suite() {
  console.log('\n================================================================');
  console.log('  Finding 1 Regression: Recommendations API Origin Enforcement');
  console.log('================================================================\n');

  const origEnv = { ...process.env };
  (process.env as any).NODE_ENV = 'production';
  process.env.RENDER = 'true';
  process.env.REQUIRE_CLOUDFLARE_ORIGIN = 'true';
  process.env.CLOUDFLARE_ORIGIN_SECRET = TEST_ORIGIN_SECRET;

  try {
    // ─── TEST 1: STRICT PRODUCTION MODE + MISSING ORIGIN SECRET ────────────
    console.log('[Test 1: Strict Production Mode + Missing Origin Secret]');
    const req1 = createRecommendationsRequest({
      'x-forwarded-for': '198.51.100.10',
    });
    const res1 = await recommendationsPost(req1);
    const data1 = await res1.json();

    assert(
      res1.status === 403,
      'REC-ORIGIN-01',
      'Recommendations API returns HTTP 403 when X-Origin-Verify is missing in strict production',
      { status: res1.status, body: data1 }
    );
    assert(
      data1.error?.includes('Untrusted direct connection without verified reverse-proxy boundary'),
      'REC-ORIGIN-02',
      'Error payload explicitly identifies untrusted direct connection rejection'
    );

    // ─── TEST 2: STRICT PRODUCTION MODE + INVALID ORIGIN SECRET ───────────
    console.log('\n[Test 2: Strict Production Mode + Invalid Origin Secret]');
    const req2 = createRecommendationsRequest({
      'x-origin-verify': 'wrong-attacker-secret',
      'x-forwarded-for': '198.51.100.10',
    });
    const res2 = await recommendationsPost(req2);
    const data2 = await res2.json();

    assert(
      res2.status === 403,
      'REC-ORIGIN-03',
      'Recommendations API returns HTTP 403 when X-Origin-Verify secret is invalid',
      { status: res2.status, body: data2 }
    );

    // ─── TEST 3: FORGED CF-RAY & CF-CONNECTING-IP WITHOUT VALID SECRET ─────
    console.log('\n[Test 3: Forged Cloudflare Headers Without Valid Origin Secret]');
    const req3 = createRecommendationsRequest({
      'cf-ray': 'fake-cf-ray-12345',
      'cf-connecting-ip': '203.0.113.88',
      'x-forwarded-for': '203.0.113.88',
    });
    const res3 = await recommendationsPost(req3);
    const data3 = await res3.json();

    assert(
      res3.status === 403,
      'REC-ORIGIN-04',
      'Forged CF-Ray and CF-Connecting-IP without valid origin secret strictly return HTTP 403',
      { status: res3.status, body: data3 }
    );

    // ─── TEST 4: VERIFY REQUEST BODY IS NOT PARSED/PROCESSED ON REJECTION ──
    console.log('\n[Test 4: Request Body Processing Short-Circuit Verification]');
    // Pass intentionally unparseable / malformed JSON body.
    // If the route reaches body parsing (req.json()), it would return HTTP 400 ('Malformed request').
    // Since origin check must precede body parsing, it MUST return HTTP 403, proving body was never parsed!
    const req4 = createRecommendationsRequest(
      {
        'x-forwarded-for': '198.51.100.10',
      },
      null,
      '{ malformed_json_unclosed: '
    );
    const res4 = await recommendationsPost(req4);
    const data4 = await res4.json();

    assert(
      res4.status === 403,
      'REC-ORIGIN-05',
      'Malformed body returns HTTP 403 (not 400), proving origin rejection short-circuits BEFORE body parsing',
      { status: res4.status, body: data4 }
    );

    // ─── TEST 5: VERIFY RECOMMENDATION MATCHING IS NOT INVOKED ─────────────
    console.log('\n[Test 5: Downstream Matching Short-Circuit Verification]');
    // Supply a heavy/valid payload without origin secret
    const req5 = createRecommendationsRequest(
      {
        'x-forwarded-for': '198.51.100.10',
      },
      {
        phase6Output: {
          destination: 'Orlando, FL',
          dates: { checkIn: '2026-12-01', checkOut: '2026-12-08' },
        },
      }
    );
    const res5 = await recommendationsPost(req5);
    const data5 = await res5.json();

    assert(
      res5.status === 403 && data5.recommendations === undefined,
      'REC-ORIGIN-06',
      'Downstream recommendation matching is completely bypassed on unverified request',
      { status: res5.status, body: data5 }
    );

    // ─── TEST 6: VALID ORIGIN VERIFICATION + VALID CLIENT IP ───────────────
    console.log('\n[Test 6: Valid Origin Verification Passes]');
    process.env.ALLOW_LOCAL_RATE_LIMIT_IN_PROD = 'true';
    const req6 = createRecommendationsRequest(
      {
        'x-origin-verify': TEST_ORIGIN_SECRET,
        'cf-connecting-ip': '203.0.113.195',
        'cf-ray': '8d1234567890abcd-IAD',
        'x-forwarded-for': '203.0.113.195',
      },
      {
        // Missing phase6Output and legacyIntent -> reaches validation step 2 and returns 400
        invalidInput: true,
      }
    );
    const res6 = await recommendationsPost(req6);
    const data6 = await res6.json();

    assert(
      res6.status === 400 && data6.error?.includes('Missing travel requirement input'),
      'REC-ORIGIN-07',
      'Request with valid X-Origin-Verify successfully passes origin verification and enters normal route lifecycle (HTTP 400 validation)',
      { status: res6.status, body: data6 }
    );

    // ─── TEST 7: OTHER ROUTES CALLING getTrustedClientIp() ──────────────────
    console.log('\n[Test 7: Other API Routes Ingress Origin Enforcement]');

    // Admin Auth POST with missing origin secret
    const adminReq = new NextRequest('http://localhost:3000/api/admin/auth', {
      method: 'POST',
      headers: new Headers({
        'x-forwarded-for': '198.51.100.10',
        'content-type': 'application/json',
      }),
      body: JSON.stringify({ email: 'admin@example.com', password: 'password123' }),
    });
    const adminRes = await adminAuthPost(adminReq);
    const adminData = await adminRes.json();
    assert(
      adminRes.status === 403,
      'REC-ORIGIN-08',
      'Admin Auth route returns HTTP 403 for untrusted direct connection in production',
      { status: adminRes.status, body: adminData }
    );

    // User Consent POST with missing origin secret
    const consentReq = new NextRequest('http://localhost:3000/api/user/consent', {
      method: 'POST',
      headers: new Headers({
        'x-forwarded-for': '198.51.100.10',
        'content-type': 'application/json',
      }),
      body: JSON.stringify({ consentType: 'TERMS_OF_SERVICE', granted: true }),
    });
    const consentRes = await userConsentPost(consentReq);
    const consentData = await consentRes.json();
    assert(
      consentRes.status === 403,
      'REC-ORIGIN-09',
      'User Consent route returns HTTP 403 for untrusted direct connection in production',
      { status: consentRes.status, body: consentData }
    );

    console.log('\n================================================================');
    console.log(`  Finding 1 Results: Total: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
    console.log('================================================================\n');

    if (failedTests > 0) {
      process.exit(1);
    }
    process.exit(0);
  } finally {
    process.env = origEnv;
  }
}

runFinding1Suite().catch((err) => {
  console.error('[FATAL ERROR IN FINDING 1 SUITE]:', err);
  process.exit(1);
});
