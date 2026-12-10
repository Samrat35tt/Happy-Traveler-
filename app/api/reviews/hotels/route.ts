export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getActiveHotelsRegistry } from '@/lib/engine/hotel-registry';

export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams;
    const rawQ = (params.get('q') || '').trim().toLowerCase();
    const limit = Math.min(Math.max(Number(params.get('limit') || 50), 1), 200);

    let rows: any[] = [];
    const isPlaceholder =
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

    if (!isPlaceholder) {
      try {
        const supabase = createAdminClient();
        const { data, error } = await supabase
          .from('hotels')
          .select('id, name, destination, location, category, best_for, amenities, status')
          .eq('status', 'Active')
          .order('name', { ascending: true })
          .limit(500);

        if (!error && Array.isArray(data) && data.length > 0) {
          rows = data;
        }
      } catch (dbErr) {
        console.warn('[reviews/hotels GET] Supabase fallback to registry:', dbErr);
      }
    }

    if (rows.length === 0) {
      rows = getActiveHotelsRegistry({ allowStale: true }) || [];
    }

    const filtered = rawQ
      ? rows.filter((h) => {
          const haystack = [
            h.id,
            h.name,
            h.destination,
            h.location,
            h.category,
            h.best_for,
            Array.isArray(h.amenities) ? h.amenities.join(' ') : '',
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return rawQ.split(/\s+/).every((token) => haystack.includes(token));
        })
      : rows;

    const hotels = filtered.slice(0, limit).map((h) => ({
      id: h.id,
      name: h.name,
      destination: h.destination || h.location || '',
      location: h.location || h.destination || '',
      category: h.category || 'Hotel',
    }));

    return NextResponse.json(
      { success: true, hotels },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[reviews/hotels GET]', err);
    return NextResponse.json(
      { success: false, error: 'Failed to search hotels.' },
      { status: 500 }
    );
  }
}
