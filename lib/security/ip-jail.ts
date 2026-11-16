/**
 * Automated IP Blacklist & Threat Jail System (APP-01)
 * Automatically bans abusive IPs that exceed rate limits repeatedly,
 * or attempt SQL injection / Prompt Injection attacks.
 *
 * Supports both process-local memory store and pluggable shared multi-instance stores.
 */

export interface BlacklistRecord {
  bannedUntil: number;
  reason: string;
  violationCount: number;
}

export interface SharedBlacklistStore {
  isBlacklisted(ip: string): Promise<{ blacklisted: boolean; reason?: string; remainingMinutes?: number }> | { blacklisted: boolean; reason?: string; remainingMinutes?: number };
  blacklist(ip: string, reason: string, durationMinutes: number): Promise<{ bannedUntil: Date; reason: string }> | { bannedUntil: Date; reason: string };
  unban(ip: string): Promise<boolean> | boolean;
}

// In-memory threat jail store
const blacklistedIps = new Map<string, BlacklistRecord>();
let activeSharedBlacklistStore: SharedBlacklistStore | null = null;

// Pre-seeded list of known malicious test IPs/ranges if needed
const PERMANENT_BLACKLIST = new Set<string>([
  // Can be populated from env or database
]);

export function setSharedBlacklistStore(store: SharedBlacklistStore | null): void {
  activeSharedBlacklistStore = store;
}

export function getSharedBlacklistStore(): SharedBlacklistStore | null {
  return activeSharedBlacklistStore;
}

export function clearBlacklistMemoryStore(): void {
  blacklistedIps.clear();
}

/**
 * Checks whether an IP is currently blacklisted.
 */
export function isIpBlacklisted(ip: string): { blacklisted: boolean; reason?: string; remainingMinutes?: number } {
  const cleanIp = ip.trim();

  if (activeSharedBlacklistStore) {
    const res = activeSharedBlacklistStore.isBlacklisted(cleanIp);
    if (res && !(res as any).then) {
      return res as { blacklisted: boolean; reason?: string; remainingMinutes?: number };
    }
  }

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
 * Async version for shared multi-instance store checking.
 */
export async function isIpBlacklistedShared(ip: string): Promise<{ blacklisted: boolean; reason?: string; remainingMinutes?: number }> {
  const cleanIp = ip.trim();

  if (activeSharedBlacklistStore) {
    return await activeSharedBlacklistStore.isBlacklisted(cleanIp);
  }

  return isIpBlacklisted(cleanIp);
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

  if (activeSharedBlacklistStore) {
    const res = activeSharedBlacklistStore.blacklist(cleanIp, reason, durationMinutes);
    if (res && !(res as any).then) {
      return res as { bannedUntil: Date; reason: string };
    }
  }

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
 * Async version for shared multi-instance blacklisting.
 */
export async function blacklistIpShared(
  ip: string,
  reason: string,
  durationMinutes: number = 60
): Promise<{ bannedUntil: Date; reason: string }> {
  const cleanIp = ip.trim();

  if (activeSharedBlacklistStore) {
    return await activeSharedBlacklistStore.blacklist(cleanIp, reason, durationMinutes);
  }

  return blacklistIp(cleanIp, reason, durationMinutes);
}

/**
 * Manually unbans an IP (Admin action)
 */
export function unbanIp(ip: string): boolean {
  if (activeSharedBlacklistStore) {
    activeSharedBlacklistStore.unban(ip.trim());
  }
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
