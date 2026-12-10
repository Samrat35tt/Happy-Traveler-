-- Rollback for Integrated Reviews Feature
DROP POLICY IF EXISTS "Users read own review-media objects" ON storage.objects;
DROP POLICY IF EXISTS "Users upload to own review-media folder" ON storage.objects;
DELETE FROM storage.buckets WHERE id = 'review-media';

DROP TABLE IF EXISTS public.hotel_review_moderation_history CASCADE;
DROP TABLE IF EXISTS public.hotel_review_consents CASCADE;
DROP TABLE IF EXISTS public.hotel_review_media CASCADE;
DROP TABLE IF EXISTS public.hotel_review_observations CASCADE;
DROP TABLE IF EXISTS public.hotel_reviews CASCADE;
