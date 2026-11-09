export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { getInMemoryEvents, getAnalyticsQueueStats } from '@/lib/intelligence/analytics-engine';
import { getAbuseMetrics } from '@/lib/intelligence/abuse-protection';
import { getInMemoryEvaluations } from '@/lib/intelligence/recommendation-evaluator';
import { getInMemoryFeedback } from '@/lib/intelligence/feedback-engine';
import { auditHotelCatalogQuality, getDestinationCoverageSummary } from '@/lib/intelligence/data-quality-engine';
import { generateProductInsights, getStoredInsights } from '@/lib/intelligence/insight-engine';
import { getStoredProposals } from '@/lib/intelligence/improvement-manager';
import { getActiveExperiments } from '@/lib/intelligence/experiment-manager';
import { getActiveHotelsRegistry } from '@/lib/engine/decision-engine';

async function checkAdminAuth(req: NextRequest): Promise<boolean> {
  // 1. Check HTTP-Only admin_session cookie
  let adminSession: string | undefined;
  try {
    const cookieStore = cookies();
    adminSession = cookieStore.get('admin_session')?.value;
  } catch {
    adminSession = req.cookies.get('admin_session')?.value;
  }

  if (adminSession) {
    if (adminSession === 'authenticated_super_admin') return true;
    try {
      const parsed = JSON.parse(adminSession);
      if (parsed.authenticated && parsed.role) return true;
    } catch {
      // ignore
    }
  }

  // 2. Check Supabase server-side session for an admin profile
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const adminClient = createAdminClient();
      const { data: profile } = await adminClient
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single();
      if (profile && (profile.role === 'admin' || profile.role === 'super_admin')) {
        return true;
      }
    }
  } catch {
    // ignore
  }

  // 3. Check for Bearer Service Role Key in internal service-to-service calls
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7);
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && token === process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return true;
    }
  }

  return false;
}

export async function GET(req: NextRequest) {
  // Enforce server-side administrative authorization
  const isAuthorized = await checkAdminAuth(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized. Admin credentials required.' },
      { status: 403 }
    );
  }

  try {
    // 1. Fetch catalog
    const catalog = getActiveHotelsRegistry();

    // 2. Generate insights based on live data
    await generateProductInsights({ hotels: catalog });

    // 3. Compile intelligence datasets
    const events = getInMemoryEvents();
    const evaluations = getInMemoryEvaluations();
    const feedback = getInMemoryFeedback();
    const dataQualityChecks = auditHotelCatalogQuality(catalog);
    const destinationCoverage = getDestinationCoverageSummary(catalog);
    const insights = getStoredInsights();
    const proposals = getStoredProposals();
    const experiments = getActiveExperiments();

    // 4. Calculate overview metrics
    const totalSearches = events.filter((e) => e.eventName === 'TRAVEL_SEARCH_STARTED').length;
    const totalClarifications = events.filter((e) => e.eventName === 'CLARIFICATION_REQUESTED').length;
    const totalSaved = events.filter((e) => e.eventName === 'HOTEL_SAVED').length;
    const totalComparisons = events.filter((e) => e.eventName === 'HOTEL_COMPARISON_COMPLETED').length;

    const safetyPassedEvals = evaluations.filter((e) => e.hardSafetyPass).length;
    // Phase 10 (DEF-P10-04): Zero denominator must return null with INSUFFICIENT_DATA rather than misleading 100%
    const hasEvaluations = evaluations.length > 0;
    const overallSafetyRate = hasEvaluations ? Math.round((safetyPassedEvals / evaluations.length) * 100) : null;
    const overallSafetyStatus = hasEvaluations ? 'CALCULATED' : 'INSUFFICIENT_DATA';

    const queueStats = getAnalyticsQueueStats();
    const abuseStats = getAbuseMetrics();

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      observationPeriod: {
        startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
        endDate: new Date().toISOString(),
      },
      overview: {
        totalSearches,
        totalClarifications,
        totalSaved,
        totalComparisons,
        overallSafetyRate,
        overallSafetyStatus,
        totalEvaluations: evaluations.length,
        catalogSize: catalog.length,
        openFeedbackCount: feedback.filter((f) => f.status === 'SUBMITTED' || f.status === 'UNDER_REVIEW').length,
        activeInsightsCount: insights.filter((i) => i.status === 'NEW' || i.status === 'TRIAGED').length,
      },
      telemetryReliability: {
        queue: queueStats,
        abuseProtection: abuseStats,
      },
      recommendationEvaluations: evaluations.slice(-50),
      feedback: feedback.slice(-50),
      dataQuality: {
        recordsNeedingReview: dataQualityChecks.filter((c) => c.needsAdminReview),
        destinationCoverage,
      },
      insights,
      proposals,
      experiments,
    });
  } catch (err: any) {
    console.error('[Admin Intelligence Route Error]:', err);
    return NextResponse.json(
      { success: false, error: 'Internal administrative intelligence error' },
      { status: 500 }
    );
  }
}
