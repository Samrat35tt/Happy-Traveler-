-- ==============================================================================
-- 4. SEARCH QUERIES & ANALYTICS TABLE (Dedicated to Admin Portal: Reports & Analytics)
-- Table: public.search_queries
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.search_queries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    query_text TEXT NOT NULL,
    destination TEXT,
    results_count INTEGER DEFAULT 0,
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    session_id TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Indexes for Reports & Analytics trend queries
CREATE INDEX IF NOT EXISTS idx_search_queries_created ON public.search_queries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_search_queries_destination ON public.search_queries(destination);

-- Enable Row Level Security (RLS)
ALTER TABLE public.search_queries ENABLE ROW LEVEL SECURITY;

-- Admins can read all queries for reporting (Idempotent)
DROP POLICY IF EXISTS "Admins read queries" ON public.search_queries;
CREATE POLICY "Admins read queries"
ON public.search_queries FOR SELECT
USING (auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
  SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
));

-- Public / Authenticated users can insert queries
DROP POLICY IF EXISTS "Users can insert search queries" ON public.search_queries;
CREATE POLICY "Users can insert search queries"
ON public.search_queries FOR INSERT
WITH CHECK (true);
