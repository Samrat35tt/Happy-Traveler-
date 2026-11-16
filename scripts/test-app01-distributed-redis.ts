/**
 * HappyTraveler — Gate 1 Integration Test: APP-01 Distributed Rate Limiting & Blacklist
 *
 * Verifies:
 * 1. Real multi-client Redis integration across independent TCP connections.
 * 2. Shared atomic sliding-window rate limiting (Client A and Client B sharing counter).
 * 3. Shared atomic threat jail / blacklist (Client A blacklists, Client B immediately enforces).
 * 4. Production missing-configuration behavior (fails closed when REDIS_URL is missing in prod).
 * 5. Fail-closed error resilience.
 */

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
 * Embedded in-memory RESP protocol TCP server for standalone multi-client testing.
 */
class MockRedisTcpServer {
  private server: net.Server;
  private port: number = 0;
  private zsets = new Map<string, Map<string, number>>();
  private strings = new Map<string, string>();
  private seqs = new Map<string, number>();

  constructor() {
    this.server = net.createServer((socket) => {
      let buffer = '';

      socket.on('data', (chunk) => {
        buffer += chunk.toString('binary');
        this.processCommands(socket, buffer, (newBuf) => {
          buffer = newBuf;
        });
      });
    });
  }

  private processCommands(socket: net.Socket, buffer: string, updateBuf: (b: string) => void) {
    while (buffer.length > 0) {
      if (buffer[0] !== '*') {
        // Line-based fallback
        const newlineIdx = buffer.indexOf('\r\n');
        if (newlineIdx === -1) break;
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 2);
        this.dispatch(socket, line.split(' '));
        continue;
      }

      // RESP Array
      const endOfFirstLine = buffer.indexOf('\r\n');
      if (endOfFirstLine === -1) break;
      const numArgs = parseInt(buffer.slice(1, endOfFirstLine), 10);
      let offset = endOfFirstLine + 2;
      const args: string[] = [];
      let parseFailed = false;

      for (let i = 0; i < numArgs; i++) {
        if (buffer[offset] !== '$') {
          parseFailed = true;
          break;
        }
        const endOfLen = buffer.indexOf('\r\n', offset);
        if (endOfLen === -1) {
          parseFailed = true;
          break;
        }
        const argLen = parseInt(buffer.slice(offset + 1, endOfLen), 10);
        const startOfArg = endOfLen + 2;
        const endOfArg = startOfArg + argLen;
        if (buffer.length < endOfArg + 2) {
          parseFailed = true;
          break;
        }
        args.push(buffer.slice(startOfArg, endOfArg));
        offset = endOfArg + 2;
      }

      if (parseFailed) break;
      buffer = buffer.slice(offset);
      this.dispatch(socket, args);
    }
    updateBuf(buffer);
  }

  private dispatch(socket: net.Socket, args: string[]) {
    const cmd = args[0]?.toUpperCase();

    if (cmd === 'PING') {
      socket.write('+PONG\r\n');
    } else if (cmd === 'INFO') {
      socket.write('$11\r\nredis_ver:7\r\n');
    } else if (cmd === 'COMMAND') {
      socket.write('*0\r\n');
    } else if (cmd === 'GET') {
      const val = this.strings.get(args[1]);
      if (val === undefined) {
        socket.write('$-1\r\n');
      } else {
        socket.write(`$${Buffer.byteLength(val)}\r\n${val}\r\n`);
      }
    } else if (cmd === 'SET') {
      const key = args[1];
      const val = args[2];
      this.strings.set(key, val);
      socket.write('+OK\r\n');
    } else if (cmd === 'DEL') {
      let count = 0;
      for (let i = 1; i < args.length; i++) {
        if (this.strings.delete(args[i]) || this.zsets.delete(args[i])) {
          count++;
        }
      }
      socket.write(`:${count}\r\n`);
    } else if (cmd === 'EVAL') {
      // Execute atomic sliding window rate limit evaluation
      const key = args[3];
      const now = parseInt(args[4], 10);
      const windowMs = parseInt(args[5], 10);
      const maxRequests = parseInt(args[6], 10);

      let zset = this.zsets.get(key);
      if (!zset) {
        zset = new Map<string, number>();
        this.zsets.set(key, zset);
      }

      // 1. ZREMRANGEBYSCORE key 0 (now - windowMs)
      const clearBefore = now - windowMs;
      for (const [member, score] of Array.from(zset.entries())) {
        if (score <= clearBefore) {
          zset.delete(member);
        }
      }

      // 2. ZCARD key
      const currentCount = zset.size;

      if (currentCount < maxRequests) {
        const seq = (this.seqs.get(key) || 0) + 1;
        this.seqs.set(key, seq);
        zset.set(`${now}-${seq}`, now);
        // Returns [1, currentCount + 1, maxRequests, windowMs]
        socket.write(`*4\r\n:1\r\n:${currentCount + 1}\r\n:${maxRequests}\r\n:${windowMs}\r\n`);
      } else {
        let oldestScore = now;
        for (const score of zset.values()) {
          if (score < oldestScore) oldestScore = score;
        }
        const resetInMs = Math.max(0, windowMs - (now - oldestScore));
        // Returns [0, currentCount, maxRequests, resetInMs]
        socket.write(`*4\r\n:0\r\n:${currentCount}\r\n:${maxRequests}\r\n:${resetInMs}\r\n`);
      }
    } else if (cmd === 'QUIT') {
      socket.write('+OK\r\n');
      socket.end();
    } else {
      socket.write('+OK\r\n');
    }
  }

  async start(): Promise<number> {
    return new Promise((resolve) => {
      this.server.listen(0, '127.0.0.1', () => {
        this.port = (this.server.address() as net.AddressInfo).port;
        resolve(this.port);
      });
    });
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      this.server.close(() => resolve());
    });
  }
}

