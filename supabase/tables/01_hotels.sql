-- ==============================================================================
-- 1. HOTELS INVENTORY TABLE (Dedicated to Admin Portal: Hotels Section)
-- Table: public.hotels
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.hotels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    destination TEXT NOT NULL,
    location TEXT NOT NULL,
    address TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    category TEXT DEFAULT 'Resort' CHECK (category IN ('Resort', 'Hotel', 'Villa', 'Boutique', 'Apartment')),
    rating NUMERIC(3,1) DEFAULT 4.5 CHECK (rating >= 0 AND rating <= 5.0),
    review_count INTEGER DEFAULT 0,
    starting_price NUMERIC(10,2) DEFAULT 0.00,
    queries_count INTEGER DEFAULT 0,
    saves_count INTEGER DEFAULT 0,
    status TEXT DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Archived')),
    kids_club_age_range TEXT,
    infant_care_status TEXT,
    connecting_rooms_status TEXT,
    image_url TEXT,
    amenities JSONB DEFAULT '[]'::jsonb,
    best_for TEXT,
    room_setup TEXT,
    kitchen_type TEXT,
    laundry_type TEXT,
    teen_activities TEXT,
    baby_gear TEXT,
    pool_features TEXT,
    accessibility TEXT,
    shuttle_transportation TEXT,
    airport_transportation TEXT,
    dining_allergy_info TEXT,
    must_confirm_checklist JSONB DEFAULT '[]'::jsonb,
    official_source_url TEXT,
    additional_source_url TEXT,
    last_verified_at DATE,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Indexes for Admin Filter & Search performance
CREATE INDEX IF NOT EXISTS idx_hotels_destination ON public.hotels(destination);
CREATE INDEX IF NOT EXISTS idx_hotels_status ON public.hotels(status);
CREATE INDEX IF NOT EXISTS idx_hotels_rating ON public.hotels(rating DESC);
CREATE INDEX IF NOT EXISTS idx_hotels_queries ON public.hotels(queries_count DESC);

-- Enable Row Level Security (RLS)
ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;

-- Public can read Active hotels (Idempotent: safe to run multiple times)
DROP POLICY IF EXISTS "Public read active hotels" ON public.hotels;
CREATE POLICY "Public read active hotels"
ON public.hotels FOR SELECT
USING (status = 'Active');

-- Admin full access
DROP POLICY IF EXISTS "Admin full access on hotels" ON public.hotels;
CREATE POLICY "Admin full access on hotels"
ON public.hotels FOR ALL
USING (auth.jwt() ->> 'role' = 'service_role' OR EXISTS (
  SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
));
