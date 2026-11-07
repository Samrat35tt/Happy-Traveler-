/**
 * Production Environment Configuration & Secret Validator
 * Enforces mandatory secrets at boot time and prevents execution
 * with insecure default credentials or missing infrastructure keys.
 */

export interface ValidatedEnvironment {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  openaiApiKey: string;
  openaiModel: string;
  siteUrl: string;
  logHashSalt: string;
  nodeEnv: 'development' | 'production' | 'test';
}

export function validateEnvironment(): ValidatedEnvironment {
  const nodeEnv = (process.env.NODE_ENV || 'development') as 'development' | 'production' | 'test';
  const isProduction = nodeEnv === 'production';

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const openaiApiKey = process.env.OPENAI_API_KEY;
  const openaiModel = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://happy-traveler.onrender.com';
  const logHashSalt = process.env.LOG_HASH_SALT;

  const missingSecrets: string[] = [];

  if (!supabaseUrl || supabaseUrl.includes('placeholder')) {
    missingSecrets.push('NEXT_PUBLIC_SUPABASE_URL');
  }
  if (!supabaseAnonKey || supabaseAnonKey.includes('placeholder')) {
    missingSecrets.push('NEXT_PUBLIC_SUPABASE_ANON_KEY');
  }
  if (!supabaseServiceRoleKey || supabaseServiceRoleKey.includes('placeholder')) {
    missingSecrets.push('SUPABASE_SERVICE_ROLE_KEY');
  }
  if (!openaiApiKey || openaiApiKey.includes('placeholder')) {
    missingSecrets.push('OPENAI_API_KEY');
  }

  // In production, LOG_HASH_SALT is strictly mandatory to prevent un-salted IP hashes
  if (isProduction && (!logHashSalt || logHashSalt.length < 32)) {
    missingSecrets.push('LOG_HASH_SALT (must be at least 32 characters in production)');
  }

  // Prevent hardcoded default credentials in production
  if (isProduction && process.env.ADMIN_PASSWORD === 'SuperAdmin2026!Happy') {
    throw new Error(
      '[FATAL SECURITY CONFIGURATION] Insecure default ADMIN_PASSWORD detected in production. ' +
      'A high-entropy secret must be configured in Render dashboard.'
    );
  }

  if (missingSecrets.length > 0 && isProduction) {
    throw new Error(
      `[FATAL CONFIGURATION ERROR] Missing mandatory production secrets: ${missingSecrets.join(', ')}. ` +
      'Process terminated to prevent running in an insecure state.'
    );
  }

  return {
    supabaseUrl: supabaseUrl || '',
    supabaseAnonKey: supabaseAnonKey || '',
    supabaseServiceRoleKey: supabaseServiceRoleKey || '',
    openaiApiKey: openaiApiKey || '',
    openaiModel,
    siteUrl,
    logHashSalt: logHashSalt || 'dev-fallback-salt-only-for-local-testing-purposes-only',
    nodeEnv,
  };
}
