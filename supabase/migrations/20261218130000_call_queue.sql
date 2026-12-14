-- Day 6 sales copilot, steps 3-5 (queue, scripts, follow-up drafts, funnel). See
-- docs/growth/day6-demo.md.
--
--   call_extractions.preferences  location / relocation / remote preferences (not goals)
--   calls.source 'queue'          a rep pressed "Start call" in /admin/call-queue: the row
--                                 exists before the call, and ringcentral-sync claims it
--                                 when the RingCentral call shows up (same number, within
--                                 30 minutes) instead of adding a second row
--   call_followup_drafts          post-call email drafts; sent only when a rep approves one
--   call_queue_facts()            per-person facts the queue ranks and excludes on
--   call_funnel_counts()          calls -> meeting within 14 days -> paid within 30 days

alter table public.call_extractions add column preferences text[] not null default '{}';

-- ---------------------------------------------------------------------------------------
-- calls: queue-started calls
-- ---------------------------------------------------------------------------------------

alter table public.calls drop constraint calls_source_check;
alter table public.calls add constraint calls_source_check check (source in ('manual', 'ringcentral', 'queue'));
alter table public.calls drop constraint calls_manual_has_subject;
-- Only a RingCentral call can be unmatched (triage); manual and queue calls name the person.
alter table public.calls add constraint calls_needs_subject
  check (source = 'ringcentral' or num_nonnulls(profile_id, institutional_lead_id, prospect_id) = 1);
create index calls_queue_open_idx on public.calls (counterpart_phone, occurred_at)
  where source = 'queue' and ringcentral_call_id is null;

-- Same as 20261218120000, plus: an outbound RingCentral call claims the queue-started row
-- for the same number started up to 30 minutes before it (or 5 after, for clock skew).
create or replace function public.upsert_ringcentral_calls(p_calls jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c jsonb;
  m record;
  v_started uuid;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_unmatched integer := 0;
  v_claimed integer := 0;
begin
  for c in select * from jsonb_array_elements(coalesce(p_calls, '[]'::jsonb)) loop
    update public.calls set
      occurred_at = (c ->> 'occurred_at')::timestamptz,
      direction = c ->> 'direction',
      duration_seconds = (c ->> 'duration_seconds')::integer,
      result = c ->> 'result',
      status = c ->> 'status',
      has_recording = (c ->> 'has_recording')::boolean,
      recording_reference = c ->> 'recording_reference',
      recording_consent = (c ->> 'recording_consent')::boolean,
      consent_reason = c ->> 'consent_reason',
      transcript_status = case when transcript_status = 'manual_notes' then transcript_status else c ->> 'transcript_status' end,
      ringcentral_extension_id = c ->> 'ringcentral_extension_id'
    where ringcentral_call_id = c ->> 'ringcentral_call_id';
    if found then
      v_updated := v_updated + 1;
      continue;
    end if;

    v_started := null;
    if c ->> 'direction' = 'outbound' then
      select id into v_started
      from public.calls
      where source = 'queue' and ringcentral_call_id is null
        and counterpart_phone = public.normalize_phone_e164(c ->> 'counterpart_phone')
        and occurred_at between (c ->> 'occurred_at')::timestamptz - interval '30 minutes'
                            and (c ->> 'occurred_at')::timestamptz + interval '5 minutes'
      order by abs(extract(epoch from occurred_at - (c ->> 'occurred_at')::timestamptz))
      limit 1
      for update;
    end if;
    if v_started is not null then
      update public.calls set
        ringcentral_call_id = c ->> 'ringcentral_call_id',
        occurred_at = (c ->> 'occurred_at')::timestamptz,
        duration_seconds = (c ->> 'duration_seconds')::integer,
        result = c ->> 'result',
        status = c ->> 'status',
        has_recording = (c ->> 'has_recording')::boolean,
        recording_reference = c ->> 'recording_reference',
        recording_consent = (c ->> 'recording_consent')::boolean,
        consent_reason = c ->> 'consent_reason',
        transcript_status = case when transcript_status = 'manual_notes' then transcript_status else c ->> 'transcript_status' end,
        ringcentral_extension_id = c ->> 'ringcentral_extension_id'
      where id = v_started;
      v_claimed := v_claimed + 1;
      continue;
    end if;

    select * into m from public.match_call_subject(c ->> 'counterpart_phone');
    insert into public.calls (
      source, ringcentral_call_id, occurred_at, direction, duration_seconds, result, status,
      counterpart_phone, ringcentral_extension_id, has_recording, recording_reference,
      recording_consent, consent_reason, transcript_status,
      profile_id, prospect_id, institutional_lead_id)
    values (
      'ringcentral', c ->> 'ringcentral_call_id', (c ->> 'occurred_at')::timestamptz, c ->> 'direction',
      (c ->> 'duration_seconds')::integer, c ->> 'result', c ->> 'status',
      public.normalize_phone_e164(c ->> 'counterpart_phone'), c ->> 'ringcentral_extension_id',
      (c ->> 'has_recording')::boolean, c ->> 'recording_reference',
      (c ->> 'recording_consent')::boolean, c ->> 'consent_reason', c ->> 'transcript_status',
      m.profile_id, m.prospect_id, m.institutional_lead_id)
    on conflict (ringcentral_call_id) where ringcentral_call_id is not null do nothing;
    if found then
      v_inserted := v_inserted + 1;
      if num_nonnulls(m.profile_id, m.prospect_id, m.institutional_lead_id) = 0 then
        v_unmatched := v_unmatched + 1;
      end if;
    end if;
  end loop;
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'unmatched', v_unmatched, 'claimed', v_claimed);
end;
$$;
revoke execute on function public.upsert_ringcentral_calls(jsonb) from public, anon, authenticated;
grant execute on function public.upsert_ringcentral_calls(jsonb) to service_role;

