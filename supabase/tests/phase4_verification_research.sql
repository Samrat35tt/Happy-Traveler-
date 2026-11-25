-- Phase 4 PostgreSQL integration smoke tests.
-- Run ONLY against a disposable Supabase-compatible PostgreSQL database after
-- applying the baseline, Stage 2 security, and Phase 4 migrations.
-- Example: psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/phase4_verification_research.sql
--
-- This script creates one temporary hotel fixture and rolls every change back.
-- It requires Supabase roles (anon, authenticated, service_role), public.hotels,
-- public.profiles, public.is_admin(), and the Phase 4 objects to exist.

\set ON_ERROR_STOP on
BEGIN;

DO $phase4_test$
DECLARE
  v_hotel_id text := '__phase4_sql_test__' || txid_current()::text;
  v_support_id uuid;
  v_contradict_id uuid;
  v_history_id uuid;
  v_history_count integer;
  v_expired_count integer;
  v_status text;
  v_failed boolean;
BEGIN
  -- Baseline schema and Phase 4 migration preconditions.
  IF to_regclass('public.hotels') IS NULL
     OR to_regclass('public.profiles') IS NULL
     OR to_regclass('public.hotel_evidence') IS NULL
     OR to_regclass('public.hotel_attribute_verifications') IS NULL
     OR to_regclass('public.hotel_verification_history') IS NULL
     OR to_regclass('public.hotel_verification_history_evidence') IS NULL
     OR to_regclass('public.hotel_research_tasks') IS NULL THEN
    RAISE EXCEPTION 'Phase 4 schema precondition failed: required tables are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_admin'
  ) THEN
    RAISE EXCEPTION 'Phase 4 prerequisite missing: public.is_admin()';
  END IF;

  IF NOT (
    SELECT relrowsecurity FROM pg_class WHERE oid = 'public.hotel_evidence'::regclass
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on hotel_evidence';
  END IF;

  IF has_table_privilege('anon', 'public.hotel_evidence', 'SELECT') THEN
    RAISE EXCEPTION 'anon unexpectedly has SELECT on hotel_evidence';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.hotel_evidence', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.hotel_evidence', 'INSERT')
     OR NOT has_table_privilege('service_role', 'public.hotel_evidence', 'UPDATE')
     OR NOT has_table_privilege('service_role', 'public.hotel_evidence', 'DELETE') THEN
    RAISE EXCEPTION 'service_role is missing expected Phase 4 table privileges';
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.record_hotel_verification_decision(text,text,text,uuid,text,text,text,uuid[],timestamp with time zone)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated unexpectedly can execute the decision RPC';
  END IF;

  IF NOT has_function_privilege(
    'service_role',
    'public.record_hotel_verification_decision(text,text,text,uuid,text,text,text,uuid[],timestamp with time zone)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role cannot execute the decision RPC';
  END IF;

  -- SECURITY DEFINER RPCs must pin an empty search_path to prevent object shadowing.
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = 'public.record_hotel_verification_decision(text,text,text,uuid,text,text,text,uuid[],timestamp with time zone)'::regprocedure
      AND p.prosecdef
      AND coalesce(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[]
  ) THEN
    RAISE EXCEPTION 'Decision RPC must be SECURITY DEFINER with an empty search_path';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = 'public.expire_due_hotel_verifications(integer)'::regprocedure
      AND p.prosecdef
      AND coalesce(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=""']::text[]
  ) THEN
    RAISE EXCEPTION 'Expiry RPC must be SECURITY DEFINER with an empty search_path';
  END IF;

  -- A fully isolated fixture: no auth.users or profile row is required because
  -- the decision RPC accepts a reviewer email when reviewer_id is null.
  INSERT INTO public.hotels (id, name, destination, location)
  VALUES (v_hotel_id, 'Phase 4 SQL Test Hotel', 'Test Destination', 'Test Location');

  INSERT INTO public.hotel_evidence (
    hotel_id, attribute_key, claim_value, source_url, source_name, source_type,
    excerpt_or_observation, evidence_status, confidence_score
  ) VALUES (
    v_hotel_id, 'kids_club', '"available"'::jsonb,
    'https://example.test/hotel/kids-club', 'Test source', 'MANUAL',
    'Disposable integration-test evidence supporting availability.',
    'SUPPORTS', 95
  ) RETURNING id INTO v_support_id;

  INSERT INTO public.hotel_evidence (
    hotel_id, attribute_key, claim_value, source_url, source_name, source_type,
    excerpt_or_observation, evidence_status, confidence_score
  ) VALUES (
    v_hotel_id, 'kids_club', '"unavailable"'::jsonb,
    'https://example.test/hotel/amenities', 'Test source', 'MANUAL',
    'Disposable integration-test evidence contradicting availability.',
    'CONTRADICTS', 80
  ) RETURNING id INTO v_contradict_id;

  -- VERIFIED succeeds with supporting evidence only.
  v_history_id := public.record_hotel_verification_decision(
    v_hotel_id, 'kids_club', 'VERIFIED', NULL, ' phase4-test@example.invalid ',
    'MANUAL_REVIEW', 'Verified from the supporting test evidence.',
    ARRAY[v_support_id], now() + interval '1 day'
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.hotel_attribute_verifications
    WHERE hotel_id = v_hotel_id
      AND attribute_key = 'kids_club'
      AND status = 'VERIFIED'
      AND verified_by_email = 'phase4-test@example.invalid'
  ) THEN
    RAISE EXCEPTION 'VERIFIED decision did not persist expected current state';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.hotel_verification_history_evidence
    WHERE verification_history_id = v_history_id AND evidence_id = v_support_id
  ) THEN
    RAISE EXCEPTION 'Decision evidence link was not persisted';
  END IF;

  -- VERIFIED with contradictory evidence must fail atomically.
  SELECT count(*) INTO v_history_count
  FROM public.hotel_verification_history WHERE hotel_id = v_hotel_id;

  v_failed := false;
  BEGIN
    PERFORM public.record_hotel_verification_decision(
      v_hotel_id, 'kids_club', 'VERIFIED', NULL, 'phase4-test@example.invalid',
      'MANUAL_REVIEW', 'This invalid decision must roll back.',
      ARRAY[v_support_id, v_contradict_id], now() + interval '1 day'
    );
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;

  IF NOT v_failed THEN
    RAISE EXCEPTION 'VERIFIED accepted contradictory evidence';
  END IF;

  IF (SELECT count(*) FROM public.hotel_verification_history WHERE hotel_id = v_hotel_id)
     <> v_history_count THEN
    RAISE EXCEPTION 'Rejected decision wrote a partial history record';
  END IF;

  -- CONFLICT requires both supporting and contradicting evidence.
  PERFORM public.record_hotel_verification_decision(
    v_hotel_id, 'kids_club', 'CONFLICT', NULL, 'phase4-test@example.invalid',
    'MANUAL_REVIEW', 'Conflicting test evidence requires review.',
    ARRAY[v_support_id, v_contradict_id], NULL
  );

  SELECT status INTO v_status
  FROM public.hotel_attribute_verifications
  WHERE hotel_id = v_hotel_id AND attribute_key = 'kids_club';

  IF v_status <> 'CONFLICT' THEN
    RAISE EXCEPTION 'CONFLICT decision did not persist';
  END IF;

  -- A cross-attribute evidence link must be rejected.
  v_failed := false;
  BEGIN
    PERFORM public.record_hotel_verification_decision(
      v_hotel_id, 'pool', 'IN_RESEARCH', NULL, 'phase4-test@example.invalid',
      'MANUAL_REVIEW', 'Invalid cross-attribute evidence test.',
      ARRAY[v_support_id], NULL
    );
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;

  IF NOT v_failed THEN
    RAISE EXCEPTION 'Decision RPC accepted evidence for a different attribute';
  END IF;

  -- Transition to VERIFIED with a due review date, then exercise expiry.
  PERFORM public.record_hotel_verification_decision(
    v_hotel_id, 'kids_club', 'VERIFIED', NULL, 'phase4-test@example.invalid',
    'MANUAL_REVIEW', 'Re-verified for expiry test.',
    ARRAY[v_support_id], now() - interval '1 minute'
  );

  v_expired_count := public.expire_due_hotel_verifications(100);
  IF v_expired_count < 1 THEN
    RAISE EXCEPTION 'Expiry worker did not expire the due test verification';
  END IF;

  SELECT status INTO v_status
  FROM public.hotel_attribute_verifications
  WHERE hotel_id = v_hotel_id AND attribute_key = 'kids_club';

  IF v_status <> 'EXPIRED' THEN
    RAISE EXCEPTION 'Expiry worker did not update current status to EXPIRED';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.hotel_verification_history
    WHERE hotel_id = v_hotel_id
      AND attribute_key = 'kids_club'
      AND new_status = 'EXPIRED'
      AND reviewer_email = 'system:verification-expiry'
  ) THEN
    RAISE EXCEPTION 'Expiry worker did not append its system history record';
  END IF;

  -- Append-only means UPDATE, DELETE, and TRUNCATE are all rejected.
  v_failed := false;
  BEGIN
    UPDATE public.hotel_evidence SET source_name = 'tampered' WHERE id = v_support_id;
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Evidence UPDATE was not blocked'; END IF;

  v_failed := false;
  BEGIN
    DELETE FROM public.hotel_verification_history WHERE id = v_history_id;
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'History DELETE was not blocked'; END IF;

  v_failed := false;
  BEGIN
    EXECUTE 'TRUNCATE TABLE public.hotel_evidence';
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'Evidence TRUNCATE was not blocked'; END IF;

  RAISE NOTICE 'Phase 4 verification/research SQL integration checks passed for fixture %', v_hotel_id;
END;
$phase4_test$;

ROLLBACK;
