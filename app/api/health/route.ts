import { NextResponse } from "next/server";
import { verifyRateLimitReadiness } from "@/lib/intelligence/abuse-protection";

export const dynamic = "force-dynamic";

/**
 * GET /api/health
 * Public, lightweight health check endpoint for Render and uptime monitoring.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const checkReadiness = url.searchParams.get("readiness") === "true";

  const rateLimitReadiness = verifyRateLimitReadiness();
  if (checkReadiness && !rateLimitReadiness.ready) {
    return NextResponse.json(
      {
        status: "unhealthy",
        app: "happy-traveler",
        error: rateLimitReadiness.error,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  return NextResponse.json(
    {
      status: "ok",
      app: "happy-traveler",
      rateLimiter: rateLimitReadiness.ready ? "ready" : "degraded",
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