-- ---------------------------------------------------------------------------------------
-- call_followup_drafts
-- ---------------------------------------------------------------------------------------

create table public.call_followup_drafts (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null unique references public.calls (id) on delete cascade,
  subject text not null check (length(subject) between 1 and 200),
  body text not null check (length(body) between 1 and 5000),
  -- pending_approval -> sending -> sent | send_failed (approvable again) ; or discarded.
  -- Nothing moves a draft out of pending_approval except a rep's approve/discard.
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'sending', 'sent', 'send_failed', 'discarded')),
  -- Draft came from the fixed fallback (the LLM draft broke a rule or failed).
  used_fallback boolean not null default false,
  created_at timestamptz not null default now(),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  email_event_id uuid,
  last_error text
);
alter table public.call_followup_drafts enable row level security;
revoke all on table public.call_followup_drafts from anon, authenticated;
grant select, insert, update, delete on table public.call_followup_drafts to service_role;

-- ---------------------------------------------------------------------------------------
-- call_queue_audience(): the call-script audience, shared by the queue and the funnel
-- ---------------------------------------------------------------------------------------

create or replace function public.call_queue_audience(
  p_lead_category text, p_prospect_kind text, p_segments text[], p_needs_sponsorship boolean)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_lead_category = 'university' then 'university'
    when p_lead_category = 'employer' then 'employer_layoff'
    when p_lead_category is not null then 'career_partner'
    when p_prospect_kind = 'institution_contact' then 'university'
    when coalesce(p_needs_sponsorship, false) then 'international'
    when 'recent_graduate' = any (coalesce(p_segments, '{}')) then 'recent_grad'
    else 'job_seeker'
  end
$$;

-- ---------------------------------------------------------------------------------------
-- call_queue_facts(): one row per callable person, before exclusions and ranking
-- (_shared/call-queue.ts applies both, so each rule is unit-tested)
-- ---------------------------------------------------------------------------------------
--   prospects with a phone (eligibility from prospect_send_eligibility)
--   institutional leads with a phone in stage replied / meeting / negotiating
--   profiles with a phone that are recovery candidates (segment assigned in TS)
-- A prospect and the profile it signed up as are one person: calls on either count for both,
-- so a not_interested on one stops the other.

