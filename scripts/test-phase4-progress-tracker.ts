import assert from 'node:assert/strict';
import { createEmptyCanonicalState } from '../lib/engine/canonical-state/lifecycle-engine';
import { recordConversationProgress } from '../lib/engine/canonical-state/progress-tracker';

let passed = 0;
function testCase(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

testCase('new information records progress and resets the no-progress streak', () => {
  const initial = createEmptyCanonicalState('progress-new');
  const prior = {
    ...initial,
    progress: {
      turn_count: 2,
      consecutive_no_progress_turns: 2,
      last_event: 'NO_MEANINGFUL_PROGRESS' as const,
      last_input_fingerprint: null,
      repeated_input_count: 0,
      recent_input_fingerprints: [],
      last_progress_at: null,
      recovery_stage: 'RECOVERING' as const,
    },
  };
  const next = recordConversationProgress(prior, {
    userMessage: 'We are going to Orlando',
    signals: [{ changeType: 'NEW_INFORMATION' }],
    operation: 'HOTEL_DISCOVERY',
  });
  assert.equal(next.progress?.last_event, 'INFORMATION_ADDED');
  assert.equal(next.progress?.consecutive_no_progress_turns, 0);
  assert.equal(next.progress?.recovery_stage, 'NORMAL');
});

testCase('unrelated turns increase no-progress count without changing requirements', () => {
  const initial = createEmptyCanonicalState('progress-none');
  const first = recordConversationProgress(initial, {
    userMessage: 'Tell me something else',
    signals: [{ changeType: 'EXISTING_INFORMATION' }],
    operation: 'GENERAL_TRAVEL_QUESTION',
  });
  const second = recordConversationProgress(first, {
    userMessage: 'What about something else?',
    signals: [],
    operation: 'GENERAL_TRAVEL_QUESTION',
  });
  assert.equal(second.progress?.consecutive_no_progress_turns, 2);
  assert.equal(second.progress?.recovery_stage, 'RECOVERING');
  assert.deepEqual(second.active_requirements, {});
});

testCase('three no-progress turns suggest pausing the unresolved operation', () => {
  const initial = createEmptyCanonicalState('progress-pause');
  const one = recordConversationProgress(initial, { userMessage: 'hmm', signals: [] });
  const two = recordConversationProgress(one, { userMessage: 'not sure', signals: [] });
  const three = recordConversationProgress(two, { userMessage: 'maybe later', signals: [] });
  assert.equal(three.progress?.recovery_stage, 'PAUSE_SUGGESTED');
  assert.equal(three.progress?.consecutive_no_progress_turns, 3);
});

testCase('repeated message fingerprints are counted without treating repetition as progress', () => {
  const initial = createEmptyCanonicalState('progress-repeat');
  const first = recordConversationProgress(initial, { userMessage: '  I am flexible  ', signals: [] });
  const second = recordConversationProgress(first, { userMessage: 'i am   flexible', signals: [] });
  assert.equal(second.progress?.repeated_input_count, 1);
  assert.equal(second.progress?.last_event, 'NO_MEANINGFUL_PROGRESS');
});

testCase('an explicit operation change is recorded as a direction change', () => {
  const initial = { ...createEmptyCanonicalState('progress-direction'), last_operation: 'HOTEL_DISCOVERY' as const };
  const next = recordConversationProgress(initial, {
    userMessage: 'Actually, help me choose a destination',
    signals: [],
    operation: 'DESTINATION_DISCOVERY',
  });
  assert.equal(next.progress?.last_event, 'DIRECTION_CHANGED');
  assert.equal(next.progress?.consecutive_no_progress_turns, 0);
});

console.log(`\nPhase 4 progress tracker: ${passed} tests passed.`);
