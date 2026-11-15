import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

const GUEST_COOKIE_NAME = 'happytraveler_guest_token';
const GUEST_TOKEN_SECRET = process.env.SESSION_SECRET || process.env.LOG_HASH_SALT || 'happytraveler_guest_hmac_secret_key_v1';
const GUEST_TOKEN_FALLBACK_SECRETS = (process.env.GUEST_TOKEN_PREVIOUS_SECRETS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export interface VerifiedGuest {
  guestId: string;
  token: string;
  isNew: boolean;
}

/**
 * Generate a server-signed guest token with HMAC-SHA256
 */
export function generateGuestToken(guestId?: string): { guestId: string; token: string } {
  const id = guestId || `guest_${crypto.randomUUID()}`;
  const hmac = crypto.createHmac('sha256', GUEST_TOKEN_SECRET).update(id).digest('hex');
  const token = `${id}.${hmac}`;
  return { guestId: id, token };
}

/**
 * Cryptographically verify a guest token against server secret keyring
 * Supports zero-downtime secret rotation by checking active secret first, then fallback secrets.
 */
export function verifyGuestToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [guestId, providedHmac] = parts;
  if (!guestId.startsWith('guest_') || !providedHmac) return null;

  const candidateSecrets = [GUEST_TOKEN_SECRET, ...GUEST_TOKEN_FALLBACK_SECRETS];
  for (const secret of candidateSecrets) {
    const expectedHmac = crypto.createHmac('sha256', secret).update(guestId).digest('hex');
    const providedBuffer = Buffer.from(providedHmac);
    const expectedBuffer = Buffer.from(expectedHmac);

    if (providedBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
      return guestId;
    }
  }

  return null;
}

/**
 * Resolves or creates a server-trusted guest identity from request cookies or header
 */
export function resolveServerTrustedGuest(req: NextRequest): VerifiedGuest {
  const cookieToken = req.cookies.get(GUEST_COOKIE_NAME)?.value;
  const headerToken = req.headers.get('x-guest-token');
  const rawToken = cookieToken || headerToken;

  const verifiedGuestId = verifyGuestToken(rawToken);
  if (verifiedGuestId && rawToken) {
    return {
      guestId: verifiedGuestId,
      token: rawToken,
      isNew: false,
    };
  }

  // Issue brand-new server-signed guest identity
  const { guestId, token } = generateGuestToken();
  return {
    guestId,
    token,
    isNew: true,
  };
}

/**
 * Attach guest cookie to outgoing NextResponse
 * Cookie lifetime is strictly aligned to the 7-day guest session TTL.
 */
export function attachGuestCookie(res: NextResponse, token: string): void {
  res.cookies.set(GUEST_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7, // 7 days (aligned with guest session lifecycle)
  });
}