create or replace function public.call_queue_facts()
returns table (
  subject_kind text,
  subject_id uuid,
  display_name text,
  organization text,
  email text,
  phone text,
  audience text,
  lead_stage text,
  segments text[],
  target_job_title text,
  ineligible_reason text,
  lead_score numeric,
  positive_reply_at timestamptz,
  attempts_14d integer,
  last_attempt_at timestamptz,
  last_contact_at timestamptz,
  permanent_stop boolean,
  follow_up_due boolean,
  suppressed boolean,
  do_not_contact boolean,
  last_next_step text,
  past_objections text[]
)
language sql
stable
security definer
set search_path = public
as $$
  with people as (
    select 'prospect'::text as kind, p.id, p.id as prospect_id, p.profile_id, null::uuid as lead_id,
           nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') as display_name, null::text as organization,
           p.email_normalized as email, p.phone,
           public.call_queue_audience(null, p.kind, p.segments, coalesce(p.needs_sponsorship, p.requires_us_sponsorship)) as audience,
           null::text as lead_stage, p.segments, p.target_job_title, v.ineligible_reason,
           p.do_not_contact, p.intent_score::numeric as own_score
    from public.prospects p
    join public.prospect_send_eligibility v on v.prospect_id = p.id
    where p.phone is not null
    union all
    select 'institutional_lead', l.id, null, null, l.id,
           l.decision_maker_name, l.organization_name, public.normalize_email(l.contact_email), l.phone,
           public.call_queue_audience(l.category, null, null, null),
           l.stage, null, null, null, false, l.lead_score::numeric
    from public.institutional_leads l
    where l.phone is not null and l.stage in ('replied', 'meeting', 'negotiating')
    union all
    select 'profile', pr.id, null, pr.id, null,
           nullif(btrim(concat_ws(' ', pr.first_name, pr.last_name)), ''), null, public.normalize_email(pr.email),
           public.normalize_phone_e164('+' || pr.phone_number),
           public.call_queue_audience(null, null, null, pr.requires_us_sponsorship),
           null, null, pr.target_job_title, null, false, null
    from public.profiles pr
    where pr.phone_number is not null
      and pr.id in (select rc.profile_id from public.recovery_candidates() rc)
  )
  select
    pe.kind, pe.id, pe.display_name, pe.organization, pe.email, pe.phone, pe.audience, pe.lead_stage,
    pe.segments, pe.target_job_title, pe.ineligible_reason,
    coalesce(ls.intent_score, pe.own_score),
    pos.at,
    coalesce(cs.attempts_14d, 0),
    cs.last_attempt_at,
    greatest(cs.last_call_at, em.at, rp.at),
    coalesce(cs.permanent_stop, false),
    coalesce(lc.disposition in ('follow_up', 'interested') or lc.promised_follow_up is not null, false),
    pe.email is not null and public.is_email_suppressed(pe.email, 'marketing'),
    coalesce(pe.do_not_contact, false),
    lc.next_step,
    coalesce(obj.categories, '{}')
  from people pe
  -- every call that belongs to the person (own row, or the linked prospect/profile)
  left join lateral (
    select array_agg(c.id) as ids
    from public.calls c
    where c.institutional_lead_id = pe.lead_id
       or c.prospect_id = pe.prospect_id
       or c.profile_id = pe.profile_id
       or c.prospect_id in (select x.id from public.prospects x where x.profile_id = pe.profile_id)
  ) mine on true
  left join lateral (
    select
      count(*) filter (where c.direction is distinct from 'inbound' and c.occurred_at > now() - interval '14 days')::integer as attempts_14d,
      max(c.occurred_at) filter (where c.direction is distinct from 'inbound') as last_attempt_at,
      max(c.occurred_at) as last_call_at,
      bool_or(c.disposition in ('not_interested', 'do_not_call')) as permanent_stop
    from public.calls c where c.id = any (mine.ids)
  ) cs on true
  left join lateral (
    select c.disposition, x.promised_follow_up, x.next_steps[1] as next_step
    from public.calls c
    left join public.call_extractions x on x.call_id = c.id
    where c.id = any (mine.ids) and c.status = 'completed'
    order by c.occurred_at desc limit 1
  ) lc on true
  left join lateral (
    select array_agg(distinct o.category order by o.category) as categories
    from public.objections o where o.call_id = any (mine.ids)
  ) obj on true
  left join lateral (
    select s.intent_score from public.lead_scores s
    where s.prospect_id = pe.prospect_id or s.profile_id = pe.profile_id or s.institutional_lead_id = pe.lead_id
    order by s.computed_at desc limit 1
  ) ls on true
  left join lateral (
    select max(r.received_at) as at from public.reply_events r
    where (r.prospect_id = pe.prospect_id or r.profile_id = pe.profile_id or r.institutional_lead_id = pe.lead_id)
  ) rp on true
  left join lateral (
    select max(r.received_at) as at from public.reply_events r
    where (r.prospect_id = pe.prospect_id or r.profile_id = pe.profile_id or r.institutional_lead_id = pe.lead_id)
      and r.received_at > now() - interval '14 days'
      and r.reply_class in ('interested', 'role_request', 'pricing', 'assistance',
                            'Interested', 'Meeting requested', 'More information')
  ) pos on true
  left join lateral (
    select max(e.sent_at) as at from public.email_events e
    where (e.prospect_id = pe.prospect_id or e.profile_id = pe.profile_id or e.institutional_lead_id = pe.lead_id)
  ) em on true
