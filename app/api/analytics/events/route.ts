/**
 * HappyTraveler — Phase 9 & 10: Analytics Event Ingestion API Endpoint
 *
 * Implements strict abuse protection:
 * - IP-based rate limiting (60 requests/min with burst allowance)
 * - Maximum request body size enforcement (64KB)
 * - Maximum batch size enforcement (25 events)
 * - Strict event validation & PII sanitization
 * - Safe HTTP status codes (200, 400, 413, 422, 429)
 * - Operational abuse monitoring
 */

import { NextRequest, NextResponse } from 'next/server';
import { ingestProductEvent } from '@/lib/intelligence/analytics-engine';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
import {
  MAX_BODY_BYTES,
  MAX_BATCH_SIZE,
  abuseMetrics,
  checkRateLimit,
  extractClientIp,
} from '@/lib/intelligence/abuse-protection';

export async function POST(req: NextRequest) {
  abuseMetrics.totalRequests++;

  try {
    const clientIp = extractClientIp(req.headers);

    // 1. IP-based Rate Limiter Check
    if (!checkRateLimit(clientIp)) {
      abuseMetrics.rateLimitedCount++;
      return NextResponse.json(
        {
          success: false,
          error: 'Rate limit exceeded. Please wait before submitting additional telemetry.',
        },
        {
          status: 429,
          headers: {
            'Retry-After': '60',
          },
        }
      );
    }

    // 2. Content-Length Header Guard
    const contentLength = req.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_BODY_BYTES) {
      abuseMetrics.payloadTooLargeCount++;
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum body size is 64KB.' },
        { status: 413 }
      );
    }

    // 3. Read & Verify Raw Body Length
    const rawText = await req.text();
    if (rawText.length > MAX_BODY_BYTES) {
      abuseMetrics.payloadTooLargeCount++;
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum body size is 64KB.' },
        { status: 413 }
      );
    }

    if (!rawText.trim()) {
      return NextResponse.json(
        { success: false, error: 'Empty payload body' },
        { status: 400 }
      );
    }

    let body: any;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON payload syntax' },
        { status: 400 }
      );
    }

    // 4. Batch Ingestion Handling
    const isBatch = Array.isArray(body) || (body && Array.isArray(body.events));
    const eventsToProcess: any[] = Array.isArray(body)
      ? body
      : body && Array.isArray(body.events)
      ? body.events
      : [body];

    if (eventsToProcess.length > MAX_BATCH_SIZE) {
      abuseMetrics.batchLimitExceededCount++;
      return NextResponse.json(
        {
          success: false,
          error: `Batch size exceeds maximum limit of ${MAX_BATCH_SIZE} events per request (received ${eventsToProcess.length}).`,
        },
        { status: 400 }
      );
    }

    const { user: authenticatedUser } = await getAuthenticatedUser(req);
    const verifiedUserId = authenticatedUser?.id || null;

    if (isBatch) {
      const results = [];
      let anyInvalid = false;

      for (const ev of eventsToProcess) {
        const sanitizedInput = ev && typeof ev === 'object' ? { ...ev, userId: verifiedUserId } : ev;
        const res = await ingestProductEvent(sanitizedInput);
        results.push(res);
        if (!res.accepted) anyInvalid = true;
      }

      if (anyInvalid && results.every((r) => !r.accepted)) {
        abuseMetrics.validationFailedCount++;
        return NextResponse.json(
          {
            success: false,
            error: 'All events in batch failed validation',
            results,
          },
          { status: 422 }
        );
      }

      return NextResponse.json(
        {
          success: true,
          processedCount: results.length,
          acceptedCount: results.filter((r) => r.accepted).length,
          results,
        },
        { status: 200 }
      );
    }

    // 5. Single Event Ingestion Handling
    const sanitizedBody = body && typeof body === 'object' ? { ...body, userId: verifiedUserId } : body;
    const result = await ingestProductEvent(sanitizedBody);

    if (!result.accepted) {
      abuseMetrics.validationFailedCount++;
      return NextResponse.json(
        {
          success: false,
          error: 'Event validation failed',
          validationErrors: result.validationErrors,
        },
        { status: 422 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        eventId: result.eventId,
        deduplicated: result.deduplicated || false,
        durable: result.durable || false,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('[Analytics Event Ingestion Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Internal analytics error' },
      { status: 500 }
    );
  }
}
