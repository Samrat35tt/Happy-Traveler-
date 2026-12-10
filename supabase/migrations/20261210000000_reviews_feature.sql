-- HappyTraveler Integrated Reviews Feature
-- Additive migration only. Existing hotels, user_feedback, and verification tables remain intact.

-- 1. Primary Traveler Reviews Table
CREATE TABLE IF NOT EXISTS public.hotel_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id TEXT REFERENCES public.hotels(id) ON DELETE RESTRICT,
  suggested_hotel_name TEXT,
  suggested_destination TEXT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  travel_type TEXT NOT NULL CHECK (travel_type IN ('Family', 'Couple', 'Solo', 'Business', 'Other')),
  adults_count INTEGER NOT NULL CHECK (adults_count >= 1 AND adults_count <= 20),
  children_count INTEGER NOT NULL DEFAULT 0 CHECK (children_count >= 0 AND children_count <= 20),
  children_age_groups JSONB NOT NULL DEFAULT '[]'::jsonb,
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  room_type TEXT,
  booking_platform TEXT,
  overall_rating SMALLINT NOT NULL CHECK (overall_rating >= 1 AND overall_rating <= 5),
  cleanliness_rating SMALLINT CHECK (cleanliness_rating IS NULL OR (cleanliness_rating >= 1 AND cleanliness_rating <= 5)),
  comfort_rating SMALLINT CHECK (comfort_rating IS NULL OR (comfort_rating >= 1 AND comfort_rating <= 5)),
  staff_rating SMALLINT CHECK (staff_rating IS NULL OR (staff_rating >= 1 AND staff_rating <= 5)),
  value_rating SMALLINT CHECK (value_rating IS NULL OR (value_rating >= 1 AND value_rating <= 5)),
  location_rating SMALLINT CHECK (location_rating IS NULL OR (location_rating >= 1 AND location_rating <= 5)),
  liked_text TEXT NOT NULL CHECK (length(btrim(liked_text)) > 0),
  improvement_text TEXT,
  would_recommend BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'submitted', 'pending_review', 'approved', 'published', 'rejected', 'flagged', 'withdrawn')
  ),
  stay_verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
    stay_verification_status IN ('unverified', 'pending', 'verified', 'rejected')
  ),
  sync_status TEXT NOT NULL DEFAULT 'not_synced' CHECK (
    sync_status IN ('not_synced', 'synced', 'failed', 'partial')
  ),
  sync_error TEXT,
  last_synced_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  CHECK (check_out_date > check_in_date),
  CHECK (hotel_id IS NOT NULL OR (suggested_hotel_name IS NOT NULL AND length(btrim(suggested_hotel_name)) > 0))
);

CREATE INDEX IF NOT EXISTS idx_hotel_reviews_hotel_status ON public.hotel_reviews(hotel_id, status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_hotel_reviews_user ON public.hotel_reviews(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hotel_reviews_status ON public.hotel_reviews(status, submitted_at DESC);

-- Prevent duplicate active review submissions for the same user, hotel, and stay dates
CREATE UNIQUE INDEX IF NOT EXISTS uq_hotel_reviews_active_stay
  ON public.hotel_reviews(user_id, hotel_id, check_in_date, check_out_date)
  WHERE hotel_id IS NOT NULL AND status <> 'withdrawn' AND status <> 'rejected';

-- 2. Structured Field-Level Observations (Accessibility & Family Amenities)
CREATE TABLE IF NOT EXISTS public.hotel_review_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES public.hotel_reviews(id) ON DELETE CASCADE,
  hotel_id TEXT REFERENCES public.hotels(id) ON DELETE RESTRICT,
  domain TEXT NOT NULL CHECK (domain IN ('accessibility', 'family_amenity')),
  attribute_key TEXT NOT NULL CHECK (length(btrim(attribute_key)) > 0),
  answer TEXT NOT NULL CHECK (answer IN ('yes', 'no', 'not_sure', 'not_applicable', 'not_personally_checked')),
  comment TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
    verification_status IN ('unverified', 'verified', 'disputed', 'rejected')
  ),
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  verification_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW()),
  UNIQUE (review_id, domain, attribute_key)
);

CREATE INDEX IF NOT EXISTS idx_review_obs_review ON public.hotel_review_observations(review_id);
CREATE INDEX IF NOT EXISTS idx_review_obs_hotel_verif ON public.hotel_review_observations(hotel_id, attribute_key, verification_status);

-- 3. Review Media Metadata (Private Storage Bucket References)
CREATE TABLE IF NOT EXISTS public.hotel_review_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES public.hotel_reviews(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('hotel', 'room', 'bathroom', 'accessibility', 'facility', 'video')),
  storage_bucket TEXT NOT NULL DEFAULT 'review-media',
  storage_path TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  scan_status TEXT NOT NULL DEFAULT 'clean' CHECK (scan_status IN ('pending', 'clean', 'blocked')),
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  is_private_document BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

CREATE INDEX IF NOT EXISTS idx_review_media_review ON public.hotel_review_media(review_id, moderation_status);
CREATE INDEX IF NOT EXISTS idx_review_media_user ON public.hotel_review_media(user_id);

