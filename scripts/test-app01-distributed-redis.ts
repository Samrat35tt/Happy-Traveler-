/**
 * HappyTraveler — Gate 1 Integration Test: APP-01 Distributed Rate Limiting & Blacklist
 *
 * Real Redis Integration Verification:
 * Spawns an actual disposable Redis server process (Redis 7.2.4) on an ephemeral port.
 *
 * Demonstrates:
 * 1. Two independent Redis clients (ioredis instances) connecting over TCP.
 * 2. Shared atomic request counters via Lua script.
 * 3. Concurrent requests at configured threshold (Promise.all race).
 * 4. Rejection of requests exceeding threshold with retry-after calculation.
 * 5. Real Redis key TTL verification (PTTL / TTL inspection).
 * 6. Shared threat jail / blacklist propagation across independent clients.
 * 7. Redis connection failure behavior (fail-closed in production).
 * 8. Production missing-configuration fail-closed policy.
 * 9. Lua script compatibility with single-key declaration (Redis Cluster & Standalone).
 */

import { spawn, ChildProcess, execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import net from 'net';
import Redis from 'ioredis';
import {
  RedisRateLimitStore,
  checkSharedRateLimit,
  setDistributedRateLimitStore,
  validateRateLimiterConfig,
} from '../lib/rate-limiter';
import {
  RedisBlacklistStore,
  setSharedBlacklistStore,
  isIpBlacklistedShared,
  blacklistIpShared,
  unbanIpShared,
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

/**
 * Finds an available TCP port for the disposable Redis instance.
 */
function getAvailablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

/**
 * Resolves the path to the real redis-server binary.
 */
function resolveRedisBinary(): string {
  if (process.env.REDIS_SERVER_BIN && fs.existsSync(process.env.REDIS_SERVER_BIN)) {
    return process.env.REDIS_SERVER_BIN;
  }
  const localBuildPath = '/tmp/redis-7.2.4/src/redis-server';
  if (fs.existsSync(localBuildPath)) {
    return localBuildPath;
  }
  try {
    const which = execSync('which redis-server', { encoding: 'utf8' }).trim();
    if (which && fs.existsSync(which)) return which;
  } catch {}

  throw new Error(
    'Real redis-server binary not found. Please compile or install redis-server.'
  );
}

async function runTestSuite() {
  console.log('\n================================================================');
  console.log('  Gate 1 Integration: APP-01 Real Redis 7 Integration Suite');
  console.log('================================================================\n');

  const redisBin = resolveRedisBinary();
  const redisPort = await getAvailablePort();
  const tempDir = fs.mkdtempSync(path.join('/tmp', 'pg-redis-test-'));

  console.log(`1. Launching disposable real Redis server process...`);
  console.log(`   Binary: ${redisBin}`);
  console.log(`   Port:   ${redisPort}`);
  console.log(`   Dir:    ${tempDir}`);

  const redisProcess: ChildProcess = spawn(
    redisBin,
    [
      '--port',
      String(redisPort),
      '--dir',
      tempDir,
      '--save',
      '""',
      '--appendonly',
      'no',
      '--daemonize',
      'no',
      '--bind',
      '127.0.0.1',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  // Wait for Redis server to become ready
  let isReady = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const probe = new Redis(`redis://127.0.0.1:${redisPort}`, {
        maxRetriesPerRequest: 1,
        connectTimeout: 500,
        lazyConnect: true,
        retryStrategy: () => null,
      });
      probe.on('error', () => {});
      await probe.connect();
      const pingRes = await probe.ping();
      if (pingRes === 'PONG') {
        const info = await probe.info('server');
        const versionMatch = info.match(/redis_version:([0-9.]+)/);
        const redisVersion = versionMatch ? versionMatch[1] : 'unknown';
        console.log(`2. Real Redis Connected: version ${redisVersion} (PONG response verified)\n`);
        await probe.quit();
        isReady = true;
        break;
      }
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  if (!isReady) {
    redisProcess.kill('SIGKILL');
    throw new Error('Failed to initialize and connect to disposable Redis server within timeout');
  }

  // Initialize two independent Redis client instances
  const clientA = new Redis(`redis://127.0.0.1:${redisPort}`, { maxRetriesPerRequest: 3 });
  const clientB = new Redis(`redis://127.0.0.1:${redisPort}`, { maxRetriesPerRequest: 3 });

  const storeA = new RedisRateLimitStore(clientA);
  const storeB = new RedisRateLimitStore(clientB);

  const jailA = new RedisBlacklistStore(clientA);
  const jailB = new RedisBlacklistStore(clientB);

  try {
    // ─── SUITE 1: SHARED ATOMIC RATE LIMITING ACROSS INDEPENDENT CLIENTS ─────
    console.log('[Suite 1: Shared Atomic Rate Limiting Across Independent Clients]');

    const testKey = 'test_ip_203.0.113.88';
    const maxLimit = 10;
    const windowMs = 5000;

    // Client A consumes 5 requests
    let clientACount = 0;
    for (let i = 0; i < 5; i++) {
      const res = await storeA.consume(testKey, maxLimit, windowMs);
      if (res.allowed) clientACount++;
    }
    assert(clientACount === 5, 'REDIS-01', 'Client A successfully consumed 5 of 10 requests');

    // Client B consumes remaining 5 requests using shared atomic state
    let clientBCount = 0;
    for (let i = 0; i < 5; i++) {
      const res = await storeB.consume(testKey, maxLimit, windowMs);
      if (res.allowed) clientBCount++;
    }
    assert(clientBCount === 5, 'REDIS-02', 'Client B consumed remaining 5 of 10 requests using shared atomic state');

    // 11th request from Client A must be rejected
    const rejA = await storeA.consume(testKey, maxLimit, windowMs);
    assert(
      !rejA.allowed && rejA.count === 10,
      'REDIS-03',
      '11th request from Client A is rejected because limit was exhausted across clients',
      { allowed: rejA.allowed, count: rejA.count }
    );

    // 12th request from Client B must also be rejected
    const rejB = await storeB.consume(testKey, maxLimit, windowMs);
    assert(
      !rejB.allowed && rejB.count === 10 && rejB.resetInMs > 0,
      'REDIS-04',
      '12th request from Client B is rejected in real time with positive resetInMs',
      { allowed: rejB.allowed, resetInMs: rejB.resetInMs }
    );

    // ─── SUITE 2: CONCURRENT REQUESTS AT THRESHOLD (PROMISE.ALL RACE) ────────
    console.log('\n[Suite 2: Concurrent Requests at Threshold (Promise.all Race)]');

    const concurrentKey = 'test_concurrent_ip_198.51.100.99';
    const concurrentLimit = 15;
    const concurrentWindowMs = 10000;

    // Concurrently fire 20 requests (10 via Client A, 10 via Client B)
    const requests = Array.from({ length: 20 }, (_, idx) => {
      const client = idx % 2 === 0 ? storeA : storeB;
      return client.consume(concurrentKey, concurrentLimit, concurrentWindowMs);
    });

    const results = await Promise.all(requests);
    const allowedTotal = results.filter((r) => r.allowed).length;
    const rejectedTotal = results.filter((r) => !r.allowed).length;

    assert(
      allowedTotal === concurrentLimit,
      'CONCUR-01',
      `Concurrent requests: Exactly threshold (${concurrentLimit}) allowed out of 20 concurrent requests`,
      { allowedTotal, expected: concurrentLimit }
    );

    assert(
      rejectedTotal === 5,
      'CONCUR-02',
      `Concurrent requests: Exactly 5 requests exceeding threshold were rejected`,
      { rejectedTotal, expected: 5 }
    );

    // ─── SUITE 3: REAL REDIS KEY TTL VERIFICATION ────────────────────────────
    console.log('\n[Suite 3: Real Redis Key TTL & Expiration Verification]');

    const pttl = await clientA.pttl(`ratelimit:${testKey}`);
    assert(
      pttl > 0 && pttl <= windowMs * 2,
      'TTL-01',
      `Real Redis key TTL correctly set by EXPIRE in Lua script (PTTL: ${pttl}ms)`,
      { pttl }
    );

    // ─── SUITE 4: SHARED THREAT JAIL & BLACKLIST PROPAGATION ─────────────────
    console.log('\n[Suite 4: Shared Threat Jail & Blacklist Propagation]');

    const maliciousIp = '198.51.100.222';
    const initStatus = await jailB.isBlacklisted(maliciousIp);
    assert(!initStatus.blacklisted, 'JAIL-01', 'Abusive IP initially not blacklisted');

    // Client A bans the IP
    await jailA.blacklist(maliciousIp, 'Exceeded rate limits repeatedly', 30);

    // Client B immediately observes the ban in real time
    const postBanStatus = await jailB.isBlacklisted(maliciousIp);
    assert(
      Boolean(postBanStatus.blacklisted && postBanStatus.reason?.includes('Exceeded rate limits')),
      'JAIL-02',
      'Client B immediately observes IP ban executed by Client A over shared Redis',
      { status: postBanStatus }
    );

    // Verify Redis TTL of blacklist key
    const jailTtl = await clientA.ttl(`jail:${maliciousIp}`);
    assert(jailTtl > 0, 'JAIL-03', `Jail key has positive expiration in real Redis (TTL: ${jailTtl}s)`, { jailTtl });

    // Client B unbans the IP
    await jailB.unban(maliciousIp);
    const unbanStatus = await jailA.isBlacklisted(maliciousIp);
    assert(!unbanStatus.blacklisted, 'JAIL-04', 'Client A confirms IP unban executed by Client B');

    // ─── SUITE 5: REDIS CONNECTION FAILURE & PRODUCTION FAIL-CLOSED ──────────
    console.log('\n[Suite 5: Connection Failure & Production Fail-Closed Behavior]');

    // Create a dead client pointing to an unopen port
    const unreachableClient = new Redis('redis://127.0.0.1:59999', {
      maxRetriesPerRequest: 1,
      connectTimeout: 200,
      lazyConnect: true,
      retryStrategy: () => null, // Do not reconnect
    });
    // Suppress error log
    unreachableClient.on('error', () => {});

    const deadStore = new RedisRateLimitStore(unreachableClient);

    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as any).NODE_ENV = 'production';

    const failClosedRes = await deadStore.consume('test_failure_ip', 10, 60000);
    assert(
      failClosedRes.allowed === false,
      'FAIL-01',
      'Redis connection failure in production strictly fails closed (allowed = false)',
      { failClosedRes }
    );

    // Missing configuration in production
    delete process.env.REDIS_URL;
    delete process.env.KEYVALUE_URL;
    delete process.env.ALLOW_LOCAL_RATE_LIMIT_IN_PROD;
    setDistributedRateLimitStore(null);

    const configRes = validateRateLimiterConfig();
    assert(
      configRes.valid === false && Boolean(configRes.error?.includes('CRITICAL: REDIS_URL')),
      'CONFIG-01',
      'Production startup fails closed when REDIS_URL is missing',
      { configRes }
    );

    // checkSharedRateLimit strictly rejects requests when Redis is missing in production
    const missingRedisReq = await checkSharedRateLimit('unconfigured_ip', { maxRequests: 10, windowMs: 60000 });
    assert(
      missingRedisReq.allowed === false,
      'CONFIG-02',
      'checkSharedRateLimit rejects requests (fails closed) in production when Redis is unconfigured',
      { missingRedisReq }
    );

    (process.env as any).NODE_ENV = prevNodeEnv;

    // ─── SUITE 6: LUA SCRIPT SINGLE-KEY & CLUSTER COMPATIBILITY ──────────────
    console.log('\n[Suite 6: Lua Script Single-Key & Cluster Compatibility]');

    // Verify in Redis that only ratelimit:<key> was created and no secondary keys like <key>:seq exist
    const clusterTestKey = 'test_cluster_compat_ip';
    await storeA.consume(clusterTestKey, 10, 60000);

    const keysInDb = await clientA.keys(`*${clusterTestKey}*`);
    assert(
      keysInDb.length === 1 && keysInDb[0] === `ratelimit:${clusterTestKey}`,
      'CLUSTER-01',
      'Lua script operates strictly on single key (KEYS[1]) with zero secondary key drift (100% Redis Cluster compatible)',
      { keysInDb }
    );

    await unreachableClient.disconnect();
  } finally {
    // Teardown: close clients and terminate disposable Redis process
    console.log('\nTeardown: Cleaning up clients and destroying disposable Redis instance...');
    await clientA.quit().catch(() => clientA.disconnect());
    await clientB.quit().catch(() => clientB.disconnect());
    redisProcess.kill('SIGTERM');
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
    console.log('Teardown complete.\n');
  }

  // ─── SUMMARY ───────────────────────────────────────────────────────────────
  console.log('================================================================');
  console.log(`  Real Redis Test Summary: Total: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal Real Redis test error:', err);
  process.exit(1);
});
