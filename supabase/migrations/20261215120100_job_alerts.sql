-- Growth day 9: public job alerts (/job-alerts), double opt-in.
--
--   1. job_alert_subscriptions: one row per address; pending until the confirm link is
--      used, then active; unsubscribed by any marketing/all suppression of the address
--   2. job_alert_signup_attempts: opt-in requests, for per-IP / per-email rate limits
--   3. job_alert_sent_jobs: every job ever emailed to a subscription (never sent twice)
--   4. prospect_shortlists also holds each alert's job snapshot, so alert apply links reuse
--      the shortlist click tracking (/functions/v1/shortlist/click); reverse recruiting
--      counts are limited to prospect rows
--   5. growth_settings: job_alerts_auto_send (off) and job_alerts_max_per_run
--   6. consent wording job_alerts_email_v1 (also in src/lib/consent.ts)
--   7. suppression -> subscription unsubscribed; signup -> subscription linked;
--      confirm_job_alert() for the double opt-in
--   8. job_alert_dashboard_counts() for admin-growth-dashboard
--
-- Service role only: the public page goes through the job-alerts edge function.

-- 1 -------------------------------------------------------------------------------------

create table public.job_alert_subscriptions (
  id uuid primary key default gen_random_uuid(),
  email_normalized text not null unique
    check (email_normalized <> '' and email_normalized = public.normalize_email(email_normalized)),
  role text not null check (length(btrim(role)) between 2 and 120),
  locations text[] not null default '{}' check (cardinality(locations) <= 5),
  remote boolean not null default false,
  experience_level public.career_level not null,
  frequency text not null check (frequency in ('daily', 'weekly')),
  status text not null default 'pending' check (status in ('pending', 'active', 'unsubscribed')),
  -- sha256 hex of the emailed confirm token; null once confirmed.
  confirm_token_hash text unique,
  confirm_sent_at timestamptz,
  confirmed_at timestamptz,
  last_sent_at timestamptz,
  unsubscribed_at timestamptz,
  profile_id uuid references public.profiles (id) on delete set null,
  source text not null default 'job_alerts_page',
  landing_path text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'active' or confirmed_at is not null)
);

create index job_alert_subscriptions_due_idx on public.job_alert_subscriptions (status, last_sent_at);

-- 2 -------------------------------------------------------------------------------------

create table public.job_alert_signup_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  email_normalized text not null,
  created_at timestamptz not null default now()
);

create index job_alert_signup_attempts_ip_idx on public.job_alert_signup_attempts (ip_hash, created_at desc);
create index job_alert_signup_attempts_email_idx on public.job_alert_signup_attempts (email_normalized, created_at desc);

-- 3 -------------------------------------------------------------------------------------

-- job_id has no FK: the record outlives the live job row (same as shortlist_events).
create table public.job_alert_sent_jobs (
  subscription_id uuid not null references public.job_alert_subscriptions (id) on delete cascade,
  job_id uuid not null,
  shortlist_id uuid references public.prospect_shortlists (id) on delete set null,
  sent_at timestamptz not null default now(),
  primary key (subscription_id, job_id)
);

-- 4 -------------------------------------------------------------------------------------

alter table public.prospect_shortlists
  alter column prospect_id drop not null,
  add column job_alert_subscription_id uuid references public.job_alert_subscriptions (id) on delete cascade,
  drop constraint prospect_shortlists_check,
  drop constraint prospect_shortlists_jobs_check1,
  add constraint prospect_shortlists_one_owner check (num_nonnulls(prospect_id, job_alert_subscription_id) = 1),
  -- Prospect shortlists: 3-5 jobs. Job alerts: 3-8 jobs.
  add constraint prospect_shortlists_job_count check (
    jsonb_array_length(jobs) <= case when prospect_id is not null then 5 else 8 end
    and (status = 'too_few' or jsonb_array_length(jobs) >= 3)
  );

create index prospect_shortlists_alert_idx on public.prospect_shortlists (job_alert_subscription_id, created_at desc)
  where job_alert_subscription_id is not null;

create or replace function public.reverse_recruiting_funnel()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with s as (select * from public.prospect_shortlists where prospect_id is not null)
  select jsonb_build_object(
    'built', (select count(*) from s),
    'ready', (select count(*) from s where status = 'ready'),
    'too_few', (select count(*) from s where status = 'too_few'),
    'viewed', (select count(*) from s where first_viewed_at is not null),
    'clicked', (select count(distinct e.shortlist_id) from public.shortlist_events e join s on s.id = e.shortlist_id where e.event = 'click'),
    'clicks', (select count(*) from public.shortlist_events e join s on s.id = e.shortlist_id where e.event = 'click'),
    'signups', (select count(*) from public.profiles where utm_campaign = 'reverse_recruiting')
  );
$$;
revoke execute on function public.reverse_recruiting_funnel() from public, anon, authenticated;
grant execute on function public.reverse_recruiting_funnel() to service_role;

-- 5 -------------------------------------------------------------------------------------

alter table public.growth_settings
  add column job_alerts_auto_send boolean not null default false,
  add column job_alerts_max_per_run integer not null default 100 check (job_alerts_max_per_run between 1 and 1000);

-- 6 -------------------------------------------------------------------------------------

insert into public.consent_wordings (version, purpose, channel, text) values
  ('job_alerts_email_v1', 'job_alerts', 'email',
   'Email me new jobs that match these preferences. You will get a confirmation email first. Unsubscribe anytime.');

-- 7 -------------------------------------------------------------------------------------

