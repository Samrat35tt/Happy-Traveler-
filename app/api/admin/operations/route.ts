export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth } from '@/lib/operations/admin-auth';
import {
  getSystemHealthMetrics,
  calculateConversionFunnel,
  getRecommendationQualityMetrics,
  auditHotelCatalogFreshness,
  scoreCatalogProvenance,
  getActiveConflictQueue,
  getIncidents,
  getSupportTickets,
  getCostTrackingSummary,
  generateGrowthInsights,
  getAllExperiments,
  getDisasterRecoveryReadiness,
} from '@/lib/operations';

export async function GET(req: NextRequest) {
  const isAuthorized = await checkAdminAuth(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized. Admin credentials required.' },
      { status: 401 }
    );
  }

  try {
    const health = getSystemHealthMetrics();
    const funnel = calculateConversionFunnel();
    const quality = getRecommendationQualityMetrics();
    const staleHotels = auditHotelCatalogFreshness();
    const provenanceScores = scoreCatalogProvenance();
    const conflicts = getActiveConflictQueue();
    const activeIncidents = getIncidents({ status: 'DETECTED' }).concat(getIncidents({ status: 'TRIAGED' }));
    const openTickets = getSupportTickets({ status: 'OPEN' }).concat(getSupportTickets({ status: 'IN_PROGRESS' }));
    const costSummary = getCostTrackingSummary();
    const growthInsights = generateGrowthInsights();
    const experiments = getAllExperiments();
    const drStatus = getDisasterRecoveryReadiness();

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      summary: {
        systemStatus: health.status,
        uptimeSeconds: health.uptimeSeconds,
        errorRatePercent: health.errorRatePercent,
        activeIncidentCount: activeIncidents.length,
        openTicketCount: openTickets.length,
        staleHotelsCount: staleHotels.length,
        complianceReady: drStatus.isCompliant,
      },
      health,
      funnel,
      recommendationQuality: quality,
      dataQuality: {
        staleHotelsCount: staleHotels.length,
        topStaleHotels: staleHotels.slice(0, 5),
        averageProvenanceScore:
          provenanceScores.length > 0
            ? Math.round(
                (provenanceScores.reduce((acc, p) => acc + p.provenanceScore, 0) / provenanceScores.length) * 100
              ) / 100
            : 0,
        activeConflictsCount: conflicts.length,
      },
      costs: costSummary,
      growthInsights,
      experiments,
      disasterRecovery: drStatus,
    });
  } catch (err: any) {
    console.error('[Admin Operations Overview API Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Internal administrative operations error' },
      { status: 500 }
    );
  }
}
