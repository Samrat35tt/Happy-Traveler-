import { createClient as createSupabaseClient, type User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { createClient as createCookieClient } from "@/lib/supabase/server";

export interface AuthenticatedContext {
  user: User | null;
  supabase: ReturnType<typeof createCookieClient>;
}

/**
 * Resolves the authenticated Supabase user strictly from verified session cookies
 * or a verified `Authorization: Bearer <jwt>` header.
 *
 * NEVER reads `x-user-id`, request body fields, or `'local-user'` fallbacks.
 */
export async function getAuthenticatedUser(
  req?: NextRequest | Request
): Promise<AuthenticatedContext> {
  const authHeader =
    req?.headers.get("authorization") || req?.headers.get("Authorization") || "";

  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder-project.supabase.co";
    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";

    const bearerClient = createSupabaseClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    if (!token) {
      return { user: null, supabase: bearerClient as unknown as ReturnType<typeof createCookieClient> };
    }

    const { data, error } = await bearerClient.auth.getUser(token);
    if (error || !data?.user) {
      return { user: null, supabase: bearerClient as unknown as ReturnType<typeof createCookieClient> };
    }

    return {
      user: data.user,
      supabase: bearerClient as unknown as ReturnType<typeof createCookieClient>,
    };
  }

  try {
    const supabase = createCookieClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    return { user: user ?? null, supabase };
  } catch {
    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder-project.supabase.co";
    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";
    const anonClient = createSupabaseClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return {
      user: null,
      supabase: anonClient as unknown as ReturnType<typeof createCookieClient>,
    };
  }
}
