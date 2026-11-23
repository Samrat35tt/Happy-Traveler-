import assert from 'node:assert/strict';
import { classifyUserMessage } from '../lib/engine/input-classifier';
import { extractRequirementsFromMessage } from '../lib/conversation-intelligence/extraction/requirement-extractor';
import { extractTripEntities } from '../lib/conversation-intelligence/extraction/entity-extractor';
import { mergeContextEntities } from '../lib/conversation-intelligence/context/context-merger';
import { fallbackRuleBasedParser } from '../lib/engine/openai';
import { removeRequirementWithTombstone } from '../lib/conversation-intelligence/requirements/requirement-lifecycle';
import { evaluateSearchAuthorization } from '../lib/engine/search-authorizer';
import { classifyContextChange } from '../lib/engine/canonical-state/change-classifier';
import { createEmptyCanonicalState, getActiveRequirementForField } from '../lib/engine/canonical-state/lifecycle-engine';
import { processCanonicalConversationTurn, mapCanonicalStateToParsedIntent } from '../lib/engine/canonical-state/canonical-state-engine';
import { ensureCanonicalContext, adaptContextToCanonicalState } from '../lib/conversation-intelligence';
import { resolveConversationTurn, shouldIgnoreSavedFamilyContext, explicitlyExcludesChildren } from '../lib/conversation-intelligence/context/context-resolver';

const history = [{ sender: 'user' as const, text: 'We are planning a family trip to Miami.' }];

function test(name: string, fn: () => void) {
  fn();
  console.log(`PASS ${name}`);
}


test('explicit opt-out prevents saved family preferences from being reused', () => {
  const message = 'Do not use any previous family preferences unless I explicitly confirm them.';
  assert.equal(shouldIgnoreSavedFamilyContext(message), true);
  assert.equal(explicitlyExcludesChildren(message), true);
  assert.equal(explicitlyExcludesChildren('There are exactly 2 adults and 0 children.'), true);
  assert.equal(explicitlyExcludesChildren('We are travelling with two children.'), false);
  assert.equal(shouldIgnoreSavedFamilyContext('Do not import previous conversation requirements or family preferences.'), true);
  assert.equal(explicitlyExcludesChildren('Do not import previous conversation requirements or family preferences.'), true);
});

// The Review Panel and retrieval engine must use the same explicit authorization policy.
const validDestinationTravelIntent = { destination: { resolvedDestination: 'Orlando, FL' } } as any;

test('family composition updates never authorize inventory search', () => {
  const result = evaluateSearchAuthorization({
    messageType: 'FAMILY_TRAVEL_REQUIREMENT',
    intent: 'FAMILY_COMPOSITION_CHANGE',
    travelIntent: validDestinationTravelIntent,
    hasCriticalMissing: false,
  });
  assert.equal(result.isSearchAuthorized, false);
});

test('ordinary follow-up constraints never authorize inventory search', () => {
  const result = evaluateSearchAuthorization({
    messageType: 'FOLLOW_UP',
    intent: 'FOLLOW_UP_SEARCH',
    travelIntent: validDestinationTravelIntent,
    hasCriticalMissing: false,
  });
  assert.equal(result.isSearchAuthorized, false);
});

test('explicit hotel search authorizes inventory search', () => {
  const result = evaluateSearchAuthorization({
    messageType: 'HOTEL_SEARCH',
    intent: 'NEW_TRAVEL_SEARCH',
    travelIntent: validDestinationTravelIntent,
    hasCriticalMissing: false,
    isExplicitSearchAuthorized: true,
  });
  assert.equal(result.isSearchAuthorized, true);
});

// Search authorization must be explicit; context updates never authorize inventory retrieval.
test('budget update does not authorize hotel search', () => {
  const result = classifyUserMessage('Our budget is $450 per night', { history });
  assert.equal(result.isSearchAuthorized, false);
});

test('breakfast update does not authorize hotel search', () => {
  const result = classifyUserMessage('Breakfast is required', { history });
  assert.equal(result.isSearchAuthorized, false);
});

test('Bengali family update does not authorize hotel search', () => {
  const result = classifyUserMessage('Kids দুটো, age 4 আর 9', { history });
  assert.equal(result.isSearchAuthorized, false);
});

