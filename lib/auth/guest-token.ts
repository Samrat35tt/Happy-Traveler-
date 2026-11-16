/**
 * HappyTraveler — Server-Trusted Guest Identity & Token Keyring (APP-02)
 *
 * Requirements (Gate 1 Remediation):
 * 1. Dedicated, high-entropy signing secret (GUEST_TOKEN_SECRET >= 32 characters / 256 bits).
 * 2. Cryptographic Shannon entropy validation (rate >= 3.0 bits/char, distinct chars >= 12, total >= 96 bits).
 * 3. Zero fallback to hardcoded strings or LOG_HASH_SALT.
 * 4. Fails closed when secret is missing, empty, low-entropy, or placeholder.
 * 5. Keyring secret rotation via GUEST_TOKEN_PREVIOUS_SECRETS.
 * 6. Startup/early configuration validation executing before requests are served.
 * 7. Never outputs or exposes secret values in logs or exception messages.
 */

import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';

const GUEST_COOKIE_NAME = 'happytraveler_guest_token';
export const MIN_SECRET_LENGTH = 32;
export const MIN_DISTINCT_CHARS = 12;
export const MIN_SHANNON_ENTROPY_RATE = 3.0; // Bits per character

/**
 * Calculates the Shannon entropy of a string (in bits per character).
 */
export function calculateShannonEntropy(str: string): number {
  if (!str || str.length === 0) return 0;
  const len = str.length;
  const freq: Record<string, number> = {};
  for (let i = 0; i < len; i++) {
    const char = str[i];
    freq[char] = (freq[char] || 0) + 1;
  }
  let entropy = 0;
  for (const char in freq) {
    const p = freq[char] / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Generates a cryptographically secure, high-entropy guest token signing secret.
 * Uses the OS cryptographically secure pseudorandom number generator (CSPRNG).
 * Produces 64 hexadecimal characters representing 256 bits of true cryptographic entropy.
 */
export function generateCryptographicSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Validates the active guest token signing configuration.
 * Enforces cryptographic Shannon entropy, character diversity, and minimum length.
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

  // Cryptographic entropy validation: Distinct character diversity
  const uniqueChars = new Set(trimmed);
  if (uniqueChars.size < MIN_DISTINCT_CHARS) {
    return {
      valid: false,
      error: `CRITICAL: GUEST_TOKEN_SECRET lacks character diversity (found ${uniqueChars.size} unique characters, minimum required is ${MIN_DISTINCT_CHARS}). Low entropy strings are rejected.`,
    };
  }

  // Cryptographic entropy validation: Shannon entropy rate
  const entropyRate = calculateShannonEntropy(trimmed);
  if (entropyRate < MIN_SHANNON_ENTROPY_RATE) {
    return {
      valid: false,
      error: `CRITICAL: GUEST_TOKEN_SECRET has insufficient Shannon entropy (${entropyRate.toFixed(2)} bits/char, minimum required is ${MIN_SHANNON_ENTROPY_RATE} bits/char). Use generateCryptographicSecret() or crypto.randomBytes(32).toString('hex').`,
    };
  }

  // Reject obvious repeating patterns (e.g., 5 identical characters in a row)
  if (/(.)\1{4,}/.test(trimmed)) {
    return {
      valid: false,
      error: 'CRITICAL: GUEST_TOKEN_SECRET contains repeating character sequences. Cryptographically random secret required.',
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
    .filter((s) => s.length >= MIN_SECRET_LENGTH && calculateShannonEntropy(s) >= MIN_SHANNON_ENTROPY_RATE);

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
 * Returns guestId if signature is valid against current or previous secrets; null otherwise.
 */
export function verifyGuestToken(tokenString?: string | null): string | null {
  if (!tokenString || typeof tokenString !== 'string') {
    return null;
  }

  const parts = tokenString.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [guestId, providedHmac] = parts;
  if (!guestId || !providedHmac || !guestId.startsWith('guest_')) {
    return null;
  }

  let keyring: string[];
  try {
    keyring = getVerificationKeyring();
  } catch (err: any) {
    console.error('[GUEST AUTH CONFIG ERROR] Keyring retrieval failed:', err.message);
    return null;
  }

  for (const candidateSecret of keyring) {
    try {
      const expectedHmac = crypto
        .createHmac('sha256', candidateSecret)
        .update(guestId)
        .digest('hex');

      const expectedBuf = Buffer.from(expectedHmac, 'utf8');
      const providedBuf = Buffer.from(providedHmac, 'utf8');

      if (expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf)) {
        return guestId;
      }
    } catch {
      // Continue to next keyring secret
    }
  }

  return null;
}

/**
 * Resolves or establishes guest identity from NextRequest cookies.
 */
export function resolveOrCreateGuestSession(req: NextRequest): VerifiedGuest {
  const cookieValue = req.cookies.get(GUEST_COOKIE_NAME)?.value;
  const verifiedId = verifyGuestToken(cookieValue);

  if (verifiedId && cookieValue) {
    return {
      guestId: verifiedId,
      token: cookieValue,
      isNew: false,
    };
  }

  const newGuest = generateGuestToken();
  return {
    guestId: newGuest.guestId,
    token: newGuest.token,
    isNew: true,
  };
}

export const resolveServerTrustedGuest = resolveOrCreateGuestSession;

/**
 * Attaches guest token cookie to an outgoing NextResponse.
 */
export function attachGuestCookie(res: NextResponse, token: string): void {
  res.cookies.set({
    name: GUEST_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7, // 7 days TTL
  });
}
