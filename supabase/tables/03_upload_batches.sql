-- ==============================================================================
-- 3. CSV UPLOAD BATCHES TABLE (Dedicated to Admin Portal: Data Upload CSV)
-- Table: public.upload_batches
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.upload_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name TEXT NOT NULL,
    file_type TEXT DEFAULT 'CSV',
    records_count INTEGER DEFAULT 0,
    success_count INTEGER DEFAULT 0,
    error_count INTEGER DEFAULT 0,
    status TEXT DEFAULT 'Completed' CHECK (status IN ('Pending', 'Processing', 'Completed', 'Failed')),
    uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Index for batch ordering
CREATE INDEX IF NOT EXISTS idx_upload_batches_created ON public.upload_batches(created_at DESC);

-- Enable Row Level Security (RLS)
ALTER TABLE public.upload_batches ENABLE ROW LEVEL SECURITY;

-- Admin only access (Idempotent)
DROP POLICY IF EXISTS "Admins manage upload batches" ON public.upload_batches;
CREATE POLICY "Admins manage upload batches"
ON public.upload_batches FOR ALL
USING (auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
  SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
));
