/**
 * HappyTraveler — Gate 1 Regression Suite: APP-01 Trusted Client IP Resolution (Adversarial Suite)
 *
 * Verifies:
 * 1. Legitimate Cloudflare-originated request (verified via origin secret or connecting proxy CIDR).
 * 2. Direct Render request with forged CF-Ray (CF-Ray alone does NOT grant trust).
 * 3. Direct Render request with forged CF-Connecting-IP (unverified CF-Connecting-IP discarded).
 * 4. Direct Render request with both headers forged (both headers discarded, resolves genuine IP).
 * 5. Forged X-Forwarded-For chain (preceding attacker IPs discarded, rightmost proxy depth selected).
 * 6. Missing or malformed trusted-proxy identity (net.isIP rejection, production fail-closed).
 * 7. Legitimate direct Render ingress (direct connection correctly resolved via Render proxy boundary).
 * 8. Strict Cloudflare origin enforcement (fails closed to untrusted_direct_connection when required).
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

  const prevEnv = process.env.NODE_ENV;
  (process.env as any).NODE_ENV = 'production';

  // ─── SUITE 1: CLOUDFLARE ORIGIN TRUST & ADVERSARIAL FORGED HEADERS ────────
  console.log('[Suite 1: Cloudflare Origin Trust & Adversarial Forgery Rejection]');

  // Test 1A: Legitimate Cloudflare-originated request (Verified Origin Secret via X-Origin-Verify)
  const req1a = createMockRequest({
    'cf-connecting-ip': '203.0.113.195',
    'cf-ray': '8d1234567890abcd-IAD',
    'x-origin-verify': 'valid-cf-secret-token-32-chars-long',
    'x-forwarded-for': '203.0.113.195',
  });
  const ip1a = getTrustedClientIp(req1a, {
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
    requireCloudflareOrigin: true,
  });
  assert(
    ip1a === '203.0.113.195',
    'ADV-01A',
    'Valid origin secret accepted: Pre-shared X-Origin-Verify secret verifies Cloudflare ingress; CF-Connecting-IP trusted',
    { ip1a }
  );

  // Test 1B: Strict mode rejects missing X-Origin-Verify, even when CF-Connecting-IP and Cloudflare-looking XFF CIDR are supplied
  // 162.158.1.5 is in Cloudflare IP block 162.158.0.0/15, but without X-Origin-Verify it MUST be rejected in strict mode
  const req1b = createMockRequest({
    'cf-connecting-ip': '203.0.113.195',
    'cf-ray': '8d1234567890abcd-IAD',
    'x-forwarded-for': '203.0.113.195, 162.158.1.5',
  });
  const ip1b = getTrustedClientIp(req1b, {
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
    requireCloudflareOrigin: true,
  });
  assert(
    ip1b === 'untrusted_direct_connection',
    'ADV-01B',
    'Strict mode rejects missing X-Origin-Verify: Cloudflare-looking XFF CIDR cannot authenticate origin or bypass secret check',
    { ip1b }
  );

  // Test 1C: Strict mode rejects invalid secret, even when CIDR-looking headers are present
  const req1c = createMockRequest({
    'cf-connecting-ip': '203.0.113.195',
    'cf-ray': '8d1234567890abcd-IAD',
    'x-origin-verify': 'invalid-attacker-supplied-origin-token',
    'x-forwarded-for': '203.0.113.195, 162.158.1.5',
  });
  const ip1c = getTrustedClientIp(req1c, {
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
    requireCloudflareOrigin: true,
  });
  assert(
    ip1c === 'untrusted_direct_connection',
    'ADV-01C',
    'Strict mode rejects invalid secret: Constant-time comparison rejects forged secret; CIDR headers cannot bypass check',
    { ip1c, expected: 'untrusted_direct_connection' }
  );

  // Test 1D: A forged XFF chain with CIDR hop cannot authenticate a direct-origin request
  const req1d = createMockRequest({
    'cf-connecting-ip': '1.1.1.1',
    'x-forwarded-for': '10.0.0.1, 192.168.1.1, 162.158.1.5, 198.51.100.50',
  });
  const ip1d = getTrustedClientIp(req1d, {
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
    requireCloudflareOrigin: false,
    trustedProxyDepth: 1,
  });
  assert(
    ip1d === '198.51.100.50',
    'ADV-01D',
    'Forged XFF chain with CIDR hop cannot authenticate direct origin: CF-Connecting-IP discarded; extracts genuine client IP',
    { ip1d, expected: '198.51.100.50' }
  );

  // Test 1E: Production strict mode rejects test-override bypass attempt (isCloudflareTrusted cannot bypass secret)
  const req1e = createMockRequest({
    'cf-connecting-ip': '203.0.113.195',
    'x-forwarded-for': '203.0.113.195',
  });
  const ip1e = getTrustedClientIp(req1e, {
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
    requireCloudflareOrigin: true,
    isCloudflareTrusted: true, // Attempted test bypass without X-Origin-Verify
  });
  assert(
    ip1e === 'untrusted_direct_connection',
    'ADV-01E',
    'Production strict mode rejects test override: isCloudflareTrusted=true cannot bypass mandatory X-Origin-Verify validation',
    { ip1e, expected: 'untrusted_direct_connection' }
  );

  // Test 1F: Verified Cloudflare mode rejects missing CF-Connecting-IP (no XFF fallback, fails closed)
  const req1f = createMockRequest({
    'x-origin-verify': 'valid-cf-secret-token-32-chars-long',
    'x-forwarded-for': '203.0.113.195, 10.0.0.1', // Assumed XFF position is NOT used
  });
  const ip1f = getTrustedClientIp(req1f, {
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
    requireCloudflareOrigin: true,
  });
  assert(
    ip1f === 'untrusted_direct_connection',
    'ADV-01F',
    'Verified Cloudflare mode rejects missing CF-Connecting-IP: strictly fails closed without unverified XFF fallback',
    { ip1f, expected: 'untrusted_direct_connection' }
  );

  // Test 1G: Verified Cloudflare mode rejects malformed CF-Connecting-IP (fails closed)
  const req1g = createMockRequest({
    'cf-connecting-ip': 'invalid-attacker-ip-string',
    'x-origin-verify': 'valid-cf-secret-token-32-chars-long',
    'x-forwarded-for': '203.0.113.195',
  });
  const ip1g = getTrustedClientIp(req1g, {
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
    requireCloudflareOrigin: true,
  });
  assert(
    ip1g === 'untrusted_direct_connection',
    'ADV-01G',
    'Verified Cloudflare mode rejects malformed CF-Connecting-IP: net.isIP() fails, strictly fails closed',
    { ip1g, expected: 'untrusted_direct_connection' }
  );

  // Test 1H: Non-strict verified Cloudflare mode cannot silently become localhost or shared IP
  const req1h = createMockRequest({
    'x-origin-verify': 'valid-cf-secret-token-32-chars-long',
    'x-forwarded-for': '198.51.100.50',
  });
  const ip1h = getTrustedClientIp(req1h, {
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
    requireCloudflareOrigin: false,
  });
  assert(
    ip1h === 'untrusted_direct_connection',
    'ADV-01H',
    'Non-strict verified Cloudflare mode: Missing CF-Connecting-IP fails closed, cannot become localhost or fallback IP',
    { ip1h, expected: 'untrusted_direct_connection' }
  );

  // Test 2: CF-Ray and RENDER=true alone never authenticate Cloudflare
  // Attacker sends CF-Ray: "fake-ray" to direct Render origin, connecting from 198.51.100.50 with RENDER=true
  process.env.RENDER = 'true';
  const req2 = createMockRequest({
    'cf-ray': 'fake-ray-attacker-injection',
    'cf-connecting-ip': '1.1.1.1',
    'x-forwarded-for': '198.51.100.50',
  });
  const ip2 = getTrustedClientIp(req2, {
    requireCloudflareOrigin: false,
  });
  assert(
    ip2 === '198.51.100.50',
    'ADV-02A',
    'Direct Render: CF-Ray and RENDER=true alone never authenticate Cloudflare; CF-Connecting-IP discarded, resolves genuine client IP',
    { ip2, expected: '198.51.100.50' }
  );

  const ip2Strict = getTrustedClientIp(req2, {
    requireCloudflareOrigin: true,
    cloudflareOriginSecret: 'valid-cf-secret-token-32-chars-long',
  });
  assert(
    ip2Strict === 'untrusted_direct_connection',
    'ADV-02B',
    'Strict mode: CF-Ray and RENDER=true without valid X-Origin-Verify strictly fails closed to untrusted_direct_connection',
    { ip2Strict, expected: 'untrusted_direct_connection' }
  );
  process.env.RENDER = undefined;

  // Test 3: Direct Render request with forged CF-Connecting-IP
  // Attacker sends CF-Connecting-IP: "1.1.1.1" directly to Render origin
  const req3 = createMockRequest({
    'cf-connecting-ip': '1.1.1.1',
    'x-forwarded-for': '198.51.100.50',
  });
  const ip3 = getTrustedClientIp(req3);
  assert(
    ip3 === '198.51.100.50',
    'ADV-03',
    'Direct Render request with forged CF-Connecting-IP: Unverified CF-Connecting-IP is discarded; resolves genuine client IP',
    { ip3, expected: '198.51.100.50' }
  );

  // Test 4: Direct Render request with BOTH headers forged
  // Attacker sends both CF-Connecting-IP and CF-Ray directly to Render origin
  const req4 = createMockRequest({
    'cf-connecting-ip': '1.1.1.1',
    'cf-ray': 'fake-ray-attacker-injection',
    'x-forwarded-for': '198.51.100.50',
  });
  const ip4 = getTrustedClientIp(req4);
  assert(
    ip4 === '198.51.100.50',
    'ADV-04',
    'Direct Render request with both headers forged: Both headers strictly discarded; resolves genuine client IP',
    { ip4, expected: '198.51.100.50' }
  );

  // ─── SUITE 2: PROXY BOUNDARY & FORGED X-FORWARDED-FOR CHAINS ───────────────
  console.log('\n[Suite 2: Proxy Boundary & Forged X-Forwarded-For Chains]');

  // Test 5: Forged X-Forwarded-For chain
  // Attacker injects: "10.0.0.1, 192.168.1.1, 8.8.8.8" before Render proxy appends client IP "198.51.100.50"
  const req5 = createMockRequest({
    'x-forwarded-for': '10.0.0.1, 192.168.1.1, 8.8.8.8, 198.51.100.50',
  });
  const ip5 = getTrustedClientIp(req5, { trustedProxyDepth: 1 });
  assert(
    ip5 === '198.51.100.50',
    'ADV-05',
    'Forged X-Forwarded-For chain: Preceding attacker-injected IPs are discarded; trusted proxy depth extracts true client IP',
    { ip5, expected: '198.51.100.50' }
  );

  // Test 6A: Malformed or non-IP strings in trusted proxy identity
  const req6a = createMockRequest({
    'x-forwarded-for': 'not-an-ip-address, attacker.internal.host',
  });
  const ip6a = getTrustedClientIp(req6a);
  assert(
    ip6a === 'untrusted_direct_connection',
    'ADV-06A',
    'Malformed trusted-proxy identity: Non-IP string rejected by net.isIP validation; fails closed in production',
    { ip6a }
  );

  // Test 6B: Missing trusted proxy headers in production
  const req6b = createMockRequest({});
  const ip6b = getTrustedClientIp(req6b);
  assert(
    ip6b === 'untrusted_direct_connection',
    'ADV-06B',
    'Missing trusted-proxy identity: Direct connection without proxy headers fails closed to untrusted_direct_connection',
    { ip6b }
  );

  // Test 7: Legitimate direct Render ingress
  // Legitimate client connects directly to Render from 198.51.100.77 (Render proxy writes single IP)
  const req7 = createMockRequest({
    'x-forwarded-for': '198.51.100.77',
  });
  const ip7 = getTrustedClientIp(req7);
  assert(
    ip7 === '198.51.100.77',
    'ADV-07',
    'Legitimate direct Render ingress: Real client IP extracted correctly from Render proxy header',
    { ip7, expected: '198.51.100.77' }
  );

  // Test 8: Strict Cloudflare origin enforcement
  // When requireCloudflareOrigin is true, direct Render requests fail closed
  const req8 = createMockRequest({
    'x-forwarded-for': '198.51.100.50',
  });
  const ip8 = getTrustedClientIp(req8, { requireCloudflareOrigin: true });
  assert(
    ip8 === 'untrusted_direct_connection',
    'ADV-08',
    'Strict Cloudflare enforcement: Direct origin requests fail closed when requireCloudflareOrigin=true',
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
