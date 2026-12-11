-- B2B sales pipeline (Growth Day 12; deploy notes: docs/growth/deploy-day12.md).
--
--   1. institutional_leads.stage: new → researched → contacted → replied → meeting →
--      proposal_sent → negotiating → won | lost (lost_reason required). Every change is
--      logged in institutional_lead_stage_events with who (admin profile, or null for an
--      automatic writer) and what caused it.
--   2. The legacy status column keeps working: the existing writers (outbound send →
--      'contacted', reply classifier → 'replied', bounce webhook → 'bounced', partner form →
--      'new', admin → 'dead') still set status, and a trigger moves the stage forward from
--      it. A stage change also rewrites status, so status = 'new' (what the outbound sender
--      picks up) only ever means stage 'new'.
--   3. Sponsor evidence for WARN employers: matched to the sponsorship data engine's
--      employers by the same normalized name it uses (port of
--      job_processor.sponsorship_scope.normalize_employer_name, looked up in employers /
--      employer_name_aliases). Employer-level only: LCA filings say an employer sponsors,
--      never who among its staff holds a visa.
--   4. opportunity_score boost for real sponsors, kept separate from the connector's own
--      score (opportunity_score_base) so re-runs never stack it.

-- 1 -------------------------------------------------------------------------------------

alter table public.institutional_leads
  add column if not exists stage text not null default 'new'
    check (stage in ('new', 'researched', 'contacted', 'replied', 'meeting', 'proposal_sent', 'negotiating', 'won', 'lost')),
  add column if not exists lost_reason text
    check (lost_reason in ('no_budget', 'no_need', 'bad_timing', 'chose_competitor', 'no_response', 'unreachable', 'not_a_fit', 'other')),
  add column if not exists stage_changed_at timestamptz not null default now(),
  add column if not exists sponsor_employer_id uuid references public.employers (id) on delete set null,
  -- {employer_name, matched_on, lca_filings_2y, certified_2y, positions_2y, top_roles[],
  --  latest_filing, sponsorship_score, real_sponsor, as_of}. Null = not matched.
  add column if not exists sponsor_evidence jsonb,
  add column if not exists sponsor_score_boost integer not null default 0 check (sponsor_score_boost between 0 and 30),
  -- The connector's own score; opportunity_score = least(100, base + sponsor_score_boost).
  add column if not exists opportunity_score_base integer;

create index if not exists institutional_leads_stage_idx on public.institutional_leads (stage);

create table public.institutional_lead_stage_events (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.institutional_leads (id) on delete cascade,
  from_stage text,
  to_stage text not null,
  lost_reason text,
  note text check (length(note) <= 1000),
  -- The admin who moved it; null for automatic writers (see source).
  changed_by uuid references public.profiles (id) on delete set null,
  -- admin | backfill | inquiry_form | research | status:<legacy status that caused it>
  source text not null,
  created_at timestamptz not null default now()
);
create index institutional_lead_stage_events_lead_idx on public.institutional_lead_stage_events (lead_id, created_at);

alter table public.institutional_lead_stage_events enable row level security;
revoke all on public.institutional_lead_stage_events from anon, authenticated;
grant all on public.institutional_lead_stage_events to service_role;

create or replace function public.institutional_stage_rank(p_stage text)
returns integer
language sql
immutable
as $$
  select array_position(
    array['new', 'researched', 'contacted', 'replied', 'meeting', 'proposal_sent', 'negotiating', 'won', 'lost'], p_stage);
$$;

-- Where a legacy status write moves a lead, given its current stage. Forward only, and
-- never out of won/lost; null = leave the stage alone.
create or replace function public.institutional_stage_from_status(p_status text, p_current text)
returns text
language sql
immutable
as $$
  select case
    when p_current in ('won', 'lost') then null
    when p_status in ('researched', 'contacted', 'replied', 'meeting', 'proposal_sent', 'negotiating')
         and public.institutional_stage_rank(p_status) > public.institutional_stage_rank(p_current) then p_status
    when p_status = 'pilot' and public.institutional_stage_rank(p_current) < public.institutional_stage_rank('negotiating') then 'negotiating'
    when p_status in ('won', 'lost') then p_status
    when p_status in ('bounced', 'dead') and p_current in ('new', 'researched', 'contacted') then 'lost'
  end;
$$;

