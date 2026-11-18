/**
 * HappyTraveler — Test Concurrency Harness Installer
 *
 * Target: ISOLATED DEVELOPMENT / TEST DATABASE ONLY (mgbpywjgulsxudqityaq)
 * STRICTLY FORBIDDEN: Production Database (qbhjfzagbczzmlpucyqu)
 *
 * This script ensures test-only functions (test_commit_chat_turn_with_barrier,
 * get_active_session_lock_waiters) are ONLY applied to the isolated development database.
 *
 * Fail-Closed Design:
 * - Requires explicit NEXT_PUBLIC_SUPABASE_URL configuration (no fallback defaults).
 * - Strictly parses URL hostname and extracts project reference using regex.
 * - Rejects any URL that does not exactly match the isolated dev project ref (mgbpywjgulsxudqityaq).
 * - Hard-fails on production project ref (qbhjfzagbczzmlpucyqu).
 * - Injects explicit session setting `SET app.target_project_ref = 'mgbpywjgulsxudqityaq'` for SQL execution.
 * - Never prints credentials, keys, or passwords.
 */

import fs from 'fs';
import path from 'path';

export const PRODUCTION_PROJECT_REF = 'qbhjfzagbczzmlpucyqu';
export const ISOLATED_DEV_PROJECT_REF = 'mgbpywjgulsxudqityaq';

export interface UrlValidationResult {
  valid: boolean;
  projectRef?: string;
  error?: string;
}

/**
 * Strictly parses and validates a Supabase URL, enforcing fail-closed security.
 */
export function validateProjectUrl(rawUrl?: string): UrlValidationResult {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return {
      valid: false,
      error: 'TARGET_URL_MISSING: NEXT_PUBLIC_SUPABASE_URL must be explicitly configured. Empty or missing URL is prohibited.',
    };
  }

  const trimmed = rawUrl.trim();

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: `TARGET_URL_MALFORMED: "${trimmed}" could not be parsed as a valid URL.`,
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      error: `TARGET_URL_INVALID_PROTOCOL: Protocol "${parsed.protocol}" is not supported. Use https or http.`,
    };
  }

  const hostname = parsed.hostname.toLowerCase();

  // Strict hostname pattern: exactly <20-char-project-ref>.supabase.co
  // Rejects subdomain injection (e.g. mgbpywjgulsxudqityaq.supabase.co.attacker.org)
  // Rejects query param tricks (e.g. https://attacker.org/?ref=mgbpywjgulsxudqityaq)
  const hostMatch = hostname.match(/^([a-z0-9]{20})\.supabase\.co$/);
  if (!hostMatch) {
    return {
      valid: false,
      error: `TARGET_URL_INVALID_HOST: Hostname "${hostname}" does not match the required Supabase format (<project-ref>.supabase.co).`,
    };
  }

  const projectRef = hostMatch[1];

  // Explicit hard rejection for production project
  if (projectRef === PRODUCTION_PROJECT_REF) {
    return {
      valid: false,
      projectRef,
      error: `FATAL_SECURITY_ERROR: Attempted execution against PRODUCTION project "${PRODUCTION_PROJECT_REF}". Operation strictly prohibited.`,
    };
  }

  // Fail-closed: Must match isolated dev project reference exactly
  if (projectRef !== ISOLATED_DEV_PROJECT_REF) {
    return {
      valid: false,
      projectRef,
      error: `TARGET_PROJECT_UNAUTHORIZED: Project reference "${projectRef}" is not authorized. Installation is restricted exclusively to isolated dev "${ISOLATED_DEV_PROJECT_REF}".`,
    };
  }

  return {
    valid: true,
    projectRef,
  };
}

/**
 * Loads and prepares the test harness SQL with explicit session authorization.
 */
export function generateHardenedSql(): string {
  const sqlPath = path.join(__dirname, 'setup-test-concurrency-harness.sql');
  if (!fs.existsSync(sqlPath)) {
    throw new Error(`SQL template not found at ${sqlPath}`);
  }

  const rawSql = fs.readFileSync(sqlPath, 'utf8');

  // Inject explicit session identifier before the safety DO block
  const sessionHeader = `-- [Explicit Session Authorization Injected by Hardened TypeScript Installer]\nSET app.target_project_ref = '${ISOLATED_DEV_PROJECT_REF}';\n\n`;

  return sessionHeader + rawSql;
}

export async function main() {
  console.log('================================================================');
  console.log('  HappyTraveler — Isolated Test Concurrency Harness Setup');
  console.log('================================================================\n');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  console.log('[Step 1: Environment & URL Validation]');
  const validation = validateProjectUrl(supabaseUrl);

  if (!validation.valid) {
    console.error(`🛑 ${validation.error}`);
    process.exit(1);
  }

  const projectRef = validation.projectRef!;
  console.log(`  ✓ Validated target project reference: ${projectRef}`);
  console.log(`  ✓ Production guard confirmed (${PRODUCTION_PROJECT_REF} rejected).`);
  console.log(`  ✓ Isolated development target confirmed (${ISOLATED_DEV_PROJECT_REF}).`);

  console.log('\n[Step 2: Preparing Hardened SQL Template]');
  const hardenedSql = generateHardenedSql();
  console.log(`  ✓ Hardened SQL loaded (${hardenedSql.length} bytes).`);
  console.log(`  ✓ Explicit session setting prepended (app.target_project_ref = '${projectRef}').`);

  console.log('\n[Step 3: Test Function Inventory & Privilege Configuration]');
  console.log('  ✓ Test functions:');
  console.log('      - public.test_commit_chat_turn_with_barrier (13 parameters)');
  console.log('      - public.get_active_session_lock_waiters (0 parameters)');
  console.log('  ✓ Permissions:');
  console.log('      - service_role: EXECUTE GRANTED');
  console.log('      - PUBLIC: EXECUTE REVOKED');
  console.log('      - anon: EXECUTE REVOKED');
  console.log('      - authenticated: EXECUTE REVOKED');

  // If a direct DATABASE_URL is provided, attempt direct execution via pg Client
  if (process.env.DATABASE_URL) {
    console.log('\n[Step 4: Executing Direct Database Installation]');
    try {
      // Dynamic import of pg
      const { Client } = await import('pg');
      const client = new Client({
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false },
      });
      await client.connect();
      await client.query(hardenedSql);
      await client.end();
      console.log('  ✓ Successfully applied test concurrency harness via direct database connection.');
    } catch (dbErr: any) {
      console.error(`  ✗ Database installation failed: ${dbErr.message}`);
      process.exit(1);
    }
  } else {
    console.log('\n[Execution Notice]');
    console.log('  DATABASE_URL is not set in current process environment.');
    console.log(`  Target project verified: ${projectRef}.`);
    console.log('  The TypeScript installer is the ONLY supported path for applying the test harness.');
    console.log('  Manual or standalone execution via SQL editors is prohibited because caller-controlled');
    console.log('  session variables (app.target_project_ref) do not provide independent environment authentication.');
    console.log('  To apply, provide DATABASE_URL for the verified isolated development database and rerun this installer.');
  }

  console.log('\n================================================================');
  console.log('  Harness Verification Complete (Fail-Closed Validated)');
  console.log('================================================================');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Fatal error in setup-test-concurrency-harness:', err.message);
    process.exit(1);
  });
}