-- 4. Explicit Consent & Authenticity Records
CREATE TABLE IF NOT EXISTS public.hotel_review_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL UNIQUE REFERENCES public.hotel_reviews(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  confirmed_own_experience BOOLEAN NOT NULL CHECK (confirmed_own_experience = true),
  consent_public_review BOOLEAN NOT NULL,
  consent_public_media BOOLEAN NOT NULL DEFAULT false,
  accepted_guidelines BOOLEAN NOT NULL CHECK (accepted_guidelines = true),
  consented_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

-- 5. Append-Only Moderation & Verification Audit History
CREATE TABLE IF NOT EXISTS public.hotel_review_moderation_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES public.hotel_reviews(id) ON DELETE CASCADE,
  target_observation_id UUID REFERENCES public.hotel_review_observations(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (
    action IN (
      'SUBMIT', 'APPROVE', 'PUBLISH', 'REJECT', 'FLAG', 'REQUEST_EVIDENCE',
      'VERIFY_OBSERVATION', 'DISPUTE_OBSERVATION', 'REJECT_OBSERVATION',
      'APPROVE_MEDIA', 'REJECT_MEDIA', 'SYNC_TO_EVIDENCE', 'WITHDRAW'
    )
  ),
  prior_status TEXT,
  new_status TEXT NOT NULL,
  moderator_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  moderator_email TEXT NOT NULL,
  rationale TEXT NOT NULL CHECK (length(btrim(rationale)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT TIMEZONE('utc'::text, NOW())
);

CREATE INDEX IF NOT EXISTS idx_review_mod_history_review ON public.hotel_review_moderation_history(review_id, created_at DESC);

-- 6. Row Level Security (RLS)
ALTER TABLE public.hotel_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_review_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_review_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_review_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_review_moderation_history ENABLE ROW LEVEL SECURITY;

-- Reviews: owners can read/insert/update their drafts; published reviews readable by authenticated users; admins/service_role manage all
DROP POLICY IF EXISTS "Users can read own or published reviews" ON public.hotel_reviews;
CREATE POLICY "Users can read own or published reviews" ON public.hotel_reviews
  FOR SELECT USING (
    auth.uid() = user_id OR status = 'published'
  );

DROP POLICY IF EXISTS "Users can insert own draft or submitted reviews" ON public.hotel_reviews;
CREATE POLICY "Users can insert own draft or submitted reviews" ON public.hotel_reviews
  FOR INSERT WITH CHECK (
    auth.uid() = user_id AND status IN ('draft', 'submitted', 'pending_review')
  );

DROP POLICY IF EXISTS "Users can update own non-moderated reviews" ON public.hotel_reviews;
CREATE POLICY "Users can update own non-moderated reviews" ON public.hotel_reviews
  FOR UPDATE USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id AND status IN ('draft', 'withdrawn')
  );

-- Observations: readable when owner or parent review is published
DROP POLICY IF EXISTS "Users can read own or published review observations" ON public.hotel_review_observations;
CREATE POLICY "Users can read own or published review observations" ON public.hotel_review_observations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.hotel_reviews r
      WHERE r.id = review_id AND (r.user_id = auth.uid() OR r.status = 'published')
    )
  );

DROP POLICY IF EXISTS "Users can manage own draft observations" ON public.hotel_review_observations;
CREATE POLICY "Users can manage own draft observations" ON public.hotel_review_observations
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.hotel_reviews r
      WHERE r.id = review_id AND r.user_id = auth.uid() AND r.status IN ('draft', 'submitted', 'pending_review')
    )
  ) WITH CHECK (
    verification_status = 'unverified'
  );

-- Media: owners see own; others see only approved non-private media on published reviews
DROP POLICY IF EXISTS "Users can read own or approved review media" ON public.hotel_review_media;
CREATE POLICY "Users can read own or approved review media" ON public.hotel_review_media
  FOR SELECT USING (
    auth.uid() = user_id OR (
      moderation_status = 'approved' AND is_private_document = false AND scan_status = 'clean'
      AND EXISTS (SELECT 1 FROM public.hotel_reviews r WHERE r.id = review_id AND r.status = 'published')
    )
  );

DROP POLICY IF EXISTS "Users can upload own review media" ON public.hotel_review_media;
CREATE POLICY "Users can upload own review media" ON public.hotel_review_media
  FOR INSERT WITH CHECK (
    auth.uid() = user_id AND moderation_status = 'pending'
  );

-- Consents: owner-scoped only
DROP POLICY IF EXISTS "Users can manage own review consents" ON public.hotel_review_consents;
CREATE POLICY "Users can manage own review consents" ON public.hotel_review_consents
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Moderation history: owner can view non-internal status changes on their review; service_role/admin manages writes
DROP POLICY IF EXISTS "Users can view moderation history on own reviews" ON public.hotel_review_moderation_history;
CREATE POLICY "Users can view moderation history on own reviews" ON public.hotel_review_moderation_history
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.hotel_reviews r WHERE r.id = review_id AND r.user_id = auth.uid())
  );

-- 7. Private Supabase Storage Bucket for Review Media
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'review-media',
  'review-media',
  false,
  52428800,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users upload to own review-media folder" ON storage.objects;
CREATE POLICY "Users upload to own review-media folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'review-media' AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users read own review-media objects" ON storage.objects;
CREATE POLICY "Users read own review-media objects" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'review-media' AND (storage.foldername(name))[1] = auth.uid()::text
  );