test('family occupancy update does not authorize hotel search', () => {
  const result = classifyUserMessage('2 children, ages 4 and 9', { history });
  assert.equal(result.isSearchAuthorized, false);
});

test('destination correction does not authorize hotel search', () => {
  const result = classifyUserMessage('Actually, we are going to Orlando instead', { history });
  assert.equal(result.isSearchAuthorized, false);
});

test('current budget recall is answered without hotel search', () => {
  const result = classifyUserMessage('What is my current budget?', { history });
  assert.equal(result.category, 'REQUIREMENT_RECALL');
  assert.equal(result.isSearchAuthorized, false);
});

test('explicit hotel search authorizes retrieval', () => {
  const result = classifyUserMessage('Find hotels in Miami', { history });
  assert.equal(result.category, 'HOTEL_SEARCH');
  assert.equal(result.isSearchAuthorized, true);
});

// Requirement extraction must preserve modality and handle additions/removals.
test('breakfast is extracted as a mandatory requirement when required', () => {
  const items = extractRequirementsFromMessage('Complimentary breakfast is required.');
  assert.ok(items.some(item => item.field === 'breakfast' && item.classification === 'MUST_HAVE'));
});

test('useful laundry service is preferred, not mandatory', () => {
  const items = extractRequirementsFromMessage('Laundry service would be useful.');
  const laundry = items.find(item => item.field === 'laundry');
  assert.ok(laundry);
  assert.equal(laundry?.classification, 'PREFERRED');
});

test('removing a full kitchen does not re-extract it as active', () => {
  const items = extractRequirementsFromMessage('We no longer need a full kitchen.');
  assert.equal(items.some(item => item.field === 'kitchen'), false);
});

test('infant age alone does not create a supervised infant-care requirement', () => {
  const intent = fallbackRuleBasedParser('We are travelling with a 1-year-old baby.', [1]);
  assert.equal(intent.requiresInfantCare, false);
  assert.equal(intent.requiresCrib, false);
});

test('explicit supervised infant care remains a requirement', () => {
  const intent = fallbackRuleBasedParser('We need supervised infant care.', [1]);
  assert.equal(intent.requiresInfantCare, true);
});

test('negated full kitchen is absent from fallback intent and amenities', () => {
  const intent = fallbackRuleBasedParser('We no longer need a full kitchen.', []);
  assert.equal(intent.requiresKitchen, false);
  assert.equal(intent.requiresFullKitchen, false);
  assert.equal(intent.keyAmenities.includes('Kitchen'), false);
});

test('negated breakfast is absent from fallback amenities', () => {
  const intent = fallbackRuleBasedParser("We don't need breakfast anymore.", []);
  assert.equal(intent.keyAmenities.includes('Breakfast'), false);
});

test('laundry service described as useful is a preference in fallback intent', () => {
  const intent = fallbackRuleBasedParser('Laundry service would be useful.', []);
  assert.ok(intent.preferenceRequirements.includes('laundry_service'));
  assert.equal(intent.mandatoryRequirements.includes('laundry_service'), false);
});

test('total accommodation budget preserves total-stay scope', () => {
  const extracted = extractTripEntities('Our total accommodation budget is $1,800.');
  assert.equal(extracted.budget?.value.scope, 'total_stay');
  assert.equal(extracted.budget?.value.amount, 1800);
});

test('breakfast removal is not re-extracted as an active requirement', () => {
  const items = extractRequirementsFromMessage("We don't need breakfast anymore.");
  assert.equal(items.some(item => item.field === 'breakfast'), false);
});


test('Goa and INR total-stay budget are extracted without USD coercion', () => {
  const extracted = extractTripEntities('Destination is Goa, India. My total accommodation budget is ₹30,000 INR for the entire stay.');
  assert.equal(extracted.destination?.value, 'Goa');
  assert.equal(extracted.budget?.value.amount, 30000);
  assert.equal(extracted.budget?.value.currency, 'INR');
  assert.equal(extracted.budget?.value.scope, 'total_stay');
});

test('negative kitchen and laundry instructions do not create active requirements', () => {
  for (const message of [
    'Do not add kitchen or laundry as requirements.',
    'Kitchen and laundry are not required.',
  ]) {
    const extracted = extractRequirementsFromMessage(message);
    assert.equal(extracted.some(item => item.field === 'kitchen'), false, message);
    assert.equal(extracted.some(item => item.field === 'laundry'), false, message);
  }
});

