/**
 * Automated IP Blacklist & Threat Jail System
 * Automatically bans abusive IPs that exceed rate limits repeatedly,
 * or attempt SQL injection / Prompt Injection attacks.
 */

interface BlacklistRecord {
  bannedUntil: number;
  reason: string;
  violationCount: number;
}

// In-memory threat jail store
const blacklistedIps = new Map<string, BlacklistRecord>();

// Pre-seeded list of known malicious test IPs/ranges if needed
const PERMANENT_BLACKLIST = new Set<string>([
  // Can be populated from env or database
]);

/**
 * Checks whether an IP is currently blacklisted.
 */
export function isIpBlacklisted(ip: string): { blacklisted: boolean; reason?: string; remainingMinutes?: number } {
  const cleanIp = ip.trim();

  if (PERMANENT_BLACKLIST.has(cleanIp)) {
    return {
      blacklisted: true,
      reason: 'IP permanently blocked due to severe security violations.',
      remainingMinutes: 999999,
    };
  }

  const record = blacklistedIps.get(cleanIp);
  if (!record) {
    return { blacklisted: false };
  }

  const now = Date.now();
  if (now > record.bannedUntil) {
    // Ban expired -> release from jail
    blacklistedIps.delete(cleanIp);
    return { blacklisted: false };
  }

  const remainingMinutes = Math.ceil((record.bannedUntil - now) / 60000);
  return {
    blacklisted: true,
    reason: record.reason,
    remainingMinutes,
  };
}

/**
 * Blacklists an IP address for a specified duration (default: 60 minutes).
 */
export function blacklistIp(
  ip: string,
  reason: string,
  durationMinutes: number = 60
): { bannedUntil: Date; reason: string } {
  const cleanIp = ip.trim();
  const existing = blacklistedIps.get(cleanIp);
  const violationCount = (existing?.violationCount || 0) + 1;

  // Escalating ban: 1st time = duration, 2nd time = 4x duration, 3rd time = 24 hours
  const multiplier = violationCount === 1 ? 1 : violationCount === 2 ? 4 : 24;
  const effectiveMinutes = durationMinutes * multiplier;
  const bannedUntilMs = Date.now() + effectiveMinutes * 60000;

  blacklistedIps.set(cleanIp, {
    bannedUntil: bannedUntilMs,
    reason: `${reason} (Violation #${violationCount})`,
    violationCount,
  });

  return {
    bannedUntil: new Date(bannedUntilMs),
    reason,
  };
}

/**
 * Manually unbans an IP (Admin action)
 */
export function unbanIp(ip: string): boolean {
  return blacklistedIps.delete(ip.trim());
}

/**
 * Get all currently blacklisted IPs (for Admin Portal view)
 */
export function getActiveBlacklist() {
  const now = Date.now();
  const list: Array<{ ip: string; reason: string; remainingMinutes: number; violationCount: number }> = [];

  blacklistedIps.forEach((record, ip) => {
    if (now <= record.bannedUntil) {
      list.push({
        ip,
        reason: record.reason,
        remainingMinutes: Math.ceil((record.bannedUntil - now) / 60000),
        violationCount: record.violationCount,
      });
    }
  });

  return list;
}
