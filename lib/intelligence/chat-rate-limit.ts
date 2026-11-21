import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';

export interface ChatRateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  resetInMs: number;
}

let adminClient: ReturnType<typeof createAdminClient> | null = null;

function getAdminClient() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Shared chat rate-limit store is unavailable: SUPABASE_SERVICE_ROLE_KEY is not configured.');
  }
  if (!adminClient) adminClient = createAdminClient();
  return adminClient;
}

/**
 * Atomically enforces 30 requests per rolling 10-second window in PostgreSQL.
 * Errors are intentionally propagated so callers fail closed with HTTP 503,
 * rather than misreporting a database outage as an ordinary HTTP 429.
 */
export async function consumeChatRateLimit(key: string): Promise<ChatRateLimitResult> {
  const { data, error } = await getAdminClient().rpc('consume_chat_rate_limit', {
    p_key: key,
    p_limit: 30,
    p_window_ms: 10000,
  });

  if (error) {
    throw new Error(`Shared chat rate-limit RPC failed: ${error.message}`);
  }

  if (!data || typeof data !== 'object' || typeof data.allowed !== 'boolean') {
    throw new Error('Shared chat rate-limit RPC returned an invalid response.');
  }

  return {
    allowed: data.allowed,
    count: Number(data.count) || 0,
    remaining: Number(data.remaining) || 0,
    resetInMs: Math.max(1, Number(data.reset_in_ms) || 10000),
  };
}

export async function verifyChatRateLimitStore(): Promise<{ ready: boolean; error?: string }> {
  try {
    const { data, error } = await getAdminClient().rpc('chat_rate_limit_store_health');
    if (error || data !== true) {
      return { ready: false, error: error?.message || 'Chat rate-limit database function is not ready.' };
    }
    return { ready: true };
  } catch (error) {
    return {
      ready: false,
      error: error instanceof Error ? error.message : 'Chat rate-limit store is unavailable.',
    };
  }
}
