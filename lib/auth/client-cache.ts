export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CACHE_KEYS = {
  SAVED_HOTELS: "happytraveler_saved_hotels_v1",
  TRIPS: "happytraveler_trips_v1",
  FAMILY_MEMBERS: "happytraveler_family_members_v1",
  USER_PROFILE: "happytraveler_user_profile_v1",
  CHAT_SESSIONS: "happytraveler_chat_sessions",
  USER_PREFERENCES: "happytraveler_user_preferences_v1",
  ACTIVE_SESSION_ID: "happytraveler_active_session_id",
} as const;

export const LEGACY_UNSCOPED_KEYS = [
  "happytraveler_saved_hotels_v1",
  "happytraveler_trips_v1",
  "happytraveler_family_members_v1",
  "happytraveler_user_profile_v1",
  "happytraveler_chat_sessions_v1",
  "happytraveler_user_preferences_v1",
] as const;

const SCOPED_PREFIXES = [
  "happytraveler_saved_hotels_v1_",
  "happytraveler_trips_v1_",
  "happytraveler_family_members_v1_",
  "happytraveler_user_profile_v1_",
  "happytraveler_chat_sessions_",
  "happytraveler_user_preferences_v1_",
  "happytraveler_active_session_id_",
] as const;

export function isValidUserUuid(userId?: string | null): userId is string {
  return Boolean(userId && UUID_REGEX.test(userId));
}

export function getUserScopedKey(
  baseKey: string,
  userId?: string | null
): string | null {
  if (!isValidUserUuid(userId)) {
    return null;
  }
  return `${baseKey}_${userId}`;
}

export function getStoredSessionUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("happytraveler_session_user");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidUserUuid(parsed?.id) ? parsed.id : null;
  } catch {
    return null;
  }
}

export function readUserScopedCache<T>(
  baseKey: string,
  userId?: string | null
): T | null {
  if (typeof window === "undefined") return null;
  const key = getUserScopedKey(baseKey, userId);
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeUserScopedCache(
  baseKey: string,
  userId: string | undefined | null,
  value: unknown
): void {
  if (typeof window === "undefined") return;
  const key = getUserScopedKey(baseKey, userId);
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function purgeLegacyUnscopedCaches(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of LEGACY_UNSCOPED_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage failures
  }
}

export function purgeOtherUserCaches(activeUserId: string): void {
  if (typeof window === "undefined") return;
  purgeLegacyUnscopedCaches();
  if (!isValidUserUuid(activeUserId)) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      for (const prefix of SCOPED_PREFIXES) {
        if (k.startsWith(prefix)) {
          const suffix = k.slice(prefix.length);
          if (suffix !== activeUserId) {
            keysToRemove.push(k);
          }
          break;
        }
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage failures
  }
}

export function purgeAllUserClientCaches(): void {
  if (typeof window === "undefined") return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith("happytraveler_") ||
        k.startsWith("sb-") ||
        k.includes("supabase")
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
    sessionStorage.clear();
  } catch {
    // Ignore storage failures
  }
}
