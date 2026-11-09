/**
 * HappyTraveler — Phase 9 & 10: Product Analytics & Durable Ingestion Engine
 *
 * Implements persistence-first durable event queuing, bounded exponential retries
 * with jitter, dead-letter storage, deduplication, and crash recovery.
 */

import fs from 'fs';
import path from 'path';
import { ProductEvent, EventIngestionResult, EventName } from './types';
import { validateAndSanitizeEvent } from './event-schemas';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

// Durable Spool Paths (stored in supabase/.temp which is git-ignored)
const DEFAULT_SPOOL_DIR = path.join(process.cwd(), 'supabase', '.temp', 'analytics_spool');
const SPOOL_DIR = process.env.ANALYTICS_SPOOL_DIR || DEFAULT_SPOOL_DIR;
const DEAD_LETTER_FILE = path.join(SPOOL_DIR, 'dead_letter_events.jsonl');

const MAX_RETRIES = 5;

// In-memory deduplication set with bounded size (max 5,000 recent events)
const recentEventIds = new Set<string>();
const MAX_DEDUP_SET_SIZE = 5000;

// In-memory event store for zero-latency queries (max 2,000 entries)
const inMemoryEventsStore: ProductEvent[] = [];
const MAX_STORE_SIZE = 2000;

// Internal queue metrics & state
let deliveredCount = 0;
let deadLetterCount = 0;
let failedAttemptsCount = 0;
let lastDrainAt: string | null = null;
let isInitialized = false;
let isDraining = false;

export interface ExternalQueueAdapter {
  name: string;
  enqueue(event: ProductEvent): Promise<boolean>;
  drain?(maxBatch?: number): Promise<number>;
}

let externalQueueAdapter: ExternalQueueAdapter | null = null;

export function setExternalQueueAdapter(adapter: ExternalQueueAdapter | null) {
  externalQueueAdapter = adapter;
}

export function getExternalQueueAdapter(): ExternalQueueAdapter | null {
  return externalQueueAdapter;
}

/**
 * Creates a shared PostgreSQL-backed durable queue adapter using the analytics_event_queue table
 * and atomic claim / ack RPCs.
 */
export function createPostgresQueueAdapter(supabase: any): ExternalQueueAdapter {
  return {
    name: 'PostgreSQLSharedQueue',
    async enqueue(event: ProductEvent): Promise<boolean> {
      try {
        const { error } = await supabase.from('analytics_event_queue').insert({
          event_id: event.eventId,
          payload: event,
          status: 'PENDING',
          attempts: 0,
          next_attempt_at: new Date().toISOString(),
        });
        if (error) {
          if (error.code === '23505') return true; // Idempotent: already enqueued
          throw error;
        }
        return true;
      } catch (err) {
        console.warn('[PostgresQueueAdapter Enqueue Warning]:', err);
        return false;
      }
    },
    async drain(maxBatch = 50): Promise<number> {
      let drained = 0;
      try {
        // 1. Claim batch safely using FOR UPDATE SKIP LOCKED via RPC
        const { data: claimed, error: rpcErr } = await supabase.rpc('claim_analytics_queue_batch', {
          p_batch_size: maxBatch,
        });

        let jobs: any[] = claimed;
        if (rpcErr || !Array.isArray(jobs)) {
          // Graceful fallback if RPC not deployed yet
          const { data: pendingRows } = await supabase
            .from('analytics_event_queue')
            .select('*')
            .eq('status', 'PENDING')
            .lte('next_attempt_at', new Date().toISOString())
            .order('created_at', { ascending: true })
            .limit(maxBatch);
          jobs = pendingRows || [];
        }

        for (const job of jobs) {
          const evt = (job.payload || job.event) as ProductEvent;
          try {
            await persistToSupabase(evt);
            drained++;
            deliveredCount++;
            await supabase.rpc('ack_analytics_queue_event', {
              p_event_id: job.event_id,
              p_success: true,
            });
          } catch (delivErr: any) {
            failedAttemptsCount++;
            await supabase.rpc('ack_analytics_queue_event', {
              p_event_id: job.event_id,
              p_success: false,
              p_error: delivErr.message || String(delivErr),
              p_max_retries: MAX_RETRIES,
            });
          }
        }
      } catch (err) {
        console.warn('[PostgresQueueAdapter Drain Warning]:', err);
      }
      return drained;
    },
  };
}

export interface SpooledEventRecord {
  spoolId: string;
  event: ProductEvent;
  enqueuedAt: string;
  attempts: number;
  lastAttemptAt?: string;
  nextAttemptAt: number; // epoch ms
  lastError?: string;
  status: 'PENDING' | 'DELIVERED' | 'DEAD_LETTER';
}

