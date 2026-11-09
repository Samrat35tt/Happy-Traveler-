import fs from 'fs';
import path from 'path';

// Load .env.local into process.env before initializing any database or engine components
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  }
}

import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import { classifyUserMessage } from '../lib/engine/input-classifier';
import { isSyntheticHotel } from '../lib/engine/rag-engine';
import { getActiveHotelsRegistry } from '../lib/engine/hotel-registry';
import { ChatHistoryMessage } from '../lib/engine/types';

interface TestResult {
  turn: number;
  input: string;
  passed: boolean;
  notes: string[];
  responseType?: string;
  hotelCount?: number;
}

async function runRegressionLifecycle() {
  console.log('========================================================================');
  console.log('HAPPYTRAVELER CONVERSATION LIFECYCLE & RESPONSE CONTRACT REGRESSION SUITE');
  console.log('========================================================================\n');

  const history: ChatHistoryMessage[] = [];
  const results: TestResult[] = [];

  // ===========================================================================
  // TEST 0: REPRODUCE ROOT CAUSE OF "Actually, our budget is $450 per night."
  // ===========================================================================
  console.log('--- REPRODUCING ROOT CAUSE EVIDENCE FOR DEFECT B ---');
  const budgetCorrectionInput = 'Actually, our budget is $450 per night.';
  const classification = classifyUserMessage(budgetCorrectionInput, {
    history: [
      { sender: 'user', text: 'We are planning a five-night Orlando trip with two adults and two children aged 5 and 10. Our budget is $350 per night.' },
      { sender: 'assistant', text: 'Here are great Orlando options...' }
    ]
  });
  console.log('Input:', budgetCorrectionInput);
  console.log('Classified category:', classification.category);
  console.log('Updated Destination:', classification.updatedDestination);
  console.log('Decision:', classification.decision);
  if (classification.updatedDestination) {
    console.log('❌ DEFECT REPRODUCED: Regex captured non-destination text as updatedDestination:', classification.updatedDestination);
  } else {
    console.log('✅ FIXED: Destination is preserved as null/unmodified, classified as:', classification.category);
  }
  console.log('\n------------------------------------------------------------------------\n');

  // ===========================================================================
  // 20-TURN CONVERSATION TEST
  // ===========================================================================

  const turns = [
    // Turn 1: Initial search
    {
      turn: 1,
      input: 'We are planning a five-night Orlando trip with two adults and two children aged 5 and 10. Our budget is $350 per night. We prefer a pool and separate bedrooms.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        const isOrlando = dest.includes('orlando');
        const adults = res.parsedIntent?.adultsCount === 2;
        const kids = res.parsedIntent?.childrenCount === 2;
        const budget = res.parsedIntent?.maxBudgetPerNight === 350;
        const hasResults = (res.recommendedHotels && res.recommendedHotels.length > 0) || (res.responseType === 'NEEDS_VERIFICATION' && res.potentialMatches && res.potentialMatches.length > 0);
        return {
          passed: isOrlando && adults && kids && budget && hasResults,
          notes: [
            `Destination: ${res.parsedIntent?.destination} (expected Orlando)`,
            `Adults: ${res.parsedIntent?.adultsCount}, Kids: ${res.parsedIntent?.childrenCount}`,
            `Budget: $${res.parsedIntent?.maxBudgetPerNight}`,
            `Hotels returned: ${res.recommendedHotels?.length || 0}`,
            `Potential matches returned: ${res.potentialMatches?.length || 0}`,
            `ResponseType: ${res.responseType || 'HOTEL_SEARCH_RESULTS'}`
          ]
        };
      }
    },
    // Turn 2: Budget update
    {
      turn: 2,
      input: 'Actually, our budget is $450 per night.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        const isOrlando = dest.includes('orlando');
        const adults = res.parsedIntent?.adultsCount === 2;
        const kids = res.parsedIntent?.childrenCount === 2;
        const budget = res.parsedIntent?.maxBudgetPerNight === 450;
        const hasResults = (res.recommendedHotels && res.recommendedHotels.length > 0) || (res.responseType === 'NEEDS_VERIFICATION' && res.potentialMatches && res.potentialMatches.length > 0);
        return {
          passed: isOrlando && adults && kids && budget && hasResults,
          notes: [
            `Destination preserved: ${res.parsedIntent?.destination}`,
            `Budget updated: $${res.parsedIntent?.maxBudgetPerNight} (expected 450)`,
            `Party size preserved: ${res.parsedIntent?.adultsCount} adults, ${res.parsedIntent?.childrenCount} children`,
            `Hotels returned: ${res.recommendedHotels?.length || 0}`,
            `Potential matches returned: ${res.potentialMatches?.length || 0}`,
            `ResponseType: ${res.responseType || 'HOTEL_SEARCH_RESULTS'}`
          ]
        };
      }
    },
    // Turn 3: Kitchen requirement
    {
      turn: 3,
      input: 'We also need a full kitchen.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        const isOrlando = dest.includes('orlando');
        const hasKitchen = Boolean(res.parsedIntent?.requiresFullKitchen || res.parsedIntent?.requiresKitchen);
        return {
          passed: isOrlando && hasKitchen,
          notes: [
            `Destination preserved: ${res.parsedIntent?.destination}`,
            `Requires Full Kitchen: ${hasKitchen}`,
            `Budget preserved: $${res.parsedIntent?.maxBudgetPerNight}`
          ]
        };
      }
    },
    // Turn 4: Mandatory laundry requirement
    {
      turn: 4,
      input: 'Laundry is now mandatory.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        const isOrlando = dest.includes('orlando');
        const hasLaundry = Boolean(res.parsedIntent?.requiresInSuiteLaundry || res.parsedIntent?.requiresLaundry);
        return {
          passed: isOrlando && hasLaundry,
          notes: [
            `Destination preserved: ${res.parsedIntent?.destination}`,
            `Requires Laundry: ${hasLaundry}`,
            `Full Kitchen preserved: ${res.parsedIntent?.requiresFullKitchen || res.parsedIntent?.requiresKitchen}`
          ]
        };
      }
    },
    // Turn 5: Destination change to Anaheim
    {
      turn: 5,
      input: 'Change the destination to Anaheim.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        const isAnaheim = dest.includes('anaheim');
        const notOrlando = !dest.includes('orlando');
        return {
          passed: isAnaheim && notOrlando,
          notes: [
            `Destination updated: ${res.parsedIntent?.destination} (expected Anaheim)`,
            `Budget preserved: $${res.parsedIntent?.maxBudgetPerNight}`,
            `Kitchen preserved: ${Boolean(res.parsedIntent?.requiresFullKitchen || res.parsedIntent?.requiresKitchen)}`
          ]
        };
      }
    },
    // Turn 6: Continuity confirmation
    {
      turn: 6,
      input: 'Keep everything else the same.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        const isAnaheim = dest.includes('anaheim');
        return {
          passed: isAnaheim,
          notes: [
            `Destination maintained: ${res.parsedIntent?.destination}`,
            `Budget maintained: $${res.parsedIntent?.maxBudgetPerNight}`
          ]
        };
      }
    },
    // Turn 7: Direct comparison of 3 hotels
    {
      turn: 7,
      input: "Compare Four Seasons Resort Orlando, Evermore Orlando Resort, and Disney's Art of Animation Resort.",
      validate: (res: any) => {
        const isComp = res.responseType === 'HOTEL_COMPARISON' || Boolean(res.comparison);
        const compCount = res.comparison?.comparedHotels?.length || 0;
        const hasMatrix = Array.isArray(res.comparison?.matrix) && res.comparison.matrix.length > 0;
        return {
          passed: isComp && compCount >= 2 && hasMatrix,
          notes: [
            `ResponseType: ${res.responseType} (expected HOTEL_COMPARISON)`,
            `Compared Hotels Count: ${compCount} (expected >= 2)`,
            `Comparison Matrix Rows: ${res.comparison?.matrix?.length || 0}`
          ]
        };
      }
    },
    // Turn 8: Factual attribute query from comparison
    {
      turn: 8,
      input: 'Which of these has a full kitchen?',
      validate: (res: any) => {
        const hasFactualReply = res.reply && res.reply.toLowerCase().includes('kitchen');
        return {
          passed: Boolean(hasFactualReply),
          notes: [
            `Grounded Attribute Reply: ${res.reply?.slice(0, 100)}...`,
            `ResponseType: ${res.responseType}`
          ]
        };
      }
    },
    // Turn 9: Requirement retraction
    {
      turn: 9,
      input: 'Remove the laundry requirement.',
      validate: (res: any) => {
        const laundry = Boolean(res.parsedIntent?.requiresInSuiteLaundry || res.parsedIntent?.requiresLaundry);
        return {
          passed: !laundry,
          notes: [
            `Requires Laundry: ${laundry} (expected false after retraction)`
          ]
        };
      }
    },
    // Turn 10: Independent new search (terminates backwards stale requirements)
    {
      turn: 10,
      input: 'Start a new search for Orlando. We are two adults and one child aged 7. We prefer a pool.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        const isOrlando = dest.includes('orlando');
        const adults = res.parsedIntent?.adultsCount === 2;
        const kids = res.parsedIntent?.childrenCount === 1;
        // MUST NOT inherit $450 budget from old trip
        const budgetInherited = res.parsedIntent?.maxBudgetPerNight === 450;
        // MUST NOT inherit kitchen requirement from old trip
        const kitchenInherited = Boolean(res.parsedIntent?.requiresFullKitchen);
        return {
          passed: isOrlando && adults && kids && !budgetInherited && !kitchenInherited,
          notes: [
            `Destination: ${res.parsedIntent?.destination} (expected Orlando)`,
            `Party size: ${res.parsedIntent?.adultsCount} adults, ${res.parsedIntent?.childrenCount} children`,
            `Stale $450 budget prevented: ${!budgetInherited}`,
            `Stale kitchen prevented: ${!kitchenInherited}`
          ]
        };
      }
    },
    // Turn 11: Unfulfillable requirements (No Match)
    {
      turn: 11,
      input: 'We need a 5-bedroom villa in Orlando under $40 per night with a private waterpark.',
      validate: (res: any) => {
        const isNoMatch = res.responseType === 'NO_MATCH' || res.eligibilityStatus === 'NO_ELIGIBLE_MATCHES';
        const zeroHotels = (!res.recommendedHotels || res.recommendedHotels.length === 0);
        const hasDetails = Boolean(res.noMatchDetails);
        return {
          passed: isNoMatch && zeroHotels,
          notes: [
            `ResponseType: ${res.responseType} (expected NO_MATCH)`,
            `Recommended Hotels: ${res.recommendedHotels?.length || 0} (expected 0)`,
            `No Match Details provided: ${hasDetails}`
          ]
        };
      }
    },
    // Turn 12: General question
    {
      turn: 12,
      input: 'What time is check-in usually at most resorts?',
      validate: (res: any) => {
        return {
          passed: typeof res.reply === 'string' && res.reply.length > 10,
          notes: [
            `Reply: ${res.reply?.slice(0, 80)}...`,
            `ResponseType: ${res.responseType || 'GENERAL_MESSAGE'}`
          ]
        };
      }
    },
    // Turn 13: Search with 2 kids and infant
    {
      turn: 13,
      input: 'Find hotels in Orlando for 2 adults, 2 kids aged 4 and 8, and a baby aged 1. We need cribs and a splash pad.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        return {
          passed: dest.includes('orlando') && res.recommendedHotels && res.recommendedHotels.length > 0,
          notes: [
            `Destination: ${res.parsedIntent?.destination}`,
            `Hotels found: ${res.recommendedHotels?.length || 0}`
          ]
        };
      }
    },
    // Turn 14: Preference update
    {
      turn: 14,
      input: 'We also prefer free breakfast.',
      validate: (res: any) => {
        return {
          passed: typeof res.reply === 'string' && res.reply.length > 10,
          notes: [
            `Destination preserved: ${res.parsedIntent?.destination}`,
            `Reply: ${res.reply?.slice(0, 80)}...`
          ]
        };
      }
    },
    // Turn 15: Single hotel information inquiry
    {
      turn: 15,
      input: 'Does Evermore Orlando Resort have self-parking?',
      validate: (res: any) => {
        return {
          passed: typeof res.reply === 'string' && res.reply.length > 10,
          notes: [
            `Reply: ${res.reply?.slice(0, 80)}...`,
            `ResponseType: ${res.responseType || 'HOTEL_POLICY_INFORMATION'}`
          ]
        };
      }
    },
    // Turn 16: Clarification query
    {
      turn: 16,
      input: 'Recommend hotels.',
      validate: (res: any) => {
        return {
          passed: typeof res.reply === 'string' && res.reply.length > 10,
          notes: [
            `Clarification/Search response: ${res.reply?.slice(0, 80)}...`
          ]
        };
      }
    },
    // Turn 17: San Diego Search
    {
      turn: 17,
      input: 'Start a new search for San Diego. We are two adults and two kids aged 6 and 9.',
      validate: (res: any) => {
        const dest = res.parsedIntent?.destination?.toLowerCase() || '';
        return {
          passed: dest.includes('san diego'),
          notes: [
            `Destination: ${res.parsedIntent?.destination} (expected San Diego)`
          ]
        };
      }
    },
    // Turn 18: Zero Synthetic Record Leakage Test
    {
      turn: 18,
      input: 'Show all available hotels in Orlando.',
      validate: (res: any) => {
        const syntheticFound = (res.recommendedHotels || []).some((h: any) => isSyntheticHotel(h));
        return {
          passed: !syntheticFound,
          notes: [
            `Synthetic records found in recommendations: ${syntheticFound} (MUST be false)`,
            `Total recommendations: ${res.recommendedHotels?.length || 0}`
          ]
        };
      }
    },
    // Turn 19: Price Integrity Test
    {
      turn: 19,
      input: 'Which Orlando hotels are under $300?',
      validate: (res: any) => {
        const prices = (res.recommendedHotels || []).map((h: any) => h.starting_price);
        const allUnder300OrNull = prices.every((p: any) => p === null || p <= 300);
        return {
          passed: allUnder300OrNull,
          notes: [
            `Prices returned: ${JSON.stringify(prices)}`,
            `Price bounds respected: ${allUnder300OrNull}`
          ]
        };
      }
    },
    // Turn 20: Thank you and conversation closure
    {
      turn: 20,
      input: 'Thank you for your help!',
      validate: (res: any) => {
        return {
          passed: typeof res.reply === 'string' && res.reply.length > 10,
          notes: [
            `Reply: ${res.reply?.slice(0, 80)}...`
          ]
        };
      }
    }
  ];

  for (const t of turns) {
    console.log(`[Turn ${t.turn}] User: "${t.input}"`);
    try {
      const response = await runHappyTravelerEngine(
        t.input,
        { destination: 'Orlando, FL' },
        history
      );

      // Record in history
      history.push({ sender: 'user', text: t.input });
      history.push({ sender: 'assistant', text: response.reply });

      const validation = t.validate(response);
      results.push({
        turn: t.turn,
        input: t.input,
        passed: validation.passed,
        notes: validation.notes,
        responseType: response.responseType,
        hotelCount: response.recommendedHotels?.length || 0,
      });

      console.log(`  -> Status: ${validation.passed ? '✅ PASS' : '❌ FAIL'}`);
      validation.notes.forEach(n => console.log(`     ${n}`));
      console.log('');
    } catch (err: any) {
      console.error(`  -> Status: ❌ ERROR:`, err.message);
      results.push({
        turn: t.turn,
        input: t.input,
        passed: false,
        notes: [`Exception thrown: ${err.message}`]
      });
    }
  }

  // ===========================================================================
  // SYNTHETIC ISOLATION AUDIT
  // ===========================================================================
  console.log('\n--- AUDITING SYNTHETIC RECORD ISOLATION ---');
  const catalog = getActiveHotelsRegistry({ allowStale: true });
  const syntheticInCatalog = catalog.filter(h => isSyntheticHotel(h));
  console.log(`Total catalog hotels: ${catalog.length}`);
  console.log(`Synthetic records in active memory catalog: ${syntheticInCatalog.length}`);

  const allPassed = results.every(r => r.passed);
  console.log('\n========================================================================');
  console.log(`REGRESSION SUITE COMPLETED: ${results.filter(r => r.passed).length}/${results.length} PASSED`);
  console.log(`OVERALL STATUS: ${allPassed ? 'ALL TESTS PASSED' : 'SOME TESTS FAILED'}`);
  console.log('========================================================================\n');

  if (!allPassed) {
    process.exit(1);
  }
}

runRegressionLifecycle().catch(e => {
  console.error('Fatal test error:', e);
  process.exit(1);
});
