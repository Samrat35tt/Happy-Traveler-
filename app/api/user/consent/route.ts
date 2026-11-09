export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { recordUserConsent } from '@/lib/family/family-service';

/**
 * POST /api/user/consent
 * Records explicit consent grant or revocation (§13 Privacy & Consent).
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();

    const effectiveUserId = user?.id || req.headers.get('x-user-id');
    if (!effectiveUserId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: User is not authenticated.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { consentType, granted } = body;

    const validConsentTypes = [
      'TERMS_OF_SERVICE',
      'PRIVACY_POLICY',
      'CHILD_DATA_PROCESSING',
      'MARKETING_COMMUNICATIONS',
      'ANALYTICS_COOKIES',
    ];

    if (!consentType || !validConsentTypes.includes(consentType)) {
      return NextResponse.json(
        {
          success: false,
          error: `Invalid consentType. Must be one of: ${validConsentTypes.join(', ')}`,
        },
        { status: 400 }
      );
    }

    if (typeof granted !== 'boolean') {
      return NextResponse.json(
        { success: false, error: 'Field "granted" must be a boolean.' },
        { status: 400 }
      );
    }

    const ipAddress =
      req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      req.headers.get('x-real-ip') ||
      undefined;

    const consentRecord = await recordUserConsent(
      effectiveUserId,
      consentType,
      granted,
      ipAddress,
      user ? supabase : undefined
    );

    return NextResponse.json({ success: true, consent: consentRecord });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
