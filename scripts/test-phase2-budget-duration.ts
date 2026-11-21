/**
 * Regression coverage for total-stay budget scope and independent stay duration.
 * Run with: npx tsx scripts/test-phase2-budget-duration.ts
 */
import assert from 'node:assert/strict';
import {
  ensureCanonicalContext,
  resolveConversationTurn,
  adaptContextToCanonicalState,
  extractTripEntities,
} from '../lib/conversation-intelligence';
import { fallbackRuleBasedParser } from '../lib/engine/openai';

// The intent parser must not pass a total-stay amount into the nightly search filter.
const totalBudgetIntent = fallbackRuleBasedParser(
  'Our total accommodation budget is $2,000 for the entire stay.',
  [],
  'Orlando'
);
assert.equal(totalBudgetIntent.maxBudgetPerNight, null);
assert.equal(totalBudgetIntent.totalStayBudget, 2000);
assert.equal(totalBudgetIntent.budgetScope, 'TOTAL_STAY');

const nightlyBudgetIntent = fallbackRuleBasedParser(
  'Our accommodation budget is $350 per night.',
  [],
  'Orlando'
);
assert.equal(nightlyBudgetIntent.maxBudgetPerNight, 350);
assert.equal(nightlyBudgetIntent.totalStayBudget, null);
assert.equal(nightlyBudgetIntent.budgetScope, 'PER_NIGHT');

const weekDuration = extractTripEntities('We will stay for one week.');
assert.equal(weekDuration.stay_duration_nights?.value, 7);

const sessionId = 'phase2-budget-duration-regression';
let context: any = ensureCanonicalContext(null, sessionId);

function send(message: string) {
  context = resolveConversationTurn({
    conversationId: sessionId,
    turnId: `turn-${context.state_version + 1}`,
    userMessage: message,
    existingContext: context,
  });
  return context;
}

function canonical() {
  return adaptContextToCanonicalState(context);
}

function budgetRequirement(state: any) {
  return Object.values(state.active_requirements || {}).find(
    (item: any) => item.field === 'budget'
  ) as any;
}

function durationRequirement(state: any) {
  return Object.values(state.active_requirements || {}).find(
    (item: any) => item.field === 'stay_duration_nights'
  ) as any;
}

// A total-stay budget must never be copied into the nightly field when duration is unknown.
send('Our total accommodation budget is now $2,000 for the entire stay.');
assert.equal(context.context.budget?.value.amount, 2000);
assert.equal(context.context.budget?.value.scope, 'total_stay');
assert.equal(context.context.budget?.value.calculated_per_night, undefined);
assert.equal(context.context.stay_duration_nights, undefined);
let state = canonical();
assert.equal(budgetRequirement(state)?.budget_metadata.scope, 'TOTAL_STAY');
assert.equal(budgetRequirement(state)?.budget_metadata.calculated_per_night, undefined);
assert.equal(durationRequirement(state), undefined);

// A duration-only message is persisted independently; it must not invent calendar dates.
send('We will stay for 5 nights.');
assert.equal(context.context.stay_duration_nights?.value, 5);
assert.equal(context.context.travel_dates, undefined);
assert.equal(context.context.budget?.value.calculated_per_night, 400);
state = canonical();
assert.equal(durationRequirement(state)?.value, 5);
assert.equal(budgetRequirement(state)?.budget_metadata.calculated_per_night, 400);

// The duration survives a persistence/adaptation round trip.
context = ensureCanonicalContext(state, sessionId);
assert.equal(context.context.stay_duration_nights?.value, 5);

// Corrections replace the previous duration and recalculate the derived average.
send('We are staying for 7 nights, not 5 nights.');
assert.equal(context.context.stay_duration_nights?.value, 7);
assert.equal(context.context.budget?.value.amount, 2000);
assert.equal(context.context.budget?.value.calculated_per_night, 285.71);

// A later budget correction must preserve the duration and recalculate from the new total.
send('Our total accommodation budget is now $2,500 for the entire stay.');
assert.equal(context.context.stay_duration_nights?.value, 7);
assert.equal(context.context.budget?.value.amount, 2500);
assert.equal(context.context.budget?.value.scope, 'total_stay');
assert.equal(context.context.budget?.value.calculated_per_night, 357.14);

state = canonical();
assert.equal(durationRequirement(state)?.value, 7);
assert.equal(budgetRequirement(state)?.budget_metadata.amount, 2500);
assert.equal(budgetRequirement(state)?.budget_metadata.calculated_per_night, 357.14);

console.log('PASS: Phase 2 total-stay budget and stay-duration regression tests');
