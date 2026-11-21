import assert from 'node:assert/strict';
import { createEmptyCanonicalState } from '../lib/engine/canonical-state/lifecycle-engine';
import { evaluateOperationReadiness } from '../lib/engine/canonical-state/readiness-evaluator';
import { getOperationPolicy, OPERATION_REGISTRY } from '../lib/engine/canonical-state/operation-registry';
import { CanonicalConversationState, TravelRequirement } from '../lib/engine/canonical-state/types';

function test(name: string, fn: () => void) {
  fn();
  console.log(`PASS ${name}`);
}

function makeRequirement(field: string, value: unknown, status: TravelRequirement['status'] = 'ACTIVE'): TravelRequirement {
  const now = new Date(0).toISOString();
  return {
    requirement_id: field,
    field,
    value,
    priority: 'MUST_HAVE',
    status,
    provenance: 'EXPLICIT',
    confidence: 1,
    source_message_id: 'phase3-test',
    created_at: now,
    updated_at: now,
    confirmed_at: now,
    removed_at: null,
    supersedes_requirement_id: null,
  };
}

function makeState(requirements: TravelRequirement[] = []): CanonicalConversationState {
  const state = createEmptyCanonicalState('phase3-operation-registry-test');
  state.active_requirements = Object.fromEntries(
    requirements.map((requirement) => [requirement.requirement_id, requirement])
  );
  return state;
}

test('registry contains only the audited operation families', () => {
  assert.deepEqual(Object.keys(OPERATION_REGISTRY).sort(), [
    'DESTINATION_DISCOVERY',
    'GENERAL_TRAVEL_QUESTION',
    'HOTEL_COMPARISON',
    'HOTEL_DISCOVERY',
    'HOTEL_INFORMATION',
    'LIVE_AVAILABILITY',
  ].sort());
});

test('unknown operations fail closed', () => {
  const result = evaluateOperationReadiness(makeState(), 'NOT_A_REAL_OPERATION');
  assert.equal(result.status, 'UNSUPPORTED_OPERATION');
  assert.equal(result.can_proceed, false);
});

test('live availability remains unsupported even when common inputs exist', () => {
  const state = makeState([
    makeRequirement('destination', 'Orlando, FL'),
    makeRequirement('dates', { checkIn: '2027-02-01', checkOut: '2027-02-05' }),
    makeRequirement('adults_count', 2),
  ]);
  const result = evaluateOperationReadiness(state, 'LIVE_AVAILABILITY');
  assert.equal(result.status, 'UNSUPPORTED_OPERATION');
  assert.equal(result.can_proceed, false);
  assert.equal(getOperationPolicy('LIVE_AVAILABILITY')?.supported, false);
});

test('hotel discovery requires a destination', () => {
  const result = evaluateOperationReadiness(makeState(), 'HOTEL_DISCOVERY');
  assert.equal(result.status, 'INSUFFICIENT_INPUT');
  assert.deepEqual(result.missing_mandatory_fields, ['destination']);
  assert.equal(result.can_proceed, false);
});

test('hotel discovery rejects blank, non-string and empty-object destinations', () => {
  for (const invalidDestination of ['   ', 42, {}, [], null]) {
    const result = evaluateOperationReadiness(
      makeState([makeRequirement('destination', invalidDestination)]),
      'HOTEL_DISCOVERY'
    );
    assert.equal(result.status, 'INSUFFICIENT_INPUT');
    assert.deepEqual(result.missing_mandatory_fields, ['destination']);
    assert.equal(result.can_proceed, false);
  }
});

test('comparison targets safely ignore non-string and blank entries', () => {
  const result = evaluateOperationReadiness(makeState(), 'HOTEL_COMPARISON', {
    comparisonTargets: ['Hotel A', null as unknown as string, '  ', 7 as unknown as string],
  });
  assert.equal(result.status, 'INSUFFICIENT_INPUT');
  assert.equal(result.can_proceed, false);
});

test('hotel discovery can proceed without optional dates or occupancy', () => {
  const state = makeState([makeRequirement('destination', 'Orlando, FL')]);
  const result = evaluateOperationReadiness(state, 'HOTEL_DISCOVERY');
  assert.equal(result.status, 'READY');
  assert.equal(result.can_proceed, true);
  assert.deepEqual(result.missing_recommended_fields, ['adults_count']);
});

test('invalid occupancy values remain missing recommended inputs', () => {
  for (const invalidAdults of [0, 1.5, -1, '2']) {
    const state = makeState([
      makeRequirement('destination', 'Orlando, FL'),
      makeRequirement('adults_count', invalidAdults),
    ]);
    const result = evaluateOperationReadiness(state, 'HOTEL_DISCOVERY');
    assert.equal(result.status, 'READY');
    assert.deepEqual(result.missing_recommended_fields, ['adults_count']);
  }
});

test('hotel discovery blocks on a destination conflict', () => {
  const state = makeState([makeRequirement('destination', 'Orlando, FL', 'CONFLICTED')]);
  const result = evaluateOperationReadiness(state, 'HOTEL_DISCOVERY');
  assert.equal(result.status, 'CONFLICTED');
  assert.deepEqual(result.conflicted_fields, ['destination']);
  assert.equal(result.can_proceed, false);
});

test('a dates conflict does not block broad catalog discovery', () => {
  const state = makeState([
    makeRequirement('destination', 'Orlando, FL'),
    makeRequirement('dates', 'February 1 to February 5', 'CONFLICTED'),
  ]);
  const result = evaluateOperationReadiness(state, 'HOTEL_DISCOVERY');
  assert.equal(result.status, 'READY');
  assert.equal(result.can_proceed, true);
});

test('general travel answers are not blocked by unrelated requirement conflicts', () => {
  const state = makeState([makeRequirement('destination', 'Orlando, FL', 'CONFLICTED')]);
  const result = evaluateOperationReadiness(state, 'GENERAL_TRAVEL_QUESTION');
  assert.equal(result.status, 'READY');
  assert.equal(result.can_proceed, true);
});

test('hotel information is an answer operation and does not require trip fields', () => {
  const result = evaluateOperationReadiness(makeState(), 'HOTEL_INFORMATION');
  assert.equal(result.status, 'READY');
  assert.equal(result.can_proceed, true);
});

test('hotel comparison requires at least two distinct non-empty targets', () => {
  const oneTarget = evaluateOperationReadiness(makeState(), 'HOTEL_COMPARISON', {
    comparisonTargets: ['Hotel A', 'Hotel A', ' '],
  });
  assert.equal(oneTarget.status, 'INSUFFICIENT_INPUT');
  assert.equal(oneTarget.can_proceed, false);

  const twoTargets = evaluateOperationReadiness(makeState(), 'HOTEL_COMPARISON', {
    comparisonTargets: ['Hotel A', 'Hotel B', 'Hotel B'],
  });
  assert.equal(twoTargets.status, 'READY');
  assert.equal(twoTargets.can_proceed, true);
});
