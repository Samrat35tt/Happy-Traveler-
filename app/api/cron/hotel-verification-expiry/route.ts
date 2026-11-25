export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get('authorization') || '';
  if (!secret || secret.length < 32 || !header.startsWith('Bearer ')) return false;

  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

/** Protected batch endpoint for the daily verification-expiry schedule. */
export async function GET(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase.rpc('expire_due_hotel_verifications', {
      p_batch_size: 100,
    });
    if (error) {
      console.error('[verification expiry worker]', error.message);
      return NextResponse.json(
        { success: false, error: 'Verification expiry job failed. Confirm the Phase 4 migration is applied.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      expiredCount: Number(data) || 0,
      executedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[verification expiry worker]', error);
    return NextResponse.json({ success: false, error: 'Verification expiry job failed.' }, { status: 500 });
  }
}
