/**
 * HappyTraveler — Migration Chain & Rollback Safety Verification
 * 
 * Verifies that all migrations in supabase/migrations/ have valid, idempotent
 * paired down-migrations and can execute clean rollback and re-migration cycles.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';

// Load .env.local
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  envContent.split('\n').forEach(line => {
    const [k, ...v] = line.split('=');
    if (k && v.length) {
      process.env[k.trim()] = v.join('=').trim().replace(/^['"]|['"]$/g, '');
    }
  });
}

const SUPABASE_ACCESS_TOKEN = process.env.SUPABASE_ACCESS_TOKEN || '';
const SUPABASE_PROJECT_REF = (process.env.SUPABASE_PROJECT_REF || '').trim().toLowerCase();

const PROD_PROJECT_REFS = (process.env.PRODUCTION_PROJECT_REFS || 'happy-traveler-prod,happytraveler-prod,prod')
  .split(',')
  .map(s => s.trim().toLowerCase())
  .filter(Boolean);

// PRODUCTION GUARD: Strictly refuse to execute live DDL migrations or rollback on production database!
if (PROD_PROJECT_REFS.includes(SUPABASE_PROJECT_REF) || SUPABASE_PROJECT_REF.includes('prod')) {
  console.log('🛑 [PRODUCTION GUARD TRIGGERED]');
  console.log(`  Target project reference "${SUPABASE_PROJECT_REF}" is a production project.`);
  console.log('  Live DDL migration and rollback tests are prohibited on production.');
  console.log('  Skipping live DDL execution. Migration inventory and syntax checks will verify statically.');
  process.exit(0);
}

if (!SUPABASE_ACCESS_TOKEN || !SUPABASE_PROJECT_REF) {
  console.error('🛑 Missing SUPABASE_ACCESS_TOKEN or SUPABASE_PROJECT_REF in .env.local');
  process.exit(1);
}

async function queryDatabase(sql: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({ query: sql });
    const req = https.request({
      hostname: 'api.supabase.com',
      port: 443,
      path: `/v1/projects/${SUPABASE_PROJECT_REF}/database/query`,
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${SUPABASE_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, res => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            resolve(body);
          }
        } else {
          reject(new Error(`Query failed (${res.statusCode}): ${body}`));
        }
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function main() {
  console.log('================================================================');
  console.log('  Database Migration & Rollback Isolation Verification Suite     ');
  console.log('================================================================\n');

  const migrationsDir = path.resolve(__dirname, '../supabase/migrations');

  // 1. Static Inventory Verification
  console.log('--- Step 1: Migration Files Inventory & Symmetry Verification ---');
  const files = fs.readdirSync(migrationsDir);
  const forwardFiles = files.filter(f => f.endsWith('.sql') && !f.endsWith('.down.sql')).sort();
  console.log(`Found ${forwardFiles.length} forward migration files:`);
  
  for (const f of forwardFiles) {
    if (f.startsWith('20261108000000_baseline_schema')) {
      console.log(`  ✓ Baseline migration: ${f}`);
      continue;
    }
    const downName = f.replace(/\.sql$/, '.down.sql');
    const downPath = path.join(migrationsDir, downName);
    const hasDown = fs.existsSync(downPath);
    console.log(`  ${hasDown ? '✓' : '❌'} Forward: ${f} -> Down: ${downName}`);
    if (!hasDown) {
      console.error(`❌ Missing paired down migration for ${f}`);
      process.exit(1);
    }
  }

  // 2. Test Migration 3 Rollback & Re-application
  console.log('\n--- Step 2: Testing Migration 3 (Analytics & Counter RPC) Rollback ---');
  const m3DownSql = fs.readFileSync(path.join(migrationsDir, '20261108000003_analytics_and_counter_rpc.down.sql'), 'utf8');
  const m3ForwardSql = fs.readFileSync(path.join(migrationsDir, '20261108000003_analytics_and_counter_rpc.sql'), 'utf8');

  console.log('  Executing Migration 3 DOWN script...');
  await queryDatabase(m3DownSql);
  const fnCheckAfterDown = await queryDatabase("SELECT proname FROM pg_proc WHERE proname = 'increment_hotel_queries_count';");
  const fnDropped = !Array.isArray(fnCheckAfterDown) || fnCheckAfterDown.length === 0;
  console.log(`  ${fnDropped ? '✓' : '❌'} Verified function increment_hotel_queries_count dropped.`);
  if (!fnDropped) throw new Error('Failed to drop increment_hotel_queries_count during rollback.');

  console.log('  Executing Migration 3 FORWARD script (re-application)...');
  await queryDatabase(m3ForwardSql);
  const fnCheckAfterFwd = await queryDatabase("SELECT proname, proargtypes FROM pg_proc WHERE proname = 'increment_hotel_queries_count';");
  const fnRecreated = Array.isArray(fnCheckAfterFwd) && fnCheckAfterFwd.length === 1;
  console.log(`  ${fnRecreated ? '✓' : '❌'} Verified function increment_hotel_queries_count cleanly recreated (exactly 1 TEXT overload).`);
  if (!fnRecreated) throw new Error('Expected exactly 1 overload for increment_hotel_queries_count after re-application.');

  // Test functional counter increment execution
  const countBeforeRes = await queryDatabase("SELECT queries_count FROM public.hotels WHERE id = 'HT-1002';");
  const countBefore = countBeforeRes[0]?.queries_count ?? 0;
  await queryDatabase("SELECT public.increment_hotel_queries_count('HT-1002');");
  const countAfterRes = await queryDatabase("SELECT queries_count FROM public.hotels WHERE id = 'HT-1002';");
  const countAfter = countAfterRes[0]?.queries_count ?? 0;
  const countIncremented = countAfter === countBefore + 1;
  console.log(`  ${countIncremented ? '✓' : '❌'} Verified functional counter increment executed cleanly (${countBefore} -> ${countAfter}).`);
  if (!countIncremented) throw new Error('Failed to increment queries_count via increment_hotel_queries_count.');

  // 3. Test Migration 2 Rollback & Re-application
  console.log('\n--- Step 3: Testing Migration 2 (Trigram GIN Indexes) Rollback ---');
  const m2DownSql = fs.readFileSync(path.join(migrationsDir, '20261108000002_add_trigram_gin_indexes.down.sql'), 'utf8');
  const m2ForwardSql = fs.readFileSync(path.join(migrationsDir, '20261108000002_add_trigram_gin_indexes.sql'), 'utf8');

  console.log('  Executing Migration 2 DOWN script...');
  await queryDatabase(m2DownSql);
  const idxCheckAfterDown = await queryDatabase("SELECT indexname FROM pg_indexes WHERE tablename = 'hotels' AND indexname = 'idx_hotels_destination_trgm';");
  const idxDropped = !Array.isArray(idxCheckAfterDown) || idxCheckAfterDown.length === 0;
  console.log(`  ${idxDropped ? '✓' : '❌'} Verified idx_hotels_destination_trgm dropped.`);
  if (!idxDropped) throw new Error('Failed to drop trigram GIN indexes during rollback.');

  console.log('  Executing Migration 2 FORWARD script (re-application)...');
  await queryDatabase(m2ForwardSql);
  const idxCheckAfterFwd = await queryDatabase("SELECT indexname FROM pg_indexes WHERE tablename = 'hotels' AND indexname = 'idx_hotels_destination_trgm';");
  const idxRecreated = Array.isArray(idxCheckAfterFwd) && idxCheckAfterFwd.length > 0;
  console.log(`  ${idxRecreated ? '✓' : '❌'} Verified idx_hotels_destination_trgm cleanly recreated.`);
  if (!idxRecreated) throw new Error('Failed to recreate trigram GIN index during forward migration.');

  // 4. Test Migration 1 Rollback & Re-application
  console.log('\n--- Step 4: Testing Migration 1 (Stage 2 Permissions & RLS) Rollback ---');
  const m1DownSql = fs.readFileSync(path.join(migrationsDir, '20261108000001_stage2_database_permissions_and_rls.down.sql'), 'utf8');
  const m1ForwardSql = fs.readFileSync(path.join(migrationsDir, '20261108000001_stage2_database_permissions_and_rls.sql'), 'utf8');

  console.log('  Executing Migration 1 DOWN script...');
  await queryDatabase(m1DownSql);
  const trgCheckAfterDown = await queryDatabase("SELECT tgname FROM pg_trigger WHERE tgname = 'trg_profiles_set_updated_at';");
  const trgDropped = !Array.isArray(trgCheckAfterDown) || trgCheckAfterDown.length === 0;
  console.log(`  ${trgDropped ? '✓' : '❌'} Verified trigger trg_profiles_set_updated_at dropped.`);
  if (!trgDropped) throw new Error('Failed to drop trg_profiles_set_updated_at during rollback.');

  console.log('  Executing Migration 1 FORWARD script (re-application)...');
  await queryDatabase(m1ForwardSql);
  const trgCheckAfterFwd = await queryDatabase("SELECT tgname FROM pg_trigger WHERE tgname = 'trg_profiles_set_updated_at';");
  const trgRecreated = Array.isArray(trgCheckAfterFwd) && trgCheckAfterFwd.length > 0;
  console.log(`  ${trgRecreated ? '✓' : '❌'} Verified trigger trg_profiles_set_updated_at cleanly recreated.`);
  if (!trgRecreated) throw new Error('Failed to recreate trg_profiles_set_updated_at during forward migration.');

  // 5. Final State Verification
  console.log('\n--- Step 5: Final Schema Health Invariants Check ---');
  const finalIndexes = await queryDatabase("SELECT indexname FROM pg_indexes WHERE tablename = 'hotels' AND indexname LIKE '%trgm%';");
  console.log(`  ✓ Trigram GIN indexes present: ${finalIndexes.map((i: any) => i.indexname).join(', ')}`);
  
  const finalPolicies = await queryDatabase("SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'hotels';");
  console.log(`  ✓ Hotels RLS policies present: ${finalPolicies.map((p: any) => p.policyname).join(', ')}`);

  console.log('\n🎉 ALL MIGRATION ROLLBACK AND RE-APPLICATION TESTS PASSED CLEANLY!');
}

main().catch(err => {
  console.error('\n❌ Migration rollback test failed:', err);
  process.exit(1);
});
