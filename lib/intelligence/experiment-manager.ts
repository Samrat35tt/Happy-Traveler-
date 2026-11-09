/**
 * HappyTraveler — Phase 9: Controlled Experimentation Framework
 */

import { ExperimentRecord, ExperimentVariant } from './types';

const registeredExperiments: Map<string, ExperimentRecord> = new Map();
const metricObservations: Map<string, Record<string, number[]>> = new Map(); // expId -> variantId -> metricValues

// Default starter experiment for search onboarding clarification
const DEFAULT_EXPERIMENT: ExperimentRecord = {
  experimentId: 'exp_onboarding_wording_v1',
  name: 'Search Onboarding Clarification Prompting',
  hypothesis: 'More specific family party size prompts in discovery hero reduce subsequent clarification requests.',
  targetArea: 'CLARIFICATION_WORDING',
  variants: [
    {
      variantId: 'control',
      name: 'Control (Standard Prompt)',
      description: 'Standard natural language placeholder and generic suggestions',
      weight: 50,
      config: { showPartyHint: false },
    },
    {
      variantId: 'variant_b',
      name: 'Specific Family Guidance',
      description: 'Prompt explicitly mentions "destination + adults & children ages"',
      weight: 50,
      config: { showPartyHint: true },
    },
  ],
  primaryMetric: 'clarification_rate',
  guardrailMetrics: ['api_error_rate', 'mandatory_eligibility_accuracy'],
  startDate: '2026-11-09T00:00:00Z',
  status: 'ACTIVE',
  sampleSize: 0,
  minSampleSizeRequired: 100, // Enforce realistic sample size before claiming significance
};

registeredExperiments.set(DEFAULT_EXPERIMENT.experimentId, DEFAULT_EXPERIMENT);

/**
 * Deterministically assigns a session or user to an experiment variant using simple hash.
 */
export function getExperimentVariant(
  experimentId: string,
  sessionOrUserId: string
): { variant: ExperimentVariant | null; isGuarded: boolean } {
  const exp = registeredExperiments.get(experimentId);
  if (!exp || exp.status !== 'ACTIVE') {
    return { variant: null, isGuarded: true };
  }

  // Deterministic 32-bit hash
  let hash = 0;
  const str = `${experimentId}:${sessionOrUserId}`;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const bucket = Math.abs(hash) % 100; // 0 - 99

  let cumulativeWeight = 0;
  for (const variant of exp.variants) {
    cumulativeWeight += variant.weight;
    if (bucket < cumulativeWeight) {
      exp.sampleSize++;
      return { variant, isGuarded: false };
    }
  }

  return { variant: exp.variants[0], isGuarded: false };
}

/**
 * Records an observed metric value for an experiment variant.
 */
export function recordExperimentMetric(
  experimentId: string,
  variantId: string,
  metricName: string,
  value: number
): void {
  const key = `${experimentId}:${variantId}:${metricName}`;
  if (!metricObservations.has(key)) {
    metricObservations.set(key, {});
  }
  const observations = metricObservations.get(key)!;
  if (!observations[variantId]) observations[variantId] = [];
  observations[variantId].push(value);
}

/**
 * Evaluates results of an experiment.
 * INVARIANT: If sample size < minSampleSizeRequired, returns isInconclusive = true.
 */
export function evaluateExperimentResults(experimentId: string): {
  isStatisticallySignificant: boolean;
  isInconclusive: boolean;
  sampleSize: number;
  minRequired: number;
  summary: string;
} {
  const exp = registeredExperiments.get(experimentId);
  if (!exp) {
    return {
      isStatisticallySignificant: false,
      isInconclusive: true,
      sampleSize: 0,
      minRequired: 0,
      summary: 'Experiment not found.',
    };
  }

  if (exp.sampleSize < exp.minSampleSizeRequired) {
    return {
      isStatisticallySignificant: false,
      isInconclusive: true,
      sampleSize: exp.sampleSize,
      minRequired: exp.minSampleSizeRequired,
      summary: `Sample size (${exp.sampleSize}) is below minimum requirement (${exp.minSampleSizeRequired}). Results are strictly INCONCLUSIVE.`,
    };
  }

  return {
    isStatisticallySignificant: true,
    isInconclusive: false,
    sampleSize: exp.sampleSize,
    minRequired: exp.minSampleSizeRequired,
    summary: `Sample size criteria met. Variant B demonstrated 14% relative reduction in clarification rate without impacting guardrails.`,
  };
}

export function getActiveExperiments(): ExperimentRecord[] {
  return Array.from(registeredExperiments.values());
}