-- Any unsubscribe/bounce/complaint suppression that blocks marketing for the address ends
-- its alerts: the email footer link (unsubscribe-email), the preferences page and the
-- provider webhooks all end up here through suppressed_emails.
create or replace function public.job_alerts_on_suppression()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  with flipped as (
    update public.job_alert_subscriptions
    set status = 'unsubscribed', unsubscribed_at = now(), updated_at = now()
    where email_normalized = new.email_normalized and status <> 'unsubscribed'
    returning profile_id, email_normalized, status
  )
  -- Appended revoke for the job_alerts purpose (pending rows never granted, so none).
  insert into public.consent_records (profile_id, email_normalized, channel, purpose, granted, wording_version, source)
  select f.profile_id, f.email_normalized, 'email', 'job_alerts', false, null, 'suppression_' || new.reason
  from flipped f
  where exists (
    select 1 from public.consent_records r
    where r.email_normalized = f.email_normalized and r.purpose = 'job_alerts' and r.channel = 'email' and r.granted
  );
  return new;
end;
$$;
revoke execute on function public.job_alerts_on_suppression() from public, anon, authenticated;

create trigger job_alerts_on_suppression
after insert or update on public.suppressed_emails
for each row execute function public.job_alerts_on_suppression();

-- Signup: link the subscription with the same address (like link_signup_prospect). Never
-- blocks a signup.
create or replace function public.link_signup_job_alerts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile_id uuid;
begin
  select id into v_profile_id from public.profiles where auth_user_id = new.id;
  if v_profile_id is null or nullif(public.normalize_email(new.email), '') is null then
    return new;
  end if;
  begin
    update public.job_alert_subscriptions
    set profile_id = v_profile_id, updated_at = now()
    where email_normalized = public.normalize_email(new.email) and profile_id is null;
  exception when others then
    raise warning 'link_signup_job_alerts: not linked for user %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke execute on function public.link_signup_job_alerts() from public, anon, authenticated;

create trigger on_auth_user_created_link_job_alerts
after insert on auth.users
for each row execute function public.link_signup_job_alerts();

-- Double opt-in confirm (job-alerts edge function). Atomically: pending -> active, a
-- job_alerts consent grant with the wording shown on /job-alerts, and, because this is a
-- fresh confirmed request, lifts an earlier marketing-scope unsubscribe of the address
-- (same rule as set_own_marketing_consent). Bounces, complaints and scope-all
-- unsubscribes stay. Returns the address, or null for an unknown/expired/used token.
create or replace function public.confirm_job_alert(p_token_hash text, p_not_before timestamptz)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.job_alert_subscriptions%rowtype;
begin
  update public.job_alert_subscriptions
  set status = 'active', confirmed_at = now(), confirm_token_hash = null, unsubscribed_at = null, updated_at = now()
  where confirm_token_hash = p_token_hash and status = 'pending' and confirm_sent_at >= p_not_before
  returning * into v_sub;
  if not found then
    return null;
  end if;

  delete from public.suppressed_emails
  where email_normalized = v_sub.email_normalized and reason = 'unsubscribe' and scope = 'marketing';

  insert into public.consent_records
    (profile_id, email_normalized, channel, purpose, granted, wording_version, source, landing_path, utm_source, utm_campaign)
  values
    (v_sub.profile_id, v_sub.email_normalized, 'email', 'job_alerts', true, 'job_alerts_email_v1',
     'job_alerts_page', v_sub.landing_path, v_sub.utm_source, v_sub.utm_campaign);

  return v_sub.email_normalized;
end;
$$;
revoke execute on function public.confirm_job_alert(text, timestamptz) from public, anon, authenticated;
grant execute on function public.confirm_job_alert(text, timestamptz) to service_role;

alter table public.job_alert_subscriptions enable row level security;
alter table public.job_alert_signup_attempts enable row level security;
alter table public.job_alert_sent_jobs enable row level security;
revoke all on table public.job_alert_subscriptions, public.job_alert_signup_attempts, public.job_alert_sent_jobs
  from anon, authenticated;
grant all on table public.job_alert_subscriptions, public.job_alert_signup_attempts, public.job_alert_sent_jobs
  to service_role;

-- 8 -------------------------------------------------------------------------------------

-- All-time counts. signups: profiles linked by address (signed up after subscribing) or
-- first-touched by an alert email link (utm_source job_alerts). paid: those of them with
-- a completed checkout after they subscribed (or signed up, for utm-only profiles).
create or replace function public.job_alert_dashboard_counts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with people as (
    select p.id as profile_id, min(coalesce(s.created_at, p.created_at)) as since
    from public.profiles p
    left join public.job_alert_subscriptions s on s.profile_id = p.id
    where (s.id is not null and p.created_at >= s.created_at) or p.utm_source = 'job_alerts'
    group by p.id
  ),
  alerts as (select id from public.prospect_shortlists where job_alert_subscription_id is not null)
  select jsonb_build_object(
    'pending', (select count(*) from public.job_alert_subscriptions where status = 'pending'),
    'active', (select count(*) from public.job_alert_subscriptions where status = 'active'),
    'unsubscribed', (select count(*) from public.job_alert_subscriptions where status = 'unsubscribed'),
    'alerts_sent', (select count(*) from alerts),
    'jobs_sent', (select count(*) from public.job_alert_sent_jobs),
    'clicks', (select count(*) from public.shortlist_events e join alerts a on a.id = e.shortlist_id where e.event = 'click'),
    'signups', (select count(*) from people),
    'paid', (select count(*) from people pe where exists (
      select 1 from public.checkout_attempts ca
      where ca.profile_id = pe.profile_id and ca.status = 'completed' and ca.completed_at >= pe.since))
  );
$$;
revoke execute on function public.job_alert_dashboard_counts() from public, anon, authenticated;
grant execute on function public.job_alert_dashboard_counts() to service_role;
