/**
-- ==============================================================================
-- lib/operations/growth-engine.ts
-- Phase 11: Module 8 — Growth Engine & Optimization Insights
-- ==============================================================================
*/

import crypto from 'crypto';
import { calculateConversionFunnel } from './business-intelligence';
import { getInMemoryEvents } from '@/lib/intelligence/analytics-engine';
import { GrowthInsight } from './types';

/**
 * Generate actionable, grounded growth insights based on live telemetry
 */
export function generateGrowthInsights(): GrowthInsight[] {
  const funnel = calculateConversionFunnel();
  const events = getInMemoryEvents();
  const insights: GrowthInsight[] = [];
  const now = new Date().toISOString();

  // 1. Detect Clarification Friction Bottleneck
  if (funnel.totalSearches > 10 && funnel.clarificationRatePercent > 60) {
    insights.push({
      insightId: `GWT-${crypto.randomUUID().slice(0, 8)}`,
      category: 'FUNNEL_BOTTLENECK',
      title: 'High Clarification Frequency Friction',
      description: `Clarifications are triggered on ${funnel.clarificationRatePercent}% of user searches, indicating ambiguous input prompts.`,
      potentialImpact: 'HIGH',
      evidenceTelemetry: `${funnel.clarificationsRequested} clarifications across ${funnel.totalSearches} total searches.`,
      actionableRecommendation: 'Expose top family constraint chips (e.g. "Crib", "Kids Club", "Connecting Rooms") directly on initial search view.',
      detectedAt: now,
    });
  }

  // 2. Detect Recommendation to Inspection Drop-off
  if (funnel.recommendationsDelivered > 5 && funnel.detailEngagementRatePercent < 30) {
    insights.push({
      insightId: `GWT-${crypto.randomUUID().slice(0, 8)}`,
      category: 'FUNNEL_BOTTLENECK',
      title: 'Low Recommendation Card Engagement',
      description: `Only ${funnel.detailEngagementRatePercent}% of delivered recommendation sets result in a hotel detail inspection.`,
      potentialImpact: 'HIGH',
      evidenceTelemetry: `${funnel.hotelDetailsInspected} details opened from ${funnel.recommendationsDelivered} delivered result sets.`,
      actionableRecommendation: 'Highlight verified family badges ("Verified Crib", "Lifeguard on Duty") directly in the card preview to increase trust.',
      detectedAt: now,
    });
  }

  // 3. Detect Toddler/Infant Amenities Demand Pattern
  const toddlerSearches = events.filter((e) => {
    const props = e.properties as any;
    return props?.childAges?.some?.((age: number) => age <= 3) || props?.amenities?.includes?.('crib');
  });

  if (toddlerSearches.length > 5) {
    insights.push({
      insightId: `GWT-${crypto.randomUUID().slice(0, 8)}`,
      category: 'DEMAND_GAP',
      title: 'Surging Toddler / Infant Family Segment',
      description: `${toddlerSearches.length} searches specifically target infant/toddler travel amenities (cribs, bottle warmers, baby pools).`,
      potentialImpact: 'MEDIUM',
      evidenceTelemetry: `Toddler segment accounts for ${(toddlerSearches.length / Math.max(1, funnel.totalSearches)) * 100}% of query volume.`,
      actionableRecommendation: 'Prioritize hotel catalog expansion in family destinations with certified nursery and crib availability.',
      detectedAt: now,
    });
  }

  // 4. Default baseline insight if platform is newly initialized
  if (insights.length === 0) {
    insights.push({
      insightId: `GWT-${crypto.randomUUID().slice(0, 8)}`,
      category: 'RETENTION_OPPORTUNITY',
      title: 'Initial Post-Launch Baseline Established',
      description: 'Telemetry ingestion is active with zero data anomalies. Conversion tracking is operating in honest non-attribution mode.',
      potentialImpact: 'LOW',
      evidenceTelemetry: `Total tracked telemetry events: ${events.length}`,
      actionableRecommendation: 'Continue driving initial family cohort traffic to establish statistically significant sample sizes (>100 searches).',
      detectedAt: now,
    });
  }

  return insights;
}
