/**
 * HappyTraveler — Phase 2: Live Chat 7-Step Verification Suite
 * 
 * Verifies the exact 7-step user interaction sequence:
 * Step 1: Destination (Orlando), Dates (Dec 15–22), Travelers (2 adults, 2 kids: 4 & 9).
 * Step 2: Budget ($1,500 total stay).
 * Step 3: Requirements (Kitchen, Free Parking, Laundry - Mandatory; Pool - Optional).
 * Step 4: Requirement recall ("What are our confirmed trip requirements so far?").
 * Step 5: Budget correction ($1,500 to $1,800 total stay).
 * Step 6: Destination correction (Orlando to Miami).
 * Step 7: Session reload & inspection of restored canonical state.
 * 
 * Assertions:
 * - Exactly 0 hotel retrieval calls across turns 1–6.
 * - Exactly 0 recommendation cards rendered across context turns.
 * - Correct modality & budget scope preservation.
 */

import {
  resolveConversationTurn,
  adaptContextToCanonicalState,
  ensureCanonicalContext,
} from '../lib/conversation-intelligence';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';

interface TurnExecutionResult {
  reply: string;
  responseType: string;
  hotelsCount: number;
  canonicalState: any;
}

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`  ✓ [PASS] ${message}`);
    passed++;
  } else {
    console.error(`  ✗ [FAIL] ${message}`);
    failed++;
  }
}

async function executeTurn(
  message: string,
  sessionId: string,
  canonicalState: any
): Promise<TurnExecutionResult> {
  const existingPhase2Context = ensureCanonicalContext(canonicalState, sessionId);
  const resolvedTurnContext = resolveConversationTurn({
    conversationId: sessionId,
    turnId: 'turn-' + Date.now(),
    userMessage: message,
    existingContext: existingPhase2Context,
  });
  const authoritativeCanonicalState = adaptContextToCanonicalState(resolvedTurnContext);
  const result = await runHappyTravelerEngine(message, {
    canonicalState: authoritativeCanonicalState,
    sessionId,
  });

  return {
    reply: result.reply || '',
    responseType: result.responseType || '',
    hotelsCount: Array.isArray(result.recommendedHotels) ? result.recommendedHotels.length : 0,
    canonicalState: authoritativeCanonicalState,
  };
}

