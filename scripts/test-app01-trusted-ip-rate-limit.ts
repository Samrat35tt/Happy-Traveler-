/**
 * HappyTraveler — Gate 1 Regression Suite: APP-01 Trusted Client IP Resolution (Adversarial Suite)
 *
 * Verifies:
 * 1. Cloudflare edge priority: Verified CF-Connecting-IP takes precedence over client-injected X-Forwarded-For.
 * 2. Adversarial X-Forwarded-For injection: Forged preceding or trailing IPs do not pollute CF-Connecting-IP.
 * 3. Direct-to-origin spoofing prevention: Injected CF-Connecting-IP without Cloudflare edge marker is rejected.
 * 4. Render X-Forwarded-For resolution: When CF-Connecting-IP is absent, handles leftmost client IP.
 * 5. Client-controlled headers: X-Real-IP, Client-IP, True-Client-IP are ignored.
 * 6. Malformed IP validation: net.isIP rejection of non-IP strings.
 * 7. Production fail-closed policy: Direct requests lacking proxy headers fail closed to 'untrusted_direct_connection'.
 */

import { NextRequest } from 'next/server';
import { getTrustedClientIp } from '../lib/security/trusted-ip';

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

function createMockRequest(headers: Record<string, string>): NextRequest {
  const req = new NextRequest('http://localhost:3000/api/chat', {
    method: 'POST',
    headers: new Headers(headers),
  });
  return req;
}

async function runTestSuite() {
  console.log('\n================================================================');
  console.log('  Gate 1 Regression: APP-01 Trusted Client IP (Adversarial Suite)');
  console.log('================================================================\n');

  // ─── SUITE 1: CLOUDFLARE EDGE & ADVERSARIAL FORGED HEADERS ─────────────────
  console.log('[Suite 1: Cloudflare Edge & Adversarial Header Injections]');

  // Test 1: Verified Cloudflare edge request (CF-Connecting-IP + CF-Ray)
  const req1 = createMockRequest({
    'cf-connecting-ip': '203.0.113.195',
    'cf-ray': '8d1234567890abcd-IAD',
  });
  const ip1 = getTrustedClientIp(req1);
  assert(
    ip1 === '203.0.113.195',
    'APP-01-01',
    'Verified Cloudflare request with CF-Ray resolves genuine visitor IP from CF-Connecting-IP'
  );

  // Test 2: Attacker injects forged X-Forwarded-For while genuine CF-Connecting-IP is present
  // Attacker sends: X-Forwarded-For: "1.1.1.1, 8.8.8.8, 9.9.9.9", Cloudflare sets CF-Connecting-IP: "203.0.113.50"
  const req2 = createMockRequest({
    'cf-connecting-ip': '203.0.113.50',
    'cf-ray': '8d1234567890abce-EWR',
    'x-forwarded-for': '1.1.1.1, 8.8.8.8, 9.9.9.9',
  });
  const ip2 = getTrustedClientIp(req2);
  assert(
    ip2 === '203.0.113.50',
    'APP-01-02',
    'CF-Connecting-IP takes precedence; forged X-Forwarded-For chain is completely disregarded',
    { ip2, expected: '203.0.113.50' }
  );

  // Test 3: Attacker attempts direct-to-origin spoofing of CF-Connecting-IP without edge verification
  delete process.env.TRUST_CLOUDFLARE_EDGE;
  delete process.env.RENDER;
  const req3 = createMockRequest({
    'cf-connecting-ip': '10.0.0.1', // Attacker forging private or arbitrary IP directly
    // Notice: NO cf-ray header, NO verified proxy
    'x-forwarded-for': '198.51.100.42',
  });
  const ip3 = getTrustedClientIp(req3);
  assert(
    ip3 === '198.51.100.42',
    'APP-01-03',
    'Unverified CF-Connecting-IP without edge marker (CF-Ray) is not trusted; falls back to verified proxy chain',
    { ip3, expected: '198.51.100.42' }
  );

  // Test 4: Explicit TRUST_CLOUDFLARE_EDGE=true enables Cloudflare edge trust across all requests
  process.env.TRUST_CLOUDFLARE_EDGE = 'true';
  const req4 = createMockRequest({
    'cf-connecting-ip': '198.51.100.77',
    'x-forwarded-for': '1.2.3.4, 5.6.7.8',
  });
  const ip4 = getTrustedClientIp(req4);
  assert(
    ip4 === '198.51.100.77',
    'APP-01-04',
    'TRUST_CLOUDFLARE_EDGE=true forces trust in CF-Connecting-IP over any XFF values',
    { ip4 }
  );
  delete process.env.TRUST_CLOUDFLARE_EDGE;

  // ─── SUITE 2: RENDER X-FORWARDED-FOR TOPOLOGY & HEADER SANITIZATION ────────
  console.log('\n[Suite 2: Render X-Forwarded-For Topology & Header Sanitization]');

  // Test 5: Render standard leftmost client IP in X-Forwarded-For chain
  const req5 = createMockRequest({
    'x-forwarded-for': '198.51.100.88, 10.100.0.1, 10.100.0.2',
  });
  const ip5 = getTrustedClientIp(req5, { xffStrategy: 'render_leftmost' });
  assert(
    ip5 === '198.51.100.88',
    'APP-01-05',
    'Render leftmost strategy extracts the client IP and ignores downstream proxy IPs',
    { ip5 }
  );

  // Test 6: Client-controlled headers (X-Real-IP, True-Client-IP) are strictly ignored
  const req6 = createMockRequest({
    'x-real-ip': '10.99.99.99',
    'true-client-ip': '10.88.88.88',
    'x-forwarded-for': '198.51.100.22',
  });
  const ip6 = getTrustedClientIp(req6);
  assert(
    ip6 === '198.51.100.22',
    'APP-01-06',
    'Client-controlled headers (X-Real-IP, True-Client-IP) are completely ignored',
    { ip6 }
  );

  // Test 7: Malformed IP syntax is rejected
  const req7 = createMockRequest({ 'x-forwarded-for': 'not-an-ip-address, attacker.com' });
  const ip7 = getTrustedClientIp(req7);
  assert(
    ip7 === '127.0.0.1' || ip7 === 'untrusted_direct_connection',
    'APP-01-07',
    'Malformed/non-IP string in X-Forwarded-For is rejected by net.isIP validation',
    { ip7 }
  );

  // Test 8: Direct connection in production fails closed
  const prevEnv = process.env.NODE_ENV;
  (process.env as any).NODE_ENV = 'production';
  const req8 = createMockRequest({});
  const ip8 = getTrustedClientIp(req8);
  assert(
    ip8 === 'untrusted_direct_connection',
    'APP-01-08',
    'Production direct connection without trusted proxy header fails closed to untrusted_direct_connection',
    { ip8 }
  );
  (process.env as any).NODE_ENV = prevEnv;

  // ─── SUMMARY ───────────────────────────────────────────────────────────────
  console.log('\n================================================================');
  console.log(`  APP-01 Test Summary: Total: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal APP-01 test error:', err);
  process.exit(1);
});