-- Status written when the stage changes; keeps 'bounced' so the bounce stays visible.
create or replace function public.institutional_status_for_stage(p_stage text, p_old_status text)
returns text
language sql
immutable
as $$
  select case when p_stage = 'lost' and p_old_status in ('bounced', 'dead') then p_old_status else p_stage end;
$$;

create or replace function public.institutional_leads_sync_stage()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_stage text;
begin
  if tg_op = 'INSERT' then
    v_stage := public.institutional_stage_from_status(new.status, new.stage);
    if v_stage is not null then
      new.stage := v_stage;
    end if;
  elsif new.stage is not distinct from old.stage and new.status is distinct from old.status then
    -- A legacy writer changed only the status.
    v_stage := public.institutional_stage_from_status(new.status, old.stage);
    if v_stage is not null then
      new.stage := v_stage;
    end if;
  elsif new.stage is distinct from old.stage and new.status is not distinct from old.status then
    -- A stage write: mirror it into status (outbound only ever picks status = 'new').
    new.status := public.institutional_status_for_stage(new.stage, old.status);
  end if;

  if new.stage = 'lost' and new.lost_reason is null then
    new.lost_reason := case new.status when 'bounced' then 'unreachable' when 'dead' then 'other' end;
  elsif new.stage <> 'lost' then
    new.lost_reason := null;
  end if;
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    new.stage_changed_at := now();
  end if;
  return new;
end;
$$;

create trigger institutional_leads_sync_stage
before insert or update on public.institutional_leads
for each row execute function public.institutional_leads_sync_stage();

alter table public.institutional_leads
  add constraint institutional_leads_lost_reason_iff_lost check ((stage = 'lost') = (lost_reason is not null));

-- Who/why for the event log: set (transaction-local) by set_institutional_lead_stage and
-- the inquiry/research writers; automatic writers leave it empty.
create or replace function public.institutional_leads_log_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    insert into public.institutional_lead_stage_events (lead_id, from_stage, to_stage, lost_reason, note, changed_by, source)
    values (
      new.id,
      case when tg_op = 'UPDATE' then old.stage end,
      new.stage,
      new.lost_reason,
      nullif(current_setting('app.stage_note', true), ''),
      nullif(current_setting('app.stage_changed_by', true), '')::uuid,
      coalesce(nullif(current_setting('app.stage_source', true), ''), 'status:' || coalesce(new.status, 'null'))
    );
  end if;
  return null;
end;
$$;

create trigger institutional_leads_log_stage
after insert or update on public.institutional_leads
for each row execute function public.institutional_leads_log_stage();

-- Admin stage change (admin-institutional-leads, after its role check; re-checked here).
-- Any move is allowed, backwards included, to correct mistakes; lost needs a reason.
create or replace function public.set_institutional_lead_stage(
  p_lead_id uuid,
  p_stage text,
  p_admin_profile_id uuid,
  p_lost_reason text default null,
  p_note text default null
)
returns public.institutional_leads
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lead public.institutional_leads%rowtype;
begin
  if not public.profile_is_admin(p_admin_profile_id) then
    raise exception 'only admins can move pipeline stages' using errcode = '42501';
  end if;
  if public.institutional_stage_rank(p_stage) is null then
    raise exception 'unknown stage %', p_stage using errcode = '22023';
  end if;
  if (p_stage = 'lost') <> (nullif(btrim(p_lost_reason), '') is not null) then
    raise exception 'a lost reason is required for lost, and only for lost' using errcode = '22023';
  end if;

  perform set_config('app.stage_changed_by', p_admin_profile_id::text, true);
  perform set_config('app.stage_source', 'admin', true);
  perform set_config('app.stage_note', coalesce(btrim(p_note), ''), true);

  update public.institutional_leads
  set stage = p_stage, lost_reason = nullif(btrim(p_lost_reason), '')
  where id = p_lead_id
  returning * into v_lead;
  if not found then
    raise exception 'lead % not found', p_lead_id using errcode = 'P0002';
  end if;

  perform set_config('app.stage_changed_by', '', true);
  perform set_config('app.stage_source', '', true);
  perform set_config('app.stage_note', '', true);
  return v_lead;
end;
$$;

