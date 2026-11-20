import fs from 'fs';
import path from 'path';
import { createAdminClient } from '@/lib/supabase/admin';

export interface AccountDeletionRecord {
  id: string;
  userId: string;
  userEmail?: string | null;
  userName?: string | null;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'CANCELLED';
  reason?: string | null;
  requestedAt: string;
  scheduledFor: string;
  daysRemaining?: number;
  completedAt?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: 'USER' | 'ADMIN' | null;
}

const DELETION_REQUESTS_FILE = path.join(process.cwd(), 'data', 'account-deletion-requests.json');

/**
 * Loads all deletion requests from persistent disk storage.
 */
export function loadDeletionRequests(): Record<string, AccountDeletionRecord> {
  try {
    if (fs.existsSync(DELETION_REQUESTS_FILE)) {
      const raw = fs.readFileSync(DELETION_REQUESTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[DeletionService] Failed to load deletion requests file:', err);
  }
  return {};
}

/**
 * Saves deletion requests to persistent disk storage.
 */
export function saveDeletionRequests(records: Record<string, AccountDeletionRecord>): void {
  try {
    const dir = path.dirname(DELETION_REQUESTS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(DELETION_REQUESTS_FILE, JSON.stringify(records, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[DeletionService] Failed to save deletion requests file:', err);
  }
}

/**
 * Calculates remaining days until scheduled purge date.
 */
export function calculateDaysRemaining(scheduledFor: string): number {
  const diffMs = new Date(scheduledFor).getTime() - Date.now();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / (24 * 60 * 60 * 1000));
}

/**
 * Returns the active pending deletion request for a user, or null if none.
 */
export function getActiveDeletionRequest(userId: string): AccountDeletionRecord | null {
  if (!userId) return null;
  const store = loadDeletionRequests();
  for (const record of Object.values(store)) {
    if (record.userId === userId && record.status === 'PENDING') {
      const days = calculateDaysRemaining(record.scheduledFor);
      return {
        ...record,
        daysRemaining: days,
      };
    }
  }
  return null;
}

/**
 * Returns all active pending deletion requests as a map of userId -> AccountDeletionRecord.
 */
export function getAllActiveDeletionRequests(): Record<string, AccountDeletionRecord> {
  const store = loadDeletionRequests();
  const active: Record<string, AccountDeletionRecord> = {};
  for (const record of Object.values(store)) {
    if (record.status === 'PENDING') {
      active[record.userId] = {
        ...record,
        daysRemaining: calculateDaysRemaining(record.scheduledFor),
      };
    }
  }
  return active;
}

/**
 * Initiates an account deletion request with a guaranteed 30-day grace period.
 */
export async function requestUserAccountDeletion(
  userId: string,
  reason?: string,
  userEmail?: string,
  userName?: string
): Promise<AccountDeletionRecord> {
  if (!userId) throw new Error('userId is required to request account deletion.');

  const store = loadDeletionRequests();

  // If a pending request already exists, return it with updated days
  for (const record of Object.values(store)) {
    if (record.userId === userId && record.status === 'PENDING') {
      return {
        ...record,
        daysRemaining: calculateDaysRemaining(record.scheduledFor),
      };
    }
  }

  const now = new Date();
  const scheduledDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30-day grace period
  const reqId = `del_${Date.now()}_${userId.slice(0, 8)}`;

  const newRecord: AccountDeletionRecord = {
    id: reqId,
    userId,
    userEmail: userEmail || null,
    userName: userName || null,
    status: 'PENDING',
    reason: reason?.trim() || null,
    requestedAt: now.toISOString(),
    scheduledFor: scheduledDate.toISOString(),
    daysRemaining: 30,
  };

  store[reqId] = newRecord;
  saveDeletionRequests(store);

  // 1. Sync status to durable disk user-profiles.json
  try {
    const diskPath = path.join(process.cwd(), 'data', 'user-profiles.json');
    if (fs.existsSync(diskPath)) {
      const content = JSON.parse(fs.readFileSync(diskPath, 'utf-8'));
      if (content && typeof content === 'object') {
        content[userId] = {
          ...(content[userId] || {}),
          id: userId,
          accountStatus: 'DELETION_REQUESTED',
          deletionRequestId: reqId,
          deletionRequestedAt: newRecord.requestedAt,
          deletionScheduledFor: newRecord.scheduledFor,
          updatedAt: now.toISOString(),
        };
        fs.writeFileSync(diskPath, JSON.stringify(content, null, 2), 'utf-8');
      }
    }
  } catch (err) {
    console.warn('[DeletionService] Failed to update user-profiles.json for deletion request:', err);
  }

  // 2. Sync to Supabase Auth metadata and profiles table if reachable
  try {
    const admin = createAdminClient();
    const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');
    if (!isPlaceholder) {
      await admin.auth.admin.updateUserById(userId, {
        user_metadata: {
          accountStatus: 'DELETION_REQUESTED',
          deletionRequestId: reqId,
          deletionScheduledFor: newRecord.scheduledFor,
        },
      }).catch(() => {});

      await admin
        .from('profiles')
        .update({ account_status: 'DELETION_REQUESTED', updated_at: now.toISOString() })
        .eq('id', userId);
    }
  } catch (err) {
    // Non-fatal
  }

  return newRecord;
}

/**
 * Cancels an account deletion request during the 30-day grace period.
 * Can be performed by the user or an admin.
 */
export async function cancelUserAccountDeletion(
  userId: string,
  cancelledBy: 'USER' | 'ADMIN' = 'USER'
): Promise<{ success: boolean; message: string; record?: AccountDeletionRecord }> {
  if (!userId) return { success: false, message: 'userId is required' };

  const store = loadDeletionRequests();
  let cancelledRecord: AccountDeletionRecord | null = null;

  for (const [id, record] of Object.entries(store)) {
    if (record.userId === userId && record.status === 'PENDING') {
      record.status = 'CANCELLED';
      record.cancelledAt = new Date().toISOString();
      record.cancelledBy = cancelledBy;
      cancelledRecord = record;
      store[id] = record;
    }
  }

  if (cancelledRecord) {
    saveDeletionRequests(store);
  }

  // 1. Reset status in durable user-profiles.json
  try {
    const diskPath = path.join(process.cwd(), 'data', 'user-profiles.json');
    if (fs.existsSync(diskPath)) {
      const content = JSON.parse(fs.readFileSync(diskPath, 'utf-8'));
      if (content && typeof content === 'object' && content[userId]) {
        content[userId].accountStatus = 'ACTIVE';
        delete content[userId].deletionRequestId;
        delete content[userId].deletionRequestedAt;
        delete content[userId].deletionScheduledFor;
        content[userId].updatedAt = new Date().toISOString();
        fs.writeFileSync(diskPath, JSON.stringify(content, null, 2), 'utf-8');
      }
    }
  } catch (err) {
    console.warn('[DeletionService] Failed to reset user-profiles.json on cancel:', err);
  }

  // 2. Reset in Supabase Auth user_metadata and profiles table
  try {
    const admin = createAdminClient();
    const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');
    if (!isPlaceholder) {
      await admin.auth.admin.updateUserById(userId, {
        user_metadata: {
          accountStatus: 'ACTIVE',
          deletionRequestId: null,
          deletionScheduledFor: null,
        },
      }).catch(() => {});

      await admin
        .from('profiles')
        .update({ account_status: 'ACTIVE', updated_at: new Date().toISOString() })
        .eq('id', userId);
    }
  } catch (err) {
    // Non-fatal
  }

  return {
    success: true,
    message: `Account deletion request successfully stopped by ${cancelledBy.toLowerCase()}. Account reactivated.`,
    record: cancelledRecord || undefined,
  };
}

/**
 * Permanently purges a user from Supabase Auth, DB tables, and durable disk stores.
 */
export async function purgeUserPermanently(userId: string): Promise<{ success: boolean; error?: string }> {
  if (!userId) return { success: false, error: 'userId is required' };

  try {
    const admin = createAdminClient();
    const isPlaceholder = !process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL.includes('placeholder-project');

    // 1. Delete from Supabase Auth & Database Tables
    if (!isPlaceholder) {
      try {
        await admin.auth.admin.deleteUser(userId);
      } catch (authErr: any) {
        console.warn(`[PurgeUser] Auth deletion warning for ${userId}:`, authErr?.message || authErr);
      }

      try {
        await Promise.allSettled([
          admin.from('profiles').delete().eq('id', userId),
          admin.from('saved_hotels').delete().eq('user_id', userId),
          admin.from('trips').delete().eq('user_id', userId),
          admin.from('family_members').delete().eq('user_id', userId),
          admin.from('user_preferences').delete().eq('user_id', userId),
          admin.from('chat_messages').delete().eq('user_id', userId),
          admin.from('chat_sessions').delete().eq('user_id', userId),
        ]);
      } catch (dbErr: any) {
        console.warn(`[PurgeUser] DB tables deletion warning for ${userId}:`, dbErr?.message || dbErr);
      }
    }

    // 2. Clean up durable disk files
    const diskFiles = [
      'data/user-profiles.json',
      'data/user-family-members.json',
      'data/user-preferences.json',
      'data/user-saved-hotels.json',
      'data/user-trips.json',
    ];

    for (const relFile of diskFiles) {
      try {
        const filePath = path.join(process.cwd(), relFile);
        if (fs.existsSync(filePath)) {
          const fileData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
          if (fileData && typeof fileData === 'object' && fileData[userId]) {
            delete fileData[userId];
            fs.writeFileSync(filePath, JSON.stringify(fileData, null, 2), 'utf-8');
          }
        }
      } catch (fileErr) {
        console.warn(`[PurgeUser] Failed to clean ${relFile} for user ${userId}:`, fileErr);
      }
    }

    // 3. Update deletion requests store to mark completed
    const store = loadDeletionRequests();
    for (const [id, req] of Object.entries(store)) {
      if (req.userId === userId && req.status === 'PENDING') {
        req.status = 'COMPLETED';
        req.completedAt = new Date().toISOString();
        store[id] = req;
      }
    }
    saveDeletionRequests(store);

    return { success: true };
  } catch (err: any) {
    console.error(`[PurgeUser] Fatal purge error for ${userId}:`, err);
    return { success: false, error: err.message };
  }
}

/**
 * Automatically processes all scheduled deletions whose 30-day grace period has expired.
 * Requires NO manual action. Purges users automatically after 30 days.
 */
export async function processScheduledAccountDeletions(): Promise<{
  processed: number;
  purgedUserIds: string[];
}> {
  const store = loadDeletionRequests();
  const now = Date.now();
  const purgedUserIds: string[] = [];

  for (const [id, req] of Object.entries(store)) {
    if (req.status === 'PENDING') {
      const scheduledTime = new Date(req.scheduledFor).getTime();
      if (now >= scheduledTime) {
        console.log(`[AutoPurge] Grace period expired (30 days reached) for user ${req.userId}. Purging account.`);
        const result = await purgeUserPermanently(req.userId);
        if (result.success) {
          purgedUserIds.push(req.userId);
        }
      }
    }
  }

  return {
    processed: purgedUserIds.length,
    purgedUserIds,
  };
}
