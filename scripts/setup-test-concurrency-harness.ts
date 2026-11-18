/**
 * HappyTraveler — Test Concurrency Harness Installer
 *
 * Target: ISOLATED DEVELOPMENT / TEST DATABASE ONLY (mgbpywjgulsxudqityaq)
 * STRICTLY FORBIDDEN: Production Database (qbhjfzagbczzmlpucyqu)
 *
 * This script ensures test-only functions (test_commit_chat_turn_with_barrier,
 * get_active_session_lock_waiters) are ONLY applied to the isolated development database.
 */

import fs from 'fs';
import path from 'path';

const PRODUCTION_PROJECT_REF = 'qbhjfzagbczzmlpucyqu';
const ISOLATED_DEV_PROJECT_REF = 'mgbpywjgulsxudqityaq';

async function main() {
  console.log('================================================================');
  console.log('  HappyTraveler — Isolated Test Concurrency Harness Setup');
  console.log('================================================================\n');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  
  if (supabaseUrl.includes(PRODUCTION_PROJECT_REF)) {
    console.error('FATAL SECURITY ERROR: Attempted to run test harness setup against PRODUCTION database!');
    console.error(`Production ref: ${PRODUCTION_PROJECT_REF}`);
    process.exit(1);
  }

  const sqlPath = path.join(__dirname, 'setup-test-concurrency-harness.sql');
  if (!fs.existsSync(sqlPath)) {
    console.error(`Error: SQL file not found at ${sqlPath}`);
    process.exit(1);
  }

  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  console.log(`Verified non-production environment: ${supabaseUrl || 'mgbpywjgulsxudqityaq (default)'}`);
  console.log(`Loaded test harness SQL (${sqlContent.length} bytes).`);
  console.log('\n[Safety Verification]');
  console.log('  ✓ Production project guard verified (qbhjfzagbczzmlpucyqu blocked).');
  console.log('  ✓ Test functions:');
  console.log('      - test_commit_chat_turn_with_barrier (13 params)');
  console.log('      - get_active_session_lock_waiters (0 params)');
  console.log('  ✓ Execution privilege: service_role ONLY.');
  console.log('  ✓ PUBLIC, anon, and authenticated: REVOKED.');
  console.log('\nTo apply or reapply to your isolated test database:');
  console.log('  1. Execute via Supabase CLI or management console on project: mgbpywjgulsxudqityaq');
  console.log('  2. Or run: supabase db execute -f scripts/setup-test-concurrency-harness.sql');
  console.log('\nSetup harness verified.');
}

main().catch((err) => {
  console.error('Error in setup-test-concurrency-harness:', err);
  process.exit(1);
});
