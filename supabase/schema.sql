-- ==============================================================================
-- HappyTraveler Production Multi-Tenant Schema & Row Level Security (RLS)
-- Target: Supabase / PostgreSQL 15+
-- ==============================================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. USER PROFILES TABLE (Multi-Tenant Master)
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

-- Indexing for high-performance lookup
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- Helper function: Check if current caller is an Admin / Super Admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'super_admin')
  );
$$;

-- 3. FAMILY MEMBERS TABLE (Isolated per user)
CREATE TABLE IF NOT EXISTS public.family_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    relationship TEXT NOT NULL,
    age INTEGER NOT NULL CHECK (age >= 0 AND age <= 120),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_family_members_user ON public.family_members(user_id);

-- 4. HOTELS INVENTORY TABLE (Catalog data)
CREATE TABLE IF NOT EXISTS public.hotels (
    id TEXT PRIMARY KEY, -- e.g. 'HT-0001'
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

CREATE INDEX IF NOT EXISTS idx_hotels_destination ON public.hotels(destination);
CREATE INDEX IF NOT EXISTS idx_hotels_status ON public.hotels(status);
CREATE INDEX IF NOT EXISTS idx_hotels_rating ON public.hotels(rating DESC);

-- 5. TRIPS TABLE (Isolated per user)
CREATE TABLE IF NOT EXISTS public.trips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    destination TEXT NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    nights INTEGER NOT NULL DEFAULT 1 CHECK (nights > 0),
    travelers_summary TEXT,
    status TEXT DEFAULT 'Planned' CHECK (status IN ('Planned', 'Completed', 'Cancelled')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trips_user ON public.trips(user_id);

-- 6. SAVED HOTELS TABLE (Isolated per user)
CREATE TABLE IF NOT EXISTS public.saved_hotels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    hotel_id TEXT NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
    trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    UNIQUE(user_id, hotel_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_hotels_user ON public.saved_hotels(user_id);

-- 7. CHAT SESSIONS & MESSAGES (AI Assistant, Isolated per user)
CREATE TABLE IF NOT EXISTS public.chat_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT DEFAULT 'Family Trip Discussion',
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON public.chat_sessions(user_id);

CREATE TABLE IF NOT EXISTS public.chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    sender TEXT NOT NULL CHECK (sender IN ('user', 'assistant', 'system')),
    content TEXT NOT NULL,
    hotels_payload JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON public.chat_messages(session_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_user ON public.chat_messages(user_id);

-- 8. CSV DATA UPLOAD BATCHES (Admin only)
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

-- 10. ADMIN TEAM INVITATIONS TABLE (1-Day Magic Link Expiration)
CREATE TABLE IF NOT EXISTS public.admin_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT DEFAULT 'admin' CHECK (role IN ('admin', 'support_agent', 'data_manager')),
    token TEXT NOT NULL UNIQUE,
    invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    accepted BOOLEAN DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (TIMEZONE('utc'::text, NOW()) + INTERVAL '24 HOURS'),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_invitations_token ON public.admin_invitations(token);
CREATE INDEX IF NOT EXISTS idx_admin_invitations_email ON public.admin_invitations(email);

-- Enable RLS on admin invitations
ALTER TABLE public.admin_invitations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage invitations"
ON public.admin_invitations FOR ALL
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- Allow public verification of invitation tokens
CREATE POLICY "Public token lookup for valid invitations"
ON public.admin_invitations FOR SELECT
USING (accepted = false AND expires_at > TIMEZONE('utc'::text, NOW()));

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    target_entity TEXT NOT NULL,
    details JSONB DEFAULT '{}'::jsonb,
    ip_address TEXT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON public.audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);


-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES - STRICT MULTI-TENANT ISOLATION
-- ==============================================================================

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_hotels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.upload_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- Profiles Policies
-- ------------------------------------------------------------------------------
CREATE POLICY "Users can read own profile or Admins read all" 
ON public.profiles FOR SELECT 
USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "Users can update own profile or Admins update all" 
ON public.profiles FOR UPDATE 
USING (auth.uid() = id OR public.is_admin())
WITH CHECK (auth.uid() = id OR public.is_admin());

CREATE POLICY "Service role or signup can insert profile" 
ON public.profiles FOR INSERT 
WITH CHECK (auth.uid() = id OR public.is_admin());

-- ------------------------------------------------------------------------------
-- Family Members Policies (Strict Tenant Isolation)
-- ------------------------------------------------------------------------------
CREATE POLICY "Users access own family members only" 
ON public.family_members FOR ALL 
USING (auth.uid() = user_id OR public.is_admin())
WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- ------------------------------------------------------------------------------
-- Hotels Policies
-- ------------------------------------------------------------------------------
-- Anyone (authenticated or guest) can view active hotels
CREATE POLICY "Anyone can view active hotels" 
ON public.hotels FOR SELECT 
USING (status = 'Active' OR public.is_admin());

-- Only Admins can insert, update or delete hotels
CREATE POLICY "Admins have full control over hotels" 
ON public.hotels FOR ALL 
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- ------------------------------------------------------------------------------
-- Trips Policies (Strict Tenant Isolation)
-- ------------------------------------------------------------------------------
CREATE POLICY "Users can manage only their own trips" 
ON public.trips FOR ALL 
USING (auth.uid() = user_id OR public.is_admin())
WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- ------------------------------------------------------------------------------
-- Saved Hotels Policies (Strict Tenant Isolation)
-- ------------------------------------------------------------------------------
CREATE POLICY "Users can manage only their saved hotels" 
ON public.saved_hotels FOR ALL 
USING (auth.uid() = user_id OR public.is_admin())
WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- ------------------------------------------------------------------------------
-- Chat Sessions & Messages Policies (Strict AI Chat Privacy)
-- ------------------------------------------------------------------------------
CREATE POLICY "Users can manage only their own chat sessions" 
ON public.chat_sessions FOR ALL 
USING (auth.uid() = user_id OR public.is_admin())
WITH CHECK (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "Users can manage only their own chat messages" 
ON public.chat_messages FOR ALL 
USING (auth.uid() = user_id OR public.is_admin())
WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- ------------------------------------------------------------------------------
-- Upload Batches & Audit Logs (Admin Restricted)
-- ------------------------------------------------------------------------------
CREATE POLICY "Admins manage upload batches" 
ON public.upload_batches FOR ALL 
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY "Admins manage audit logs" 
ON public.audit_logs FOR ALL 
USING (public.is_admin())
WITH CHECK (public.is_admin());


-- ==============================================================================
-- AUTOMATED USER SIGNUP TRIGGER
-- Creates a profile row automatically whenever a user registers via Supabase Auth
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'role', 'traveler')
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop trigger if already exists and recreate
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Seed initial hotels sample data
INSERT INTO public.hotels (id, name, destination, location, category, rating, review_count, starting_price, queries_count, saves_count, status, kids_club_age_range, infant_care_status, connecting_rooms_status, image_url)
VALUES
('HT-0001', 'Loews Royal Pacific Resort', 'Orlando, FL', 'Orlando, FL', 'Resort', 4.6, 3892, 420.00, 5642, 4128, 'Active', '4-12 years', 'Available (Certified Nanny)', 'Guaranteed at booking', 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?w=600&auto=format&fit=crop&q=80'),
('HT-0002', 'Disney''s Grand Floridian Resort', 'Orlando, FL', 'Orlando, FL', 'Resort', 4.7, 5421, 680.00, 4981, 3976, 'Active', '3-12 years', 'In-room Babysitting', 'On request', 'https://images.unsplash.com/photo-1566073771259-6a8506099945?w=600&auto=format&fit=crop&q=80'),
('HT-0003', 'Hilton Orlando Buena Vista', 'Orlando, FL', 'Orlando, FL', 'Hotel', 4.5, 2804, 289.00, 3297, 2844, 'Active', '5-12 years', 'Not Available', 'Guaranteed at booking', 'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?w=600&auto=format&fit=crop&q=80'),
('HT-0004', 'JW Marriott Orlando', 'Orlando, FL', 'Orlando, FL', 'Hotel', 4.6, 1982, 380.00, 2356, 1982, 'Active', '4-12 years', 'Available upon request', 'Guaranteed at booking', 'https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?w=600&auto=format&fit=crop&q=80'),
('HT-0005', 'Hyatt Regency Orlando', 'Orlando, FL', 'Orlando, FL', 'Hotel', 4.4, 1743, 240.00, 2118, 1743, 'Inactive', 'None', 'Not Available', 'On request', 'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?w=600&auto=format&fit=crop&q=80')
ON CONFLICT (id) DO NOTHING;
