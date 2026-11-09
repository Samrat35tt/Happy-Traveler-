-- ==============================================================================
-- Migration: 20261109170000_phase11_operations.sql
-- Module: Phase 11 — Post-Launch Operations, Intelligence & Growth
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Additive, Idempotent, Non-Destructive
-- ==============================================================================

BEGIN;

-- ─── 1. OPERATIONAL INCIDENTS TABLE ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.operational_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('SEV-1', 'SEV-2', 'SEV-3', 'SEV-4')),
    status TEXT NOT NULL CHECK (status IN ('DETECTED', 'TRIAGED', 'MITIGATING', 'RESOLVED')),
    affected_subsystem TEXT NOT NULL,
    root_cause TEXT,
    mitigation_steps TEXT,
    post_mortem_url TEXT,
    metadata JSONB DEFAULT '{}'::jsonb NOT NULL,
    detected_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_operational_incidents_severity ON public.operational_incidents(severity);
CREATE INDEX IF NOT EXISTS idx_operational_incidents_status ON public.operational_incidents(status);
CREATE INDEX IF NOT EXISTS idx_operational_incidents_detected_at ON public.operational_incidents(detected_at DESC);

ALTER TABLE public.operational_incidents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.operational_incidents FROM PUBLIC, anon;
GRANT ALL ON TABLE public.operational_incidents TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.operational_incidents TO authenticated;

DROP POLICY IF EXISTS "Admins manage operational incidents" ON public.operational_incidents;
CREATE POLICY "Admins manage operational incidents"
ON public.operational_incidents FOR ALL
USING (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
)
WITH CHECK (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
);

-- ─── 2. OPERATIONAL METRICS SNAPSHOTS TABLE ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.operational_metrics_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    snapshot_id TEXT UNIQUE NOT NULL,
    snapshot_window_start TIMESTAMPTZ NOT NULL,
    snapshot_window_end TIMESTAMPTZ NOT NULL,
    service_latencies_p50 DOUBLE PRECISION NOT NULL,
    service_latencies_p95 DOUBLE PRECISION NOT NULL,
    service_latencies_p99 DOUBLE PRECISION NOT NULL,
    error_rate_percent DOUBLE PRECISION NOT NULL,
    queue_backlog_depth INTEGER NOT NULL DEFAULT 0,
    queue_dlq_count INTEGER NOT NULL DEFAULT 0,
    disk_spool_depth INTEGER NOT NULL DEFAULT 0,
    active_connections INTEGER NOT NULL DEFAULT 0,
    memory_usage_mb DOUBLE PRECISION NOT NULL DEFAULT 0,
    cpu_usage_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
    metadata JSONB DEFAULT '{}'::jsonb NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_metrics_snapshots_window ON public.operational_metrics_snapshots(snapshot_window_end DESC);

ALTER TABLE public.operational_metrics_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.operational_metrics_snapshots FROM PUBLIC, anon;
GRANT ALL ON TABLE public.operational_metrics_snapshots TO service_role;
GRANT SELECT, INSERT ON TABLE public.operational_metrics_snapshots TO authenticated;

DROP POLICY IF EXISTS "Admins manage metrics snapshots" ON public.operational_metrics_snapshots;
CREATE POLICY "Admins manage metrics snapshots"
ON public.operational_metrics_snapshots FOR ALL
USING (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
)
WITH CHECK (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
);

-- ─── 3. SUPPORT TICKETS TABLE (PII-SCRUBBED) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id TEXT UNIQUE NOT NULL,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    anonymous_session_id TEXT,
    category TEXT NOT NULL,
    priority TEXT NOT NULL CHECK (priority IN ('P1', 'P2', 'P3', 'P4')),
    status TEXT NOT NULL CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED')),
    subject TEXT NOT NULL,
    description TEXT NOT NULL,
    internal_notes TEXT,
    resolution_summary TEXT,
    is_child_pii_scrubbed BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON public.support_tickets(status);
CREATE INDEX IF NOT EXISTS idx_support_tickets_priority ON public.support_tickets(priority);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON public.support_tickets(user_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_created_at ON public.support_tickets(created_at DESC);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.support_tickets FROM PUBLIC, anon;
GRANT ALL ON TABLE public.support_tickets TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.support_tickets TO authenticated;

DROP POLICY IF EXISTS "Admins manage support tickets" ON public.support_tickets;
CREATE POLICY "Admins manage support tickets"
ON public.support_tickets FOR ALL
USING (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
)
WITH CHECK (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
);

-- ─── 4. COST TRACKING RECORDS TABLE ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.cost_tracking_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    record_id TEXT UNIQUE NOT NULL,
    record_date DATE NOT NULL,
    service_name TEXT NOT NULL,
    usage_type TEXT NOT NULL,
    usage_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
    cost_nature TEXT NOT NULL CHECK (cost_nature IN ('ACTUAL_INVOICE', 'ESTIMATED_CALCULATION')),
    currency TEXT DEFAULT 'USD' NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cost_tracking_date ON public.cost_tracking_records(record_date DESC);
CREATE INDEX IF NOT EXISTS idx_cost_tracking_service ON public.cost_tracking_records(service_name);

ALTER TABLE public.cost_tracking_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cost_tracking_records FROM PUBLIC, anon;
GRANT ALL ON TABLE public.cost_tracking_records TO service_role;
GRANT SELECT, INSERT ON TABLE public.cost_tracking_records TO authenticated;

DROP POLICY IF EXISTS "Admins manage cost tracking records" ON public.cost_tracking_records;
CREATE POLICY "Admins manage cost tracking records"
ON public.cost_tracking_records FOR ALL
USING (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
)
WITH CHECK (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
);

-- ─── 5. DISASTER RECOVERY LOGS TABLE ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.disaster_recovery_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    drill_id TEXT UNIQUE NOT NULL,
    drill_type TEXT NOT NULL,
    executed_by TEXT NOT NULL,
    start_time TIMESTAMPTZ NOT NULL,
    end_time TIMESTAMPTZ NOT NULL,
    rto_target_seconds INTEGER NOT NULL DEFAULT 3600,
    rto_achieved_seconds INTEGER NOT NULL,
    rpo_target_seconds INTEGER NOT NULL DEFAULT 900,
    rpo_achieved_seconds INTEGER NOT NULL,
    snapshot_checksum TEXT NOT NULL,
    passed BOOLEAN NOT NULL,
    report_summary TEXT NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_disaster_recovery_time ON public.disaster_recovery_logs(start_time DESC);

ALTER TABLE public.disaster_recovery_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.disaster_recovery_logs FROM PUBLIC, anon;
GRANT ALL ON TABLE public.disaster_recovery_logs TO service_role;
GRANT SELECT, INSERT ON TABLE public.disaster_recovery_logs TO authenticated;

DROP POLICY IF EXISTS "Admins manage disaster recovery logs" ON public.disaster_recovery_logs;
CREATE POLICY "Admins manage disaster recovery logs"
ON public.disaster_recovery_logs FOR ALL
USING (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
)
WITH CHECK (
    auth.jwt() ->> 'role' = 'service_role' OR public.is_admin()
);

COMMIT;
