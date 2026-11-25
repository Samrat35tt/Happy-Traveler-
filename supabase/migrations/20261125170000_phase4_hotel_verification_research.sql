-- Phase 4: durable hotel evidence, verification decisions, and research tasks.
-- Additive only. Existing hotel data and existing audit/import tables are untouched.

create table if not exists public.hotel_evidence (
  id uuid primary key default gen_random_uuid(),
  hotel_id text not null references public.hotels(id) on delete restrict,
  attribute_key text not null check (length(btrim(attribute_key)) > 0),
  claim_value jsonb not null,
  source_url text,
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
  verification_method text,
  decision_rationale text,
  updated_at timestamptz not null default now(),
  primary key (hotel_id, attribute_key),
  check (status <> 'VERIFIED' or (last_verified_at is not null and verified_by is not null))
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
  reason text not null,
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

drop trigger if exists hotel_evidence_append_only on public.hotel_evidence;
create trigger hotel_evidence_append_only
  before update or delete on public.hotel_evidence
  for each row execute function public.prevent_hotel_research_record_mutation();

drop trigger if exists hotel_verification_history_append_only on public.hotel_verification_history;
create trigger hotel_verification_history_append_only
  before update or delete on public.hotel_verification_history
  for each row execute function public.prevent_hotel_research_record_mutation();

drop trigger if exists hotel_verification_history_evidence_append_only on public.hotel_verification_history_evidence;
create trigger hotel_verification_history_evidence_append_only
  before update or delete on public.hotel_verification_history_evidence
  for each row execute function public.prevent_hotel_research_record_mutation();

alter table public.hotel_evidence enable row level security;
alter table public.hotel_attribute_verifications enable row level security;
alter table public.hotel_verification_history enable row level security;
alter table public.hotel_verification_history_evidence enable row level security;
alter table public.hotel_research_tasks enable row level security;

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