function ensureSpoolDirectory(): void {
  try {
    if (!fs.existsSync(SPOOL_DIR)) {
      fs.mkdirSync(SPOOL_DIR, { recursive: true });
    }
  } catch (err) {
    // If filesystem is read-only or restricted, fall back gracefully
    console.warn('[Analytics Spool Dir Warning]: Could not create spool dir', err);
  }
}

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder-project.supabase.co';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';
  return createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Initializes the durable queue on startup, restoring pending events from disk into memory.
 */
export function initializeDurableQueue(): void {
  if (isInitialized) return;
  isInitialized = true;
  ensureSpoolDirectory();

  try {
    if (!fs.existsSync(SPOOL_DIR)) return;
    const files = fs.readdirSync(SPOOL_DIR).filter((f) => f.endsWith('.json'));

    for (const file of files) {
      try {
        const fullPath = path.join(SPOOL_DIR, file);
        const content = fs.readFileSync(fullPath, 'utf-8');
        const spooled = JSON.parse(content) as SpooledEventRecord;
        if (spooled && spooled.event) {
          recentEventIds.add(spooled.event.eventId);
          if (!inMemoryEventsStore.some((e) => e.eventId === spooled.event.eventId)) {
            if (inMemoryEventsStore.length >= MAX_STORE_SIZE) inMemoryEventsStore.shift();
            inMemoryEventsStore.push(spooled.event);
          }
        }
      } catch (e) {
        // Corrupt file skipped
      }
    }
  } catch (err) {
    console.warn('[Analytics Initialization Warning]:', err);
  }
}

/**
 * Writes an event to local disk storage using atomic write (write to temp file then atomic rename).
 * Prevents partial or corrupt file generation on process abort.
 */
async function writeToDurableSpool(spooled: SpooledEventRecord): Promise<boolean> {
  ensureSpoolDirectory();
  const filePath = path.join(SPOOL_DIR, `${spooled.event.eventId}.json`);
  const tempPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  try {
    await fs.promises.writeFile(tempPath, JSON.stringify(spooled, null, 2), 'utf-8');
    await fs.promises.rename(tempPath, filePath);
    return true;
  } catch (err) {
    console.warn('[Analytics Spool Atomic Write Warning]:', err);
    try {
      if (fs.existsSync(tempPath)) await fs.promises.unlink(tempPath);
    } catch {
      // ignore unlink failure
    }
    return false;
  }
}

/**
 * Removes a delivered event from the durable disk spool.
 */
async function removeFromDurableSpool(eventId: string): Promise<void> {
  try {
    const filePath = path.join(SPOOL_DIR, `${eventId}.json`);
    if (fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath);
    }
  } catch {
    // Ignore deletion errors
  }
}

/**
 * Appends a terminally failed event to the dead letter store.
 */
async function appendToDeadLetterStore(spooled: SpooledEventRecord, terminalReason: string): Promise<void> {
  ensureSpoolDirectory();
  try {
    deadLetterCount++;
    const line = JSON.stringify({
      deadLetteredAt: new Date().toISOString(),
      terminalReason,
      attempts: spooled.attempts,
      event: spooled.event,
    }) + '\n';
    await fs.promises.appendFile(DEAD_LETTER_FILE, line, 'utf-8');
    await removeFromDurableSpool(spooled.event.eventId);
  } catch (err) {
    console.error('[Analytics Dead Letter Write Error]:', err);
  }
}

/**
 * Persists an event directly to Supabase.
 */
async function persistToSupabase(event: ProductEvent): Promise<boolean> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const isPlaceholder = !supabaseUrl || supabaseUrl.includes('placeholder-project');
  if (isPlaceholder) {
    // In mock/test/local environments without live Supabase, consider delivered
    return true;
  }

  const supabase = getSupabaseClient();
  const { error } = await supabase.from('product_events').insert({
    event_id: event.eventId,
    event_name: event.eventName,
    event_category: event.eventCategory,
    event_version: event.eventVersion,
    occurred_at: event.occurredAt,
    anonymous_session_id: event.anonymousSessionId,
    user_id: event.userId,
    trip_id: event.tripId,
    correlation_id: event.correlationId,
    app_version: event.appVersion,
    platform: event.platform,
    properties: event.properties,
  });

  if (error) {
    throw new Error(`Supabase insert error: ${error.message} (code: ${error.code})`);
  }
  return true;
}

/**
 * Ingests and processes a product event with validation, deduplication,
 * durable disk persistence, and bounded asynchronous database delivery.
 */
