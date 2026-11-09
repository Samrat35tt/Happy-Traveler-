/**
-- ==============================================================================
-- lib/operations/business-intelligence.ts
-- Phase 11: Module 3 — Business Intelligence & Unit Economics Reporting
-- ==============================================================================
*/

import { getInMemoryEvents } from '@/lib/intelligence/analytics-engine';
import { ConversionFunnelMetrics, CohortRetentionMetric } from './types';

/**
 * Compute the discovery conversion funnel metrics based on verified telemetry
 */
export function calculateConversionFunnel(): ConversionFunnelMetrics {
  const events = getInMemoryEvents();

  const totalSearches = events.filter((e) => e.eventName === 'TRAVEL_SEARCH_STARTED').length;
  const clarificationsRequested = events.filter((e) => e.eventName === 'CLARIFICATION_REQUESTED').length;
  const recommendationsDelivered = events.filter(
    (e) => e.eventName === 'RECOMMENDATION_RESULTS_RETURNED' || e.eventName === 'RECOMMENDATION_REQUESTED'
  ).length;
  const hotelDetailsInspected = events.filter((e) => e.eventName === 'HOTEL_DETAILS_OPENED').length;
  const hotelsSaved = events.filter((e) => e.eventName === 'HOTEL_SAVED').length;

  // Check if outbound booking click events are present in telemetry
  const outboundBookingEvents = events.filter((e) => (e.eventName as string) === 'OUTBOUND_BOOKING_CLICKED');
  const outboundBookingClicks = outboundBookingEvents.length;

  // Calculate percentages safely (avoiding divide-by-zero)
  const calcRate = (num: number, denom: number) =>
    denom > 0 ? Math.round((num / denom) * 10000) / 100 : 0;

  const clarificationRatePercent = calcRate(clarificationsRequested, totalSearches);
  const recommendationYieldRatePercent = calcRate(recommendationsDelivered, totalSearches);
  const detailEngagementRatePercent = calcRate(hotelDetailsInspected, recommendationsDelivered || totalSearches);
  const saveRatePercent = calcRate(hotelsSaved, hotelDetailsInspected || recommendationsDelivered || totalSearches);
  const outboundClickRatePercent = calcRate(outboundBookingClicks, hotelDetailsInspected || totalSearches);

  // Honest attribution classification
  const attributionStatus: ConversionFunnelMetrics['attributionStatus'] =
    outboundBookingClicks > 0 ? 'GROUNDED_TELEMETRY' : 'ATTRIBUTION_UNAVAILABLE';

  return {
    totalSearches,
    clarificationsRequested,
    recommendationsDelivered,
    hotelDetailsInspected,
    hotelsSaved,
    outboundBookingClicks,
    clarificationRatePercent,
    recommendationYieldRatePercent,
    detailEngagementRatePercent,
    saveRatePercent,
    outboundClickRatePercent,
    attributionStatus,
  };
}

/**
 * Calculate user retention cohorts (monthly grouping)
 */
export function calculateRetentionCohorts(): CohortRetentionMetric[] {
  const events = getInMemoryEvents();
  const userFirstSeen: Map<string, number> = new Map();
  const userActivityDates: Map<string, Set<string>> = new Map();

  for (const event of events) {
    const userId = event.userId || event.anonymousSessionId;
    if (!userId) continue;

    const eventDate = new Date(event.occurredAt);
    const dateStr = eventDate.toISOString().split('T')[0];
    const timestamp = eventDate.getTime();

    if (!userFirstSeen.has(userId) || timestamp < userFirstSeen.get(userId)!) {
      userFirstSeen.set(userId, timestamp);
    }

    if (!userActivityDates.has(userId)) {
      userActivityDates.set(userId, new Set());
    }
    userActivityDates.get(userId)!.add(dateStr);
  }

  // Group into cohorts by YYYY-MM
  const cohorts: Map<string, string[]> = new Map();
  for (const [userId, firstSeenTime] of userFirstSeen.entries()) {
    const cohortKey = new Date(firstSeenTime).toISOString().slice(0, 7);
    if (!cohorts.has(cohortKey)) {
      cohorts.set(cohortKey, []);
    }
    cohorts.get(cohortKey)!.push(userId);
  }

  const result: CohortRetentionMetric[] = [];
  const DAY_MS = 24 * 60 * 60 * 1000;

  for (const [cohortKey, users] of cohorts.entries()) {
    const cohortSize = users.length;
    let day1Retained = 0;
    let day7Retained = 0;
    let day30Retained = 0;

    for (const userId of users) {
      const firstSeen = userFirstSeen.get(userId)!;
      const activityDays = userActivityDates.get(userId)!;

      for (const dayStr of activityDays) {
        const diffDays = Math.floor((new Date(dayStr).getTime() - firstSeen) / DAY_MS);
        if (diffDays >= 1 && diffDays < 2) day1Retained++;
        if (diffDays >= 7 && diffDays < 8) day7Retained++;
        if (diffDays >= 30 && diffDays < 31) day30Retained++;
      }
    }

    result.push({
      cohortDate: cohortKey,
      cohortSize,
      day1RetentionPercent: cohortSize > 0 ? Math.round((day1Retained / cohortSize) * 100) : 0,
      day7RetentionPercent: cohortSize > 0 ? Math.round((day7Retained / cohortSize) * 100) : 0,
      day30RetentionPercent: cohortSize > 0 ? Math.round((day30Retained / cohortSize) * 100) : 0,
    });
  }

  return result.sort((a, b) => b.cohortDate.localeCompare(a.cohortDate));
}
