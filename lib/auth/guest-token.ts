/**
 * HappyTraveler — Server-Trusted Guest Identity & Token Keyring (APP-02)
 *
 * Requirements (Gate 1 Remediation):
 * 1. Dedicated, high-entropy signing secret (GUEST_TOKEN_SECRET >= 32 characters / 256 bits).
 * 2. Zero fallback to hardcoded strings or LOG_HASH_SALT.
 * 3. Fails closed when secret is missing, empty, or invalid.
 * 4. Keyring secret rotation via GUEST_TOKEN_PREVIOUS_SECRETS.
 * 5. Startup configuration validation.
 * 6. Never outputs or exposes secret values in logs or exception messages.
 */

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

const GUEST_COOKIE_NAME = 'happytraveler_guest_token';
export const MIN_SECRET_LENGTH = 32;

/**
 * Validates the active guest token signing configuration.
 * Never prints or leaks secret values in error descriptions.
 */
export function validateGuestTokenConfig(): { valid: boolean; error?: string } {
  const secret = process.env.GUEST_TOKEN_SECRET;
  if (!secret || typeof secret !== 'string') {
    return {
      valid: false,
      error: 'CRITICAL: GUEST_TOKEN_SECRET environment variable is missing or empty. Server cannot sign guest tokens.',
    };
  }

  const trimmed = secret.trim();
  if (trimmed.length < MIN_SECRET_LENGTH) {
    return {
      valid: false,
      error: `CRITICAL: GUEST_TOKEN_SECRET must meet the minimum length of ${MIN_SECRET_LENGTH} characters.`,
    };
  }

  // Reject known insecure placeholders
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('secret_key') ||
    lower.includes('replace_me') ||
    lower.includes('changeme') ||
    lower === 'happytraveler_guest_hmac_secret_key_v1'
  ) {
    return {
      valid: false,
      error: 'CRITICAL: GUEST_TOKEN_SECRET is set to an insecure default or placeholder.',
    };
  }

  return { valid: true };
}

/**
 * Retrieves the verified active guest token signing secret.
 * Fails closed immediately if invalid or unconfigured.
 */
export function getActiveGuestTokenSecret(): string {
  const config = validateGuestTokenConfig();
  if (!config.valid) {
    throw new Error(config.error);
  }
  return process.env.GUEST_TOKEN_SECRET!.trim();
}

/**
 * Retrieves candidate secrets for verification keyring (active secret + valid fallback secrets).
 */
export function getVerificationKeyring(): string[] {
  const active = getActiveGuestTokenSecret();
  const rawFallbacks = (process.env.GUEST_TOKEN_PREVIOUS_SECRETS || process.env.GUEST_TOKEN_FALLBACK_SECRETS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= MIN_SECRET_LENGTH);

  return [active, ...rawFallbacks];
}

export interface VerifiedGuest {
  guestId: string;
  token: string;
  isNew: boolean;
}

/**
 * Generate a server-signed guest token with HMAC-SHA256 using the active dedicated secret.
 */
export function generateGuestToken(guestId?: string): { guestId: string; token: string } {
  const secret = getActiveGuestTokenSecret();
  const id = guestId || `guest_${crypto.randomUUID()}`;
  const hmac = crypto.createHmac('sha256', secret).update(id).digest('hex');
  const token = `${id}.${hmac}`;
  return { guestId: id, token };
}

/**
 * Cryptographically verify a guest token against server secret keyring.
 * Supports zero-downtime secret rotation by checking active secret first, then fallback secrets.
 */
export function verifyGuestToken(token: string | null | undefined): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [guestId, providedHmac] = parts;
  if (!guestId.startsWith('guest_') || !providedHmac) return null;

  let candidateSecrets: string[];
  try {
    candidateSecrets = getVerificationKeyring();
  } catch {
    // If configuration is invalid, fail closed
    return null;
  }

  for (const secret of candidateSecrets) {
    const expectedHmac = crypto.createHmac('sha256', secret).update(guestId).digest('hex');
    const providedBuffer = Buffer.from(providedHmac);
    const expectedBuffer = Buffer.from(expectedHmac);

    if (
      providedBuffer.length === expectedBuffer.length &&
      crypto.timingSafeEqual(providedBuffer, expectedBuffer)
    ) {
      return guestId;
    }
  }

  return null;
}

/**
 * Resolves or creates a server-trusted guest identity from request cookies or header.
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
