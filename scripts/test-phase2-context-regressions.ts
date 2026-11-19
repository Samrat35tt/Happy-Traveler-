import assert from 'node:assert/strict';
import { classifyUserMessage } from '../lib/engine/input-classifier';
import { extractRequirementsFromMessage } from '../lib/conversation-intelligence/extraction/requirement-extractor';
import { extractTripEntities } from '../lib/conversation-intelligence/extraction/entity-extractor';
import { mergeContextEntities } from '../lib/conversation-intelligence/context/context-merger';
import { fallbackRuleBasedParser } from '../lib/engine/openai';
import { removeRequirementWithTombstone } from '../lib/conversation-intelligence/requirements/requirement-lifecycle';
import { evaluateSearchAuthorization } from '../lib/engine/search-authorizer';

const history = [{ sender: 'user' as const, text: 'We are planning a family trip to Miami.' }];

function test(name: string, fn: () => void) {
  fn();
  console.log(`PASS ${name}`);
}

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

console.log('Phase 2 context regression tests completed.');
