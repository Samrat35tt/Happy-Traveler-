import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/health
 * Public, lightweight health check endpoint for Render and uptime monitoring.
 */
export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      app: "happy-traveler",
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
