-- ==============================================================================
-- HappyTraveler — Safe & Non-Destructive Reconciliation Rollback (DOWN)
-- File: supabase/migrations/20261111030000_platform_database_integrity_reconciliation.down.sql
-- Description:
--   Accurately restores prior database state without destructive cascading.
--   Uses RESTRICT to prevent silent deletion of unintended dependencies.
--   Does not recreate redundant duplicate indexes.
-- ==============================================================================

BEGIN;

-- ─── 1. RESTORE ORIGINAL handle_new_user() TRIGGER FUNCTION ───────────────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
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
$$;

GRANT EXECUTE ON FUNCTION public.handle_new_user() TO PUBLIC, anon, authenticated;

-- ─── 2. RESTORE ORIGINAL VIEWS (Without security_invoker) ──────────────────────
DROP VIEW IF EXISTS public.view_destination_analytics;
CREATE VIEW public.view_destination_analytics AS
SELECT 
    destination,
    count(id) AS total_hotels,
    COALESCE(sum(queries_count), 0::bigint) AS total_queries,
    COALESCE(sum(saves_count), 0::bigint) AS total_saves,
    round(avg(rating), 1) AS avg_rating
FROM public.hotels
WHERE status = 'Active'
GROUP BY destination
ORDER BY total_queries DESC, total_hotels DESC;

DROP VIEW IF EXISTS public.view_top_performing_hotels;
CREATE VIEW public.view_top_performing_hotels AS
SELECT 
    id,
    name,
    destination,
    category,
    rating,
    review_count,
    queries_count,
    saves_count,
    image_url,
    status
FROM public.hotels
ORDER BY queries_count DESC, saves_count DESC, rating DESC
LIMIT 10;

-- ─── 3. RESTORE ORIGINAL RLS POLICIES ─────────────────────────────────────────
DROP POLICY IF EXISTS "Users can manage only their own chat messages" ON public.chat_messages;
CREATE POLICY "Users can manage only their own chat messages"
ON public.chat_messages FOR ALL
USING (((auth.uid() = user_id) OR is_admin()))
WITH CHECK (((auth.uid() = user_id) OR is_admin()));

DROP POLICY IF EXISTS "Users can manage only their own chat sessions" ON public.chat_sessions;
CREATE POLICY "Users can manage only their own chat sessions"
ON public.chat_sessions FOR ALL
USING (((auth.uid() = user_id) OR is_admin()))
WITH CHECK (((auth.uid() = user_id) OR is_admin()));

DROP POLICY IF EXISTS "Users access own family members only" ON public.family_members;
CREATE POLICY "Users access own family members only"
ON public.family_members FOR ALL
USING (((auth.uid() = user_id) OR is_admin()))
WITH CHECK (((auth.uid() = user_id) OR is_admin()));

DROP POLICY IF EXISTS "Users can manage only their own trips" ON public.trips;
CREATE POLICY "Users can manage only their own trips"
ON public.trips FOR ALL
USING (((auth.uid() = user_id) OR is_admin()))
WITH CHECK (((auth.uid() = user_id) OR is_admin()));

DROP POLICY IF EXISTS "Users can manage only their saved hotels" ON public.saved_hotels;
CREATE POLICY "Users can manage only their saved hotels"
ON public.saved_hotels FOR ALL
USING (((auth.uid() = user_id) OR is_admin()))
WITH CHECK (((auth.uid() = user_id) OR is_admin()));

DROP POLICY IF EXISTS "Profiles select policy" ON public.profiles;
CREATE POLICY "Profiles select policy"
ON public.profiles FOR SELECT
TO authenticated
USING ((((id = auth.uid()) AND (is_suspended = false)) OR is_admin()));

DROP POLICY IF EXISTS "Profiles update own policy" ON public.profiles;
CREATE POLICY "Profiles update own policy"
ON public.profiles FOR UPDATE
TO authenticated
USING (((id = auth.uid()) AND (is_suspended = false)))
WITH CHECK (((id = auth.uid()) AND (is_suspended = false)));

-- ─── 4. DROP RPC FUNCTIONS ───────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.claim_analytics_queue_batch(INTEGER);
DROP FUNCTION IF EXISTS public.ack_analytics_queue_event(TEXT, BOOLEAN, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.consume_rate_limit(TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION);

-- ─── 5. DROP COVERING INDEXES ────────────────────────────────────────────────
DROP INDEX IF EXISTS public.idx_admin_invitations_invited_by;
DROP INDEX IF EXISTS public.idx_saved_hotels_hotel_id;
DROP INDEX IF EXISTS public.idx_saved_hotels_trip_id;
DROP INDEX IF EXISTS public.idx_upload_batches_uploaded_by;

-- Note: We intentionally DO NOT recreate duplicate indexes on search_queries.

-- ─── 6. TABLE ROLLBACK POLICY (PRODUCTION DATA PRESERVATION) ────────────────
-- CRITICAL PRODUCTION GUARD:
-- Dropping tables after deployment will permanently delete all customer data,
-- analytics events, and user feedback collected since deployment.
-- RESTRICT prevents dropping only if foreign keys exist, but WILL NOT preserve row data.
--
-- FOR PRODUCTION: DO NOT DROP TABLES. Use Forward-Recovery instead.
-- If schema retirement is required in production, rename tables to preserve data:
--   ALTER TABLE IF EXISTS public.product_events RENAME TO product_events_retired;
--   ALTER TABLE IF EXISTS public.user_feedback RENAME TO user_feedback_retired;
--
-- The following destructive DROP statements are commented out to protect production data.
-- Uncomment ONLY in disposable/ephemeral test environments:
--
-- DROP TABLE IF EXISTS public.rate_limit_buckets RESTRICT;
-- DROP TABLE IF EXISTS public.recommendation_evaluations RESTRICT;
-- DROP TABLE IF EXISTS public.user_feedback RESTRICT;
-- DROP TABLE IF EXISTS public.analytics_event_queue RESTRICT;
-- DROP TABLE IF EXISTS public.product_events RESTRICT;
-- DROP TABLE IF EXISTS public.destination_aliases RESTRICT;

COMMIT;
