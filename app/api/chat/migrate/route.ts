import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth/server-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveServerTrustedGuest } from '@/lib/auth/guest-token';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  try {
    // 1. Verify User Authentication
    const { user: authenticatedUser } = await getAuthenticatedUser(req);
    if (!authenticatedUser?.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Authentication required to migrate guest sessions' },
        { status: 401 }
      );
    }

    // 2. Parse & Validate Payload
    const body = await req.json();
    const guestSessionId = body.guestSessionId;
    if (!guestSessionId || !UUID_REGEX.test(guestSessionId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid or missing guestSessionId (UUID format required)' },
        { status: 400 }
      );
    }

    // 3. Verify Server-Trusted Guest Identity
    const verifiedGuest = resolveServerTrustedGuest(req);
    if (!verifiedGuest.guestId) {
      return NextResponse.json(
        { success: false, error: 'Cryptographic guest token verification failed' },
        { status: 403 }
      );
    }

    // 4. Execute Atomic Migration via Database RPC
    const supabaseAdmin = createAdminClient();
    if (!supabaseAdmin) {
      return NextResponse.json(
        { success: false, error: 'Database service unavailable' },
        { status: 503 }
      );
    }

    const { data: migrationResult, error: rpcErr } = await supabaseAdmin.rpc('migrate_guest_session', {
      p_guest_session_id: guestSessionId,
      p_guest_id: verifiedGuest.guestId,
      p_target_user_id: authenticatedUser.id,
    });

    if (rpcErr) {
      console.error('[Guest Migration RPC Error]:', rpcErr);
      return NextResponse.json(
        { success: false, error: 'Migration failed due to database error' },
        { status: 500 }
      );
    }

    if (migrationResult?.status === 'SUCCESS') {
      return NextResponse.json({
        success: true,
        sessionId: migrationResult.session_id,
        alreadyMigrated: Boolean(migrationResult.already_migrated),
      });
    }

    if (migrationResult?.status === 'BLOCKED_ACTIVE_TURN') {
      return NextResponse.json(
        { success: false, error: migrationResult.error },
        { status: 409 }
      );
    }

    const isUnauthorized = migrationResult?.error?.includes('UNAUTHORIZED');
    return NextResponse.json(
      { success: false, error: migrationResult?.error || 'Migration failed' },
      { status: isUnauthorized ? 403 : 400 }
    );
  } catch (error: any) {
    console.error('[Guest Migration Route Error]:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error during guest migration' },
      { status: 500 }
    );
  }
}
