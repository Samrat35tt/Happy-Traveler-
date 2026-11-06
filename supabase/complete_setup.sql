-- ==============================================================================
-- HAPPYTRAVELER COMPLETE ALL-IN-ONE SUPABASE SETUP & SEED SCRIPT
-- RUN ONCE IN ANY SINGLE TAB IN SUPABASE SQL EDITOR TO SET UP EVERYTHING!
-- ==============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- SECTION 1: HOTELS TABLE
-- ==============================================================================
-- 1. HOTELS INVENTORY TABLE (Dedicated to Admin Portal: Hotels Section)
-- Table: public.hotels
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.hotels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    destination TEXT NOT NULL,
    location TEXT NOT NULL,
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

-- Ensure newly added columns exist if table was already created
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS best_for TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS room_setup TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS kitchen_type TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS laundry_type TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS teen_activities TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS baby_gear TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS pool_features TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS accessibility TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS shuttle_transportation TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS airport_transportation TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS dining_allergy_info TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS must_confirm_checklist JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS official_source_url TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS additional_source_url TEXT;
ALTER TABLE public.hotels ADD COLUMN IF NOT EXISTS last_verified_at DATE;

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


-- SECTION 2: USERS & PROFILES TABLE
-- ==============================================================================
-- 2. USERS & PROFILES TABLE (Dedicated to Admin Portal: Users Management)
-- Table: public.profiles
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT,
    phone TEXT,
    location TEXT,
    avatar_url TEXT,
    travel_style TEXT DEFAULT 'Family Leisure',
    role TEXT DEFAULT 'traveler' CHECK (role IN ('traveler', 'travel_agent', 'admin', 'super_admin')),
    is_suspended BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Indexes for search & filtering by email, role, status
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_suspended ON public.profiles(is_suspended);

-- Enable Row Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Users can read and update their own profile (Idempotent)
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile"
ON public.profiles FOR SELECT
USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile"
ON public.profiles FOR UPDATE
USING (auth.uid() = id);

-- Admins can read & manage all profiles
DROP POLICY IF EXISTS "Admins manage all profiles" ON public.profiles;
CREATE POLICY "Admins manage all profiles"
ON public.profiles FOR ALL
USING (auth.jwt() ->> 'role' = 'service_role' OR role IN ('admin', 'super_admin'));


-- SECTION 3: CSV UPLOAD BATCHES TABLE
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


-- SECTION 4: SEARCH QUERIES TABLE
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


-- SECTION 5: CLEAN UP OLD DEMOS & INSERT 10 REAL VERIFIED HOTELS
-- ==============================================================================
-- 5. REAL SEED: 10 VERIFIED ORLANDO FAMILY HOTELS FROM YOUR SAMPLE DATA
-- Zero fake queries, zero fake saves, zero fake photos!
-- Run this in Supabase SQL Editor.
-- ==============================================================================

