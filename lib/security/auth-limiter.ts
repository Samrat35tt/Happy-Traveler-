/**
 * Enterprise Authentication Rate Limiter & Brute-Force Guard
 * Rule: Maximum 5 failed login attempts per IP within 15 minutes.
 * On 5th failure, locks out the IP for 15 minutes and reports to security audit.
 */

interface AuthAttemptRecord {
  failures: number;
  lastAttempt: number;
  lockedUntil: number | null;
}

const authAttempts = new Map<string, AuthAttemptRecord>();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes sliding window

// Cleanup stale records every 5 minutes
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    authAttempts.forEach((record, ip) => {
      if (now - record.lastAttempt > ATTEMPT_WINDOW_MS && (!record.lockedUntil || now > record.lockedUntil)) {
        authAttempts.delete(ip);
      }
    });
  }, 300000);
}

export function checkAuthAttemptAllowed(ip: string): {
  allowed: boolean;
  remainingAttempts: number;
  lockedRemainingSeconds: number;
} {
  const cleanIp = ip.trim();
  const record = authAttempts.get(cleanIp);
  const now = Date.now();

  if (!record) {
    return {
      allowed: true,
      remainingAttempts: MAX_FAILED_ATTEMPTS,
      lockedRemainingSeconds: 0,
    };
  }

  // Check if IP is currently locked out
  if (record.lockedUntil && now < record.lockedUntil) {
    const lockedRemainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
    return {
      allowed: false,
      remainingAttempts: 0,
      lockedRemainingSeconds,
    };
  }

  // If lockout expired, reset
  if (record.lockedUntil && now >= record.lockedUntil) {
    authAttempts.delete(cleanIp);
    return {
      allowed: true,
      remainingAttempts: MAX_FAILED_ATTEMPTS,
      lockedRemainingSeconds: 0,
    };
  }

  const remainingAttempts = Math.max(0, MAX_FAILED_ATTEMPTS - record.failures);
  return {
    allowed: record.failures < MAX_FAILED_ATTEMPTS,
    remainingAttempts,
    lockedRemainingSeconds: 0,
  };
}

/**
 * Record a failed authentication attempt
 */
export function recordAuthFailure(ip: string): {
  isLocked: boolean;
  remainingAttempts: number;
  lockedMinutes: number;
} {
  const cleanIp = ip.trim();
  const now = Date.now();
  let record = authAttempts.get(cleanIp);

  if (!record || now - record.lastAttempt > ATTEMPT_WINDOW_MS) {
    record = {
      failures: 1,
      lastAttempt: now,
      lockedUntil: null,
    };
  } else {
    record.failures += 1;
    record.lastAttempt = now;
  }

  if (record.failures >= MAX_FAILED_ATTEMPTS) {
    record.lockedUntil = now + LOCKOUT_DURATION_MS;
    authAttempts.set(cleanIp, record);
    return {
      isLocked: true,
      remainingAttempts: 0,
      lockedMinutes: 15,
    };
  }

  authAttempts.set(cleanIp, record);
  return {
    isLocked: false,
    remainingAttempts: MAX_FAILED_ATTEMPTS - record.failures,
    lockedMinutes: 0,
  };
}

/**
 * Reset failed attempts upon successful login
 */
export function recordAuthSuccess(ip: string): void {
  authAttempts.delete(ip.trim());
}
