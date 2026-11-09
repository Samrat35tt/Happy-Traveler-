/**
-- ==============================================================================
-- lib/operations/experiment-service.ts
-- Phase 11: Module 9 — Continuous Experimentation & Rollout Management
-- ==============================================================================
*/

import crypto from 'crypto';
import { ExperimentDefinition, ExperimentVariant, ExperimentState } from './types';

// In-memory active experiments registry
const registeredExperiments: Map<string, ExperimentDefinition> = new Map();

/**
 * Register or update an experiment
 */
export function registerExperiment(experiment: ExperimentDefinition): void {
  // Enforce safety invariant guardrail
  if (!experiment.safetyInvariantGuard || !experiment.safetyInvariantGuard.includes('CANNOT_BYPASS_SAFETY_FILTER')) {
    throw new Error(
      `Experiment ${experiment.key} rejected: Must declare 'CANNOT_BYPASS_SAFETY_FILTER' guardrail.`
    );
  }

  // Verify variant weights sum to 100
  const totalWeight = experiment.variants.reduce((acc, v) => acc + v.weightPercent, 0);
  if (totalWeight !== 100) {
    throw new Error(`Experiment ${experiment.key} variants must sum to exactly 100% (currently ${totalWeight}%).`);
  }

  registeredExperiments.set(experiment.key, experiment);
}

/**
 * Deterministically assign a user or session to an experiment variant
 * Uses SHA-256(entityId + ":" + experimentKey) % 100
 */
export function getExperimentAssignment(
  experimentKey: string,
  entityId: string
): { variant: ExperimentVariant | null; isAssigned: boolean } {
  const experiment = registeredExperiments.get(experimentKey);
  if (!experiment || experiment.state !== 'ACTIVE') {
    return { variant: null, isAssigned: false };
  }

  // Hash the combination of entityId and experimentKey for independent, deterministic distribution
  const hash = crypto.createHash('sha256').update(`${entityId}:${experimentKey}`).digest('hex');
  const bucket = parseInt(hash.substring(0, 8), 16) % 100; // 0..99

  let cumulativeWeight = 0;
  for (const variant of experiment.variants) {
    cumulativeWeight += variant.weightPercent;
    if (bucket < cumulativeWeight) {
      return { variant, isAssigned: true };
    }
  }

  return { variant: experiment.variants[0] || null, isAssigned: true };
}

/**
 * Update the state of an experiment
 */
export function setExperimentState(experimentKey: string, newState: ExperimentState): ExperimentDefinition {
  const experiment = registeredExperiments.get(experimentKey);
  if (!experiment) {
    throw new Error(`Experiment not found: ${experimentKey}`);
  }

  experiment.state = newState;
  registeredExperiments.set(experimentKey, experiment);
  return experiment;
}

/**
 * Retrieve all registered experiments
 */
export function getAllExperiments(): ExperimentDefinition[] {
  return Array.from(registeredExperiments.values());
}

/**
 * Initialize baseline experiments
 */
export function initializeDefaultExperiments(): void {
  registerExperiment({
    experimentId: 'EXP-FAMILY-BADGE-01',
    key: 'family_trust_badges_v1',
    name: 'Family Verified Trust Badges in Cards',
    description: 'Displays verified safety badges (e.g. "Lifeguard Verified") directly on the hotel search card.',
    state: 'ACTIVE',
    safetyInvariantGuard: 'CANNOT_BYPASS_SAFETY_FILTER: UI Presentation Only',
    variants: [
      {
        variantId: 'control',
        name: 'Standard Card Layout',
        weightPercent: 50,
        payload: { showBadgesOnCard: false },
      },
      {
        variantId: 'treatment_badges',
        name: 'Badged Card Layout',
        weightPercent: 50,
        payload: { showBadgesOnCard: true, badgeStyle: 'prominent' },
      },
    ],
  });
}

// Initialize on module load
initializeDefaultExperiments();

/**
 * Reset experiment registry (for testing)
 */
export function resetExperimentRegistry(): void {
  registeredExperiments.clear();
  initializeDefaultExperiments();
}
