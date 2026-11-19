import assert from 'node:assert/strict';
import { classifyUserMessage } from '../lib/engine/input-classifier';
import { extractRequirementsFromMessage } from '../lib/conversation-intelligence/extraction/requirement-extractor';
import { extractTripEntities } from '../lib/conversation-intelligence/extraction/entity-extractor';
import { mergeContextEntities } from '../lib/conversation-intelligence/context/context-merger';
import { fallbackRuleBasedParser } from '../lib/engine/openai';
import { resolveConversationTurn } from '../lib/conversation-intelligence/context/context-resolver';

const history = [{ sender: 'user' as const, text: 'We are planning a family trip to Miami.' }];

function test(name: string, fn: () => void) {
  fn();
  console.log(`PASS ${name}`);
}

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

test('destination and occupancy on a first turn do not implicitly authorize hotel search', () => {
  const result = classifyUserMessage('We are going to Miami with 2 children, ages 4 and 9');
  assert.equal(result.isSearchAuthorized, false);
});

test('explicit search remains authorized when destination and occupancy are present', () => {
  const result = classifyUserMessage('Find hotels in Miami for 2 children, ages 4 and 9');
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

test('removing laundry service does not leave it in fallback intent', () => {
  const intent = fallbackRuleBasedParser('We no longer need laundry service.', []);
  assert.equal(intent.requiresLaundry, false);
  assert.equal(intent.keyAmenities?.includes('Laundry'), false);
});

test('removing a pool does not leave it in fallback intent', () => {
  const intent = fallbackRuleBasedParser('We no longer need a pool.', []);
  assert.equal(intent.requiresPool, false);
  assert.equal(intent.keyAmenities?.includes('Pool'), false);
});

test('removing breakfast does not leave it in fallback amenities', () => {
  const intent = fallbackRuleBasedParser('We no longer need breakfast.', []);
  assert.equal(intent.keyAmenities?.includes('Breakfast'), false);
});

test('removing a kitchen does not leave it in fallback amenities', () => {
  const intent = fallbackRuleBasedParser('We no longer need a full kitchen.', []);
  assert.equal(intent.requiresKitchen, false);
  assert.equal(intent.keyAmenities?.includes('Kitchen'), false);
});

test('removing laundry service tombstones the existing canonical requirement', () => {
  const existingContext: any = {
    conversation_id: 'test-conversation',
    turn_id: 'old-turn',
    state_version: 1,
    intent: { primary: 'FAMILY_TRAVEL', secondary: [], confidence: 0.9 },
    context: {
      destination: {
        value: 'Miami',
        source_message_id: 'old-message',
        source_type: 'explicit',
        confidence: 0.98,
        confirmation_status: 'confirmed',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    },
    requirements: [{
      id: 'req_laundry',
      name: 'laundry_service',
      field: 'laundry',
      value: 'LAUNDRY_SERVICE',
      classification: 'PREFERRED',
      source_type: 'explicit',
      status: 'CONFIRMED',
      confidence: 0.95,
      source_message_id: 'old-message',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    }],
    lifecycle_history: [],
  };
  const updated = resolveConversationTurn({
    conversationId: 'test-conversation',
    turnId: 'new-turn',
    userMessage: 'We no longer need laundry service.',
    existingContext,
    sourceMessageId: 'new-message',
  });
  const laundry = updated.requirements.find(item => item.field === 'laundry');
  assert.equal(laundry?.status, 'REMOVED');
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

test('removing supervised infant care does not leave it in fallback intent', () => {
  const intent = fallbackRuleBasedParser('We no longer need infant care.', [1]);
  assert.equal(intent.requiresInfantCare, false);
  assert.equal(intent.requiresInfantCareOrBabysitting, false);
});

test('removing babysitting does not leave it in fallback intent', () => {
  const intent = fallbackRuleBasedParser('We no longer need babysitting.', [1]);
  assert.equal(intent.requiresBabysitting, false);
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

console.log('Phase 2 context regression tests completed.');
