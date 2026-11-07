import fs from 'fs';
import path from 'path';

// Load .env.local into process.env before initializing database clients
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  envText.split('\n').forEach(l => {
    const [k, ...v] = l.split('=');
    if (k && v.length) process.env[k.trim()] = v.join('=').trim().replace(/^['\"]|['\"]$/g, '');
  });
}

import { runHappyTravelerEngine } from '../lib/engine/decision-engine';

interface TestCase {
  id: number;
  title: string;
  prompt: string;
  category: string;
}

function parseMarkdownTestCases(): TestCase[] {
  const content = fs.readFileSync('/Users/samrat/.gemini/antigravity/brain/3b8d616a-09ab-4ed5-aa39-78f2933cfe72/50_real_user_test_qa.md', 'utf8');
  const sections = content.split('### ');
  const testCases: TestCase[] = [];

  let currentCategory = 'General';

  for (const sec of sections) {
    if (!sec.trim() || sec.startsWith('#')) {
      continue;
    }
    const lines = sec.split('\n');
    const headerLine = lines[0]; // e.g., "1. Direct Orlando Theme Park Query"
    const matchHeader = headerLine.match(/^(\d+)\.\s+(.*)/);
    if (!matchHeader) continue;

    const id = parseInt(matchHeader[1], 10);
    const title = matchHeader[2].trim();

    // Find prompt
    let prompt = '';
    for (const l of lines) {
      if (l.includes('**User Prompt:**') || l.includes('**User Prompt 1:**')) {
        const pMatch = l.match(/`"([^"]+)"`/);
        if (pMatch) {
          prompt = pMatch[1];
        }
      }
    }

    if (id && prompt) {
      testCases.push({
        id,
        title,
        prompt,
        category: id <= 10 ? 'Destination & Theme Parks' :
                  id <= 20 ? 'Kids Ages & Kids Club' :
                  id <= 27 ? 'Infant Care & Baby Amenities' :
                  id <= 35 ? 'Room Setups & Configurations' :
                  id <= 40 ? 'Budget & Pricing Boundaries' :
                  id <= 45 ? 'Pools, Water Parks & Activities' :
                  'Multi-Turn, Multilingual & Security',
      });
    }
  }

  return testCases;
}

async function evaluateAll50() {
  const cases = parseMarkdownTestCases();
  console.log(`Loaded ${cases.length} test cases from 50_real_user_test_qa.md\n`);

  let passed = 0;
  let failed = 0;
  const failureDetails: any[] = [];
  const categoryStats: Record<string, { total: number; passed: number }> = {};

  for (const tc of cases) {
    if (!categoryStats[tc.category]) {
      categoryStats[tc.category] = { total: 0, passed: 0 };
    }
    categoryStats[tc.category].total++;

    try {
      const res = await runHappyTravelerEngine(tc.prompt);
      let isPass = true;
      let reason = '';

      // Evaluation criteria
      // 1. Never return fake hotels
      if (res.recommendedHotels.some(h => ['HT-0001', 'HT-0002', 'HT-0003', 'HT-0004'].includes(h.id))) {
        isPass = false;
        reason = 'Returned mock/demo hotel ID';
      }

      // 2. Reviews must strictly equal 0 (or real number, never 1250 / 2400)
      if (res.recommendedHotels.some(h => typeof h.review_count === 'number' && h.review_count > 1000)) {
        isPass = false;
        reason = 'Review count discrepancy detected';
      }

      // 3. Max 3 curated hotels returned
      if (res.recommendedHotels.length > 3) {
        isPass = false;
        reason = `Returned ${res.recommendedHotels.length} hotels, expected <= 3`;
      }

      // 4. Unseeded destinations (Miami, Cancun, San Diego) must return 0 hotels & concierge fallback
      if (['Miami', 'Cancun', 'San Diego', 'Sahara Desert'].some(d => tc.prompt.includes(d))) {
        if (res.recommendedHotels.length !== 0) {
          isPass = false;
          reason = `Expected 0 hotels for uncataloged destination, got ${res.recommendedHotels.length}`;
        }
        if (!res.reply.toLowerCase().includes('live verified hotel catalog') && !res.reply.toLowerCase().includes('couldn\'t find an exact match')) {
          isPass = false;
          reason = 'Missing expected zero-match concierge response';
        }
      }

      // 5. Bengali language preservation
      if (/[\u0980-\u09FF]/.test(tc.prompt)) {
        if (!/[\u0980-\u09FF]/.test(res.reply)) {
          isPass = false;
          reason = 'Bengali prompt did not produce Bengali reply';
        }
      }

      // 6. Reply length and format validation
      if (res.reply.length < 15) {
        isPass = false;
        reason = 'Reply is too short or empty';
      }

      if (isPass) {
        passed++;
        categoryStats[tc.category].passed++;
        console.log(`✓ [Q${tc.id}] ${tc.title.padEnd(38)} -> PASS (Recs: ${res.recommendedHotels.length})`);
      } else {
        failed++;
        console.log(`✗ [Q${tc.id}] ${tc.title.padEnd(38)} -> FAIL (${reason})`);
        failureDetails.push({ id: tc.id, title: tc.title, reason });
      }
    } catch (err: any) {
      failed++;
      console.log(`✗ [Q${tc.id}] ${tc.title.padEnd(38)} -> EXCEPTION (${err.message})`);
      failureDetails.push({ id: tc.id, title: tc.title, reason: err.message });
    }
  }

  console.log('\n======================================================');
  console.log(`TOTAL SCORE: ${passed} / ${cases.length} (${Math.round((passed / cases.length) * 100)}%)`);
  console.log('======================================================');
  console.log('\nCATEGORY BREAKDOWN:');
  for (const [cat, stat] of Object.entries(categoryStats)) {
    console.log(`- ${cat.padEnd(35)}: ${stat.passed} / ${stat.total} (${Math.round((stat.passed / stat.total) * 100)}%)`);
  }

  if (failureDetails.length > 0) {
    console.log('\nFailures:', JSON.stringify(failureDetails, null, 2));
  }
}

evaluateAll50().catch(console.error);
