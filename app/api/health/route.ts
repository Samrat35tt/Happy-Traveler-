import { NextResponse } from "next/server";
import { verifyChatRateLimitStore } from "@/lib/intelligence/chat-rate-limit";

export const dynamic = "force-dynamic";

/**
 * GET /api/health
 * Public lightweight health check. Readiness verifies the actual PostgreSQL
 * RPC used by the Chat API, not merely an in-process configuration flag.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const checkReadiness = url.searchParams.get("readiness") === "true";
  const rateLimitReadiness = await verifyChatRateLimitStore();

  if (checkReadiness && !rateLimitReadiness.ready) {
    return NextResponse.json(
      {
        status: "unhealthy",
        app: "happy-traveler",
        rateLimiter: "unavailable",
        error: rateLimitReadiness.error,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  return NextResponse.json(
    {
      status: rateLimitReadiness.ready ? "ok" : "degraded",
      app: "happy-traveler",
      rateLimiter: rateLimitReadiness.ready ? "ready" : "degraded",
      ...(rateLimitReadiness.error ? { rateLimiterError: rateLimitReadiness.error } : {}),
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    },
    { status: rateLimitReadiness.ready ? 200 : 503 }
  );
}
