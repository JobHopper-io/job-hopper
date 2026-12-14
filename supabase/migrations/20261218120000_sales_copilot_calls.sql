-- Day 6 sales copilot, steps 1-2: call schema, call extraction storage, phone columns,
-- and RingCentral metadata sync support. See docs/growth/day6-demo.md.
--
--   calls             + prospect subject, source (manual / ringcentral), direction, duration,
--                       result, counterpart phone, recording + per-call consent, disposition.
--                       A RingCentral call nobody matched has no subject: that's the triage list.
--   call_extractions  + goals / needs / next_steps, input kind, model, prompt version.
--   call_transcripts  the text an extraction ran on (pasted notes today). Deleted after 90 days.
--   prospects / institutional_leads .phone  nullable, E.164 ('+15551234567').
--   ringcentral_sync_state  the sync cursor.
-- Admin-only like the rest of the revenue-automation tables: the service role writes.

-- ---------------------------------------------------------------------------------------
-- Phone numbers
-- ---------------------------------------------------------------------------------------

-- E.164 with a leading '+', or null when the input can't be one. Bare 10-digit numbers
-- (and 11 starting with 1) are taken as US/Canada; anything else needs its '+'.
create or replace function public.normalize_phone_e164(p_phone text)
returns text
language sql
immutable
set search_path = public
as $$
  with d as (select regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as digits,
                    btrim(coalesce(p_phone, '')) like '+%' as has_plus)
  select case
    when d.has_plus and d.digits ~ '^[1-9][0-9]{6,14}$' then '+' || d.digits
    when not d.has_plus and length(d.digits) = 10 and d.digits ~ '^[2-9]' then '+1' || d.digits
    when not d.has_plus and length(d.digits) = 11 and d.digits ~ '^1[2-9]' then '+' || d.digits
  end
  from d
$$;
revoke execute on function public.normalize_phone_e164(text) from public, anon, authenticated;
grant execute on function public.normalize_phone_e164(text) to service_role;

alter table public.prospects
  add column phone text constraint prospects_phone_e164 check (phone ~ '^\+[1-9][0-9]{6,14}$');
alter table public.institutional_leads
  add column phone text constraint institutional_leads_phone_e164 check (phone ~ '^\+[1-9][0-9]{6,14}$');
create index prospects_phone_idx on public.prospects (phone) where phone is not null;
create index institutional_leads_phone_idx on public.institutional_leads (phone) where phone is not null;

-- ---------------------------------------------------------------------------------------
-- calls
-- ---------------------------------------------------------------------------------------

alter table public.calls
  add column prospect_id uuid references public.prospects (id) on delete set null,
  add column source text not null default 'manual' check (source in ('manual', 'ringcentral')),
  add column direction text check (direction in ('inbound', 'outbound')),
  add column duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  -- RingCentral's own result text ('Call connected', 'Missed', ...), kept verbatim.
  add column result text,
  -- The other party, E.164. Used to match the call to a person; admin-only like the table.
  add column counterpart_phone text check (counterpart_phone ~ '^\+[1-9][0-9]{6,14}$'),
  add column ringcentral_extension_id text,
  -- The admin who logged a manual call.
  add column logged_by uuid references public.profiles (id) on delete set null,
  add column has_recording boolean not null default false,
  -- true only when the other party heard a recording announcement (see
  -- _shared/ringcentral-calls.ts); false when not; null for an unrecorded or manual call.
  add column recording_consent boolean,
  add column consent_reason text,
  add column transcript_status text not null default 'not_recorded' check (transcript_status in (
    'not_recorded',              -- nothing to transcribe
    'no_consent',                -- recorded, but no announcement: metadata only
    'transcription_unavailable', -- recorded with consent; no speech-to-text provider (midium has none)
    'manual_notes'               -- a rep pasted notes / RingCentral AI notes
  )),
  -- What the rep (or the extraction, as a suggestion they accept) recorded. not_interested
  -- and do_not_call stop all future calls to this person.
  add column disposition text check (disposition in ('interested', 'follow_up', 'not_interested', 'do_not_call', 'wrong_number')),
  add column updated_at timestamptz not null default now();

-- One subject at most; a manual call must have one. A RingCentral call with none is
-- unmatched and waits in triage.
alter table public.calls drop constraint calls_has_subject;
alter table public.calls add constraint calls_one_subject
  check (num_nonnulls(profile_id, institutional_lead_id, prospect_id) <= 1);
alter table public.calls add constraint calls_manual_has_subject
  check (source <> 'manual' or num_nonnulls(profile_id, institutional_lead_id, prospect_id) = 1);
alter table public.calls add constraint calls_ringcentral_has_id
  check (source <> 'ringcentral' or ringcentral_call_id is not null);

create index calls_prospect_id_idx on public.calls (prospect_id, occurred_at desc) where prospect_id is not null;
create index calls_triage_idx on public.calls (occurred_at desc)
  where profile_id is null and institutional_lead_id is null and prospect_id is null;