test('explicit kitchen and laundry rejection creates removal tombstones in conversation context', () => {
  for (const [turnId, message] of [
    ['not-required', 'Kitchen and laundry are not required.'],
    ['do-not-add', 'Do not add kitchen or laundry as requirements.'],
  ]) {
    const initial = resolveConversationTurn({
      conversationId: 'negative-amenity-regression-' + turnId,
      turnId: 'turn-1',
      userMessage: 'We need a kitchen and laundry facilities.',
    });
    const corrected = resolveConversationTurn({
      conversationId: 'negative-amenity-regression-' + turnId,
      turnId: 'turn-2',
      userMessage: message,
      existingContext: initial,
    });
    assert.equal(corrected.requirements.some(item => item.field === 'kitchen' && item.status !== 'REMOVED'), false, message);
    assert.equal(corrected.requirements.some(item => item.field === 'laundry' && item.status !== 'REMOVED'), false, message);
    assert.equal(corrected.requirements.some(item => item.field === 'kitchen' && item.status === 'REMOVED'), true, message);
    assert.equal(corrected.requirements.some(item => item.field === 'laundry' && item.status === 'REMOVED'), true, message);
  }
});

// Bengali numerals and connectors must preserve both children and their ages.
test('Bengali child count and age connectors are normalized', () => {
  const extracted = extractTripEntities('Kids দুটো, age 4 আর 9');
  assert.equal(extracted.travelers?.value.children_count, 2);
  assert.deepEqual(extracted.travelers?.value.children.map(child => child.age), [4, 9]);
});

