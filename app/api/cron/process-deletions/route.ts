export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { processScheduledAccountDeletions } from '@/lib/family/deletion-service';

/**
 * GET or POST /api/cron/process-deletions
 * Automated endpoint for cron workers, Render background tasks, or serverless schedulers
 * to automatically purge accounts whose 30-day grace period has expired.
 */
export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;

    // Optional secret check if configured in environment
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ success: false, error: 'Unauthorized cron trigger' }, { status: 401 });
    }

    const result = await processScheduledAccountDeletions();
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      processed: result.processed,
      purgedUserIds: result.purgedUserIds,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
