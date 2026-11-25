-- Phase 4: durable hotel evidence, verification decisions, and research tasks.
-- Additive only. Existing hotel data and existing audit/import tables are untouched.

create table if not exists public.hotel_evidence (
  id uuid primary key default gen_random_uuid(),
  hotel_id text not null references public.hotels(id) on delete restrict,
  attribute_key text not null check (length(btrim(attribute_key)) > 0),
  claim_value jsonb not null,
  source_url text check (source_url is null or source_url ~* '^https?://'),
  source_name text,
  source_type text not null check (source_type in (
    'OFFICIAL_PROPERTY', 'OFFICIAL_BRAND', 'BOOKING_PARTNER',
    'GOVERNMENT', 'MANUAL', 'OTHER'
  )),
  source_published_at timestamptz,
  retrieved_at timestamptz not null default now(),
  excerpt_or_observation text not null check (length(btrim(excerpt_or_observation)) > 0),
  evidence_status text not null check (evidence_status in ('SUPPORTS', 'CONTRADICTS', 'INCONCLUSIVE')),
  confidence_score numeric(5,2) check (confidence_score >= 0 and confidence_score <= 100),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists hotel_evidence_hotel_attribute_idx
  on public.hotel_evidence (hotel_id, attribute_key, retrieved_at desc);
create index if not exists hotel_evidence_status_idx
  on public.hotel_evidence (evidence_status, retrieved_at desc);

create table if not exists public.hotel_attribute_verifications (
  hotel_id text not null references public.hotels(id) on delete restrict,
  attribute_key text not null check (length(btrim(attribute_key)) > 0),
  status text not null default 'UNVERIFIED' check (status in (
    'UNVERIFIED', 'IN_RESEARCH', 'PENDING_REVIEW',
    'VERIFIED', 'CONFLICT', 'EXPIRED', 'REJECTED'
  )),
  last_verified_at timestamptz,
  next_review_at timestamptz,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_by_email text,
  verification_method text,
  decision_rationale text,
  updated_at timestamptz not null default now(),
  primary key (hotel_id, attribute_key),
  check (status <> 'VERIFIED' or (last_verified_at is not null and (verified_by is not null or verified_by_email is not null)))
);

create index if not exists hotel_attribute_verifications_status_idx
  on public.hotel_attribute_verifications (status, next_review_at);

create table if not exists public.hotel_verification_history (
  id uuid primary key default gen_random_uuid(),
  hotel_id text not null references public.hotels(id) on delete restrict,
  attribute_key text not null check (length(btrim(attribute_key)) > 0),
  prior_status text check (prior_status is null or prior_status in (
    'UNVERIFIED', 'IN_RESEARCH', 'PENDING_REVIEW',
    'VERIFIED', 'CONFLICT', 'EXPIRED', 'REJECTED'
  )),
  new_status text not null check (new_status in (
    'UNVERIFIED', 'IN_RESEARCH', 'PENDING_REVIEW',
    'VERIFIED', 'CONFLICT', 'EXPIRED', 'REJECTED'
  )),
  reviewer_id uuid references public.profiles(id) on delete set null,
  reviewer_email text not null,
  verification_method text,
  decision_rationale text not null,
  decided_at timestamptz not null default now()
);

create index if not exists hotel_verification_history_lookup_idx
  on public.hotel_verification_history (hotel_id, attribute_key, decided_at desc);

create table if not exists public.hotel_verification_history_evidence (
  verification_history_id uuid not null references public.hotel_verification_history(id) on delete restrict,
  evidence_id uuid not null references public.hotel_evidence(id) on delete restrict,
  primary key (verification_history_id, evidence_id)
);

create table if not exists public.hotel_research_tasks (
  id uuid primary key default gen_random_uuid(),
  hotel_id text not null references public.hotels(id) on delete restrict,
  attribute_key text,
  status text not null default 'OPEN' check (status in (
    'OPEN', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED'
  )),
  priority text not null default 'NORMAL' check (priority in ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  reason text not null check (length(btrim(reason)) > 0),
  assigned_to uuid references public.profiles(id) on delete set null,
  due_at timestamptz,
  completion_notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (attribute_key is null or length(btrim(attribute_key)) > 0)
);

create index if not exists hotel_research_tasks_queue_idx
  on public.hotel_research_tasks (status, priority, due_at);
create index if not exists hotel_research_tasks_hotel_idx
  on public.hotel_research_tasks (hotel_id, attribute_key);

-- Evidence and decisions are append-only. Corrections must be new records.
create or replace function public.prevent_hotel_research_record_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'This research record is append-only; create a superseding record instead.';
end;
$$;

-- PostgreSQL requires row-level triggers for UPDATE/DELETE and statement-level
-- triggers for TRUNCATE; keep both paths protected.
drop trigger if exists hotel_evidence_append_only on public.hotel_evidence;
drop trigger if exists hotel_evidence_no_truncate on public.hotel_evidence;
create trigger hotel_evidence_append_only
  before update or delete on public.hotel_evidence
  for each row execute function public.prevent_hotel_research_record_mutation();
create trigger hotel_evidence_no_truncate
  before truncate on public.hotel_evidence
  for each statement execute function public.prevent_hotel_research_record_mutation();

drop trigger if exists hotel_verification_history_append_only on public.hotel_verification_history;
drop trigger if exists hotel_verification_history_no_truncate on public.hotel_verification_history;
create trigger hotel_verification_history_append_only
  before update or delete on public.hotel_verification_history
  for each row execute function public.prevent_hotel_research_record_mutation();
create trigger hotel_verification_history_no_truncate
  before truncate on public.hotel_verification_history
  for each statement execute function public.prevent_hotel_research_record_mutation();

drop trigger if exists hotel_verification_history_evidence_append_only on public.hotel_verification_history_evidence;
drop trigger if exists hotel_verification_history_evidence_no_truncate on public.hotel_verification_history_evidence;
create trigger hotel_verification_history_evidence_append_only
  before update or delete on public.hotel_verification_history_evidence
  for each row execute function public.prevent_hotel_research_record_mutation();
create trigger hotel_verification_history_evidence_no_truncate
  before truncate on public.hotel_verification_history_evidence
  for each statement execute function public.prevent_hotel_research_record_mutation();

alter table public.hotel_evidence enable row level security;
alter table public.hotel_attribute_verifications enable row level security;
alter table public.hotel_verification_history enable row level security;
alter table public.hotel_verification_history_evidence enable row level security;
alter table public.hotel_research_tasks enable row level security;

-- Explicit table grants complement RLS; anon receives no access.
revoke all on public.hotel_evidence, public.hotel_attribute_verifications,
  public.hotel_verification_history, public.hotel_verification_history_evidence,
  public.hotel_research_tasks from anon;
grant select on public.hotel_evidence, public.hotel_attribute_verifications,
  public.hotel_verification_history, public.hotel_verification_history_evidence,
  public.hotel_research_tasks to authenticated;
grant all on public.hotel_evidence, public.hotel_attribute_verifications,
  public.hotel_verification_history, public.hotel_verification_history_evidence,
  public.hotel_research_tasks to service_role;

-- Admins can inspect research records. Writes are performed through authenticated
-- server-side admin APIs using the Supabase service role.
drop policy if exists "Admins read hotel evidence" on public.hotel_evidence;
create policy "Admins read hotel evidence" on public.hotel_evidence
  for select to authenticated using (public.is_admin());
drop policy if exists "Service role full access on hotel evidence" on public.hotel_evidence;
create policy "Service role full access on hotel evidence" on public.hotel_evidence
  for all to service_role using (true) with check (true);

drop policy if exists "Admins read hotel attribute verifications" on public.hotel_attribute_verifications;
create policy "Admins read hotel attribute verifications" on public.hotel_attribute_verifications
  for select to authenticated using (public.is_admin());
drop policy if exists "Service role full access on hotel attribute verifications" on public.hotel_attribute_verifications;
create policy "Service role full access on hotel attribute verifications" on public.hotel_attribute_verifications
  for all to service_role using (true) with check (true);

drop policy if exists "Admins read hotel verification history" on public.hotel_verification_history;
create policy "Admins read hotel verification history" on public.hotel_verification_history
  for select to authenticated using (public.is_admin());
drop policy if exists "Service role full access on hotel verification history" on public.hotel_verification_history;
create policy "Service role full access on hotel verification history" on public.hotel_verification_history
  for all to service_role using (true) with check (true);

drop policy if exists "Admins read hotel verification history evidence" on public.hotel_verification_history_evidence;
create policy "Admins read hotel verification history evidence" on public.hotel_verification_history_evidence
  for select to authenticated using (public.is_admin());
drop policy if exists "Service role full access on hotel verification history evidence" on public.hotel_verification_history_evidence;
create policy "Service role full access on hotel verification history evidence" on public.hotel_verification_history_evidence
  for all to service_role using (true) with check (true);

drop policy if exists "Admins read hotel research tasks" on public.hotel_research_tasks;
create policy "Admins read hotel research tasks" on public.hotel_research_tasks
  for select to authenticated using (public.is_admin());
drop policy if exists "Service role full access on hotel research tasks" on public.hotel_research_tasks;
create policy "Service role full access on hotel research tasks" on public.hotel_research_tasks
  for all to service_role using (true) with check (true);

-- Atomic verification decision: the current state, append-only history, and
-- evidence links are committed together. Only the service role may execute it.
create or replace function public.record_hotel_verification_decision(
  p_hotel_id text,
  p_attribute_key text,
  p_new_status text,
  p_reviewer_id uuid,
  p_reviewer_email text,
  p_verification_method text,
  p_decision_rationale text,
  p_evidence_ids uuid[] default '{}'::uuid[],
  p_next_review_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prior_status text;
  v_prior_verified_at timestamptz;
  v_prior_next_review_at timestamptz;
  v_prior_verified_by uuid;
  v_prior_verified_by_email text;
  v_history_id uuid;
  v_evidence_count integer;
  v_support_count integer;
  v_contradict_count integer;
  v_ids uuid[] := coalesce(p_evidence_ids, '{}'::uuid[]);
begin
  if p_hotel_id is null or length(btrim(p_hotel_id)) = 0
     or p_attribute_key is null or length(btrim(p_attribute_key)) = 0 then
    raise exception 'hotel_id and attribute_key are required';
  end if;

  if p_new_status is null or p_new_status not in (
    'UNVERIFIED', 'IN_RESEARCH', 'PENDING_REVIEW',
    'VERIFIED', 'CONFLICT', 'EXPIRED', 'REJECTED'
  ) then
    raise exception 'Invalid verification status';
  end if;

  if p_reviewer_email is null or length(btrim(p_reviewer_email)) = 0 then
    raise exception 'A reviewer identity is required for every verification decision';
  end if;

  if p_decision_rationale is null or length(btrim(p_decision_rationale)) = 0 then
    raise exception 'Decision rationale is required';
  end if;

  select count(distinct e.id),
         count(distinct e.id) filter (where e.evidence_status = 'SUPPORTS'),
         count(distinct e.id) filter (where e.evidence_status = 'CONTRADICTS')
    into v_evidence_count, v_support_count, v_contradict_count
    from public.hotel_evidence e
   where e.id = any(v_ids)
     and e.hotel_id = p_hotel_id
     and e.attribute_key = p_attribute_key;

  if v_evidence_count <> cardinality(v_ids) then
    raise exception 'Every linked evidence record must exist and match this hotel and attribute';
  end if;

  if p_new_status = 'VERIFIED' then
    if v_support_count = 0 then
      raise exception 'VERIFIED requires at least one supporting evidence record';
    end if;
    if v_contradict_count > 0 then
      raise exception 'Conflicting evidence prevents VERIFIED status';
    end if;
  end if;

  if p_new_status = 'CONFLICT' and (v_support_count = 0 or v_contradict_count = 0) then
    raise exception 'CONFLICT requires both supporting and contradicting evidence';
  end if;

  -- Serialize concurrent decisions for the same hotel/attribute, including first-time inserts.
  perform pg_advisory_xact_lock(hashtext(p_hotel_id), hashtext(p_attribute_key));

  select status, last_verified_at, next_review_at, verified_by, verified_by_email
    into v_prior_status, v_prior_verified_at, v_prior_next_review_at,
         v_prior_verified_by, v_prior_verified_by_email
    from public.hotel_attribute_verifications
   where hotel_id = p_hotel_id and attribute_key = p_attribute_key
   for update;

  insert into public.hotel_verification_history (
    hotel_id, attribute_key, prior_status, new_status, reviewer_id, reviewer_email,
    verification_method, decision_rationale
  ) values (
    p_hotel_id, p_attribute_key, v_prior_status, p_new_status, p_reviewer_id, lower(btrim(p_reviewer_email)),
    nullif(btrim(p_verification_method), ''), btrim(p_decision_rationale)
  ) returning id into v_history_id;

  if cardinality(v_ids) > 0 then
    insert into public.hotel_verification_history_evidence (verification_history_id, evidence_id)
    select v_history_id, linked.evidence_id from unnest(v_ids) as linked(evidence_id);
  end if;

  insert into public.hotel_attribute_verifications (
    hotel_id, attribute_key, status, last_verified_at, next_review_at,
    verified_by, verified_by_email, verification_method, decision_rationale, updated_at
  ) values (
    p_hotel_id,
    p_attribute_key,
    p_new_status,
    case when p_new_status = 'VERIFIED' then now() else v_prior_verified_at end,
    case when p_new_status = 'VERIFIED' then p_next_review_at else v_prior_next_review_at end,
    case when p_new_status = 'VERIFIED' then p_reviewer_id else v_prior_verified_by end,
    case when p_new_status = 'VERIFIED' then lower(btrim(p_reviewer_email)) else v_prior_verified_by_email end,
    nullif(btrim(p_verification_method), ''),
    btrim(p_decision_rationale),
    now()
  )
  on conflict (hotel_id, attribute_key) do update set
    status = excluded.status,
    last_verified_at = excluded.last_verified_at,
    next_review_at = excluded.next_review_at,
    verified_by = excluded.verified_by,
    verified_by_email = excluded.verified_by_email,
    verification_method = excluded.verification_method,
    decision_rationale = excluded.decision_rationale,
    updated_at = now();

  return v_history_id;
end;
$$;

revoke all on function public.record_hotel_verification_decision(
  text, text, text, uuid, text, text, text, uuid[], timestamptz
) from public, anon, authenticated;
grant execute on function public.record_hotel_verification_decision(
  text, text, text, uuid, text, text, text, uuid[], timestamptz
) to service_role;


-- Batch expiry worker. The row lock prevents overlapping workers from
-- recording duplicate expiry decisions for the same attribute.
create or replace function public.expire_due_hotel_verifications(
  p_batch_size integer default 100
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expired_count integer;
begin
  with due_verifications as (
    select hotel_id, attribute_key
      from public.hotel_attribute_verifications
     where status = 'VERIFIED'
       and next_review_at is not null
       and next_review_at <= now()
     order by next_review_at asc
     limit greatest(1, least(coalesce(p_batch_size, 100), 500))
     for update skip locked
  ),
  expired_verifications as (
    update public.hotel_attribute_verifications current_state
       set status = 'EXPIRED',
           updated_at = now()
      from due_verifications due
     where current_state.hotel_id = due.hotel_id
       and current_state.attribute_key = due.attribute_key
    returning current_state.hotel_id, current_state.attribute_key
  ),
  expiry_history as (
    insert into public.hotel_verification_history (
      hotel_id, attribute_key, prior_status, new_status,
      reviewer_id, reviewer_email, verification_method,
      decision_rationale, decided_at
    )
    select
      expired.hotel_id,
      expired.attribute_key,
      'VERIFIED',
      'EXPIRED',
      null,
      'system:verification-expiry',
      'AUTOMATED_EXPIRY',
      'Automatically expired because the next review date was reached.',
      now()
    from expired_verifications expired
    returning id
  )
  select count(*)::integer into v_expired_count from expiry_history;

  return coalesce(v_expired_count, 0);
end;
$$;

revoke all on function public.expire_due_hotel_verifications(integer)
  from public, anon, authenticated;
grant execute on function public.expire_due_hotel_verifications(integer)
  to service_role;