-- Backfill from the legacy status, logged as 'backfill'. A lead with a paid (active) license
-- is won; one whose license is still waiting for its first payment is negotiating.
select set_config('app.stage_source', 'backfill', true);
update public.institutional_leads l
set stage = case
      when exists (select 1 from public.org_accounts o where o.institutional_lead_id = l.id and o.status = 'active') then 'won'
      when exists (select 1 from public.org_accounts o where o.institutional_lead_id = l.id) then 'negotiating'
      else coalesce(public.institutional_stage_from_status(l.status, 'new'), 'new')
    end,
    lost_reason = case l.status when 'bounced' then 'unreachable' when 'dead' then 'other' end
where l.stage = 'new';
-- (Leads that stay 'new' get no event: nothing changed.)
select set_config('app.stage_source', '', true);

create or replace function public.institutional_pipeline_counts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'by_stage', (select coalesce(jsonb_object_agg(stage, n), '{}'::jsonb)
                 from (select stage, count(*) n from public.institutional_leads group by stage) s),
    'lost_by_reason', (select coalesce(jsonb_object_agg(lost_reason, n), '{}'::jsonb)
                       from (select lost_reason, count(*) n from public.institutional_leads
                             where stage = 'lost' group by lost_reason) s),
    'proposals_sent', (select count(distinct lead_id) from public.institutional_lead_stage_events
                       where to_stage = 'proposal_sent'),
    -- Seats on paid (active) licenses of won leads.
    'won_seats', (select coalesce(sum(o.seat_count), 0) from public.org_accounts o
                  join public.institutional_leads l on l.id = o.institutional_lead_id
                  where l.stage = 'won' and o.status = 'active'),
    'real_sponsor_warn_leads', (select count(*) from public.institutional_leads
                                where source = 'warn' and (sponsor_evidence ->> 'real_sponsor')::boolean)
  );
$$;

-- 2/3 -----------------------------------------------------------------------------------

-- Port of job_processor.sponsorship_scope.normalize_employer_name (Python):
--   re.sub(r"[^\w\s]", "", name.lower()); collapse whitespace; strip; drop ONE trailing
--   legal-suffix token. Kept identical so a name matches here exactly when it would in the
--   sponsorship pipeline (vectors in supabase/tests/b2b_pipeline.test.sql and
--   _shared/__tests__/employer-name.test.ts).
create or replace function public.normalize_employer_name(p_name text)
returns text
language plpgsql
immutable
as $$
declare
  v text := btrim(regexp_replace(regexp_replace(lower(coalesce(p_name, '')), '[^[:alnum:]_[:space:]]', '', 'g'), '[[:space:]]+', ' ', 'g'));
  v_tokens text[] := string_to_array(v, ' ');
begin
  if v = '' then
    return '';
  end if;
  if v_tokens[array_length(v_tokens, 1)] = any (array['inc', 'llc', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'lp', 'plc', 'pc', 'pllc']) then
    v_tokens := v_tokens[1:array_length(v_tokens, 1) - 1];
  end if;
  return array_to_string(v_tokens, ' ');
end;
$$;

-- Score boost for an employer's certified LCA filings in the last two years. The 3-filing
-- floor is the sponsorship engine's own floor for a "High" score (docs/sponsorship-data-engine.md).
create or replace function public.sponsor_score_boost_for(p_certified_2y integer)
returns integer
language sql
immutable
as $$
  select case when p_certified_2y >= 50 then 20 when p_certified_2y >= 10 then 15 when p_certified_2y >= 3 then 10 else 0 end;
$$;