async function run7StepVerification() {
  console.log('========================================================================');
  console.log('🧪 HAPPYTRAVELER PHASE 2: 7-STEP LIVE CHAT VERIFICATION');
  console.log('========================================================================\n');

  const sessionId = 'test-phase2-session-' + Date.now();
  let state: any = null;

  // ─── Step 1: Initial Destination, Dates & Family Composition ─────────────────
  console.log('--- Step 1: Initial Destination, Dates & Family Composition ---');
  const t1 = await executeTurn(
    "I'm planning a family vacation to Orlando from December 15 to December 22. There will be two adults and two children, ages 4 and 9.",
    sessionId,
    state
  );
  state = t1.canonicalState;
  assert(t1.responseType === 'REQUIREMENT_SUMMARY', 'Turn 1 responseType is REQUIREMENT_SUMMARY');
  assert(t1.hotelsCount === 0, 'Turn 1 returns 0 hotel recommendations (no premature search)');
  assert(t1.reply.includes('Orlando'), 'Turn 1 acknowledges Orlando destination');
  assert(t1.reply.includes('2 adults, 2 children (ages: 4, 9)'), 'Turn 1 acknowledges 2 adults, 2 children (ages: 4, 9)');

  // ─── Step 2: Budget Specification ($1,500 Total Stay) ─────────────────────────
  console.log('\n--- Step 2: Budget Specification ($1,500 Total Stay) ---');
  const t2 = await executeTurn(
    "Our total accommodation budget is $1,500.",
    sessionId,
    state
  );
  state = t2.canonicalState;
  assert(t2.responseType === 'REQUIREMENT_SUMMARY', 'Turn 2 responseType is REQUIREMENT_SUMMARY');
  assert(t2.hotelsCount === 0, 'Turn 2 returns 0 hotel recommendations');
  assert(t2.reply.includes('$1,500 total stay'), 'Turn 2 preserves original $1,500 total stay budget');
  assert(t2.reply.includes('(approx. $214.29/night for 7 nights)'), 'Turn 2 derives precise average nightly estimate without overwriting total');
  assert(t2.reply.includes('Orlando'), 'Turn 2 retains Orlando destination');

  // ─── Step 3: Mandatory & Optional Requirements ──────────────────────────────
  console.log('\n--- Step 3: Mandatory Amenities & Optional Pool ---');
  const t3 = await executeTurn(
    "We need a full kitchen, free parking, and an in-suite washer and dryer. A swimming pool would be nice, but it's optional.",
    sessionId,
    state
  );
  state = t3.canonicalState;
  assert(t3.responseType === 'REQUIREMENT_SUMMARY', 'Turn 3 responseType is REQUIREMENT_SUMMARY');
  assert(t3.hotelsCount === 0, 'Turn 3 returns 0 hotel recommendations');
  assert(t3.reply.includes('Full kitchen') && t3.reply.includes('(Mandatory)'), 'Turn 3 marks Kitchen as Mandatory');
  assert(t3.reply.includes('Free parking') && t3.reply.includes('(Mandatory)'), 'Turn 3 marks Free Parking as Mandatory');
  assert(t3.reply.includes('In-suite washer and dryer') && t3.reply.includes('(Mandatory)'), 'Turn 3 marks Laundry as Mandatory (In-suite washer and dryer)');
  assert(t3.reply.includes('Swimming pool (Preferred / Optional)'), 'Turn 3 marks Pool as Preferred / Optional');

  // ─── Step 4: Requirement Recall Ask ─────────────────────────────────────────
  console.log('\n--- Step 4: Requirement Recall Request ---');
  const t4 = await executeTurn(
    "What are our confirmed trip requirements so far?",
    sessionId,
    state
  );
  state = t4.canonicalState;
  assert(t4.responseType === 'REQUIREMENT_SUMMARY', 'Turn 4 responseType is REQUIREMENT_SUMMARY');
  assert(t4.hotelsCount === 0, 'Turn 4 returns 0 hotel recommendations');
  assert(t4.reply.includes('Orlando'), 'Recall includes destination Orlando');
  assert(t4.reply.includes('$1,500 total stay'), 'Recall reflects $1,500 total stay');
  assert(t4.reply.includes('Full kitchen') && t4.reply.includes('Free parking'), 'Recall reflects mandatory amenities');

  // ─── Step 5: Budget Correction ($1,500 -> $1,800) ───────────────────────────
  console.log('\n--- Step 5: Budget Correction ($1,500 to $1,800 total stay) ---');
  const t5 = await executeTurn(
    "Actually, increase our budget from $1,500 to $1,800 total stay.",
    sessionId,
    state
  );
  state = t5.canonicalState;
  assert(t5.responseType === 'REQUIREMENT_SUMMARY', 'Turn 5 responseType is REQUIREMENT_SUMMARY');
  assert(t5.hotelsCount === 0, 'Turn 5 returns 0 hotel recommendations');
  assert(t5.reply.includes('$1,800 total stay'), 'Turn 5 updates budget to $1,800 total stay');
  assert(t5.reply.includes('(approx. $257.14/night for 7 nights)'), 'Turn 5 updates calculated nightly rate to ~$257.14/night');
  assert(t5.reply.includes('Orlando'), 'Turn 5 retains destination Orlando intact');

  // ─── Step 6: Destination Correction (Orlando -> Miami) ──────────────────────
  console.log('\n--- Step 6: Destination Correction (Orlando to Miami) ---');
  const t6 = await executeTurn(
    "Change our destination from Orlando to Miami.",
    sessionId,
    state
  );
  state = t6.canonicalState;
  assert(t6.responseType === 'REQUIREMENT_SUMMARY', 'Turn 6 responseType is REQUIREMENT_SUMMARY');
  assert(t6.hotelsCount === 0, 'Turn 6 returns 0 hotel recommendations');
  assert(t6.reply.includes('Miami'), 'Turn 6 updates destination to Miami');
  assert(t6.reply.includes('$1,800 total stay'), 'Turn 6 preserves corrected budget ($1,800)');

  // ─── Step 7: Session Reload & Final Verification ────────────────────────────
  console.log('\n--- Step 7: Reload Session & Final Context Verification ---');
  // Simulate complete page refresh / DB serialization roundtrip
  const serializedState = JSON.parse(JSON.stringify(state));
  const t7 = await executeTurn(
    "What are my requirements so far?",
    sessionId,
    serializedState
  );
  assert(t7.responseType === 'REQUIREMENT_SUMMARY', 'Turn 7 responseType is REQUIREMENT_SUMMARY');
  assert(t7.hotelsCount === 0, 'Turn 7 returns 0 hotel recommendations');
  assert(t7.reply.includes('Miami'), 'Restored context destination is Miami');
  assert(t7.reply.includes('$1,800 total stay'), 'Restored context budget is $1,800 total stay');
  assert(t7.reply.includes('2 adults, 2 children (ages: 4, 9)'), 'Restored context travelers intact');
  assert(t7.reply.includes('Full kitchen') && t7.reply.includes('Free parking'), 'Restored mandatory amenities intact');
  assert(t7.reply.includes('Swimming pool (Preferred / Optional)'), 'Restored pool is Preferred / Optional');

  console.log('\n========================================================================');
  console.log(`📊 7-STEP VERIFICATION SUMMARY: ${passed} / ${passed + failed} Passed (${Math.round((passed / (passed + failed)) * 100)}% SUCCESS)`);
  console.log('========================================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

run7StepVerification().catch((err) => {
  console.error('Fatal Test Failure:', err);
  process.exit(1);
});
