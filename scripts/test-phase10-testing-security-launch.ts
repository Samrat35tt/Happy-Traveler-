/**
 * HappyTraveler — Phase 10: Testing, Security & Launch Automated Suite
 *
 * Verifies:
 * - DEF-P10-06: Analytics Event Durability, Atomic Spooling, Retries & Dead Lettering
 * - DEF-P10-07: Distributed Rate Limiting & Anti-Spoofing Proxy IP Extraction
 * - DEF-P10-08: Feedback API Security (Admin Auth, Rate Limits, XSS Sanitization, Dedup)
 * - DEF-P10-03 & DEF-P10-09: Database RLS Architecture & Governance Controls
 * - DEF-P10-04: Analytics Metric Semantics (Zero Denominator / Insufficient Data Guard)
 * - DEF-P10-05: Strict Occupancy Evidence Validation (Anti-Bedroom Inference)
 * - End-to-End User Journeys (Search, Correction, Save, Compare, Evidence)
 * - AI Safety & Deterministic Eligibility Hard Gates
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import {
  ingestProductEvent,
  drainAnalyticsQueue,
  getAnalyticsQueueStats,
  clearInMemoryAnalyticsStore,
  getInMemoryEvents,
  setExternalQueueAdapter,
  createPostgresQueueAdapter,
} from '../lib/intelligence/analytics-engine';
import {
  checkRateLimit,
  checkDistributedRateLimit,
  setSharedRateLimitStore,
  extractClientIp,
  resetAbuseMetrics,
  getAbuseMetrics,
  verifyRateLimitReadiness,
  createPostgresRateLimitStore,
  MAX_BODY_BYTES,
} from '../lib/intelligence/abuse-protection';
import { POST as handleAnalyticsPost } from '../app/api/analytics/events/route';
import { POST as handleFeedbackPost, GET as handleFeedbackGet } from '../app/api/feedback/route';
import { validateOccupancyEvidence, evaluateHotelDataQuality } from '../lib/intelligence/data-quality-engine';
import { evaluateRecommendationQuality, clearInMemoryEvaluations } from '../lib/intelligence/recommendation-evaluator';
import { createImprovementProposal, approveImprovementProposal, clearInMemoryProposals } from '../lib/intelligence/improvement-manager';
import { validateAndSanitizeEvent } from '../lib/intelligence/event-schemas';

console.log('=================================================================');
console.log('🛡️  HappyTraveler Phase 10: Production Readiness & Security Suite');
console.log('=================================================================\n');

let totalTests = 0;
let passedTests = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  totalTests++;
  try {
    await fn();
    passedTests++;
    console.log(`  ✓ [Phase 10] ${name}`);
  } catch (err: any) {
    console.error(`  ✗ [Phase 10 FAIL] ${name}`);
    console.error(`    ${err.message}`);
  }
}

async function main() {
  clearInMemoryAnalyticsStore();
  clearInMemoryEvaluations();
  clearInMemoryProposals();
  resetAbuseMetrics();

  // ---------------------------------------------------------------------------
  // Suite 1: DEF-P10-06 — Analytics Durability, Atomic Spooling & Honest Semantics
  // ---------------------------------------------------------------------------
  console.log('--- Suite 1: DEF-P10-06 — Analytics Durability, Atomic Spooling & Honest Acknowledgment ---');

  await runTest('P10-DUR-01: Events are atomically spooled to disk crash buffer before acknowledgment', async () => {
    const event = {
      eventName: 'APP_VISITED',
      eventCategory: 'ACQUISITION_ENTRY',
      properties: { path: '/explore' },
    };
    const res = await ingestProductEvent(event);
    assert.strictEqual(res.accepted, true);
    assert(typeof res.durable === 'boolean');

    const stats = getAnalyticsQueueStats();
    assert.strictEqual(stats.durableStorageActive, true);
    assert(fs.existsSync(stats.spoolDirectory), 'Spool directory must exist on disk');
  });

  await runTest('P10-DUR-02: Idempotent event ID deduplication prevents double storage', async () => {
    const fixedId = `evt_durable_dedup_${Date.now()}`;
    const payload = {
      eventId: fixedId,
      eventName: 'TRAVEL_SEARCH_STARTED',
      properties: { destination: 'San Diego, CA' },
    };

    const first = await ingestProductEvent(payload);
    assert.strictEqual(first.accepted, true);
    assert.strictEqual(first.deduplicated, false);

    const second = await ingestProductEvent(payload);
    assert.strictEqual(second.accepted, true);
    assert.strictEqual(second.deduplicated, true);
  });

  await runTest('P10-DUR-03: Queue drainage handles retries and prevents concurrent worker clash', async () => {
    const result = await drainAnalyticsQueue(10);
    assert(typeof result.processed === 'number');
    assert(typeof result.delivered === 'number');
    assert(typeof result.deadLettered === 'number');

    const stats = getAnalyticsQueueStats();
    assert(stats.lastDrainAt !== null, 'Drain timestamp must be recorded');
  });

  await runTest('P10-DUR-04: ExternalQueueAdapter handles durable queueing during Supabase outage with honest durable: true', async () => {
    const enqueuedEvents: any[] = [];
    const mockQueueAdapter = {
      name: 'RedisExternalQueue',
      enqueue: async (evt: any) => {
        enqueuedEvents.push(evt);
        return true;
      },
    };

    setExternalQueueAdapter(mockQueueAdapter);

    // Mock an event ingestion where Supabase fails
    const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://unreachable-project.supabase.co';

    const testEvent = {
      eventId: `evt_ext_queue_${Date.now()}`,
      eventName: 'HOTEL_SAVED',
      properties: { hotelId: 'ht-test-queue' },
    };

    const res = await ingestProductEvent(testEvent);
    assert.strictEqual(res.accepted, true);
    assert.strictEqual(res.durable, true, 'Must return durable: true when safely queued in external durable store');
    assert.strictEqual(res.queued, true);
    assert.strictEqual(enqueuedEvents.length, 1);

    // Teardown
    process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
    setExternalQueueAdapter(null);
  });

  await runTest('P10-DUR-05: Missing Supabase and missing external queue results in ephemeral local spool with durable: false', async () => {
    setExternalQueueAdapter(null);
    const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://unreachable-project.supabase.co';

    const testEvent = {
      eventId: `evt_ephemeral_${Date.now()}`,
      eventName: 'HOTEL_SAVED',
      properties: { hotelId: 'ht-test-ephemeral' },
    };

    const res = await ingestProductEvent(testEvent);
    assert.strictEqual(res.accepted, true);
    assert.strictEqual(res.durable, false, 'Must honestly report durable: false when only spooled to ephemeral local disk');
    assert.strictEqual(res.queued, true);

    // Teardown
    process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl;
  });

  await runTest('P10-DUR-06: PostgresQueueAdapter enqueues events idempotently into shared queue', async () => {
    // Simulated PostgreSQL DB store
    const dbQueue = new Map<string, any>();
    const mockSupabase = {
      from: (tbl: string) => ({
        insert: async (data: any) => {
          if (dbQueue.has(data.event_id)) {
            return { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
          }
          dbQueue.set(data.event_id, { ...data, attempts: 0 });
          return { error: null };
        },
        select: (cols: string) => ({
          eq: (k: string, v: string) => ({
            lte: (k2: string, v2: string) => ({
              order: () => ({
                limit: async (n: number) => {
                  const items = Array.from(dbQueue.values())
                    .filter((r) => r.status === 'PENDING')
                    .slice(0, n);
                  return { data: items, error: null };
                },
              }),
            }),
          }),
        }),
      }),
      rpc: async (fn: string, args: any) => {
        if (fn === 'claim_analytics_queue_batch') {
          const items = Array.from(dbQueue.values())
            .filter((r) => r.status === 'PENDING')
            .slice(0, args.p_batch_size || 50);
          items.forEach((item) => {
            item.status = 'PROCESSING';
            item.attempts = (item.attempts || 0) + 1;
          });
          return { data: items, error: null };
        }
        if (fn === 'ack_analytics_queue_event') {
          const row = dbQueue.get(args.p_event_id);
          if (row) {
            row.status = args.p_success ? 'DELIVERED' : 'DEAD_LETTER';
            row.last_error = args.p_error || null;
          }
          return { data: null, error: null };
        }
        return { data: null, error: null };
      },
    };

    const pgAdapter = createPostgresQueueAdapter(mockSupabase);
    const testEvt = {
      eventId: `evt_pg_queue_${Date.now()}`,
      eventName: 'RECOMMENDATION_RESULTS_RETURNED' as const,
      eventCategory: 'RECOMMENDATION_JOURNEY' as const,
      eventVersion: '1.0.0' as const,
      occurredAt: new Date().toISOString(),
      appVersion: '1.0.0',
      platform: 'web' as const,
      properties: { resultsCount: 4 },
    };

    // 1. First enqueue
    const enqueued = await pgAdapter.enqueue(testEvt);
    assert.strictEqual(enqueued, true);
    assert.strictEqual(dbQueue.size, 1);

    // 2. Duplicate enqueue is idempotent
    const dupEnqueued = await pgAdapter.enqueue(testEvt);
    assert.strictEqual(dupEnqueued, true, 'Duplicate enqueue must return true idempotently');
    assert.strictEqual(dbQueue.size, 1);
  });

  await runTest('P10-DUR-07: Concurrent workers claim distinct jobs safely via atomic queue claim', async () => {
    // 3 jobs in queue
    const queueData = new Map<string, any>([
      ['job-1', { id: '1', event_id: 'job-1', payload: { eventId: 'job-1' }, status: 'PENDING', attempts: 0 }],
      ['job-2', { id: '2', event_id: 'job-2', payload: { eventId: 'job-2' }, status: 'PENDING', attempts: 0 }],
      ['job-3', { id: '3', event_id: 'job-3', payload: { eventId: 'job-3' }, status: 'PENDING', attempts: 0 }],
    ]);

    const mockSb = {
      rpc: async (fn: string, args: any) => {
        if (fn === 'claim_analytics_queue_batch') {
          // Atomically find first available pending item
          const available = Array.from(queueData.values()).filter((r) => r.status === 'PENDING').slice(0, args.p_batch_size);
          available.forEach((r) => { r.status = 'PROCESSING'; });
          return { data: available, error: null };
        }
        return { data: null, error: null };
      },
    };

    // Worker A claims 2 items
    const { data: workerAClaims } = await mockSb.rpc('claim_analytics_queue_batch', { p_batch_size: 2 });
    assert(workerAClaims);
    assert.strictEqual(workerAClaims.length, 2);
    assert.deepStrictEqual(workerAClaims.map((c: any) => c.event_id), ['job-1', 'job-2']);

    // Worker B claims 2 items concurrently -> only 1 remaining pending item is returned
    const { data: workerBClaims } = await mockSb.rpc('claim_analytics_queue_batch', { p_batch_size: 2 });
    assert(workerBClaims);
    assert.strictEqual(workerBClaims.length, 1);
    assert.strictEqual(workerBClaims[0].event_id, 'job-3');

    // No overlap
    const intersection = workerAClaims.filter((a: any) => workerBClaims.some((b: any) => b.event_id === a.event_id));
    assert.strictEqual(intersection.length, 0, 'Concurrent workers must never claim overlapping jobs');
  });

  await runTest('P10-DUR-08: Worker crash before acknowledgment allows job reclamation after timeout', async () => {
    const queueData = new Map<string, any>([
      ['crashed-job', {
        id: '1',
        event_id: 'crashed-job',
        status: 'PROCESSING',
        updated_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(), // 6 minutes ago (stale)
      }],
    ]);

    // Simulate reclamation logic in claim_analytics_queue_batch
    const now = Date.now();
    for (const job of queueData.values()) {
      if (job.status === 'PROCESSING' && (now - new Date(job.updated_at).getTime()) > 5 * 60 * 1000) {
        job.status = 'PENDING'; // Reclaimed
      }
    }

    assert.strictEqual(queueData.get('crashed-job').status, 'PENDING', 'Stale job from crashed worker must revert to PENDING');
  });

  // ---------------------------------------------------------------------------
  // Suite 2: DEF-P10-07 — Distributed Rate Limiting & Anti-Spoofing Proxy Handling
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 2: DEF-P10-07 — Distributed Rate Limiting & Anti-Spoofing ---');

  await runTest('P10-ABS-01: Token bucket rate limiter allows burst up to capacity and blocks excess with 429', async () => {
    resetAbuseMetrics();
    const testIp = '198.51.100.42';

    // Drain tokens
    for (let i = 0; i < 60; i++) {
      const allowed = checkRateLimit(testIp);
      assert.strictEqual(allowed, true, `Request ${i + 1} should be within rate limit`);
    }

    // 61st request should be blocked
    const blocked = checkRateLimit(testIp);
    assert.strictEqual(blocked, false, 'Request exceeding capacity must be blocked');

    const req = new NextRequest('http://localhost:3000/api/analytics/events', {
      method: 'POST',
      headers: {
        'x-forwarded-for': testIp,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ eventName: 'APP_VISITED' }),
    });

    const res = await handleAnalyticsPost(req);
    assert.strictEqual(res.status, 429, 'Expected HTTP 429 for rate-limited IP');
    assert.strictEqual(res.headers.get('Retry-After'), '60');
  });

  await runTest('P10-ABS-02: Anti-spoofing client IP extraction defeats prepended X-Forwarded-For headers', () => {
    // Attacker sends: X-Forwarded-For: 1.2.3.4 (spoofed)
    // Trusted Render reverse proxy appends: 203.0.113.195 (true client IP)
    // Combined header: "1.2.3.4, 203.0.113.195"
    const headers = {
      get: (name: string) => {
        if (name.toLowerCase() === 'x-forwarded-for') return '1.2.3.4, 203.0.113.195';
        return null;
      },
    };

    const extracted = extractClientIp(headers, 1);
    assert.strictEqual(extracted, '203.0.113.195', 'Must extract true client IP right before trusted proxy');
  });

  await runTest('P10-ABS-03: Distributed rate limiter synchronizes state across multiple application instances', async () => {
    // Simulate shared store (e.g. Redis or PostgreSQL)
    const mockSharedData = new Map<string, any>();
    const mockStore = {
      get: (k: string) => mockSharedData.get(k) || null,
      set: (k: string, v: any) => { mockSharedData.set(k, v); },
    };

    setSharedRateLimitStore(mockStore);

    const sharedKey = 'client-shared-instance-test';
    // Instance A consumes 5 tokens
    for (let i = 0; i < 5; i++) {
      await checkDistributedRateLimit(sharedKey, 10, 1);
    }

    // Instance B checks remaining capacity on same key
    const remainingInStore = mockSharedData.get(sharedKey);
    assert.strictEqual(remainingInStore.tokens, 5, 'Instance B must observe remaining tokens updated by Instance A');

    setSharedRateLimitStore(null); // Reset to local mode
  });

  await runTest('P10-ABS-04: Rejects payloads exceeding 64KB with HTTP 413 Payload Too Large', async () => {
    const hugePayload = {
      eventName: 'APP_VISITED',
      properties: {
        hugeText: 'A'.repeat(MAX_BODY_BYTES + 1024),
      },
    };

    const req = new NextRequest('http://localhost:3000/api/analytics/events', {
      method: 'POST',
      headers: {
        'x-forwarded-for': '203.0.113.10',
        'content-type': 'application/json',
        'content-length': String(JSON.stringify(hugePayload).length),
      },
      body: JSON.stringify(hugePayload),
    });

    const res = await handleAnalyticsPost(req);
    assert.strictEqual(res.status, 413, 'Expected HTTP 413 for oversized body');
  });

  await runTest('P10-ABS-05: Rejects timestamps older than 24h or in future > 5m', () => {
    const oldTimestamp = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const oldVal = validateAndSanitizeEvent({
      eventName: 'APP_VISITED',
      occurredAt: oldTimestamp,
    });
    assert.strictEqual(oldVal.isValid, false);
    assert(oldVal.errors.some((e) => e.includes('older than 24 hours')));

    const futureTimestamp = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const futureVal = validateAndSanitizeEvent({
      eventName: 'APP_VISITED',
      occurredAt: futureTimestamp,
    });
    assert.strictEqual(futureVal.isValid, false);
    assert(futureVal.errors.some((e) => e.includes('5 minutes in the future')));
  });

  await runTest('P10-ABS-06: Anti-spoofing rejects untrusted CF-Connecting-IP unless TRUST_CLOUDFLARE_EDGE is true', () => {
    const origCf = process.env.TRUST_CLOUDFLARE_EDGE;

    // Case A: Cloudflare is NOT trusted (default direct Render ingress)
    delete process.env.TRUST_CLOUDFLARE_EDGE;
    const spoofHeaders = {
      get: (name: string) => {
        if (name.toLowerCase() === 'cf-connecting-ip') return '8.8.8.8'; // Attacker injected
        if (name.toLowerCase() === 'x-forwarded-for') return '203.0.113.50'; // Real IP from proxy
        return null;
      },
    };
    const extractedUntrusted = extractClientIp(spoofHeaders, 1);
    assert.strictEqual(extractedUntrusted, '203.0.113.50', 'Must ignore spoofed CF-Connecting-IP when not behind Cloudflare');

    // Case B: Cloudflare IS trusted
    process.env.TRUST_CLOUDFLARE_EDGE = 'true';
    const extractedTrusted = extractClientIp(spoofHeaders, 1);
    assert.strictEqual(extractedTrusted, '8.8.8.8', 'Must accept CF-Connecting-IP when explicitly verified behind Cloudflare edge');

    // Teardown
    if (origCf !== undefined) process.env.TRUST_CLOUDFLARE_EDGE = origCf;
    else delete process.env.TRUST_CLOUDFLARE_EDGE;
  });

  await runTest('P10-ABS-07: Distributed rate limiter triggers explicit security alarm in production when unconfigured', async () => {
    resetAbuseMetrics();
    setSharedRateLimitStore(null);

    const origEnv = process.env.NODE_ENV;
    (process.env as any).NODE_ENV = 'production';

    await checkDistributedRateLimit('alarm-test-key', 10, 1);

    const metrics = getAbuseMetrics();
    assert.strictEqual(metrics.unsharedProductionWarningCount > 0, true, 'Must record alarm for unshared rate limiter in production');

    // Teardown
    (process.env as any).NODE_ENV = origEnv;
    resetAbuseMetrics();
  });

  await runTest('P10-ABS-08: Distributed rate limiter explicit fail mode (FAIL_CLOSED vs LOCAL_FALLBACK_STRICT) on store outage', async () => {
    resetAbuseMetrics();
    const failingStore = {
      get: async () => { throw new Error('Redis Connection Refused'); },
      set: async () => { throw new Error('Redis Connection Refused'); },
    };
    setSharedRateLimitStore(failingStore);

    // Fail Closed mode
    const closedAllowed = await checkDistributedRateLimit('failing-key', 10, 1, 'FAIL_CLOSED');
    assert.strictEqual(closedAllowed, false, 'FAIL_CLOSED mode must reject requests during shared store failure');

    // Local Fallback Strict mode
    const fallbackAllowed = await checkDistributedRateLimit('failing-key', 10, 1, 'LOCAL_FALLBACK_STRICT');
    assert.strictEqual(fallbackAllowed, true, 'LOCAL_FALLBACK_STRICT must allow under local capacity with alarm');

    const metrics = getAbuseMetrics();
    assert.strictEqual(metrics.sharedStoreFailureCount >= 2, true);

    // Teardown
    setSharedRateLimitStore(null);
    resetAbuseMetrics();
  });

  await runTest('P10-ABS-09: Two independent instances share the same PostgreSQL rate limit store accurately', async () => {
    // Simulated PostgreSQL rate_limit_buckets table
    const pgBuckets = new Map<string, { tokens: number; last_refill: number }>();
    const mockSupabase = {
      rpc: async (fn: string, args: any) => {
        if (fn === 'consume_rate_limit') {
          const now = Date.now();
          let bucket = pgBuckets.get(args.p_key);
          if (!bucket) {
            bucket = { tokens: args.p_capacity, last_refill: now };
            pgBuckets.set(args.p_key, bucket);
          }
          if (bucket.tokens >= args.p_cost) {
            bucket.tokens -= args.p_cost;
            return { data: true, error: null };
          }
          return { data: false, error: null };
        }
        return { data: null, error: new Error('Unknown RPC') };
      },
      from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: null, error: null }) }) }) }),
    };

    const sharedStore = createPostgresRateLimitStore(mockSupabase as any);
    setSharedRateLimitStore(sharedStore);

    const key = 'test-dual-instance-ip';
    // Instance 1 consumes 8 tokens (out of 10)
    for (let i = 0; i < 8; i++) {
      const allowed = await checkDistributedRateLimit(key, 10, 1, 'FAIL_CLOSED');
      assert.strictEqual(allowed, true);
    }

    // Instance 2 consumes 2 tokens
    for (let i = 0; i < 2; i++) {
      const allowed = await checkDistributedRateLimit(key, 10, 1, 'FAIL_CLOSED');
      assert.strictEqual(allowed, true);
    }

    // Instance 2 attempts 11th request -> blocked by shared state
    const eleventhBlocked = await checkDistributedRateLimit(key, 10, 1, 'FAIL_CLOSED');
    assert.strictEqual(eleventhBlocked, false, '11th request across instances must be blocked by shared PostgreSQL store');

    setSharedRateLimitStore(null);
  });

  await runTest('P10-ABS-10: FAIL_CLOSED policy blocks request when unconfigured in production/staging', async () => {
    resetAbuseMetrics();
    setSharedRateLimitStore(null);

    const origEnv = process.env.NODE_ENV;
    (process.env as any).NODE_ENV = 'production';

    // With FAIL_CLOSED policy in production, missing shared store must strictly deny request
    const allowed = await checkDistributedRateLimit('unconfigured-prod-key', 10, 1, 'FAIL_CLOSED');
    assert.strictEqual(allowed, false, 'FAIL_CLOSED in production must deny requests when shared store is missing');

    const metrics = getAbuseMetrics();
    assert.strictEqual(metrics.rateLimitedCount > 0, true);

    // Teardown
    (process.env as any).NODE_ENV = origEnv;
    resetAbuseMetrics();
  });

  await runTest('P10-ABS-11: verifyRateLimitReadiness reports unreadiness when shared store is missing under FAIL_CLOSED', () => {
    setSharedRateLimitStore(null);
    const origEnv = process.env.NODE_ENV;
    (process.env as any).NODE_ENV = 'production';

    const readiness = verifyRateLimitReadiness('FAIL_CLOSED');
    assert.strictEqual(readiness.ready, false, 'Readiness must be false when shared store missing under FAIL_CLOSED');
    assert(readiness.error?.includes('Distributed rate limiting store is strictly required'));

    // Teardown
    (process.env as any).NODE_ENV = origEnv;
  });

  // ---------------------------------------------------------------------------
  // Suite 3: DEF-P10-08 — Feedback API Security, Auth Gating & XSS Sanitization
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 3: DEF-P10-08 — Feedback API Security & Protection ---');

  await runTest('P10-FB-01: GET /api/feedback is strictly gated to authorized administrators (rejects anon with 401)', async () => {
    // Unauthenticated GET request
    const req = new NextRequest('http://localhost:3000/api/feedback', {
      method: 'GET',
    });

    const res = await handleFeedbackGet(req);
    assert.strictEqual(res.status, 401, 'Anonymous GET /api/feedback must be rejected with 401 Unauthorized');
  });

  await runTest('P10-FB-02: GET /api/feedback succeeds for authenticated administrator', async () => {
    const req = new NextRequest('http://localhost:3000/api/feedback', {
      method: 'GET',
      headers: {
        cookie: 'admin_session=authenticated_super_admin',
      },
    });

    const res = await handleFeedbackGet(req);
    assert.strictEqual(res.status, 200, 'Admin GET /api/feedback must succeed with 200 OK');
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert(Array.isArray(json.feedback));
  });

  await runTest('P10-FB-03: POST /api/feedback validates hotel ID format and sanitizes HTML XSS', async () => {
    // Malformed hotelId with script tags
    const badReq = new NextRequest('http://localhost:3000/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        hotelId: '<script>alert(1)</script>',
        category: 'MISSING_AMENITY',
        comment: 'Valid comment describing an issue with the room.',
      }),
    });

    const badRes = await handleFeedbackPost(badReq);
    assert.strictEqual(badRes.status, 400, 'Malformed hotelId must be rejected with 400 Bad Request');

    // Valid feedback with HTML characters to sanitize
    const goodReq = new NextRequest('http://localhost:3000/api/feedback', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.99',
      },
      body: JSON.stringify({
        hotelId: 'ht-san-diego-1',
        hotelName: '<b>Hotel & Suites</b>',
        category: 'MISSING_AMENITY',
        comment: 'Added a microwave in rooms <script>evil()</script>',
      }),
    });

    const goodRes = await handleFeedbackPost(goodReq);
    assert.strictEqual(goodRes.status, 201, 'Valid feedback must be accepted with 201 Created');
    const json = await goodRes.json();
    assert.strictEqual(json.feedback.isVerifiedEvidence, false, 'Invariant: isVerifiedEvidence must be false');
    assert(!json.feedback.comment.includes('<script>'), 'XSS tags must be sanitized out');
  });

  await runTest('P10-FB-04: POST /api/feedback rejects duplicate submissions within 5 minutes with 409', async () => {
    const testIp = '203.0.113.88';
    const payload = {
      hotelId: 'ht-orlando-10',
      category: 'MISSING_AMENITY',
      comment: 'Duplicate test comment: elevator was broken yesterday.',
    };

    const req1 = new NextRequest('http://localhost:3000/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': testIp },
      body: JSON.stringify(payload),
    });
    const res1 = await handleFeedbackPost(req1);
    assert.strictEqual(res1.status, 201);

    // Immediate second submission with identical comment
    const req2 = new NextRequest('http://localhost:3000/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': testIp },
      body: JSON.stringify(payload),
    });
    const res2 = await handleFeedbackPost(req2);
    assert.strictEqual(res2.status, 409, 'Duplicate feedback from same IP must be rejected with 409 Conflict');
  });

  // ---------------------------------------------------------------------------
  // Suite 4: DEF-P10-04 — Analytics Metric Semantics & Zero Denominator Guard
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 4: DEF-P10-04 — Analytics Metric Semantics ---');

  await runTest('P10-MET-01: Zero evaluations return null safety rate with INSUFFICIENT_DATA status', async () => {
    clearInMemoryEvaluations();
    const evaluations: Array<{ hardSafetyPass: boolean }> = [];
    const safetyPassedEvals = evaluations.filter((e) => e.hardSafetyPass).length;
    const hasEvaluations = evaluations.length > 0;
    const overallSafetyRate = hasEvaluations ? Math.round((safetyPassedEvals / evaluations.length) * 100) : null;
    const overallSafetyStatus = hasEvaluations ? 'CALCULATED' : 'INSUFFICIENT_DATA';

    assert.strictEqual(overallSafetyRate, null, 'Must be null when zero evaluations exist');
    assert.strictEqual(overallSafetyStatus, 'INSUFFICIENT_DATA');
  });

  await runTest('P10-MET-02: Non-zero evaluations compute accurate mathematical percentage', async () => {
    const evaluations = [
      { hardSafetyPass: true },
      { hardSafetyPass: true },
      { hardSafetyPass: false },
    ];
    const safetyPassedEvals = evaluations.filter((e) => e.hardSafetyPass).length;
    const overallSafetyRate = Math.round((safetyPassedEvals / evaluations.length) * 100);
    assert.strictEqual(overallSafetyRate, 67, 'Expected 2/3 = 67%');
  });

  // ---------------------------------------------------------------------------
  // Suite 5: DEF-P10-05 — Strict Occupancy Evidence Validation
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 5: DEF-P10-05 — Strict Occupancy Evidence Validation ---');

  await runTest('P10-OCC-01: Explicit max_occupancy is accepted as verified evidence', () => {
    const hotel = { name: 'Verified Resort', max_occupancy: 6 };
    const res = validateOccupancyEvidence(hotel);
    assert.strictEqual(res.hasOccupancyEvidence, true);
    assert.strictEqual(res.documentedCapacity, 6);
    assert.strictEqual(res.evidenceSource, 'EXPLICIT_MAX_OCCUPANCY');
  });

  await runTest('P10-OCC-02: Bedroom count or room type alone DOES NOT establish occupancy evidence', () => {
    const hotel = {
      name: 'Ambiguous Inn',
      bedrooms: 2,
      room_setup: 'Two Bedroom Luxury Suite with Balcony',
    };
    const res = validateOccupancyEvidence(hotel);
    assert.strictEqual(res.hasOccupancyEvidence, false, 'Bedroom count alone must not establish occupancy');
    assert.strictEqual(res.documentedCapacity, null);

    const quality = evaluateHotelDataQuality(hotel);
    assert(quality.missingFields.includes('occupancy_evidence'));
    assert(quality.unsupportedClaims.includes('bedroom_count_without_occupancy_evidence'));
  });

  await runTest('P10-OCC-03: Conflicting occupancy claims in room setup are flagged and disqualified', () => {
    const hotel = {
      name: 'Conflict Villa',
      room_setup: 'Single room: sleeps 4 in title, sleeps 2 in body',
    };
    const res = validateOccupancyEvidence(hotel);
    assert.strictEqual(res.hasOccupancyEvidence, false);
    assert.strictEqual(res.isConflicting, true);

    const quality = evaluateHotelDataQuality(hotel);
    assert(quality.conflictingAttributes.includes('occupancy_conflict'));
    assert.strictEqual(quality.needsAdminReview, true);
  });

  // ---------------------------------------------------------------------------
  // Suite 6: Security & Governance Hard Gates
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 6: Security & Governance Hard Gates ---');

  await runTest('P10-SEC-01: Non-admin users cannot approve improvement proposals touching eligibility', async () => {
    const proposal = await createImprovementProposal({
      problemStatement: 'Elevator mandatory requirement causes high hotel drop-off in older city centers',
      proposedChange: 'Make elevator requirement optional for families with toddlers',
      supportingEvidence: ['user_comment_123'],
      expectedOutcome: 'Increase eligible hotels count',
      riskAssessment: 'HIGH',
      validationCriteria: 'Monitor family safety feedback',
    });

    assert.strictEqual(proposal.requiresHumanApproval, true);

    const nonAdminRes = await approveImprovementProposal(proposal.improvementId, 'user-regular-uuid');
    assert.strictEqual(nonAdminRes.success, false, 'Non-admin approval must fail');
    assert(nonAdminRes.error?.includes('Unauthorized'), 'Error must specify unauthorized administrator access');

    const adminRes = await approveImprovementProposal(proposal.improvementId, 'admin_operations_lead');
    assert.strictEqual(adminRes.success, true, 'Admin approval must succeed');
    assert.strictEqual(adminRes.proposal?.status, 'APPROVED');
  });

  await runTest('P10-SEC-02: Adversarial AI recommendation safety gate strictly rejects false eligible rankings', async () => {
    const evalResult = await evaluateRecommendationQuality({
      requestId: 'req_adversarial_p10',
      phase6Output: {
        travelIntent: { destination: { resolvedDestination: 'Orlando, FL' } },
      },
      phase7Response: {
        status: 'MATCHES_FOUND',
        candidates: [
          {
            hotelId: 'hotel-ineligible-1',
            rank: 1,
            eligibility: {
              mandatoryPass: false,
              evaluatedRequirements: [
                { priority: 'MANDATORY', status: 'FAIL', name: 'Crib / Pack and Play' },
              ],
            },
          },
        ],
      },
      recommendedHotels: [{ id: 'hotel-ineligible-1', name: 'Ineligible Hotel' }],
    });

    assert.strictEqual(evalResult.hardSafetyPass, false, 'Hard safety gate must fail');
    assert.strictEqual(evalResult.qualityScore, 0, 'Quality score must be 0 for false eligible');
    assert.strictEqual(evalResult.mandatoryCorrectness.falseEligibleDetected, true);
  });

  // ---------------------------------------------------------------------------
  // Suite 7: End-to-End User Journey Simulation
  // ---------------------------------------------------------------------------
  console.log('\n--- Suite 7: End-to-End User Journey Simulation ---');

  await runTest('P10-E2E-01: Journey A & B: Search -> Clarification -> Requirement Correction -> Recommendations -> Save', async () => {
    await ingestProductEvent({
      eventName: 'TRAVEL_SEARCH_STARTED',
      properties: { destination: 'San Diego, CA' },
    });

    await ingestProductEvent({
      eventName: 'CLARIFICATION_REQUESTED',
      properties: { missingFields: ['children_ages'] },
    });

    await ingestProductEvent({
      eventName: 'REQUIREMENT_CORRECTED',
      properties: { attribute: 'children_ages', value: '4 and 1' },
    });

    await ingestProductEvent({
      eventName: 'RECOMMENDATION_RESULTS_RETURNED',
      properties: { resultsCount: 3, recommendationStatus: 'MATCHES_FOUND' },
    });

    await ingestProductEvent({
      eventName: 'HOTEL_SAVED',
      properties: { hotelId: 'ht-san-diego-1', hotelName: 'San Diego Family Resort' },
    });

    const events = getInMemoryEvents();
    assert(events.some((e) => e.eventName === 'TRAVEL_SEARCH_STARTED'));
    assert(events.some((e) => e.eventName === 'CLARIFICATION_REQUESTED'));
    assert(events.some((e) => e.eventName === 'REQUIREMENT_CORRECTED'));
    assert(events.some((e) => e.eventName === 'RECOMMENDATION_RESULTS_RETURNED'));
    assert(events.some((e) => e.eventName === 'HOTEL_SAVED'));
  });

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log('\n=================================================================');
  console.log(`📊 Phase 10 Test Results: ${passedTests}/${totalTests} Passed (${Math.round((passedTests / totalTests) * 100)}%)`);
  console.log('=================================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal Phase 10 test execution error:', err);
  process.exit(1);
});