$$;
revoke execute on function public.call_queue_facts() from public, anon, authenticated;
grant execute on function public.call_queue_facts() to service_role;

-- ---------------------------------------------------------------------------------------
-- call_funnel_counts(): completed calls -> meeting within 14 days -> paid within 30 days
-- ---------------------------------------------------------------------------------------
-- meeting: an institutional lead moved to meeting / proposal_sent / negotiating / won
--          within 14 days after the call (job seekers have no meeting stage)
-- paid:    the profile (or the prospect's signed-up profile) completed a checkout within
--          30 days, or the lead moved to won within 30 days
-- Grouped by rep (who logged/started it, else the RingCentral extension), audience, and
-- each objection category raised on the call ('none' when there were none; a call with two
-- objections counts once in each category).

create or replace function public.call_funnel_counts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with base as (
    select c.id, c.occurred_at, c.institutional_lead_id,
           coalesce(c.profile_id, p.profile_id) as profile_id,
           coalesce(nullif(btrim(concat_ws(' ', rep.first_name, rep.last_name)), ''),
                    case when c.ringcentral_extension_id is not null then 'RingCentral ext ' || c.ringcentral_extension_id end,
                    'unknown') as rep,
           case
             when c.institutional_lead_id is not null then public.call_queue_audience(l.category, null, null, null)
             when c.prospect_id is not null then public.call_queue_audience(null, p.kind, p.segments, coalesce(p.needs_sponsorship, p.requires_us_sponsorship))
             else public.call_queue_audience(null, null, null, pr.requires_us_sponsorship)
           end as audience
    from public.calls c
    left join public.prospects p on p.id = c.prospect_id
    left join public.institutional_leads l on l.id = c.institutional_lead_id
    left join public.profiles pr on pr.id = c.profile_id
    left join public.profiles rep on rep.id = c.logged_by
    where c.status = 'completed'
      and num_nonnulls(c.profile_id, c.prospect_id, c.institutional_lead_id) = 1
  ),
  outcomes as (
    select b.*,
      exists (select 1 from public.institutional_lead_stage_events e
              where e.lead_id = b.institutional_lead_id
                and e.to_stage in ('meeting', 'proposal_sent', 'negotiating', 'won')
                and e.created_at > b.occurred_at and e.created_at <= b.occurred_at + interval '14 days') as meeting,
      exists (select 1 from public.checkout_attempts a
              where a.profile_id = b.profile_id and a.status = 'completed'
                and coalesce(a.completed_at, a.created_at) > b.occurred_at
                and coalesce(a.completed_at, a.created_at) <= b.occurred_at + interval '30 days')
      or exists (select 1 from public.institutional_lead_stage_events e
              where e.lead_id = b.institutional_lead_id and e.to_stage = 'won'
                and e.created_at > b.occurred_at and e.created_at <= b.occurred_at + interval '30 days') as paid,
      coalesce((select array_agg(distinct o.category) from public.objections o where o.call_id = b.id), '{none}') as objections
    from base b
  ),
  grouped as (
    select 'rep' as dim, rep as key, count(*) as calls, count(*) filter (where meeting) as meetings, count(*) filter (where paid) as paid from outcomes group by rep
    union all
    select 'audience', audience, count(*), count(*) filter (where meeting), count(*) filter (where paid) from outcomes group by audience
    union all
    select 'objection', o.category, count(*), count(*) filter (where meeting), count(*) filter (where paid)
    from outcomes, unnest(objections) as o(category) group by o.category
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object('calls', count(*), 'meetings', count(*) filter (where meeting), 'paid', count(*) filter (where paid)) from outcomes),
    'by_rep', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'calls', calls, 'meetings', meetings, 'paid', paid) order by calls desc, key) from grouped where dim = 'rep'), '[]'),
    'by_audience', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'calls', calls, 'meetings', meetings, 'paid', paid) order by calls desc, key) from grouped where dim = 'audience'), '[]'),
    'by_objection', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'calls', calls, 'meetings', meetings, 'paid', paid) order by calls desc, key) from grouped where dim = 'objection'), '[]')
  )
$$;
revoke execute on function public.call_funnel_counts() from public, anon, authenticated;
grant execute on function public.call_funnel_counts() to service_role;