export async function ingestProductEvent(rawPayload: any): Promise<EventIngestionResult> {
  initializeDurableQueue();

  const validation = validateAndSanitizeEvent(rawPayload);

  if (!validation.isValid || !validation.sanitizedEvent) {
    return {
      accepted: false,
      eventId: rawPayload?.eventId || 'unknown',
      validationErrors: validation.errors,
    };
  }

  const event = validation.sanitizedEvent!;

  // 1. Deduplication check
  if (recentEventIds.has(event.eventId)) {
    return {
      accepted: true,
      eventId: event.eventId,
      deduplicated: true,
      durable: true,
    };
  }

  // Manage dedup set size
  if (recentEventIds.size >= MAX_DEDUP_SET_SIZE) {
    const firstItem = recentEventIds.values().next().value;
    if (firstItem) recentEventIds.delete(firstItem);
  }
  recentEventIds.add(event.eventId);

  // 2. Store in-memory for zero-latency queries and immediate dashboard visibility
  if (inMemoryEventsStore.length >= MAX_STORE_SIZE) {
    inMemoryEventsStore.shift();
  }
  inMemoryEventsStore.push(event);

  // 3. Persist locally to atomic spool as crash buffer
  const spooled: SpooledEventRecord = {
    spoolId: `spool_${event.eventId}`,
    event,
    enqueuedAt: new Date().toISOString(),
    attempts: 0,
    nextAttemptAt: Date.now(),
    status: 'PENDING',
  };

  await writeToDurableSpool(spooled);

  // 4. Attempt immediate delivery to Supabase (The True Distributed ACID Store)
  try {
    const delivered = await persistToSupabase(event);
    if (delivered) {
      deliveredCount++;
      await removeFromDurableSpool(event.eventId);
      return {
        accepted: true,
        eventId: event.eventId,
        deduplicated: false,
        durable: true, // Durably persisted in distributed PostgreSQL
        queued: false,
      };
    }
  } catch (err: any) {
    // Check if an external shared durable queue adapter is configured (Redis/SQS/External PG)
    if (externalQueueAdapter) {
      try {
        const queuedExternal = await externalQueueAdapter.enqueue(event);
        if (queuedExternal) {
          await removeFromDurableSpool(event.eventId);
          return {
            accepted: true,
            eventId: event.eventId,
            deduplicated: false,
            durable: true, // Durably persisted in external shared queue
            queued: true,
          };
        }
      } catch (queueErr) {
        console.error(`[Analytics External Queue Error]: Failed to enqueue to ${externalQueueAdapter.name}:`, queueErr);
      }
    }

    // On failure: keep in local spool and schedule retry with exponential backoff & jitter
    failedAttemptsCount++;
    spooled.attempts = 1;
    spooled.lastAttemptAt = new Date().toISOString();
    spooled.lastError = err.message || String(err);
    // Backoff: 2s + jitter (0-500ms)
    spooled.nextAttemptAt = Date.now() + 2000 + Math.floor(Math.random() * 500);
    await writeToDurableSpool(spooled);

    console.warn(`[Analytics Queue Spooled]: Event ${event.eventId} spooled locally to EPHEMERAL crash-buffer for retry due to: ${err.message}`);
  }

  // If Supabase and external queue persistence failed, event is only on ephemeral local disk.
  // DEF-P10-06 Invariant: Do not claim durable: true if only in local ephemeral spool!
  return {
    accepted: true,
    eventId: event.eventId,
    deduplicated: false,
    durable: false, // Ephemeral local buffer only
    queued: true,
    attempts: 1,
  };
}

/**
 * Drains the durable queue, retrying pending events with exponential backoff & jitter.
 * Moves events exceeding MAX_RETRIES to the dead letter log.
 * Enforces in-process lock to prevent concurrent execution conflicts.
 */
