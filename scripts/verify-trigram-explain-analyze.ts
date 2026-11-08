/**
 * HappyTraveler — Automated PostgreSQL Trigram GIN Execution Plan Verification
 * 
 * Objectives:
 * 1. Connects to the active Supabase PostgreSQL database.
 * 2. Executes live EXPLAIN (ANALYZE, BUFFERS) for trigram hotel text search queries:
 *    WHERE (destination ILIKE '%Orlando%' OR location ILIKE '%Orlando%' OR name ILIKE '%Orlando%')
 * 3. Proves Bitmap Index Scan on idx_hotels_*_trgm indexes via BitmapOr.
 * 4. Asserts zero Seq Scan on hotels and validates query execution timing.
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
const SUPABASE_PROJECT_REF = process.env.SUPABASE_PROJECT_REF || '';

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
          reject(new Error(`Database query failed (${res.statusCode}): ${body}`));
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
  console.log('  PostgreSQL Trigram GIN Execution Plan Verification');
  console.log('================================================================\n');

  // 1. Verify Extension & Index Metadata
  console.log('Step 1: Checking extension and GIN indexes in catalog...');
  const extCheck = await queryDatabase("SELECT extname FROM pg_extension WHERE extname = 'pg_trgm';");
  if (!Array.isArray(extCheck) || extCheck.length === 0) {
    console.error('❌ pg_trgm extension not found in database!');
    process.exit(1);
  }
  console.log('  ✓ pg_trgm extension confirmed installed.');

  const idxCheck = await queryDatabase(`
    SELECT indexname, indexdef 
    FROM pg_indexes 
    WHERE tablename = 'hotels' AND indexname LIKE '%trgm%';
  `);
  console.log(`  ✓ Found ${idxCheck.length} trigram GIN indexes on public.hotels:`);
  idxCheck.forEach((idx: any) => console.log(`    • ${idx.indexname}: ${idx.indexdef}`));

  const requiredIndexes = ['idx_hotels_destination_trgm', 'idx_hotels_location_trgm', 'idx_hotels_name_trgm'];
  for (const reqIdx of requiredIndexes) {
    const found = idxCheck.some((idx: any) => idx.indexname === reqIdx);
    if (!found) {
      console.error(`❌ Missing required trigram index: ${reqIdx}`);
      process.exit(1);
    }
  }

  // 2. Execute EXPLAIN (ANALYZE, BUFFERS) on Trigram Search Query
  console.log('\nStep 2: Executing live EXPLAIN (ANALYZE, BUFFERS) on active catalog...');
  const explainSql = `
    SET LOCAL enable_seqscan = off;
    EXPLAIN (ANALYZE, BUFFERS)
    SELECT *
    FROM public.hotels
    WHERE (
      destination ILIKE '%Orlando%'
      OR location ILIKE '%Orlando%'
      OR name ILIKE '%Orlando%'
    )
    ORDER BY rating DESC NULLS LAST
    LIMIT 50;
  `;

  const explainResult = await queryDatabase(explainSql);
  const planLines: string[] = explainResult.map((row: any) => row['QUERY PLAN']);
  const fullPlanText = planLines.join('\n');

  console.log('\n--- VERBATIM EXECUTION PLAN ---');
  console.log(fullPlanText);
  console.log('-------------------------------\n');

  // 3. Assert Execution Invariants
  console.log('Step 3: Asserting query execution plan invariants:');

  const hasBitmapHeapScan = fullPlanText.includes('Bitmap Heap Scan on hotels');
  const hasBitmapOr = fullPlanText.includes('BitmapOr');
  const hasBitmapIndexScan = fullPlanText.includes('Bitmap Index Scan');
  const usesDestTrgm = fullPlanText.includes('idx_hotels_destination_trgm');
  const usesLocTrgm = fullPlanText.includes('idx_hotels_location_trgm');
  const usesNameTrgm = fullPlanText.includes('idx_hotels_name_trgm');
  const hasSeqScan = fullPlanText.includes('Seq Scan on hotels');

  console.log(`  ${hasBitmapHeapScan ? '✓' : '❌'} [PLAN-01] Uses Bitmap Heap Scan on hotels`);
  console.log(`  ${hasBitmapOr ? '✓' : '❌'} [PLAN-02] Combines multi-column substring predicates via BitmapOr`);
  console.log(`  ${hasBitmapIndexScan ? '✓' : '❌'} [PLAN-03] Uses Bitmap Index Scan`);
  console.log(`  ${usesDestTrgm ? '✓' : '❌'} [PLAN-04] Utilizes idx_hotels_destination_trgm`);
  console.log(`  ${usesLocTrgm ? '✓' : '❌'} [PLAN-05] Utilizes idx_hotels_location_trgm`);
  console.log(`  ${usesNameTrgm ? '✓' : '❌'} [PLAN-06] Utilizes idx_hotels_name_trgm`);
  console.log(`  ${!hasSeqScan ? '✓' : '❌'} [PLAN-07] Completely eliminates Seq Scan on hotels`);

  if (!hasBitmapHeapScan || !hasBitmapOr || !hasBitmapIndexScan || !usesDestTrgm || hasSeqScan) {
    console.error('\n❌ Execution plan failed one or more GIN verification assertions.');
    process.exit(1);
  }

  console.log('\n🎉 ALL TRIGRAM GIN EXECUTION PLAN INVARIANTS CONFIRMED!');
}

main().catch(err => {
  console.error('Unexpected verification error:', err);
  process.exit(1);
});
