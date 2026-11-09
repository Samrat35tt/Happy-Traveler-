-- ==============================================================================
-- HappyTraveler Phase 4 — Hotel Evidence, Verification & Destination Aliases
-- Migration: 20261108000004_hotel_evidence_and_verification.sql
-- 
-- Description:
-- 1. destination_aliases: Curated landmark and typo-tolerant destination lookup table.
-- 2. hotel_evidence: Evidence ledger with strict RLS and provenance tracking.
-- 3. verification_conflicts: First-class dispute and contradiction audit registry.
-- 4. partner_submissions: Tenant-isolated hotel partner submissions.
-- ==============================================================================

-- 1. DESTINATION ALIASES TABLE
CREATE TABLE IF NOT EXISTS public.destination_aliases (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    alias TEXT NOT NULL UNIQUE,
    canonical_destination TEXT NOT NULL,
    region TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index for fast case-insensitive alias resolution
CREATE INDEX IF NOT EXISTS idx_destination_aliases_alias_lower 
    ON public.destination_aliases (LOWER(alias));

-- Enable RLS on destination_aliases
ALTER TABLE public.destination_aliases ENABLE ROW LEVEL SECURITY;

-- Allow public read access to destination aliases
CREATE POLICY "Public read destination aliases"
    ON public.destination_aliases
    FOR SELECT
    TO anon, authenticated
    USING (true);

-- Seed Curated Destination Aliases
INSERT INTO public.destination_aliases (alias, canonical_destination, region)
VALUES
    ('magic kingdom', 'Orlando', 'FL'),
    ('walt disney world', 'Orlando', 'FL'),
    ('disney world', 'Orlando', 'FL'),
    ('disneyland', 'Anaheim', 'CA'),
    ('universal studios orlando', 'Orlando', 'FL'),
    ('universal orlando', 'Orlando', 'FL'),
    ('universal studios', 'Orlando', 'FL'),
    ('lake buena vista', 'Orlando', 'FL'),
    ('international drive', 'Orlando', 'FL'),
    ('south beach', 'Miami Beach', 'FL'),
    ('french quarter', 'New Orleans', 'LA'),
    ('the strip', 'Las Vegas', 'NV'),
    ('strip', 'Las Vegas', 'NV'),
    ('waikiki', 'Honolulu', 'HI'),
    ('mission bay', 'San Diego', 'CA')
ON CONFLICT (alias) DO NOTHING;


-- 2. HOTEL EVIDENCE TABLE
CREATE TABLE IF NOT EXISTS public.hotel_evidence (
    id TEXT PRIMARY KEY,
    hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
    attribute_key TEXT NOT NULL,
    source_id TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_authority INT NOT NULL CHECK (source_authority >= 0 AND source_authority <= 100),
    source_url TEXT,
    claim_value JSONB NOT NULL,
    raw_excerpt TEXT NOT NULL,
    observation_date DATE NOT NULL,
    publication_date DATE,
    collected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    lifecycle_status TEXT NOT NULL DEFAULT 'COLLECTED',
    reviewer_id TEXT,
    review_notes TEXT,
    freshness_ttl_days INT NOT NULL DEFAULT 90,
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for evidence ledger
CREATE INDEX IF NOT EXISTS idx_hotel_evidence_hotel_attr 
    ON public.hotel_evidence(hotel_id, attribute_key);

CREATE INDEX IF NOT EXISTS idx_hotel_evidence_status 
    ON public.hotel_evidence(lifecycle_status);

CREATE INDEX IF NOT EXISTS idx_hotel_evidence_observation 
    ON public.hotel_evidence(observation_date DESC);

-- Enable RLS on hotel_evidence
ALTER TABLE public.hotel_evidence ENABLE ROW LEVEL SECURITY;

-- Explicit privilege reset: least-privilege principle
REVOKE ALL ON public.hotel_evidence FROM public, anon, authenticated;
GRANT SELECT ON public.hotel_evidence TO anon, authenticated;
GRANT ALL ON public.hotel_evidence TO service_role;

-- Public / Traveler read policy: ONLY published and approved verified evidence
CREATE POLICY "Travelers select published evidence"
    ON public.hotel_evidence
    FOR SELECT
    TO anon, authenticated
    USING (lifecycle_status = 'PUBLISHED');

-- Admin / Service Role full access policy
CREATE POLICY "Admins manage all hotel evidence"
    ON public.hotel_evidence
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid() AND role = 'admin'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid() AND role = 'admin'
        )
    );


-- 3. VERIFICATION CONFLICTS REGISTRY
CREATE TABLE IF NOT EXISTS public.verification_conflicts (
    id TEXT PRIMARY KEY,
    hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
    attribute_key TEXT NOT NULL,
    conflicting_evidence_ids TEXT[] NOT NULL,
    conflict_reason TEXT NOT NULL,
    detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolution_status TEXT NOT NULL DEFAULT 'UNRESOLVED',
    resolution_rationale TEXT,
    resolved_by TEXT,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_verification_conflicts_hotel 
    ON public.verification_conflicts(hotel_id);

ALTER TABLE public.verification_conflicts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.verification_conflicts FROM public, anon, authenticated;
GRANT SELECT ON public.verification_conflicts TO anon, authenticated;
GRANT ALL ON public.verification_conflicts TO service_role;

-- Public transparency policy: anyone can view conflict markers to prevent ungrounded positive assumptions
CREATE POLICY "Public read verification conflicts"
    ON public.verification_conflicts
    FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "Admin manage verification conflicts"
    ON public.verification_conflicts
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid() AND role = 'admin'
        )
    );


-- 4. PARTNER SUBMISSIONS TABLE
CREATE TABLE IF NOT EXISTS public.partner_submissions (
    id TEXT PRIMARY KEY,
    partner_id TEXT NOT NULL,
    hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'SUBMITTED',
    payload JSONB NOT NULL,
    review_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_partner_submissions_partner 
    ON public.partner_submissions(partner_id);

CREATE INDEX IF NOT EXISTS idx_partner_submissions_hotel 
    ON public.partner_submissions(hotel_id);

ALTER TABLE public.partner_submissions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.partner_submissions FROM public, anon;
GRANT SELECT, INSERT ON public.partner_submissions TO authenticated;
GRANT ALL ON public.partner_submissions TO service_role;

-- Tenant Isolation: Partner can only SELECT and INSERT their own submissions
CREATE POLICY "Partners manage own submissions"
    ON public.partner_submissions
    FOR SELECT
    TO authenticated
    USING (partner_id = (auth.jwt() ->> 'sub'));

CREATE POLICY "Partners insert own submissions"
    ON public.partner_submissions
    FOR INSERT
    TO authenticated
    WITH CHECK (partner_id = (auth.jwt() ->> 'sub'));

CREATE POLICY "Admins manage all partner submissions"
    ON public.partner_submissions
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE id = auth.uid() AND role = 'admin'
        )
    );