create trigger set_calls_updated_at
before update on public.calls
for each row execute function public.set_prospects_updated_at();

-- ---------------------------------------------------------------------------------------
-- call_extractions
-- ---------------------------------------------------------------------------------------

alter table public.call_extractions
  add column goals text[] not null default '{}',
  add column needs text[] not null default '{}',
  add column next_steps text[] not null default '{}',
  add column input_kind text check (input_kind in ('manual_notes', 'ringcentral_ai_notes', 'transcript')),
  add column model text,
  add column prompt_version text,
  add column suggested_disposition text check (suggested_disposition in ('interested', 'follow_up', 'not_interested', 'do_not_call', 'wrong_number')),
  add column updated_at timestamptz not null default now();

-- ---------------------------------------------------------------------------------------
-- call_transcripts: the text behind an extraction, kept 90 days
-- ---------------------------------------------------------------------------------------

create table public.call_transcripts (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null unique references public.calls (id) on delete cascade,
  kind text not null check (kind in ('manual_notes', 'ringcentral_ai_notes', 'transcript')),
  body text not null check (length(body) between 1 and 50000),
  created_at timestamptz not null default now(),
  -- 90 days (decided 2026-12-14). purge_expired_call_transcripts() deletes past this.
  expires_at timestamptz not null default now() + interval '90 days'
);
create index call_transcripts_expires_at_idx on public.call_transcripts (expires_at);
alter table public.call_transcripts enable row level security;
revoke all on table public.call_transcripts from anon, authenticated;
grant select, insert, update, delete on table public.call_transcripts to service_role;

-- Run by ringcentral-sync every 15 minutes, whether or not RingCentral is configured.
create or replace function public.purge_expired_call_transcripts()
returns integer
language sql
security definer
set search_path = public
as $$
  with gone as (delete from public.call_transcripts where expires_at <= now() returning 1)
  select count(*)::integer from gone
$$;
revoke execute on function public.purge_expired_call_transcripts() from public, anon, authenticated;
grant execute on function public.purge_expired_call_transcripts() to service_role;

-- ---------------------------------------------------------------------------------------
-- RingCentral sync
-- ---------------------------------------------------------------------------------------

create table public.ringcentral_sync_state (
  id integer primary key default 1 check (id = 1),
  -- Calls that started before this are synced (the next run re-reads a 2-hour overlap).
  synced_through timestamptz,
  -- When the sync first saw the account's outbound recording announcement on (null while
  -- off). Outbound calls before this have no consent: RingCentral only reports the current
  -- setting, not when it changed.
  outbound_announcement_since timestamptz,
  last_run_at timestamptz,
  last_error text
);
alter table public.ringcentral_sync_state enable row level security;
revoke all on table public.ringcentral_sync_state from anon, authenticated;
grant select, insert, update on table public.ringcentral_sync_state to service_role;
insert into public.ringcentral_sync_state (id) values (1);

-- The one person a phone number belongs to, or nothing when it's none or ambiguous (two
-- different people share it): ambiguous calls go to triage rather than to a guess. A
-- prospect linked to the same profile counts as that profile.
create or replace function public.match_call_subject(p_phone text)
returns table (profile_id uuid, prospect_id uuid, institutional_lead_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with phone as (select public.normalize_phone_e164(p_phone) as e164),
  hits as (
    select p.id as profile_id, null::uuid as prospect_id, null::uuid as institutional_lead_id, p.id as person
    from public.profiles p, phone
    where phone.e164 is not null and public.normalize_phone_e164('+' || p.phone_number) = phone.e164
    union all
    select null, pr.id, null, coalesce(pr.profile_id, pr.id)
    from public.prospects pr, phone where pr.phone = phone.e164
    union all
    select null, null, l.id, l.id
    from public.institutional_leads l, phone where l.phone = phone.e164
  )
  select h.profile_id, h.prospect_id, h.institutional_lead_id
  from hits h
  where (select count(distinct person) from hits) = 1
  -- the same person found as profile and prospect: the profile row wins
  order by h.profile_id is null
  limit 1
$$;
revoke execute on function public.match_call_subject(text) from public, anon, authenticated;
grant execute on function public.match_call_subject(text) to service_role;

-- Upsert a batch of RingCentral call-log rows (already mapped by _shared/ringcentral-calls.ts).
-- New calls are matched by counterpart_phone; a re-read call updates its metadata but keeps
-- any subject, disposition or triage choice an admin already made.
create or replace function public.upsert_ringcentral_calls(p_calls jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c jsonb;
  m record;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_unmatched integer := 0;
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
  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'unmatched', v_unmatched);
end;
$$;
revoke execute on function public.upsert_ringcentral_calls(jsonb) from public, anon, authenticated;
grant execute on function public.upsert_ringcentral_calls(jsonb) to service_role;