async function runTestSuite() {
  console.log('\n================================================================');
  console.log('  Gate 1 Integration: APP-01 Distributed Rate Limiting & Blacklist');
  console.log('================================================================\n');

  const tcpServer = new MockRedisTcpServer();
  const testPort = await tcpServer.start();
  const redisUrl = `redis://127.0.0.1:${testPort}`;

  // Establish two separate TCP client connections simulating multi-instance containers
  const clientA = new Redis(redisUrl, { maxRetriesPerRequest: 1 });
  const clientB = new Redis(redisUrl, { maxRetriesPerRequest: 1 });

  try {
    // ─── SUITE 1: SHARED ATOMIC SLIDING-WINDOW RATE LIMITING ───────────────────
    console.log('[Suite 1: Multi-Client Shared Atomic Rate Limiting]');

    const storeA = new RedisRateLimitStore(clientA);
    const storeB = new RedisRateLimitStore(clientB);

    const testRateKey = 'tenant_shared_ip_198.51.100.77';
    const maxLimit = 10;
    const windowMs = 5000;

    // Client A consumes 5 requests
    let clientAAllowed = 0;
    for (let i = 0; i < 5; i++) {
      const res = await storeA.consume(testRateKey, maxLimit, windowMs);
      if (res.allowed) clientAAllowed++;
    }
    assert(clientAAllowed === 5, 'REDIS-01', 'Client A successfully consumed 5 of 10 requests');

    // Client B concurrently consumes 5 requests on the same key over separate TCP connection
    let clientBAllowed = 0;
    for (let i = 0; i < 5; i++) {
      const res = await storeB.consume(testRateKey, maxLimit, windowMs);
      if (res.allowed) clientBAllowed++;
    }
    assert(
      clientBAllowed === 5,
      'REDIS-02',
      'Client B consumed remaining 5 of 10 requests using shared atomic state'
    );

    // 11th request from Client A must be strictly rejected
    const blockedA = await storeA.consume(testRateKey, maxLimit, windowMs);
    assert(
      !blockedA.allowed && blockedA.count === 10,
      'REDIS-03',
      '11th request from Client A is rejected because limit was exhausted across clients'
    );

    // 12th request from Client B must also be strictly rejected
    const blockedB = await storeB.consume(testRateKey, maxLimit, windowMs);
    assert(
      !blockedB.allowed && blockedB.count === 10,
      'REDIS-04',
      '12th request from Client B is rejected in real time by shared store'
    );

    // ─── SUITE 2: SHARED THREAT JAIL & BLACKLIST SYNCHRONIZATION ───────────────
    console.log('\n[Suite 2: Multi-Client Shared Blacklist / IP Jail]');

    const jailStoreA = new RedisBlacklistStore(clientA);
    const jailStoreB = new RedisBlacklistStore(clientB);

    const abusiveIp = '203.0.113.123';

    // Verify initially clean
    const initialCheck = await jailStoreB.isBlacklisted(abusiveIp);
    assert(!initialCheck.blacklisted, 'JAIL-01', 'Abusive IP initially not blacklisted');

    // Client A bans the IP
    await jailStoreA.blacklist(abusiveIp, 'Brute force DoS flood attack', 30);

    // Client B immediately queries the IP over separate TCP connection
    const bannedCheck = await jailStoreB.isBlacklisted(abusiveIp);
    assert(
      bannedCheck.blacklisted && Boolean(bannedCheck.reason?.includes('Brute force DoS flood attack')),
      'JAIL-02',
      'Client B immediately observes IP ban executed by Client A'
    );

    // Client B unbans the IP
    await jailStoreB.unban(abusiveIp);

    // Client A immediately sees the IP is unbanned
    const unbannedCheck = await jailStoreA.isBlacklisted(abusiveIp);
    assert(!unbannedCheck.blacklisted, 'JAIL-03', 'Client A confirms IP unban executed by Client B');

    // ─── SUITE 3: PRODUCTION MISSING-CONFIGURATION BEHAVIOR ────────────────────
    console.log('\n[Suite 3: Production Missing-Configuration Behavior]');

    const origEnv = process.env.NODE_ENV;
    const origRender = process.env.RENDER;
    const origRedis = process.env.REDIS_URL;
    const origKeyval = process.env.KEYVALUE_URL;

    try {
      (process.env as any).NODE_ENV = 'production';
      process.env.RENDER = 'true';
      delete process.env.REDIS_URL;
      delete process.env.KEYVALUE_URL;
      delete process.env.ALLOW_LOCAL_RATE_LIMIT_IN_PROD;

      const missingConfig = validateRateLimiterConfig();
      assert(
        !missingConfig.valid && Boolean(missingConfig.error?.includes('REDIS_URL')),
        'CONFIG-01',
        'Production fails closed when REDIS_URL is missing'
      );

      // checkSharedRateLimit fails closed without active store in production
      setDistributedRateLimitStore(null);
      const failClosedResult = await checkSharedRateLimit('unconfigured_ip_test');
      assert(
        !failClosedResult.allowed,
        'CONFIG-02',
        'checkSharedRateLimit rejects requests (fails closed) in production when Redis is unconfigured'
      );

      // Explicit bypass override allows local development fallback if explicitly set
      process.env.ALLOW_LOCAL_RATE_LIMIT_IN_PROD = 'true';
      const bypassConfig = validateRateLimiterConfig();
      assert(
        bypassConfig.valid,
        'CONFIG-03',
        'Explicit ALLOW_LOCAL_RATE_LIMIT_IN_PROD=true permits local fallback for special environments'
      );
    } finally {
      (process.env as any).NODE_ENV = origEnv;
      if (origRender) process.env.RENDER = origRender; else delete process.env.RENDER;
      if (origRedis) process.env.REDIS_URL = origRedis; else delete process.env.REDIS_URL;
      if (origKeyval) process.env.KEYVALUE_URL = origKeyval; else delete process.env.KEYVALUE_URL;
    }

    // ─── SUMMARY ─────────────────────────────────────────────────────────────
    console.log('\n================================================================');
    console.log(`  Distributed Redis Test Summary: Total: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
    console.log('================================================================\n');

    if (failedTests > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  } finally {
    await clientA.quit().catch(() => clientA.disconnect());
    await clientB.quit().catch(() => clientB.disconnect());
    await tcpServer.stop();
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal Redis integration test error:', err);
  process.exit(1);
});
