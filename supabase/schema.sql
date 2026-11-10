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
USING (
    ((auth.uid() = user_id) AND EXISTS (
        SELECT 1 FROM public.chat_sessions WHERE id = chat_messages.session_id AND user_id = auth.uid()
    )) OR public.is_admin()
)
WITH CHECK (
    ((auth.uid() = user_id) AND EXISTS (
        SELECT 1 FROM public.chat_sessions WHERE id = chat_messages.session_id AND user_id = auth.uid()
    )) OR public.is_admin()
);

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
  -- Strict Security: User role MUST ALWAYS default to 'traveler'.
  -- Never trust client-supplied raw_user_meta_data->>'role' during signup.
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    'traveler'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Drop trigger if already exists and recreate
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ==============================================================================
-- PHASE 5: FAMILY, TRAVELER, PREFERENCES, CONSENT & DELETION REQUESTS
-- ==============================================================================

-- Profiles Extensions
ALTER TABLE IF EXISTS public.profiles 
  ADD COLUMN IF NOT EXISTS account_status TEXT DEFAULT 'ACTIVE' 
    CHECK (account_status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'DELETION_REQUESTED', 'DELETED')),
  ADD COLUMN IF NOT EXISTS preferred_language TEXT DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS country_or_region TEXT,
  ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'UTC';

-- Families Table
CREATE TABLE IF NOT EXISTS public.families (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    family_status TEXT DEFAULT 'ACTIVE' CHECK (family_status IN ('ACTIVE', 'ARCHIVED', 'DELETED')),
    default_preferences JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_families_owner ON public.families(owner_id);
CREATE INDEX IF NOT EXISTS idx_families_status ON public.families(family_status);

-- Family Memberships
CREATE TABLE IF NOT EXISTS public.family_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role TEXT DEFAULT 'FAMILY_MEMBER' 
      CHECK (role IN ('FAMILY_OWNER', 'FAMILY_ADMIN', 'FAMILY_MEMBER', 'FAMILY_VIEWER')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    UNIQUE(family_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_family_memberships_user ON public.family_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_family_memberships_family ON public.family_memberships(family_id);

-- Travelers Table
CREATE TABLE IF NOT EXISTS public.travelers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    family_id UUID NOT NULL REFERENCES public.families(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('adult', 'child', 'infant', 'senior', 'ADULT', 'CHILD', 'INFANT', 'SENIOR')),
    display_name TEXT,
    age_band TEXT CHECK (age_band IN ('infant_0_2', 'toddler_2_4', 'child_4_12', 'teen_13_17', 'adult_18_64', 'senior_65_plus', 'unknown')),
    current_age INTEGER CHECK (current_age >= 0 AND current_age <= 120),
    birth_year_month TEXT,
    relationship TEXT,
    accommodation_requirements JSONB DEFAULT '[]'::jsonb,
    accessibility_requirements JSONB DEFAULT '[]'::jsonb,
    status TEXT DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_travelers_family ON public.travelers(family_id);
CREATE INDEX IF NOT EXISTS idx_travelers_category ON public.travelers(category);

-- Trips Extensions
ALTER TABLE IF EXISTS public.trips
  ADD COLUMN IF NOT EXISTS family_id UUID REFERENCES public.families(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS traveler_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS budget_per_night NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS trip_preferences JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL;

-- User Consents
CREATE TABLE IF NOT EXISTS public.user_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    consent_type TEXT NOT NULL,
    granted BOOLEAN NOT NULL DEFAULT TRUE,
    policy_version TEXT DEFAULT '1.0',
    ip_address TEXT,
    granted_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    revoked_at TIMESTAMPTZ
);

-- Account Deletion Requests
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    status TEXT DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'CANCELLED')),
    reason TEXT,
    requested_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
    scheduled_for TIMESTAMPTZ NOT NULL DEFAULT (TIMEZONE('utc'::text, NOW()) + INTERVAL '30 DAYS'),
    completed_at TIMESTAMPTZ
);

-- RLS Enablement
ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.travelers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
