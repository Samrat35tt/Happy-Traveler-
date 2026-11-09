/**
-- ==============================================================================
-- lib/operations/cost-intelligence-service.ts
-- Phase 11: Module 7 — AI Cost Intelligence & Unit Margin Tracking
-- ==============================================================================
*/

import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { getInMemoryEvents } from '@/lib/intelligence/analytics-engine';
import { CostRecord, CostTrackingSummary, CostNature } from './types';

// In-memory cost store
const inMemoryCostRecords: CostRecord[] = [];

// Estimated pricing per million tokens
const AI_TOKEN_RATES: Record<string, { inputPerM: number; outputPerM: number }> = {
  'gemini-1.5-flash': { inputPerM: 0.075, outputPerM: 0.30 },
  'gemini-1.5-pro': { inputPerM: 1.25, outputPerM: 5.00 },
  'claude-3-5-sonnet': { inputPerM: 3.00, outputPerM: 15.00 },
};

/**
 * Record an operational cost item
 */
export async function recordCost(input: {
  recordDate?: string;
  serviceName: CostRecord['serviceName'];
  usageType: string;
  usageAmount: number;
  costUsd: number;
  costNature: CostNature;
  metadata?: Record<string, unknown>;
}): Promise<CostRecord> {
  const record: CostRecord = {
    id: crypto.randomUUID(),
    recordId: `CST-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    recordDate: input.recordDate || new Date().toISOString().split('T')[0],
    serviceName: input.serviceName,
    usageType: input.usageType,
    usageAmount: input.usageAmount,
    costUsd: Math.round(input.costUsd * 10000) / 10000,
    costNature: input.costNature,
    currency: 'USD',
    metadata: input.metadata || {},
    createdAt: new Date().toISOString(),
  };

  inMemoryCostRecords.push(record);

  // Attempt database persistence
  try {
    const admin = createAdminClient();
    await admin.from('cost_tracking_records').insert({
      id: record.id,
      record_id: record.recordId,
      record_date: record.recordDate,
      service_name: record.serviceName,
      usage_type: record.usageType,
      usage_amount: record.usageAmount,
      cost_usd: record.costUsd,
      cost_nature: record.costNature,
      currency: record.currency,
      metadata: record.metadata,
      created_at: record.createdAt,
    });
  } catch (err) {
    // Non-blocking in-memory fallback
  }

  return record;
}

/**
 * Record estimated token consumption for an AI call
 */
export async function trackAiTokenCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  metadata?: Record<string, unknown>
): Promise<CostRecord> {
  const rates = AI_TOKEN_RATES[model] || AI_TOKEN_RATES['gemini-1.5-flash'];
  const inputCost = (inputTokens / 1_000_000) * rates.inputPerM;
  const outputCost = (outputTokens / 1_000_000) * rates.outputPerM;
  const totalCost = inputCost + outputCost;

  return recordCost({
    serviceName: model.includes('gemini') ? 'GEMINI_AI' : 'CLAUDE_AI',
    usageType: `LLM_TOKENS_${model.toUpperCase()}`,
    usageAmount: inputTokens + outputTokens,
    costUsd: totalCost,
    costNature: 'ESTIMATED_CALCULATION',
    metadata: {
      model,
      inputTokens,
      outputTokens,
      ...metadata,
    },
  });
}

/**
 * Generate a comprehensive cost tracking summary with unit economics
 */
export function getCostTrackingSummary(periodDays = 30): CostTrackingSummary {
  const now = Date.now();
  const windowMs = periodDays * 24 * 60 * 60 * 1000;
  const cutoff = now - windowMs;

  const relevant = inMemoryCostRecords.filter((r) => new Date(r.createdAt).getTime() >= cutoff);

  let totalCostUsd = 0;
  let aiCostUsd = 0;
  let infrastructureCostUsd = 0;
  let hasActual = false;

  const breakdownByService: Record<string, { costUsd: number; costNature: CostNature }> = {};

  for (const r of relevant) {
    totalCostUsd += r.costUsd;
    if (r.serviceName === 'GEMINI_AI' || r.serviceName === 'CLAUDE_AI') {
      aiCostUsd += r.costUsd;
    } else {
      infrastructureCostUsd += r.costUsd;
    }

    if (r.costNature === 'ACTUAL_INVOICE') {
      hasActual = true;
    }

    if (!breakdownByService[r.serviceName]) {
      breakdownByService[r.serviceName] = { costUsd: 0, costNature: r.costNature };
    }
    breakdownByService[r.serviceName].costUsd += r.costUsd;
  }

  // Calculate unit economics against verified events
  const events = getInMemoryEvents();
  const searchCount = events.filter((e) => e.eventName === 'TRAVEL_SEARCH_STARTED').length;
  const recommendationCount = events.filter((e) => e.eventName === 'RECOMMENDATION_RESULTS_RETURNED').length;

  const costPerSearchUsd = searchCount > 0 ? Math.round((totalCostUsd / searchCount) * 10000) / 10000 : null;
  const costPerRecommendationUsd =
    recommendationCount > 0 ? Math.round((totalCostUsd / recommendationCount) * 10000) / 10000 : null;

  return {
    periodDays,
    totalCostUsd: Math.round(totalCostUsd * 100) / 100,
    aiCostUsd: Math.round(aiCostUsd * 100) / 100,
    infrastructureCostUsd: Math.round(infrastructureCostUsd * 100) / 100,
    costPerSearchUsd,
    costPerRecommendationUsd,
    breakdownByService,
    status: hasActual ? 'AUDITED' : 'ESTIMATED',
  };
}

/**
 * Reset cost records store (for testing)
 */
export function resetCostTrackingStore(): void {
  inMemoryCostRecords.length = 0;
}
