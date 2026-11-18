import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

const GUEST_COOKIE_NAME = 'happytraveler_guest_token';
const GUEST_TOKEN_SECRET = process.env.SESSION_SECRET || process.env.LOG_HASH_SALT || 'happytraveler_guest_hmac_secret_key_v1';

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
 * Cryptographically verify a guest token against server secret
 */
export function verifyGuestToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [guestId, providedHmac] = parts;
  if (!guestId.startsWith('guest_') || !providedHmac) return null;

  const expectedHmac = crypto.createHmac('sha256', GUEST_TOKEN_SECRET).update(guestId).digest('hex');
  const providedBuffer = Buffer.from(providedHmac);
  const expectedBuffer = Buffer.from(expectedHmac);

  if (providedBuffer.length !== expectedBuffer.length) return null;
  if (!crypto.timingSafeEqual(providedBuffer, expectedBuffer)) return null;

  return guestId;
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
 */
export function attachGuestCookie(res: NextResponse, token: string): void {
  res.cookies.set(GUEST_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365, // 1 year
  });
}
