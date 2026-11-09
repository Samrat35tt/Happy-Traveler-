/**
 * HappyTraveler — Phase 9: Product Insight Engine
 */

import { ProductInsight, InsightType, InsightSeverity, InsightConfidence } from './types';
import { getInMemoryEvents } from './analytics-engine';
import { getInMemoryFeedback } from './feedback-engine';
import { getInMemoryEvaluations } from './recommendation-evaluator';

const inMemoryInsights: ProductInsight[] = [];
const MAX_INSIGHTS = 200;

export interface InsightGenerationContext {
  hotels?: any[];
  startDate?: string;
  endDate?: string;
}

/**
 * Generates grounded, evidence-backed product insights based on actual system events, evaluations, and catalog data.
 * INVARIANT: If evidence is insufficient, does NOT invent or fabricate insights.
 */
export async function generateProductInsights(
  context: InsightGenerationContext = {}
): Promise<ProductInsight[]> {
  const startDate = context.startDate || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const endDate = context.endDate || new Date().toISOString();

  const generated: ProductInsight[] = [];

  const events = getInMemoryEvents({ startDate, endDate });
  const feedbackList = getInMemoryFeedback();
  const evaluations = getInMemoryEvaluations();
  const hotels = context.hotels || [];

  // 1. SEARCH_FRICTION: Analyze Clarification Frequency
  const searchStarted = events.filter((e) => e.eventName === 'TRAVEL_SEARCH_STARTED').length;
  const clarificationEvents = events.filter((e) => e.eventName === 'CLARIFICATION_REQUESTED').length;

  if (searchStarted >= 5 && clarificationEvents / searchStarted > 0.4) {
    generated.push({
      insightId: `ins_fric_${Date.now()}`,
      insightType: 'SEARCH_FRICTION',
      title: 'High Clarification Rate on Initial Family Searches',
      summary: `Over 40% (${clarificationEvents}/${searchStarted}) of search sessions required conversational clarification before recommendations could proceed.`,
      supportingMetrics: {
        totalSearches: searchStarted,
        clarificationRequests: clarificationEvents,
        clarificationRatio: Number((clarificationEvents / searchStarted).toFixed(2)),
      },
      observationPeriod: { startDate, endDate },
      affectedProductArea: 'Requirement Understanding & Clarification',
      evidenceReferences: ['events:CLARIFICATION_REQUESTED', 'events:TRAVEL_SEARCH_STARTED'],
      confidence: searchStarted >= 20 ? 'HIGH' : 'MEDIUM',
      severity: 'MEDIUM',
      status: 'NEW',
      recommendedAction: 'Enhance quick-start suggestion prompts to elicit family party size and children ages upfront.',
      createdAt: new Date().toISOString(),
      insightVersion: '1.0.0',
    });
  }

  // 2. HOTEL_DATA_GAP & DISCOVERY_COVERAGE: Analyze Searches vs Catalog
  const destinationQueries: Record<string, number> = {};
  for (const ev of events) {
    if (ev.eventName === 'TRAVEL_SEARCH_STARTED' && ev.properties?.destination) {
      const dest = String(ev.properties.destination).split(',')[0].trim().toLowerCase();
      destinationQueries[dest] = (destinationQueries[dest] || 0) + 1;
    }
  }

  for (const [dest, queryCount] of Object.entries(destinationQueries)) {
    const matchingHotels = hotels.filter((h) =>
      (h.destination || h.location || '').toLowerCase().includes(dest)
    );

    if (queryCount >= 3 && matchingHotels.length === 0) {
      generated.push({
        insightId: `ins_gap_${Date.now()}_${dest}`,
        insightType: 'DISCOVERY_COVERAGE',
        title: `Zero Verified Hotel Coverage in Frequently Searched Area: ${dest.toUpperCase()}`,
        summary: `Travelers requested hotels in '${dest}' ${queryCount} times, but our database currently has 0 verified properties for this destination.`,
        supportingMetrics: {
          destination: dest,
          searchQueryHits: queryCount,
          verifiedHotelsInCatalog: 0,
        },
        observationPeriod: { startDate, endDate },
        affectedProductArea: 'Hotel Inventory & Data Coverage',
        affectedDestination: dest,
        evidenceReferences: ['events:TRAVEL_SEARCH_STARTED', 'catalog:hotels'],
        confidence: queryCount >= 10 ? 'HIGH' : 'MEDIUM',
        severity: 'HIGH',
        status: 'NEW',
        recommendedAction: `Prioritize research and verification ingestion for verified family accommodations in ${dest}.`,
        createdAt: new Date().toISOString(),
        insightVersion: '1.0.0',
      });
    }
  }

  // 3. REQUIREMENT_COVERAGE: Evaluate False Eligibility and Safety Failures
  const failedSafetyEvals = evaluations.filter((e) => !e.hardSafetyPass);
  if (failedSafetyEvals.length > 0) {
    generated.push({
      insightId: `ins_safe_${Date.now()}`,
      insightType: 'PRODUCT_RELIABILITY',
      title: 'False Eligibility Incident Detected in Matching Output',
      summary: `${failedSafetyEvals.length} recommendation evaluation(s) failed the mandatory requirement hard safety gate. Ineligible hotel candidates were ranked.`,
      supportingMetrics: {
        safetyFailures: failedSafetyEvals.length,
        totalEvaluations: evaluations.length,
      },
      observationPeriod: { startDate, endDate },
      affectedProductArea: 'Deterministic Matching & Eligibility Engine',
      evidenceReferences: failedSafetyEvals.map((e) => `eval:${e.evaluationId}`),
      confidence: 'HIGH',
      severity: 'CRITICAL',
      status: 'NEW',
      recommendedAction: 'Trigger immediate engineering triage on deterministic eligibility filter for mandatory constraints.',
      createdAt: new Date().toISOString(),
      insightVersion: '1.0.0',
    });
  }

  // 4. FEEDBACK: Analyze Reported Problems by Category
  const feedbackByCategory: Record<string, number> = {};
  for (const fb of feedbackList) {
    feedbackByCategory[fb.category] = (feedbackByCategory[fb.category] || 0) + 1;
  }

  for (const [cat, count] of Object.entries(feedbackByCategory)) {
    if (count >= 2) {
      generated.push({
        insightId: `ins_fb_${Date.now()}_${cat}`,
        insightType: 'HOTEL_DATA_GAP',
        title: `Recurring Traveler Feedback on ${cat.replace(/_/g, ' ')}`,
        summary: `Travelers submitted ${count} feedback reports regarding ${cat.replace(/_/g, ' ')}.`,
        supportingMetrics: {
          feedbackCategory: cat,
          reportsCount: count,
        },
        observationPeriod: { startDate, endDate },
        affectedProductArea: 'Hotel Quality & User Experience',
        evidenceReferences: ['feedback:user_feedback'],
        confidence: count >= 5 ? 'HIGH' : 'MEDIUM',
        severity: cat.includes('INCORRECT') ? 'HIGH' : 'MEDIUM',
        status: 'NEW',
        recommendedAction: `Review related property records in the Admin Verification Center to verify or reject user reports.`,
        createdAt: new Date().toISOString(),
        insightVersion: '1.0.0',
      });
    }
  }

  // Store in-memory
  for (const ins of generated) {
    if (!inMemoryInsights.some((existing) => existing.insightId === ins.insightId)) {
      if (inMemoryInsights.length >= MAX_INSIGHTS) inMemoryInsights.shift();
      inMemoryInsights.push(ins);
    }
  }

  return generated;
}

export function getStoredInsights(): ProductInsight[] {
  return [...inMemoryInsights];
}

export function updateInsightStatus(
  insightId: string,
  newStatus: 'NEW' | 'TRIAGED' | 'ACTIONED' | 'DISMISSED'
): boolean {
  const item = inMemoryInsights.find((i) => i.insightId === insightId);
  if (!item) return false;
  item.status = newStatus;
  return true;
}

export function clearInMemoryInsights(): void {
  inMemoryInsights.length = 0;
}