-- (Re)computes sponsor evidence for every WARN lead. Name match: the employer's own
-- normalized name first, else an alias, and only when the alias points at one employer.
-- Umbrella filers (excluded_from_scoring) are never matched: their FEIN covers many orgs.
create or replace function public.refresh_warn_sponsor_evidence(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  with leads as (
    select l.id, public.normalize_employer_name(l.organization_name) as key
    from public.institutional_leads l
    where l.source = 'warn'
  ),
  matched as (
    select l.id,
           coalesce(e.id, a.employer_id) as employer_id,
           case when e.id is not null then 'employer_name' when a.employer_id is not null then 'alias' end as matched_on
    from leads l
    left join lateral (
      select e.id from public.employers e
      where e.normalized_name = l.key and l.key <> '' and not e.excluded_from_scoring
      limit 1
    ) e on true
    left join lateral (
      select min(a.employer_id::text)::uuid as employer_id
      from public.employer_name_aliases a
      join public.employers ae on ae.id = a.employer_id and not ae.excluded_from_scoring
      where a.normalized_name = l.key and l.key <> ''
      having count(distinct a.employer_id) = 1
    ) a on true
  ),
  evidence as (
    select m.id, m.employer_id, m.matched_on,
           count(f.id) as filings,
           count(f.id) filter (where f.case_status = 'Certified') as certified,
           coalesce(sum(f.total_worker_positions) filter (where f.case_status = 'Certified'), 0) as positions,
           max(coalesce(f.decision_date, f.received_date)) as latest
    from matched m
    left join public.lca_filings f
      on f.employer_id = m.employer_id
     and coalesce(f.decision_date, f.received_date) >= (p_now - interval '2 years')::date
    where m.employer_id is not null
    group by m.id, m.employer_id, m.matched_on
  ),
  roles as (
    select ev.id, jsonb_agg(jsonb_build_object('role', r.role, 'filings', r.n) order by r.n desc, r.role) as top_roles
    from evidence ev
    cross join lateral (
      select coalesce(nullif(btrim(f.soc_title), ''), nullif(btrim(f.job_title), '')) as role, count(*) as n
      from public.lca_filings f
      where f.employer_id = ev.employer_id and f.case_status = 'Certified'
        and coalesce(f.decision_date, f.received_date) >= (p_now - interval '2 years')::date
        and coalesce(nullif(btrim(f.soc_title), ''), nullif(btrim(f.job_title), '')) is not null
      group by 1
      order by count(*) desc, 1
      limit 3
    ) r
    group by ev.id
  ),
  upd as (
    update public.institutional_leads l
    set sponsor_employer_id = ev.employer_id,
        sponsor_evidence = case when ev.id is null then null else jsonb_build_object(
          'employer_name', (select canonical_name from public.employers where id = ev.employer_id),
          'matched_on', ev.matched_on,
          'lca_filings_2y', ev.filings,
          'certified_2y', ev.certified,
          'positions_2y', ev.positions,
          'top_roles', coalesce(r.top_roles, '[]'::jsonb),
          'latest_filing', ev.latest,
          'sponsorship_score', (select score from public.employer_sponsorship_scores where employer_id = ev.employer_id),
          'real_sponsor', ev.certified >= 3,
          'as_of', p_now::date
        ) end,
        sponsor_score_boost = coalesce(public.sponsor_score_boost_for(ev.certified::integer), 0)
    from leads ld
    left join evidence ev on ev.id = ld.id
    left join roles r on r.id = ld.id
    where l.id = ld.id
    returning 1
  )
  select count(*) into v_count from upd;
  return v_count;
end;
$$;

-- 4 -------------------------------------------------------------------------------------

-- Keeps opportunity_score = least(100, base + boost). A write of opportunity_score by a
-- connector is the new base; a change of sponsor_score_boost re-applies it to the base.
create or replace function public.institutional_leads_apply_sponsor_boost()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.opportunity_score_base := new.opportunity_score;
  elsif new.sponsor_score_boost is distinct from old.sponsor_score_boost
        and new.opportunity_score is not distinct from old.opportunity_score then
    new.opportunity_score_base := coalesce(old.opportunity_score_base, old.opportunity_score);
  elsif new.opportunity_score is distinct from old.opportunity_score then
    new.opportunity_score_base := new.opportunity_score;
  else
    return new;
  end if;
  new.opportunity_score := case
    when new.opportunity_score_base is null then null
    else least(100, new.opportunity_score_base + new.sponsor_score_boost)
  end;
  return new;
end;
$$;

-- Existing scores are the base.
update public.institutional_leads set opportunity_score_base = opportunity_score where opportunity_score_base is null;

create trigger institutional_leads_apply_sponsor_boost
before insert or update on public.institutional_leads
for each row execute function public.institutional_leads_apply_sponsor_boost();

select public.refresh_warn_sponsor_evidence();

-- Grants ----------------------------------------------------------------------------------

revoke execute on function
  public.institutional_leads_sync_stage(),
  public.institutional_leads_log_stage(),
  public.institutional_leads_apply_sponsor_boost(),
  public.set_institutional_lead_stage(uuid, text, uuid, text, text),
  public.institutional_pipeline_counts(),
  public.refresh_warn_sponsor_evidence(timestamptz)
from public, anon, authenticated;

grant execute on function
  public.set_institutional_lead_stage(uuid, text, uuid, text, text),
  public.institutional_pipeline_counts(),
  public.refresh_warn_sponsor_evidence(timestamptz)
to service_role;
