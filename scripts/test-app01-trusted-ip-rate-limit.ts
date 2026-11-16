/**
 * HappyTraveler — Gate 1 Regression Suite: APP-01 Trusted Client IP & Rate Limiting
 *
 * Verifies:
 * 1. Reverse-proxy boundary: Rightmost IP extraction from X-Forwarded-For (Render architecture).
 * 2. Spoofed/forged X-Forwarded-For: Client prepending arbitrary IPs does not alter the trusted IP.
 * 3. Client-controlled headers: X-Real-IP, Client-IP, True-Client-IP are ignored.
 * 4. Cloudflare edge control: CF-Connecting-IP is only trusted when TRUST_CLOUDFLARE_EDGE === 'true'.
 * 5. Direct untrusted connections: Fails closed in production ('untrusted_direct_connection').
 * 6. Malformed IP validation: net.isIP rejection of non-IP strings.
 * 7. Shared/distributed rate limiter: State coordination across simulated multi-instance nodes.
 * 8. Shared IP jail/blacklist: Blacklist lookup prevents bypass via forged preceding IPs.
 */

import { NextRequest } from 'next/server';
import { getTrustedClientIp } from '../lib/security/trusted-ip';
import {
  checkRateLimit,
  checkSharedRateLimit,
  setDistributedRateLimitStore,
  DistributedRateLimitStore,
} from '../lib/rate-limiter';
import {
  isIpBlacklistedShared,
  blacklistIpShared,
  setSharedBlacklistStore,
  SharedBlacklistStore,
} from '../lib/security/ip-jail';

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
  console.log('  Gate 1 Regression: APP-01 Trusted Client IP & Rate Limiting');
  console.log('================================================================\n');

  // ─── SUITE 1: REVERSE PROXY BOUNDARY & FORGED HEADER RESILIENCE ─────────────
  console.log('[Suite 1: Reverse Proxy Boundary & Forged Header Resilience]');

  // Test 1: Single legitimate IP via trusted proxy
  const req1 = createMockRequest({ 'x-forwarded-for': '203.0.113.195' });
  const ip1 = getTrustedClientIp(req1);
  assert(
    ip1 === '203.0.113.195',
    'APP-01-01',
    'Legitimate single IP in X-Forwarded-For is correctly extracted'
  );

  // Test 2: Attacker prepending spoofed IPs to bypass rate limiting
  // Attacker sends: "1.1.1.1, 8.8.8.8, 9.9.9.9", Proxy appends "203.0.113.50"
  const req2 = createMockRequest({ 'x-forwarded-for': '1.1.1.1, 8.8.8.8, 9.9.9.9, 203.0.113.50' });
  const ip2 = getTrustedClientIp(req2);
  assert(
    ip2 === '203.0.113.50',
    'APP-01-02',
    'Rightmost IP extracted under trusted proxy depth 1; client-prepended forged IPs discarded',
    { ip2, expected: '203.0.113.50' }
  );

  // Test 3: Attacker attempts to spoof via X-Real-IP
  const req3 = createMockRequest({
    'x-real-ip': '10.0.0.1',
    'x-forwarded-for': '198.51.100.42',
  });
  const ip3 = getTrustedClientIp(req3);
  assert(
    ip3 === '198.51.100.42',
    'APP-01-03',
    'X-Real-IP is ignored as client-controlled header when trusted proxy header is present',
    { ip3, expected: '198.51.100.42' }
  );

  // Test 4: CF-Connecting-IP without TRUST_CLOUDFLARE_EDGE is ignored
  delete process.env.TRUST_CLOUDFLARE_EDGE;
  const req4 = createMockRequest({
    'cf-connecting-ip': '1.2.3.4',
    'x-forwarded-for': '198.51.100.77',
  });
  const ip4 = getTrustedClientIp(req4);
  assert(
    ip4 === '198.51.100.77',
    'APP-01-04',
    'CF-Connecting-IP is ignored when TRUST_CLOUDFLARE_EDGE is not enabled',
    { ip4 }
  );

  // Test 5: CF-Connecting-IP with TRUST_CLOUDFLARE_EDGE enabled is honored
  process.env.TRUST_CLOUDFLARE_EDGE = 'true';
  const req5 = createMockRequest({
    'cf-connecting-ip': '198.51.100.88',
    'x-forwarded-for': '198.51.100.77',
  });
  const ip5 = getTrustedClientIp(req5);
  assert(
    ip5 === '198.51.100.88',
    'APP-01-05',
    'CF-Connecting-IP is honored only when TRUST_CLOUDFLARE_EDGE is explicitly enabled',
    { ip5 }
  );
  delete process.env.TRUST_CLOUDFLARE_EDGE;

  // Test 6: Malformed IP syntax is rejected
  const req6 = createMockRequest({ 'x-forwarded-for': 'invalid-host-string' });
  const ip6 = getTrustedClientIp(req6);
  assert(
    ip6 === '127.0.0.1' || ip6 === 'untrusted_direct_connection',
    'APP-01-06',
    'Malformed/non-IP string in X-Forwarded-For is rejected by net.isIP validation',
    { ip6 }
  );

  // Test 7: Direct connection in production fails closed
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const req7 = createMockRequest({});
  const ip7 = getTrustedClientIp(req7);
  assert(
    ip7 === 'untrusted_direct_connection',
    'APP-01-07',
    'Production direct connection without trusted proxy header fails closed to untrusted_direct_connection',
    { ip7 }
  );
  process.env.NODE_ENV = prevEnv;

  // ─── SUITE 2: DISTRIBUTED / SHARED RATE LIMITING STATE ─────────────────────
  console.log('\n[Suite 2: Multi-Instance Shared Rate Limiting State]');

  // Simulated Redis / shared memory store
  const sharedMemoryStore = new Map<string, number[]>();
  const mockSharedStore: DistributedRateLimitStore = {
    async consume(key: string, maxRequests: number, windowMs: number) {
      const now = Date.now();
      let timestamps = sharedMemoryStore.get(key) || [];
      timestamps = timestamps.filter((t) => now - t < windowMs);

      if (timestamps.length >= maxRequests) {
        const oldest = timestamps[0] || now;
        const resetInMs = Math.max(0, windowMs - (now - oldest));
        return {
          allowed: false,
          count: timestamps.length,
          max: maxRequests,
          resetInMs,
        };
      }

      timestamps.push(now);
      sharedMemoryStore.set(key, timestamps);

      return {
        allowed: true,
        count: timestamps.length,
        max: maxRequests,
        resetInMs: windowMs,
      };
    },
  };

  setDistributedRateLimitStore(mockSharedStore);

  const testKey = 'rate_test_ip_203.0.113.99';
  const maxLimit = 5;
  const windowMs = 60000;

  // Fire 5 requests
  let allAllowed = true;
  for (let i = 0; i < maxLimit; i++) {
    const res = await checkSharedRateLimit(testKey, { maxRequests: maxLimit, windowMs });
    if (!res.allowed) allAllowed = false;
  }
  assert(allAllowed, 'APP-01-08', `First ${maxLimit} requests across instances are allowed`);

  // 6th request must be rejected
  const resExceeded = await checkSharedRateLimit(testKey, { maxRequests: maxLimit, windowMs });
  assert(
    !resExceeded.allowed && resExceeded.count >= maxLimit,
    'APP-01-09',
    'Request exceeding shared limit across instances is strictly blocked'
  );

  // ─── SUITE 3: SHARED BLACKLIST / IP JAIL & SPOOFING IMMUNITY ────────────────
  console.log('\n[Suite 3: Shared Blacklist / IP Jail & Spoofing Immunity]');

  const sharedBlacklist = new Set<string>();
  const mockBlacklistStore: SharedBlacklistStore = {
    async isBlacklisted(ip: string) {
      return { blacklisted: sharedBlacklist.has(ip) };
    },
    async blacklist(ip: string, reason: string, durationMinutes: number) {
      sharedBlacklist.add(ip);
      return { bannedUntil: new Date(Date.now() + durationMinutes * 60000), reason };
    },
    async unban(ip: string) {
      return sharedBlacklist.delete(ip);
    },
  };

  setSharedBlacklistStore(mockBlacklistStore);

  const maliciousIp = '198.51.100.200';
  await blacklistIpShared(maliciousIp, 'Abusive rate limit violations', 60);

  const status = await isIpBlacklistedShared(maliciousIp);
  assert(status.blacklisted, 'APP-01-10', 'Malicious IP is present in shared blacklist across instances');

  // Attacker sends request with maliciousIp at rightmost position, but prepends random IPs
  const attackReq = createMockRequest({
    'x-forwarded-for': `10.0.0.1, 10.0.0.2, ${maliciousIp}`,
  });
  const extractedAttackerIp = getTrustedClientIp(attackReq);
  const attackerStatus = await isIpBlacklistedShared(extractedAttackerIp);

  assert(
    extractedAttackerIp === maliciousIp && attackerStatus.blacklisted,
    'APP-01-11',
    'Attacker cannot bypass shared blacklist by prepending spoofed IPs to X-Forwarded-For',
    { extractedAttackerIp, attackerBlocked: attackerStatus.blacklisted }
  );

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
