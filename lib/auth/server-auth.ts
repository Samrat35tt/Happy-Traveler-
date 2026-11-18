import { createClient as createSupabaseClient, type User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import fs from "fs";
import path from "path";
import { createClient as createCookieClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export interface AuthenticatedContext {
  user: User | null;
  supabase: ReturnType<typeof createCookieClient>;
}

/**
 * Checks whether an authenticated user is suspended by platform administration.
 * Validates both durable disk profile store and Supabase database.
 */
export async function isUserSuspended(userId: string): Promise<boolean> {
  if (!userId) return false;

  // 1. Check durable disk profile
  try {
    const diskPath = path.join(process.cwd(), "data", "user-profiles.json");
    if (fs.existsSync(diskPath)) {
      const content = JSON.parse(fs.readFileSync(diskPath, "utf-8"));
      if (content && content[userId]) {
        const p = content[userId];
        if (p.is_suspended === true || p.isSuspended === true || p.status === "Suspended") {
          return true;
        }
      }
    }
  } catch (err) {
    // ignore disk read errors
  }

  // 2. Check Supabase profiles table
  try {
    const adminClient = createAdminClient();
    const { data } = await adminClient
      .from("profiles")
      .select("is_suspended")
      .eq("id", userId)
      .maybeSingle();
    if (data && data.is_suspended === true) {
      return true;
    }
  } catch (err) {
    // ignore DB read errors
  }

  return false;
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
