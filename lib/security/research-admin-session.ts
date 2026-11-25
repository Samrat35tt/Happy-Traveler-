import { createHmac, timingSafeEqual } from 'node:crypto';

export interface ResearchAdminSession {
  email: string;
  role: 'super_admin';
  expiresAt: number;
}

const SESSION_TTL_SECONDS = 60 * 60 * 8;

function signingSecret(): string | null {
  // Session signing must use a dedicated secret, not the administrator's
  // login password. Configure ADMIN_SESSION_SECRET independently.
  const secret = process.env.ADMIN_SESSION_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

function signatureFor(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createResearchAdminSession(email: string): string | null {
  const secret = signingSecret();
  if (!secret || !email.trim()) return null;

  const payload: ResearchAdminSession = {
    email: email.trim().toLowerCase(),
    role: 'super_admin',
    expiresAt: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `v1.${encoded}.${signatureFor(encoded, secret)}`;
}

export function verifyResearchAdminSession(token: string | undefined | null): ResearchAdminSession | null {
  if (!token) return null;
  const secret = signingSecret();
  if (!secret) return null;

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;

  const expected = Buffer.from(signatureFor(parts[1], secret));
  const actual = Buffer.from(parts[2]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as ResearchAdminSession;
    if (payload.role !== 'super_admin' || typeof payload.email !== 'string' ||
        typeof payload.expiresAt !== 'number' || payload.expiresAt <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export const RESEARCH_ADMIN_SESSION_TTL_SECONDS = SESSION_TTL_SECONDS;