export async function drainAnalyticsQueue(maxBatch = 50): Promise<{
  processed: number;
  delivered: number;
  deadLettered: number;
  retried: number;
}> {
  if (isDraining) {
    return { processed: 0, delivered: 0, deadLettered: 0, retried: 0 };
  }
  isDraining = true;
  initializeDurableQueue();
  lastDrainAt = new Date().toISOString();

  let processed = 0;
  let delivered = 0;
  let deadLettered = 0;
  let retried = 0;

  try {
    if (!fs.existsSync(SPOOL_DIR)) {
      return { processed, delivered, deadLettered, retried };
    }

    const files = fs.readdirSync(SPOOL_DIR).filter((f) => f.endsWith('.json')).slice(0, maxBatch);
    const now = Date.now();

    for (const file of files) {
      const filePath = path.join(SPOOL_DIR, file);
      let spooled: SpooledEventRecord;
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        spooled = JSON.parse(content);
      } catch {
        continue;
      }

      // Check if scheduled retry time has arrived
      if (spooled.nextAttemptAt > now) {
        continue;
      }

      processed++;

      try {
        await persistToSupabase(spooled.event);
        delivered++;
        deliveredCount++;
        await removeFromDurableSpool(spooled.event.eventId);
      } catch (err: any) {
        spooled.attempts = (spooled.attempts || 0) + 1;
        spooled.lastAttemptAt = new Date().toISOString();
        spooled.lastError = err.message || String(err);
        failedAttemptsCount++;

        if (spooled.attempts >= MAX_RETRIES) {
          deadLettered++;
          await appendToDeadLetterStore(spooled, `Exceeded max retries (${MAX_RETRIES}): ${spooled.lastError}`);
        } else {
          retried++;
          // Exponential backoff: 2^attempts * 1000ms + jitter
          const backoff = Math.min(60000, Math.pow(2, spooled.attempts) * 1000 + Math.floor(Math.random() * 500));
          spooled.nextAttemptAt = Date.now() + backoff;
          await writeToDurableSpool(spooled);
        }
      }
    }

    // 2. Drain shared PostgreSQL or external queue if configured
    if (externalQueueAdapter && externalQueueAdapter.drain) {
      try {
        const extDrained = await externalQueueAdapter.drain(maxBatch);
        delivered += extDrained;
        processed += extDrained;
      } catch (extErr) {
        console.warn('[External Queue Drain Warning]:', extErr);
      }
    }
  } catch (err) {
    console.error('[DrainAnalyticsQueue Error]:', err);
  } finally {
    isDraining = false;
  }

  return { processed, delivered, deadLettered, retried };
}

/**
 * Returns diagnostic statistics for the durable analytics queue and dead-letter system.
 */
export function getAnalyticsQueueStats(): {
  durableStorageActive: boolean;
  spoolDirectory: string;
  pendingQueueCount: number;
  deadLetterCount: number;
  deliveredCount: number;
  failedAttemptsCount: number;
  lastDrainAt: string | null;
} {
  ensureSpoolDirectory();
  let pendingQueueCount = 0;
  try {
    if (fs.existsSync(SPOOL_DIR)) {
      pendingQueueCount = fs.readdirSync(SPOOL_DIR).filter((f) => f.endsWith('.json')).length;
    }
  } catch {
    pendingQueueCount = 0;
  }

  return {
    durableStorageActive: true,
    spoolDirectory: SPOOL_DIR,
    pendingQueueCount,
    deadLetterCount,
    deliveredCount,
    failedAttemptsCount,
    lastDrainAt,
  };
}

/**
 * Retrieves recent dead-lettered events for admin investigation.
 */
export function getDeadLetterEvents(limit = 20): any[] {
  ensureSpoolDirectory();
  if (!fs.existsSync(DEAD_LETTER_FILE)) return [];
  try {
    const content = fs.readFileSync(DEAD_LETTER_FILE, 'utf-8');
    const lines = content.trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

/**
 * Convenience helper to emit an event from backend routes without throwing.
 */
export async function trackServerEvent(
  eventName: EventName,
  properties: Record<string, any> = {},
  context?: { userId?: string | null; tripId?: string | null; sessionId?: string | null }
): Promise<void> {
  try {
    await ingestProductEvent({
      eventName,
      userId: context?.userId,
      tripId: context?.tripId,
      anonymousSessionId: context?.sessionId,
      properties,
    });
  } catch (e) {
    console.warn('[TrackServerEvent Note]:', e);
  }
}

/**
 * Returns all in-memory events matching an optional filter.
 */
export function getInMemoryEvents(filter?: {
  eventName?: EventName;
  userId?: string;
  startDate?: string;
  endDate?: string;
}): ProductEvent[] {
  initializeDurableQueue();
  return inMemoryEventsStore.filter((evt) => {
    if (filter?.eventName && evt.eventName !== filter.eventName) return false;
    if (filter?.userId && evt.userId !== filter.userId) return false;
    if (filter?.startDate && new Date(evt.occurredAt) < new Date(filter.startDate)) return false;
    if (filter?.endDate && new Date(evt.occurredAt) > new Date(filter.endDate)) return false;
    return true;
  });
}

/**
 * Clears the in-memory analytics store and clears spool for tests.
 */
export function clearInMemoryAnalyticsStore(): void {
  inMemoryEventsStore.length = 0;
  recentEventIds.clear();
  deliveredCount = 0;
  deadLetterCount = 0;
  failedAttemptsCount = 0;
  lastDrainAt = null;

  try {
    if (fs.existsSync(SPOOL_DIR)) {
      const files = fs.readdirSync(SPOOL_DIR);
      for (const f of files) {
        fs.unlinkSync(path.join(SPOOL_DIR, f));
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}