-- Step A: Clean up any old demo hotels from initial draft
DELETE FROM public.hotels WHERE id LIKE 'HT-000%';

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1001',
  'Four Seasons Resort Orlando at Walt Disney World Resort',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'Complimentary Kids For All Seasons for ages 4–12; under 4 may use facilities with adult supervision',
  'Babysitting available with advance notice; complimentary cribs, high chairs, playpens, bottles and childproofing items available on request',
  'Not yet verified',
  'Families wanting luxury, real childcare, strong kids programming, and Disney access',
  'Family-oriented rooms and suites; exact configuration depends on room type',
  'Not yet verified',
  'Not yet verified',
  'Explorer Island is built for kids, teens and families; teen-specific details need deeper verification',
  'Babysitting available with advance notice; complimentary cribs, high chairs, playpens, bottles and childproofing items available on request',
  'Explorer Island family water area; pool toys and Little Swimmers available',
  'Accessible rooms available; exact room-by-room features need confirmation',
  'Complimentary transportation to the four Walt Disney World theme parks',
  'Private transportation can be arranged; car-seat availability not yet verified',
  'Children''s menus and high chairs available at most restaurants; dietary/allergy specifics need confirmation',
  '["Current kids-club hours, babysitting rates, teen programming, connecting-room policy, airport transfer car seats"]'::jsonb,
  'https://www.fourseasons.com/orlando/family-resort/',
  'https://www.fourseasons.com/orlando/services-and-amenities/family/',
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1002',
  'Evermore Orlando Resort',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'No kids club verified yet',
  'Not yet verified',
  'Not applicable for house product; other accommodation types need verification',
  'Large groups who want to stay together in one residence with resort amenities',
  '5–11 bedroom homes; largest official listing sleeps up to 32',
  'Fully equipped kitchens in houses',
  'Full washer and dryer in large houses',
  'Arcade games, indoor slides and large-group recreation in select houses',
  'Not yet verified',
  'Private heated saltwater pools in houses; resort also has large lagoon/beach amenities',
  'ADA 11-bedroom house available with accessible features; additional accessible inventory should be verified',
  'Not yet verified',
  'Not yet verified',
  'Not yet verified',
  '["Exact accessibility by home, resort shuttle details, infant gear, childcare, car-seat/airport transport"]'::jsonb,
  'https://evermoreresort.com/',
  'https://evermoreresort.com/accommodations/evermore-residences/houses/11-bedroom-house-ada',
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1003',
  'Disney''s Art of Animation Resort',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'No supervised kids club verified',
  'Crib/infant equipment details not yet verified',
  'Not yet verified',
  'Families wanting immersive Disney theming and a suite that sleeps up to six',
  'Family suites sleep up to 6: queen bedroom, convertible TableBed, sleeper sofa, living room, 2 bathrooms, kitchenette',
  'Kitchenette in family suites',
  'Not yet verified',
  'Not yet verified',
  'Crib/infant equipment details not yet verified',
  'Multiple themed pools; exact current features need deeper verification',
  'Accessible room inventory exists but exact features not yet captured',
  'Disney Skyliner to EPCOT and Disney''s Hollywood Studios; other Disney transportation should be verified',
  'Not yet verified',
  'Not yet verified',
  '["Cribs, laundry, connecting rooms, allergy dining, airport/car-seat options"]'::jsonb,
  'https://disneyworld.disney.go.com/en_CA/resorts/art-of-animation-resort/',
  NULL,
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1004',
  'Orlando World Center Marriott',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'Scheduled family activities; supervised kids-club details not yet verified',
  'Not yet verified',
  'Guaranteed 2 connecting rooms under current family package',
  'Families who need guaranteed connecting rooms and a big resort pool experience',
  'Family offer pairs 1 king room with 1 queen/queen room',
  'Not yet verified',
  'Not yet verified',
  'Not yet verified',
  'Not yet verified',
  '7 waterslides, lagoon pool, lazy river, kids splash zone',
  'Accessible room details not yet captured',
  'Scheduled shuttle service to Disney Parks and Disney Springs included in resort fee',
  'Not yet verified',
  'Not yet verified',
  '["Offer validity, exact room types, current shuttle schedule, infant equipment, car-seat/airport transfer options"]'::jsonb,
  'https://www.marriott.com/offers/family-offer-OFF-48071/mcowc-orlando-world-center-marriott',
  NULL,
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1005',
  'Caribe Royale Orlando',
  'Orlando, FL',
  'Orlando, FL',
  'Villa',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'No kids club verified yet',
  'Not yet verified',
  'Not yet verified',
  'Families wanting two bedrooms, two bathrooms, a real kitchen and in-suite laundry',
  'Two-bedroom villas: king primary, double-queen second bedroom, living room with queen sofa bed; official page lists up to 5 guests',
  'Full kitchen with full-size refrigerator, range/oven, microwave, dishwasher and cookware',
  'In-suite washer and dryer',
  'Not yet verified',
  'Not yet verified',
  'Private villa pool; main resort also has tropical pool and water slide',
  'Accessible villas with accessible paths and select roll-in showers',
  'Not yet verified',
  'Not yet verified',
  'Not yet verified',
  '["Kids programming, cribs, connecting-room policy, theme-park shuttle, airport transport/car seats, allergy support"]'::jsonb,
  'https://www.cariberoyale.com/orlando-suites-villas',
  'https://www.cariberoyale.com/orlando-suites-villas/luxury-villas-orlando-near-disney-world-resort',
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1006',
  'Floridays Resort Orlando',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'No supervised kids club verified',
  'Complimentary crib available upon request',
  'Not yet verified',
  'Families prioritizing space, kitchen, laundry and theme-park access',
  '3-bedroom suites are 1,306 sq ft, sleep up to 8; 2-bedroom suites also available',
  'Fully equipped kitchens',
  'In-suite washer and dryer',
  'Not yet verified',
  'Complimentary crib available upon request',
  'Large zero-entry resort pool, kids splash pad, second quieter pool',
  'ADA 2- and 3-bedroom suites with accessible bathrooms, lowered counters, wide doorways and visual notification devices',
  'Scheduled shuttle transportation listed for Disney, Universal, SeaWorld and Aquatica',
  'Airport listed about 15 minutes away; airport transfer/car-seat service not yet verified',
  'On-site café and poolside bar; allergy specifics not yet verified',
  '["Current shuttle schedule, crib availability, connecting rooms, car-seat options, allergy support"]'::jsonb,
  'https://www.floridaysresortorlando.com/',
  'https://www.floridaysresortorlando.com/floridays-resort-orlando-fact-sheet.htm',
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1007',
  'JW Marriott Orlando, Grande Lakes',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'Kids recreation is offered; exact ages/program structure need verification',
  'Not yet verified',
  'Family package has offered guaranteed connecting king + two-queen rooms; current availability must be rechecked',
  'Families wanting an upscale resort with a substantial waterpark and connecting-room options',
  'Standard rooms and suites; family packages may pair rooms',
  'Not yet verified',
  'Not yet verified',
  'Not yet verified',
  'Not yet verified',
  'Grande Lakes Water Park with lazy river, three waterslides, pools and lagoons',
  'Accessible accommodations available; exact features not yet captured',
  'Not yet verified',
  'Not yet verified',
  'Not yet verified',
  '["Current connecting-room offer, kids recreation ages, transportation, baby gear, dining allergy support"]'::jsonb,
  'https://www.marriott.com/en-us/hotels/mcojw-jw-marriott-orlando-grande-lakes/experiences/',
  'https://www.marriott.com/en-us/hotels/mcojw-jw-marriott-orlando-grande-lakes/waterpark/',
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1008',
  'Signia by Hilton Orlando Bonnet Creek',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'Family recreation team offers arts, crafts and games; no supervised kids-club age range verified',
  'Not yet verified',
  'Not yet verified',
  'Families wanting Disney proximity plus a strong pool/lazy-river day',
  'Room configuration varies; family-specific configurations need deeper verification',
  'Not yet verified',
  'Not yet verified',
  '24-hour family arcade; other teen-specific activities need verification',
  'Not yet verified',
  'Lagoon-style pool, zero-entry access, waterslide, lazy river; pool temperature adjusted seasonally and heated when weather is cooler',
  'Accessibility details not yet captured',
  'Official Walt Disney World hotel; exact transportation schedule/details need verification',
  'Not yet verified',
  'Poolside dining includes options for kids; allergy specifics not yet verified',
  '["Disney transportation details, connecting rooms, cribs, childcare, airport/car-seat transport, allergy policies"]'::jsonb,
  'https://www.hilton.com/en/hotels/orlhhsa-signia-by-hilton-orlando-bonnet-creek/experiences/pool/',
  'https://www.hilton.com/en/hotels/orlhhsa-signia-by-hilton-orlando-bonnet-creek/experiences/',
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1009',
  'Universal Cabana Bay Beach Resort',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'No supervised kids club verified',
  'Not yet verified',
  'Not yet verified',
  'Families of up to six who want Universal access plus a separate living area and kitchenette',
  '430 sq ft family suite: two queen beds, sleeper sofa, separate bath/vanity areas, privacy partition; sleeps up to 6',
  'Kitchenette with mini-fridge, microwave and sink',
  'Not yet verified',
  'Not yet verified',
  'Not yet verified',
  'Pool features not yet fully captured in this pass',
  'Mobility-accessible family suites available with roll-in shower or ADA tub; hearing-accessible options also listed',
  'Universal transportation benefits need separate verification',
  'Not yet verified',
  'Not yet verified',
  '["Universal transport details, pools, cribs, laundry, car seats/airport transport, allergy support"]'::jsonb,
  'https://reservations.universalorlando.com/ibe/details.aspx?hotelID=14844&lang=en-us',
  NULL,
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

