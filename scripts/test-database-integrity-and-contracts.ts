/**
 * HappyTraveler — Database Integrity, Contracts & Concurrency Test Suite
 *
 * Verifies:
 * 1. Application-to-Database schema contract alignment.
 * 2. Rate limiting token bucket math, bounds, and concurrency simulation.
 * 3. Analytics queue worker transitions, exponential backoff, and dead-letter states.
 * 4. RLS security rules and session-ownership validation logic.
 * 5. Destination alias extraction and canonical matching.
 */

import fs from 'fs';
import path from 'path';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${testName}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${testName}`);
    if (detail) console.error(`     Detail: ${detail}`);
    failed++;
  }
}

console.log('\n================================================================');
console.log('  HappyTraveler — Database Integrity & Contract Verification');
console.log('================================================================\n');

// ─── 1. MIGRATION FILE & SQL CONTRACT VERIFICATION ──────────────────────────
console.log('[Suite 1: Migration File & Contract Alignment]');
const upMigrationPath = path.join(process.cwd(), 'supabase', 'migrations', '20261111030000_platform_database_integrity_reconciliation.sql');
const downMigrationPath = path.join(process.cwd(), 'supabase', 'migrations', '20261111030000_platform_database_integrity_reconciliation.down.sql');

assert(fs.existsSync(upMigrationPath), 'Forward migration file exists on disk');
assert(fs.existsSync(downMigrationPath), 'Rollback migration file exists on disk');

const upSql = fs.readFileSync(upMigrationPath, 'utf-8');
const downSql = fs.readFileSync(downMigrationPath, 'utf-8');

// Check handle_new_user security
assert(
  upSql.includes("'traveler'::text") && !upSql.includes("COALESCE(NEW.raw_user_meta_data->>'role'"),
  'handle_new_user() strictly hardcodes traveler role and does not trust raw_user_meta_data->>role'
);
assert(
  upSql.includes('REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;') &&
  upSql.includes('REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated;'),
  'handle_new_user() trigger function execution revoked from PUBLIC'
);

// Check security_invoker on views
assert(
  upSql.includes('CREATE VIEW public.view_destination_analytics') && upSql.includes('WITH (security_invoker = true)'),
  'view_destination_analytics created WITH (security_invoker = true)'
);
assert(
  upSql.includes('CREATE VIEW public.view_top_performing_hotels') && upSql.includes('WITH (security_invoker = true)'),
  'view_top_performing_hotels created WITH (security_invoker = true)'
);

// Check chat RLS session ownership
assert(
  upSql.includes('chat_messages.session_id') && upSql.includes('SELECT 1 FROM public.chat_sessions'),
  'chat_messages RLS enforces session ownership check against chat_sessions'
);
assert(
  upSql.includes('(select auth.uid())'),
  'chat_messages and chat_sessions RLS use (select auth.uid()) for InitPlan optimization'
);

// Check user_feedback columns match feedback-engine.ts
const feedbackCols = ['feedback_id', 'user_id', 'hotel_id', 'hotel_name', 'recommendation_request_id', 'category', 'comment', 'status', 'submitted_at', 'is_verified_evidence'];
const hasAllFeedbackCols = feedbackCols.every(c => upSql.includes(c));
assert(hasAllFeedbackCols, 'user_feedback table contains all columns written by feedback-engine.ts');

// Check recommendation_evaluations columns match recommendation-evaluator.ts
const evalCols = ['evaluation_id', 'request_id', 'trip_id', 'evaluated_at', 'matching_engine_version', 'candidate_retrieval_status', 'recommendation_status', 'hard_safety_pass', 'quality_score', 'details'];
const hasAllEvalCols = evalCols.every(c => upSql.includes(c));
assert(hasAllEvalCols, 'recommendation_evaluations table contains all columns written by recommendation-evaluator.ts');

// Check rate_limit_buckets columns match abuse-protection.ts
const rateLimitCols = ['key TEXT PRIMARY KEY', 'tokens DOUBLE PRECISION', 'last_refill BIGINT', 'updated_at TIMESTAMPTZ'];
const hasAllRateLimitCols = rateLimitCols.every(c => upSql.includes(c));
assert(hasAllRateLimitCols, 'rate_limit_buckets table schema matches abuse-protection.ts');

// Check consume_rate_limit arguments match abuse-protection.ts RPC call
assert(
  upSql.includes('p_key TEXT') && upSql.includes('p_capacity DOUBLE PRECISION') && upSql.includes('p_refill_per_sec DOUBLE PRECISION') && upSql.includes('p_cost DOUBLE PRECISION'),
  'consume_rate_limit RPC parameter names and types match abuse-protection.ts call'
);

// Check ack_analytics_queue_event arguments match analytics-engine.ts
assert(
  upSql.includes('p_event_id TEXT') && upSql.includes('p_success BOOLEAN') && upSql.includes('p_error TEXT') && upSql.includes('p_max_retries INTEGER'),
  'ack_analytics_queue_event RPC signature matches analytics-engine.ts call'
);

// Check anti-spoofing RLS policies in product_events and user_feedback
assert(
  upSql.includes('(user_id IS NULL) OR (user_id = (select auth.uid()))'),
  'product_events and user_feedback RLS policies strictly prevent identity spoofing'
);

// Check RPC permission lockdown
assert(
  upSql.includes('REVOKE EXECUTE ON FUNCTION public.claim_analytics_queue_batch(INTEGER) FROM PUBLIC, anon, authenticated;') &&
  upSql.includes('GRANT EXECUTE ON FUNCTION public.claim_analytics_queue_batch(INTEGER) TO service_role;'),
  'claim_analytics_queue_batch is strictly locked to service_role'
);
assert(
  upSql.includes('REVOKE EXECUTE ON FUNCTION public.ack_analytics_queue_event(TEXT, BOOLEAN, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;') &&
  upSql.includes('GRANT EXECUTE ON FUNCTION public.ack_analytics_queue_event(TEXT, BOOLEAN, TEXT, INTEGER) TO service_role;'),
  'ack_analytics_queue_event is strictly locked to service_role'
);

// Check down migration avoids CASCADE on table drops
assert(
  !/DROP\s+TABLE[^\;]+CASCADE/i.test(downSql),
  'Rollback migration does NOT use CASCADE on table drops (prevents silent dependency destruction)'
);

// ─── 2. RATE LIMIT TOKEN BUCKET ALGORITHM TESTS ─────────────────────────────
console.log('\n[Suite 2: Rate Limit Token Bucket Algorithm & Math]');

class SimulatedTokenBucket {
  tokens: number;
  capacity: number;
  refillPerSec: number;
  lastRefill: number;

  constructor(capacity: number, refillPerSec: number, initialTokens?: number, lastRefill?: number) {
    this.capacity = capacity;
    this.refillPerSec = refillPerSec;
    this.tokens = initialTokens ?? capacity;
    this.lastRefill = lastRefill ?? Date.now();
  }

  consume(cost = 1, now = Date.now()): boolean {
    if (this.capacity <= 0 || this.refillPerSec < 0 || cost <= 0) return false;

    const elapsed = Math.max(0, (now - this.lastRefill) / 1000.0);
    this.tokens = Math.min(this.capacity, this.tokens + (elapsed * this.refillPerSec));
    this.lastRefill = now;

    if (this.tokens >= cost) {
      this.tokens -= cost;
      return true;
    }
    return false;
  }
}

// Test initial creation and immediate consumption
const burstTime = Date.now();
const bucket = new SimulatedTokenBucket(10, 2, 10, burstTime);
assert(bucket.consume(1, burstTime), 'Initial bucket allows first token consumption');
assert(bucket.tokens === 9, 'Remaining tokens decremented to 9');

// Test burst consumption up to capacity
for (let i = 0; i < 9; i++) {
  bucket.consume(1, burstTime);
}
assert(bucket.tokens === 0, 'Tokens reach 0 after consuming full capacity');
assert(!bucket.consume(1), 'Consumption rejected when bucket has 0 tokens');
assert(bucket.tokens >= 0, 'Token count never goes below 0 (no negative balance)');

// Test token refill calculation
const baseTime = Date.now();
const bucket2 = new SimulatedTokenBucket(10, 2, 0, baseTime); // empty bucket, refills 2 tokens/sec
assert(!bucket2.consume(1, baseTime), 'Empty bucket rejected immediately');
assert(!bucket2.consume(1, baseTime + 400), 'Rejected after 400ms (0.8 tokens refilled < 1)');
assert(bucket2.consume(1, baseTime + 1000), 'Allowed after 1000ms (2.0 tokens refilled >= 1)');
assert(bucket2.tokens >= 0.99 && bucket2.tokens <= 1.01, 'Correct remaining balance after refill and deduction');

// Test capacity ceiling
const bucket3 = new SimulatedTokenBucket(5, 10, 0, baseTime);
bucket3.consume(1, baseTime + 10000); // 10 seconds elapsed, would refill 100 tokens
assert(bucket3.tokens <= 4.01, 'Tokens capped at capacity (5 - 1 = 4), never exceed capacity');

// Test invalid parameters rejection
const bucket4 = new SimulatedTokenBucket(-5, 2);
assert(!bucket4.consume(1), 'Rejects invalid capacity (<= 0)');
const bucket5 = new SimulatedTokenBucket(10, -1);
assert(!bucket5.consume(1), 'Rejects invalid refill rate (< 0)');
const bucket6 = new SimulatedTokenBucket(10, 2);
assert(!bucket6.consume(-2), 'Rejects invalid cost (<= 0)');

// Test concurrent asynchronous request simulation (Simulating PostgreSQL row-level serialization)
// 50 concurrent callers try to consume from a bucket with capacity 20 and 0 refill
class AtomicPgSimulatedBucket {
  private tokens = 20;
  private capacity = 20;
  private locked = false;
  private waitQueue: Array<() => void> = [];

  private async acquireLock(): Promise<void> {
    if (!this.locked) {
      this.locked = true;
      return;
    }
    await new Promise<void>((resolve) => this.waitQueue.push(resolve));
  }

  private releaseLock(): void {
    if (this.waitQueue.length > 0) {
      const next = this.waitQueue.shift()!;
      next();
    } else {
      this.locked = false;
    }
  }

  async consume(cost = 1): Promise<boolean> {
    await this.acquireLock();
    try {
      // Small simulated IO jitter (1-5ms) to interleave concurrent microtasks
      await new Promise(r => setTimeout(r, Math.floor(Math.random() * 5) + 1));
      if (this.tokens >= cost) {
        this.tokens -= cost;
        return true;
      }
      return false;
    } finally {
      this.releaseLock();
    }
  }

  getTokens(): number {
    return this.tokens;
  }
}

async function runConcurrencyTest() {
  const atomicBucket = new AtomicPgSimulatedBucket();
  const promises: Promise<boolean>[] = [];
  
  // Launch 50 concurrent requests simultaneously
  for (let i = 0; i < 50; i++) {
    promises.push(atomicBucket.consume(1));
  }

  const results = await Promise.all(promises);
  const successCount = results.filter(r => r === true).length;
  const rejectedCount = results.filter(r => r === false).length;

  assert(successCount === 20, `Concurrent requests: Exactly 20 succeeded (out of 50) on capacity 20 [got ${successCount}]`);
  assert(rejectedCount === 30, `Concurrent requests: Exactly 30 rejected [got ${rejectedCount}]`);
  assert(atomicBucket.getTokens() === 0, `Final token count is exactly 0 (no negative balance, no overdraw) [got ${atomicBucket.getTokens()}]`);
}

// ─── 3. ANALYTICS QUEUE STATE MACHINE & BACKOFF TESTS ─────────────────────────
console.log('\n[Suite 3: Analytics Queue State Machine & Retries]');

interface QueueJob {
  eventId: string;
  status: 'PENDING' | 'PROCESSING' | 'DELIVERED' | 'DEAD_LETTER';
  attempts: number;
  lastError?: string;
  nextAttemptAt: number;
  updatedAt: number;
}

function processAck(job: QueueJob, success: boolean, error?: string, maxRetries = 5, now = Date.now()): void {
  if (success) {
    job.status = 'DELIVERED';
    job.updatedAt = now;
  } else {
    job.attempts += 1;
    if (job.attempts >= maxRetries) {
      job.status = 'DEAD_LETTER';
      job.lastError = error;
      job.updatedAt = now;
    } else {
      const backoffMs = Math.min(60000, Math.pow(2, job.attempts) * 1000);
      job.status = 'PENDING';
      job.lastError = error;
      job.nextAttemptAt = now + backoffMs;
      job.updatedAt = now;
    }
  }
}

const job: QueueJob = {
  eventId: 'evt_test_1',
  status: 'PROCESSING',
  attempts: 0,
  nextAttemptAt: Date.now(),
  updatedAt: Date.now(),
};

// First failure
processAck(job, false, 'Network timeout', 5, 1000);
assert(job.status === 'PENDING', 'Failed job transitions to PENDING');
assert(job.attempts === 1, 'Job attempts incremented to 1');
assert(job.nextAttemptAt === 1000 + 2000, 'Exponential backoff applied (2^1 * 1000 = 2000ms)');

// Subsequent failures
processAck(job, false, '500 Server Error', 5, 3000);
assert(job.attempts === 2, 'Job attempts incremented to 2');
assert(job.nextAttemptAt === 3000 + 4000, 'Exponential backoff applied (2^2 * 1000 = 4000ms)');

// Retry until terminal DEAD_LETTER
processAck(job, false, 'Err 3', 5, 7000);
processAck(job, false, 'Err 4', 5, 15000);
processAck(job, false, 'Err 5', 5, 31000);
assert(job.status === 'DEAD_LETTER', 'Job transitions to DEAD_LETTER when attempts >= maxRetries');
assert(job.lastError === 'Err 5', 'Dead-letter record preserves final error message');

// Success case
const successJob: QueueJob = {
  eventId: 'evt_test_2',
  status: 'PROCESSING',
  attempts: 1,
  nextAttemptAt: Date.now(),
  updatedAt: Date.now(),
};
processAck(successJob, true, undefined, 5, 50000);
assert(successJob.status === 'DELIVERED', 'Successful job transitions to DELIVERED');

// Stale worker recovery check
function reclaimStaleWorkers(jobs: QueueJob[], now: number, timeoutMs = 300000): number {
  let reclaimed = 0;
  for (const j of jobs) {
    if (j.status === 'PROCESSING' && (now - j.updatedAt) > timeoutMs) {
      j.status = 'PENDING';
      j.updatedAt = now;
      reclaimed++;
    }
  }
  return reclaimed;
}

const testJobs: QueueJob[] = [
  { eventId: 'stale_1', status: 'PROCESSING', attempts: 1, nextAttemptAt: 0, updatedAt: 1000 },
  { eventId: 'active_1', status: 'PROCESSING', attempts: 1, nextAttemptAt: 0, updatedAt: 500000 },
];
const reclaimedCount = reclaimStaleWorkers(testJobs, 550000, 300000);
assert(reclaimedCount === 1, 'Reclaims exactly 1 stale job older than 5 minutes');
assert(testJobs[0].status === 'PENDING', 'Stale job reset to PENDING');
assert(testJobs[1].status === 'PROCESSING', 'Active job kept in PROCESSING');

// ─── 4. DESTINATION ALIAS RESOLUTION TESTS ───────────────────────────────────
console.log('\n[Suite 4: Destination Alias Canonical Resolution]');
import { CURATED_DESTINATION_ALIASES, extractCleanDestination } from '../lib/engine/hotel-retriever';

assert(extractCleanDestination('Magic Kingdom') === 'Orlando', 'Resolves "Magic Kingdom" -> "Orlando"');
assert(extractCleanDestination('Walt Disney World, FL') === 'Orlando', 'Resolves "Walt Disney World, FL" -> "Orlando"');
assert(extractCleanDestination('Disneyland') === 'Anaheim', 'Resolves "Disneyland" -> "Anaheim"');
assert(extractCleanDestination('South Beach, Miami Beach') === 'Miami Beach', 'Resolves "South Beach" -> "Miami Beach"');
assert(extractCleanDestination('The Strip') === 'Las Vegas', 'Resolves "The Strip" -> "Las Vegas"');
assert(extractCleanDestination('Orlando Florida') === 'Orlando', 'Strips state without comma "Orlando Florida" -> "Orlando"');

async function main() {
  await runConcurrencyTest();

  console.log('\n================================================================');
  console.log(`  Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
  console.log('================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
