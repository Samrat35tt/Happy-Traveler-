/**
 * HappyTraveler — Phase 4: Progress & Loop Prevention
 * Module: Loop Detector & Execution Guards
 *
 * Detects repeated clarification questions, duplicate identical executions,
 * and excessive orchestration depth / tool calls per turn.
 */

import crypto from 'crypto';
import { CanonicalConversationState } from './types';

export const MAX_ORCHESTRATION_DEPTH = 4;
export const MAX_TOOL_CALLS_PER_TURN = 8;

export interface LoopDetectionInput {
  canonicalState?: CanonicalConversationState | null;
  candidateQuestion?: string | null;
  executionSignature?: string | null;
  orchestrationDepth?: number;
  toolCallsThisTurn?: number;
  contextChangedThisTurn?: boolean;
}

export interface LoopDetectionResult {
  loop_detected: boolean;
  duplicate_question_detected: boolean;
  duplicate_execution_detected: boolean;
  depth_limit_exceeded: boolean;
  tool_limit_exceeded: boolean;
  reasons: string[];
}

export function buildExecutionSignature(parts: {
  operation: string;
  destination?: string | null;
  criteriaKey?: string;
}): string {
  const raw = `${parts.operation}|${(parts.destination || '').toLowerCase()}|${parts.criteriaKey || ''}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

export function detectConversationLoops(
  input: LoopDetectionInput
): LoopDetectionResult {
  const {
    canonicalState,
    candidateQuestion,
    executionSignature,
    orchestrationDepth = 0,
    toolCallsThisTurn = 0,
    contextChangedThisTurn = false,
  } = input;

  const loopCtrl = canonicalState?.loop_control;
  const reasons: string[] = [];

  let duplicateQuestion = false;
  if (candidateQuestion && candidateQuestion.trim()) {
    const normQ = candidateQuestion.trim().toLowerCase();
    const recent = loopCtrl?.recent_questions || [];
    if (
      loopCtrl?.last_question_asked?.trim().toLowerCase() === normQ ||
      recent.some((q) => q.trim().toLowerCase() === normQ)
    ) {
      duplicateQuestion = true;
      reasons.push('Duplicate clarification question detected.');
    }
  }

  let duplicateExecution = false;
  if (
    executionSignature &&
    !contextChangedThisTurn &&
    loopCtrl?.last_execution_signature === executionSignature
  ) {
    duplicateExecution = true;
    reasons.push('Duplicate identical execution signature detected without context changes.');
  }

  const depthExceeded = orchestrationDepth > MAX_ORCHESTRATION_DEPTH;
  if (depthExceeded) {
    reasons.push(`Orchestration depth (${orchestrationDepth}) exceeded limit (${MAX_ORCHESTRATION_DEPTH}).`);
  }

  const toolExceeded = toolCallsThisTurn > MAX_TOOL_CALLS_PER_TURN;
  if (toolExceeded) {
    reasons.push(`Tool calls (${toolCallsThisTurn}) exceeded per-turn limit (${MAX_TOOL_CALLS_PER_TURN}).`);
  }

  return {
    loop_detected: duplicateQuestion || duplicateExecution || depthExceeded || toolExceeded,
    duplicate_question_detected: duplicateQuestion,
    duplicate_execution_detected: duplicateExecution,
    depth_limit_exceeded: depthExceeded,
    tool_limit_exceeded: toolExceeded,
    reasons,
  };
}