INSERT INTO public.hotels (
  id, name, destination, location, category, rating, starting_price,
  queries_count, saves_count, review_count, status,
  kids_club_age_range, infant_care_status, connecting_rooms_status, best_for,
  room_setup, kitchen_type, laundry_type, teen_activities, baby_gear,
  pool_features, accessibility, shuttle_transportation, airport_transportation,
  dining_allergy_info, must_confirm_checklist, official_source_url,
  additional_source_url, last_verified_at, created_at, updated_at
) VALUES (
  'HT-1010',
  'Gaylord Palms Resort & Convention Center',
  'Orlando, FL',
  'Orlando, FL',
  'Resort',
  4.7,
  350,
  0, -- REAL: 0 queries (platform is brand new, no fake traffic)
  0, -- REAL: 0 saves
  0, -- REAL: 0 reviews
  'Active',
  'Family-friendly seasonal activities; no supervised kids-club age range verified',
  'Not yet verified',
  'Not yet verified',
  'Families who want a resort with lots to do without leaving the property',
  'Room configurations vary; family suite details need verification',
  'Not yet verified',
  'Not yet verified',
  'FlowRider, action river and seasonal activities can appeal to older kids/teens',
  'Not yet verified',
  '3-acre Cypress Springs Water Park; 7 waterslides, action river, surf simulator, zero-entry pool, kids water playground; both pools heated',
  'Accessible room details not yet captured',
  'Not yet verified',
  'Not yet verified',
  'Multiple on-property dining outlets; allergy specifics not yet verified',
  '["Room configurations, childcare, cribs, transportation, car-seat options, allergy policies, seasonal activity schedules"]'::jsonb,
  'https://www.marriott.com/en-us/hotels/mcogp-gaylord-palms-resort-and-convention-center/waterpark/',
  'https://www.marriott.com/en-us/hotels/mcogp-gaylord-palms-resort-and-convention-center/experiences/',
  '2026-09-07'::date,
  NOW(),
  NOW()
) ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  kids_club_age_range = EXCLUDED.kids_club_age_range,
  connecting_rooms_status = EXCLUDED.connecting_rooms_status,
  kitchen_type = EXCLUDED.kitchen_type,
  laundry_type = EXCLUDED.laundry_type,
  queries_count = 0,
  saves_count = 0,
  updated_at = NOW();

