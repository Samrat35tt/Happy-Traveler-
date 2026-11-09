-- ==============================================================================
-- 20261109150000_phase9_product_intelligence.sql
-- HappyTraveler Phase 9: Product Intelligence & Improvement Schema
-- Privacy-Safe Events, Recommendation Evaluations, Feedback Queue,
-- Product Insights, and Human-Gated Improvement Proposals
-- ==============================================================================

-- 1. Product Events Table (Privacy-Safe Telemetry)
CREATE TABLE IF NOT EXISTS public.product_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id TEXT UNIQUE NOT NULL,
    event_name TEXT NOT NULL,
    event_category TEXT NOT NULL,
    event_version TEXT NOT NULL DEFAULT '1.0.0',
    occurred_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    anonymous_session_id TEXT,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
    correlation_id TEXT,
    app_version TEXT DEFAULT '1.0.0',
    platform TEXT DEFAULT 'web',
    properties JSONB DEFAULT '{}'::jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_product_events_name ON public.product_events(event_name);
CREATE INDEX IF NOT EXISTS idx_product_events_occurred ON public.product_events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_events_user ON public.product_events(user_id);

ALTER TABLE public.product_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Insert product events" ON public.product_events;
CREATE POLICY "Insert product events"
ON public.product_events FOR INSERT
WITH CHECK (true);

DROP POLICY IF EXISTS "Admins read product events" ON public.product_events;
CREATE POLICY "Admins read product events"
ON public.product_events FOR SELECT
USING (
  auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  )
);

-- 2. Recommendation Evaluations Table (Quality & Correctness Tracking)
CREATE TABLE IF NOT EXISTS public.recommendation_evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    evaluation_id TEXT UNIQUE NOT NULL,
    request_id TEXT NOT NULL,
    trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
    evaluated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    matching_engine_version TEXT NOT NULL,
    candidate_retrieval_status TEXT NOT NULL,
    recommendation_status TEXT NOT NULL,
    hard_safety_pass BOOLEAN NOT NULL DEFAULT true,
    quality_score NUMERIC(5, 2) NOT NULL DEFAULT 0,
    details JSONB DEFAULT '{}'::jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recommendation_evaluations_request ON public.recommendation_evaluations(request_id);
CREATE INDEX IF NOT EXISTS idx_recommendation_evaluations_safety ON public.recommendation_evaluations(hard_safety_pass);
CREATE INDEX IF NOT EXISTS idx_recommendation_evaluations_time ON public.recommendation_evaluations(evaluated_at DESC);

ALTER TABLE public.recommendation_evaluations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage recommendation evaluations" ON public.recommendation_evaluations;
CREATE POLICY "Admins manage recommendation evaluations"
ON public.recommendation_evaluations FOR ALL
USING (
  auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  )
);

-- 3. User Feedback Queue
CREATE TABLE IF NOT EXISTS public.user_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    feedback_id TEXT UNIQUE NOT NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    hotel_id TEXT REFERENCES public.hotels(id) ON DELETE SET NULL,
    hotel_name TEXT,
    recommendation_request_id TEXT,
    category TEXT NOT NULL,
    comment TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'SUBMITTED',
    submitted_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    reviewed_at TIMESTAMPTZ,
    reviewer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolution_notes TEXT,
    is_verified_evidence BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_hotel ON public.user_feedback(hotel_id);
CREATE INDEX IF NOT EXISTS idx_user_feedback_category ON public.user_feedback(category);
CREATE INDEX IF NOT EXISTS idx_user_feedback_status ON public.user_feedback(status);
CREATE INDEX IF NOT EXISTS idx_user_feedback_submitted ON public.user_feedback(submitted_at DESC);

ALTER TABLE public.user_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert feedback" ON public.user_feedback;
CREATE POLICY "Users can insert feedback"
ON public.user_feedback FOR INSERT
WITH CHECK (true);

DROP POLICY IF EXISTS "Users can view their own feedback" ON public.user_feedback;
CREATE POLICY "Users can view their own feedback"
ON public.user_feedback FOR SELECT
USING (auth.uid() = user_id OR auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
));

DROP POLICY IF EXISTS "Admins update feedback" ON public.user_feedback;
CREATE POLICY "Admins update feedback"
ON public.user_feedback FOR UPDATE
USING (
  auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  )
);

-- 4. Product Insights Table
CREATE TABLE IF NOT EXISTS public.product_insights (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    insight_id TEXT UNIQUE NOT NULL,
    insight_type TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    supporting_metrics JSONB DEFAULT '{}'::jsonb NOT NULL,
    observation_period JSONB DEFAULT '{}'::jsonb NOT NULL,
    affected_product_area TEXT NOT NULL,
    affected_destination TEXT,
    evidence_references TEXT[] DEFAULT '{}',
    confidence TEXT NOT NULL DEFAULT 'MEDIUM',
    severity TEXT NOT NULL DEFAULT 'MEDIUM',
    status TEXT NOT NULL DEFAULT 'NEW',
    recommended_action TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_product_insights_type ON public.product_insights(insight_type);
CREATE INDEX IF NOT EXISTS idx_product_insights_severity ON public.product_insights(severity);

ALTER TABLE public.product_insights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage insights" ON public.product_insights;
CREATE POLICY "Admins manage insights"
ON public.product_insights FOR ALL
USING (
  auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  )
);

-- 5. Improvement Proposals Table (Human Approval Gated)
CREATE TABLE IF NOT EXISTS public.improvement_proposals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    improvement_id TEXT UNIQUE NOT NULL,
    related_insight_id TEXT,
    problem_statement TEXT NOT NULL,
    supporting_evidence TEXT[] DEFAULT '{}',
    proposed_change TEXT NOT NULL,
    expected_outcome TEXT NOT NULL,
    risk_assessment TEXT NOT NULL DEFAULT 'MEDIUM',
    requires_human_approval BOOLEAN NOT NULL DEFAULT true,
    is_human_approved BOOLEAN NOT NULL DEFAULT false,
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    priority TEXT NOT NULL DEFAULT 'P2_MEDIUM',
    owner UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'IDENTIFIED',
    validation_criteria TEXT NOT NULL,
    actual_outcome TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_improvement_proposals_status ON public.improvement_proposals(status);
CREATE INDEX IF NOT EXISTS idx_improvement_proposals_priority ON public.improvement_proposals(priority);

ALTER TABLE public.improvement_proposals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage improvement proposals" ON public.improvement_proposals;
CREATE POLICY "Admins manage improvement proposals"
ON public.improvement_proposals FOR ALL
USING (
  auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  )
);