// A correction to one identified child must preserve the sibling's existing age.
test('first-child age correction preserves the second child', () => {
  const existing = {
    travelers: {
      value: {
        adults: 2,
        children_count: 2,
        children: [
          { age: 4, age_band: 'child_4_12' as const },
          { age: 9, age_band: 'child_4_12' as const },
        ],
      },
      source_message_id: 'old-message',
      source_type: 'explicit' as const,
      confidence: 0.98,
      confirmation_status: 'confirmed' as const,
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  };
  const message = 'Actually, first child is 5';
  const fresh = extractTripEntities(message, 'new-message');
  const merged = mergeContextEntities(existing, fresh, 'new-message', message);
  assert.deepEqual(merged.travelers?.value.children.map(child => child.age), [5, 9]);
  assert.equal(merged.travelers?.value.children_count, 2);
});


test('Bengali child count is recognized by the input classifier', () => {
  const result = classifyUserMessage('Kids দুটো, age 4 আর 9', { history });
  assert.equal(result.category, 'FAMILY_TRAVEL_REQUIREMENT');
  assert.equal(result.isSearchAuthorized, false);
});

test('younger-child correction updates the youngest child and preserves siblings', () => {
  const existing = {
    travelers: {
      value: {
        adults: 2,
        children_count: 2,
        children: [
          { age: 4, age_band: 'child_4_12' as const },
          { age: 9, age_band: 'child_4_12' as const },
        ],
      },
      source_message_id: 'old-message',
      source_type: 'explicit' as const,
      confidence: 0.98,
      confirmation_status: 'confirmed' as const,
      updated_at: '2026-01-01T00:00:00.000Z',
    },
  };
  const message = 'The younger child is actually 5';
  const fresh = extractTripEntities(message, 'new-message');
  const merged = mergeContextEntities(existing, fresh, 'new-message', message);
  assert.deepEqual(merged.travelers?.value.children.map(child => child.age), [5, 9]);
  assert.equal(merged.travelers?.value.children_count, 2);
});

test('removing a swimming pool does not create a new active pool requirement', () => {
  const items = extractRequirementsFromMessage('We no longer need a swimming pool.');
  assert.equal(items.some(item => item.field === 'pool'), false);
});

test('explicitly rejecting Kids Club does not create a positive requirement', () => {
  const items = extractRequirementsFromMessage('Do not add Kids Club or Infant Care. We do not need them.');
  assert.equal(items.some(item => item.field === 'kids_club'), false);
});

test('negative Kids Club and infant-care language is not parsed as a requirement', () => {
  const intent = fallbackRuleBasedParser('Do not add Kids Club or Infant Care. We do not need them.', []);
  assert.equal(intent.requiresKidsClub, false);
  assert.equal(intent.requiresInfantCare, false);
});

test('explicitly removing Kids Club creates a requirement tombstone', () => {
  const active = [{
    name: 'kids_club', field: 'kids_club', value: true, classification: 'MUST_HAVE' as const,
    source_type: 'explicit' as const, status: 'CONFIRMED' as const, confidence: 0.95,
    source_message_id: 'old-message', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
  }];
  const result = removeRequirementWithTombstone(active, [], 'kids_club', 'remove-message');
  assert.equal(result.activeRequirements.length, 0);
  assert.equal(result.removedRequirements[0]?.status, 'REMOVED');
});


test('total-stay budget is never converted to nightly without duration', () => {
  const extracted = extractTripEntities('Our total accommodation budget is $2,000 for the entire stay.');
  assert.equal(extracted.budget?.value.amount, 2000);
  assert.equal(extracted.budget?.value.scope, 'total_stay');
  assert.equal(Object.prototype.hasOwnProperty.call(extracted.budget?.value ?? {}, 'calculated_per_night'), false);
  const merged = mergeContextEntities({}, extracted, 'budget-no-duration', 'Our total accommodation budget is $2,000 for the entire stay.');
  assert.equal(merged.nightly_budget, undefined);
});

test('five-night duration is independent of travel dates', () => {
  const extracted = extractTripEntities('We will stay for 5 nights.');
  assert.equal(extracted.stay_duration?.value.nights, 5);
  assert.equal(extracted.travel_dates, undefined);
});

test('one week is normalized to seven nights', () => {
  const extracted = extractTripEntities('We will stay for one week.');
  assert.equal(extracted.stay_duration?.value.nights, 7);
});

test('six days remains a day duration and does not invent nights', () => {
  const extracted = extractTripEntities('We will stay for 6 days.');
  assert.equal(extracted.stay_duration?.value.days, 6);
  assert.equal(extracted.stay_duration?.value.nights, null);
});

test('duration correction replaces five nights with seven nights', () => {
  const first = extractTripEntities('We will stay for 5 nights.');
  const corrected = extractTripEntities('We will stay for 7 nights, not 5.');
  const merged = mergeContextEntities({ stay_duration: first.stay_duration }, corrected, 'duration-correction', 'We will stay for 7 nights, not 5.');
  assert.equal(merged.stay_duration?.value.nights, 7);
});

test('total budget and five nights produce a derived $400 average without changing total', () => {
  const initial = extractTripEntities('We will stay for 5 nights.');
  const budget = extractTripEntities('Our total accommodation budget is $2,000 for the entire stay.');
  const merged = mergeContextEntities({ stay_duration: initial.stay_duration }, budget, 'budget', 'Our total accommodation budget is $2,000 for the entire stay.');
  assert.equal(merged.budget?.value.amount, 2000);
  assert.equal(merged.budget?.value.scope, 'total_stay');
  assert.equal(Object.prototype.hasOwnProperty.call(merged.budget?.value ?? {}, 'calculated_per_night'), false);
  assert.equal(merged.nightly_budget?.value.amount, 400);
  assert.equal(merged.nightly_budget?.value.is_derived, true);
});

test('changing duration recalculates average and preserves total budget', () => {
  const duration5 = extractTripEntities('We will stay for 5 nights.');
  const budget = extractTripEntities('Our total accommodation budget is $2,000 for the entire stay.');
  const first = mergeContextEntities({ stay_duration: duration5.stay_duration }, budget, 'budget', 'budget');
  const duration7 = extractTripEntities('We will stay for 7 nights, not 5.');
  const corrected = mergeContextEntities({ stay_duration: first.stay_duration, budget: first.budget }, duration7, 'duration', 'We will stay for 7 nights, not 5.');
  assert.equal(corrected.budget?.value.amount, 2000);
  assert.equal(corrected.stay_duration?.value.nights, 7);
  assert.equal(Object.prototype.hasOwnProperty.call(corrected.budget?.value ?? {}, 'calculated_per_night'), false);
  assert.equal(corrected.nightly_budget?.value.amount, 285.71);
});

test('changing total budget preserves duration and recalculates average', () => {
  const duration = extractTripEntities('We will stay for 5 nights.');
  const budget2k = extractTripEntities('Our total accommodation budget is $2,000 for the entire stay.');
  const first = mergeContextEntities({ stay_duration: duration.stay_duration }, budget2k, 'budget-1', 'budget');
  const budget25 = extractTripEntities('Update the total accommodation budget to $2,500 for the entire stay.');
  const corrected = mergeContextEntities({ stay_duration: first.stay_duration, budget: first.budget }, budget25, 'budget-2', 'Update the total accommodation budget to $2,500 for the entire stay.');
  assert.equal(corrected.budget?.value.amount, 2500);
  assert.equal(corrected.stay_duration?.value.nights, 5);
  assert.equal(corrected.budget?.value.calculated_per_night, undefined);
  assert.equal(corrected.nightly_budget?.value.amount, 500);
});

test('canonical classifier preserves total budget scope and parses comma-separated amounts', () => {
  const state = createEmptyCanonicalState('budget-test');
  const result = classifyContextChange('Our total accommodation budget is now $2,000 for the entire stay.', state);
  const budget = result.signals.find(signal => signal.field === 'budget');
  assert.equal(budget?.value, 2000);
  assert.equal(budget?.budget_metadata?.amount, 2000);
  assert.equal(budget?.budget_metadata?.scope, 'TOTAL_STAY');
});

test('Bengali per-night budget wording is recognized by fallback and canonical classifiers', () => {
  const message = 'আমাদের দুইটা বাচ্চা আছে, একজনের বয়স ৪ বছর আরেকজনের ১ বছর। আমরা অরল্যান্ডো যেতে চাই, বাজেট রাতের জন্য ৪০০ ডলার। কিডস ক্লাব আর কানেক্টিং রুম দরকার।';
  const intent = fallbackRuleBasedParser(message, []);
  assert.equal(intent.maxBudgetPerNight, 400);
  assert.equal(intent.budgetAmount, 400);
  assert.equal(intent.budgetScope, 'PER_NIGHT');

  const result = classifyContextChange(message, createEmptyCanonicalState('bengali-nightly-budget'));
  const budget = result.signals.find(signal => signal.field === 'budget');
  assert.equal(budget?.value, 400);
  assert.equal(budget?.budget_metadata?.scope, 'PER_NIGHT');
});

test('canonical classifier extracts five nights without adding dates', () => {
  const state = createEmptyCanonicalState('duration-test');
  const result = classifyContextChange('We will stay for 5 nights.', state);
  const duration = result.signals.find(signal => signal.field === 'stay_duration');
  assert.equal(duration?.value.nights, 5);
  assert.equal(result.signals.some(signal => signal.field === 'dates'), false);
});

test('canonical duration correction replaces five nights with seven', () => {
  const first = processCanonicalConversationTurn(createEmptyCanonicalState('duration-correction'), { userMessage: 'We will stay for 5 nights.' });
  const second = processCanonicalConversationTurn(first.updatedState, { userMessage: 'We will stay for 7 nights, not 5.' });
  assert.equal(getActiveRequirementForField(second.updatedState, 'stay_duration')?.value.nights, 7);
  assert.equal(second.updatedState.nightly_budget, null);
});

test('canonical nightly average recalculates when duration changes from five to seven nights', () => {
  let state = createEmptyCanonicalState('canonical-duration-recalc');
  state = processCanonicalConversationTurn(state, { userMessage: 'Our total accommodation budget is $2,000 for the entire stay.' }).updatedState;
  state = processCanonicalConversationTurn(state, { userMessage: 'We will stay for 5 nights.' }).updatedState;
  assert.equal(state.nightly_budget?.amount, 400);
  state = processCanonicalConversationTurn(state, { userMessage: 'We will stay for 7 nights, not 5.' }).updatedState;
  assert.equal(state.nightly_budget?.amount, 285.71);
  const budgetRequirement = getActiveRequirementForField(state, 'budget');
  assert.equal(budgetRequirement?.value, 2000);
  assert.equal(budgetRequirement?.budget_metadata?.scope, 'TOTAL_STAY');
  assert.equal(getActiveRequirementForField(state, 'stay_duration')?.value.nights, 7);
});

test('review-model values stay synchronized after budget and duration corrections', () => {
  let state = createEmptyCanonicalState('review-sync');
  state = processCanonicalConversationTurn(state, { userMessage: 'Our total accommodation budget is $2,000 for the entire stay.' }).updatedState;
  let parsed = mapCanonicalStateToParsedIntent(state);
  assert.equal(parsed.totalStayBudget, 2000);
  assert.equal(parsed.stayDurationNights, null);
  assert.equal(parsed.averageNightlyBudget, null);

  state = processCanonicalConversationTurn(state, { userMessage: 'We will stay for 5 nights.' }).updatedState;
  parsed = mapCanonicalStateToParsedIntent(state);
  assert.equal(parsed.averageNightlyBudget, 400);

  state = processCanonicalConversationTurn(state, { userMessage: 'We will stay for 7 nights, not 5.' }).updatedState;
  parsed = mapCanonicalStateToParsedIntent(state);
  assert.equal(parsed.totalStayBudget, 2000);
  assert.equal(parsed.stayDurationNights, 7);
  assert.equal(parsed.averageNightlyBudget, 285.71);

  state = processCanonicalConversationTurn(state, { userMessage: 'Update the total accommodation budget to $2,500 for the entire stay.' }).updatedState;
  parsed = mapCanonicalStateToParsedIntent(state);
  assert.equal(parsed.totalStayBudget, 2500);
  assert.equal(parsed.stayDurationNights, 7);
  assert.equal(parsed.averageNightlyBudget, 357.14);
  assert.equal(state.nightly_budget?.amount, 357.14);
});

test('canonical mapping calculates average nightly budget only with total scope and known nights', () => {
  let state = createEmptyCanonicalState('canonical-budget');
  state = processCanonicalConversationTurn(state, { userMessage: 'Our total accommodation budget is $2,000 for the entire stay.' }).updatedState;
  let parsed = mapCanonicalStateToParsedIntent(state);
  assert.equal(parsed.maxBudgetPerNight, null);
  assert.equal(parsed.averageNightlyBudget, null);
  assert.equal(state.nightly_budget, null);
  state = processCanonicalConversationTurn(state, { userMessage: 'We will stay for 5 nights.' }).updatedState;
  parsed = mapCanonicalStateToParsedIntent(state);
  assert.equal(parsed.totalStayBudget, 2000);
  assert.equal(parsed.stayDurationNights, 5);
  assert.equal(parsed.averageNightlyBudget, 400);
  assert.equal(state.nightly_budget?.amount, 400);
  assert.equal(state.nightly_budget?.is_derived, true);
  assert.equal(parsed.maxBudgetPerNight, null);
});


test('fallback parser keeps total-stay budget out of nightly filter', () => {
  const intent = fallbackRuleBasedParser('Our total accommodation budget is $2,000 for the entire stay.', []);
  assert.equal(intent.budgetAmount, 2000);
  assert.equal(intent.budgetScope, 'TOTAL_STAY');
  assert.equal(intent.totalStayBudget, 2000);
  assert.equal(intent.maxBudgetPerNight, null);
});

test('fallback parser calculates average nightly budget only when total budget and nights are both known', () => {
  const intent = fallbackRuleBasedParser('Our total accommodation budget is $2,000 for the entire stay. We will stay for 5 nights.', []);
  assert.equal(intent.totalStayBudget, 2000);
  assert.equal(intent.stayDurationNights, 5);
  assert.equal(intent.averageNightlyBudget, 400);
  assert.equal(intent.maxBudgetPerNight, null);
});

test('fallback parser does not infer nightly scope from amount alone', () => {
  const intent = fallbackRuleBasedParser('Our budget is $300.', []);
  assert.equal(intent.budgetAmount, 300);
  assert.equal(intent.budgetScope, 'UNSPECIFIED');
  assert.equal(intent.maxBudgetPerNight, null);
});

test('fallback parser accepts an explicitly nightly budget', () => {
  const intent = fallbackRuleBasedParser('Our budget is $300 per night.', []);
  assert.equal(intent.budgetScope, 'PER_NIGHT');
  assert.equal(intent.maxBudgetPerNight, 300);
});

test('fallback parser extracts one week as seven nights', () => {
  const intent = fallbackRuleBasedParser('We will stay for one week.', []);
  assert.equal(intent.stayDurationNights, 7);
  assert.equal(intent.stayDurationDays, null);
});

test('fallback parser preserves six days without converting to nights', () => {
  const intent = fallbackRuleBasedParser('We will stay for 6 days.', []);
  assert.equal(intent.stayDurationNights, null);
  assert.equal(intent.stayDurationDays, 6);
});


test('arrival and departure dates are extracted separately from duration', () => {
  const extracted = extractTripEntities('We arrive June 10 and leave June 15.');
  assert.equal(extracted.travel_dates?.value.check_in, 'June 10');
  assert.equal(extracted.travel_dates?.value.check_out, 'June 15');
  const lowercase = extractTripEntities('we arrive june 10 and leave june 15.');
  assert.equal(lowercase.travel_dates?.value.check_in, 'June 10');
  assert.equal(lowercase.travel_dates?.value.check_out, 'June 15');
  assert.equal(extracted.stay_duration, undefined);
});

test('canonical classifier stores arrival and departure dates independently', () => {
  const result = classifyContextChange('We arrive June 10 and leave June 15.', createEmptyCanonicalState('date-test'));
  const dates = result.signals.find(signal => signal.field === 'dates');
  assert.equal(dates?.value.checkIn, 'June 10');
  assert.equal(dates?.value.checkOut, 'June 15');
  assert.equal(result.signals.some(signal => signal.field === 'stay_duration'), false);
});


test('canonical context reconstruction preserves separate budget, duration and nightly budget', () => {
  let state = createEmptyCanonicalState('reconstruct-budget');
  state = processCanonicalConversationTurn(state, { userMessage: 'Our total accommodation budget is $2,000 for the entire stay.' }).updatedState;
  state = processCanonicalConversationTurn(state, { userMessage: 'We will stay for 5 nights.' }).updatedState;
  const context = ensureCanonicalContext(state, 'reconstruct-budget');
  assert.equal(context.context.budget?.value.amount, 2000);
  assert.equal(context.context.budget?.value.scope, 'total_stay');
  assert.equal(context.context.stay_duration?.value.nights, 5);
  assert.equal(context.context.nightly_budget?.value.amount, 400);
  assert.equal(context.context.nightly_budget?.value.is_derived, true);
  assert.equal(Object.prototype.hasOwnProperty.call(context.context.budget?.value ?? {}, 'calculated_per_night'), false);
});

test('context adapter round-trip preserves explicit scope and separate duration fields', () => {
  let state = createEmptyCanonicalState('adapter-roundtrip');
  state = processCanonicalConversationTurn(state, { userMessage: 'Our total accommodation budget is $2,000 for the entire stay.' }).updatedState;
  state = processCanonicalConversationTurn(state, { userMessage: 'We will stay for 5 nights.' }).updatedState;
  const context = ensureCanonicalContext(state, 'adapter-roundtrip');
  const adapted = adaptContextToCanonicalState(context);
  const budget = getActiveRequirementForField(adapted, 'budget');
  const duration = getActiveRequirementForField(adapted, 'stay_duration');
  assert.equal(budget?.value.amount, 2000);
  assert.equal(budget?.value.scope, 'TOTAL_STAY');
  assert.equal(duration?.value.nights, 5);
  assert.equal(adapted.nightly_budget?.amount, 400);
  assert.equal(Object.prototype.hasOwnProperty.call(budget?.budget_metadata ?? {}, 'calculated_per_night'), false);
});

test('canonical context reconstruction does not infer nightly scope from amount', () => {
  let state = createEmptyCanonicalState('reconstruct-unscoped-budget');
  state = processCanonicalConversationTurn(state, { userMessage: 'Our budget is $300.' }).updatedState;
  const context = ensureCanonicalContext(state, 'reconstruct-unscoped-budget');
  assert.equal(context.context.budget?.value.amount, 300);
  assert.equal(context.context.budget?.value.scope, 'unspecified');
  assert.equal(context.context.nightly_budget, undefined);
});

console.log('Phase 2 context regression tests completed.');
