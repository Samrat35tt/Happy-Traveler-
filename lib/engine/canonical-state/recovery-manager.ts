/**
 * HappyTraveler — Phase 4: Progress & Loop Prevention
 * Module: Recovery Manager
 *
 * Implements the 3-attempt clarification & no-progress recovery policy:
 *  - Attempt 1: Rephrase the question in simpler language
 *  - Attempt 2: Provide examples, alternatives, or a skip option (RECOVER_CONVERSATION)
 *  - Attempt 3+: Stop repeating, explain what cannot be completed, and offer another path (HANDOFF_OR_PAUSE)
 */

import { BlueprintDecisionAction } from './execution-permission';

export interface RecoveryInput {
  attemptCount: number;
  consecutiveNoProgressTurns: number;
  unresolvedField?: string;
  originalQuestion?: string;
  isBengali?: boolean;
}

export interface RecoveryPlan {
  strategy: 'REPHRASE' | 'EXAMPLES_OR_SKIP' | 'STOP_AND_ALTERNATIVE';
  recommended_action: BlueprintDecisionAction;
  message: string;
}

export function buildLoopRecoveryPlan(input: RecoveryInput): RecoveryPlan {
  const {
    attemptCount,
    consecutiveNoProgressTurns,
    unresolvedField = 'trip details',
    originalQuestion,
    isBengali = false,
  } = input;

  const effectiveAttempts = Math.max(attemptCount, consecutiveNoProgressTurns);
  const label = unresolvedField.replace(/_/g, ' ');

  if (effectiveAttempts >= 3) {
    return {
      strategy: 'STOP_AND_ALTERNATIVE',
      recommended_action: 'HANDOFF_OR_PAUSE',
      message: isBengali
        ? `আমি আর একই প্রশ্ন পুনরাবৃত্তি করব না। "${label}" নিশ্চিত না হওয়ায় এই ধাপটি এখন থামাচ্ছি — আপনি চাইলে অন্য শহর দেখতে পারেন বা সরাসরি হোটেলের সাধারণ তথ্য জানতে পারেন।`
        : `I won't keep repeating this question. Since "${label}" isn't confirmed yet, I'm pausing this step — you can explore destination ideas, ask general hotel questions, or come back to this anytime.`,
    };
  }

  if (effectiveAttempts === 2) {
    return {
      strategy: 'EXAMPLES_OR_SKIP',
      recommended_action: 'RECOVER_CONVERSATION',
      message: isBengali
        ? `সহজভাবে বললে, আপনি চাইলে "${label}"-এর একটি উদাহরণ দিতে পারেন অথবা এটি স্কিপ করে পরের ধাপে যেতে পারেন।`
        : `To make this easier for "${label}", you can share an example (for instance: Orlando, 2 adults, or "$300/night"), or say "skip" to move forward without it.`,
    };
  }

  return {
    strategy: 'REPHRASE',
    recommended_action: 'ASK_CLARIFICATION',
    message:
      originalQuestion ||
      (isBengali
        ? `অনুগ্রহ করে আপনার "${label}" সম্পর্কে একটু স্পষ্ট করে জানাবেন?`
        : `Could you clarify your ${label} in simple terms so I can help?`),
  };
}
