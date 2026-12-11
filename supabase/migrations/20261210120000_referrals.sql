-- Referral program (Growth Day 11; deploy notes: docs/growth/deploy-day11.md).
--
--   1. referral_email_key(): email identity for self-referral checks (gmail dots, +tags).
--   2. growth_settings.referral_reward_amounts: cents per referrer kind. Empty by default,
--      and with no amount nothing ever becomes eligible (payable).
--   3. ambassador_applications, ambassadors.
--   4. referral_codes (one per profile or ambassador, lazily issued) and referral_clicks.
--   5. referrals: one per referred profile; signup trigger (never blocks signup).
--   6. Payment, cancellation and refund recording (called by stripe-webhook).
--   7. 30-day eligibility, admin decisions (referral_rewards), ambassador approval.
--   8. Read functions for the user card, the ambassador page, the admin page, the dashboard.
--
-- Every table is RLS-on with no policies: reads and writes go through the functions below.
-- Functions that take an admin profile id are service-role only (admin-referrals edge
-- function, after its role check) and re-check the role themselves.

-- 1 -------------------------------------------------------------------------------------

-- Lowercased, trimmed, "+tag" removed from the local part; for gmail/googlemail also the
-- dots, and googlemail.com folded into gmail.com. Only used to compare people, never to send.
create or replace function public.referral_email_key(p_email text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when e is null or position('@' in e) = 0 then e
    when d in ('gmail.com', 'googlemail.com') then replace(l, '.', '') || '@gmail.com'
    else l || '@' || d
  end
  from (
    select public.normalize_email(p_email) as e,
           regexp_replace(split_part(public.normalize_email(p_email), '@', 1), '\+.*$', '') as l,
           split_part(public.normalize_email(p_email), '@', 2) as d
  ) x;
$$;

-- 2 -------------------------------------------------------------------------------------

-- {"user": 2500, "ambassador": 5000} = $25 / $50 per approved referral. Set by hand:
--   update public.growth_settings set referral_reward_amounts = '{"user": 2500}' where id = 1;
alter table public.growth_settings
  add column if not exists referral_reward_amounts jsonb not null default '{}'::jsonb
    check (jsonb_typeof(referral_reward_amounts) = 'object');

-- Reward for a referrer kind in cents, or null when none is set (then nothing is payable).
create or replace function public.referral_reward_cents(p_kind text)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
    when jsonb_typeof(s.referral_reward_amounts -> p_kind) = 'number'
         and (s.referral_reward_amounts ->> p_kind)::numeric between 1 and 100000000
    then (s.referral_reward_amounts ->> p_kind)::numeric::integer
  end
  from public.growth_settings s
  where s.id = 1;
$$;

-- 3 -------------------------------------------------------------------------------------

create table public.ambassador_applications (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  email text not null check (length(email) <= 320 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  ambassador_type text not null
    check (ambassador_type in ('career_coach', 'creator', 'alumni', 'university_ambassador')),
  audience_size integer check (audience_size between 0 and 1000000000),
  links text[] not null default '{}' check (cardinality(links) <= 10),
  why text check (length(why) <= 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (length(decision_note) <= 500),
  created_at timestamptz not null default now()
);

create table public.ambassadors (
  id uuid primary key default gen_random_uuid(),
  application_id uuid unique references public.ambassador_applications (id) on delete set null,
  name text not null,
  email text not null,
  email_key text not null unique,
  ambassador_type text not null,
  -- Linked when the ambassador first opens /ambassador signed in with the same email.
  profile_id uuid unique references public.profiles (id) on delete set null,
  approved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- 4 -------------------------------------------------------------------------------------

-- 8 characters without 0/O, 1/I/L. Codes are public (they're in links), not secrets.
create table public.referral_codes (
  code text primary key check (code ~ '^[A-HJKMNP-Z2-9]{8}$'),
  profile_id uuid unique references public.profiles (id) on delete cascade,
  ambassador_id uuid unique references public.ambassadors (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (num_nonnulls(profile_id, ambassador_id) = 1)
);

-- ponytail: anyone can record a click for a known code, so the count can be inflated; it's
-- a dashboard number only. Add a per-visitor dedupe if it starts driving decisions.
create table public.referral_clicks (
  id bigint generated always as identity primary key,
  code text not null references public.referral_codes (code) on delete cascade,
  clicked_at timestamptz not null default now()
);
create index referral_clicks_code_idx on public.referral_clicks (code);

create or replace function public.new_referral_code()
returns text
language sql
volatile
as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 8);
$$;

-- The owner's code, created on first call. Exactly one of the two ids is given.
create or replace function public.issue_referral_code(p_profile_id uuid, p_ambassador_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  if num_nonnulls(p_profile_id, p_ambassador_id) <> 1 then
    raise exception 'issue_referral_code: give exactly one of profile or ambassador';
  end if;
  for i in 1..10 loop
    select code into v_code from public.referral_codes
    where profile_id = p_profile_id or ambassador_id = p_ambassador_id;
    if found then
      return v_code;
    end if;
    begin
      insert into public.referral_codes (code, profile_id, ambassador_id)
      values (public.new_referral_code(), p_profile_id, p_ambassador_id)
      returning code into v_code;
      return v_code;
    exception when unique_violation then
      -- The code was taken, or a concurrent call just issued this owner's code: loop.
      null;
    end;
  end loop;
  raise exception 'issue_referral_code: no free code after 10 tries';
end;
$$;

create or replace function public.record_referral_click(p_code text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.referral_clicks (code)
  select code from public.referral_codes where code = upper(btrim(p_code));
$$;

-- 5 -------------------------------------------------------------------------------------

create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  code text not null references public.referral_codes (code),
  referrer_kind text not null check (referrer_kind in ('user', 'ambassador')),
  referrer_profile_id uuid references public.profiles (id) on delete set null,
  referrer_ambassador_id uuid references public.ambassadors (id) on delete set null,
  -- Only the first referral per person counts.
  referred_profile_id uuid not null unique references public.profiles (id) on delete cascade,
  signed_up_at timestamptz not null default now(),
  first_paid_at timestamptz,
  cancelled_at timestamptz,
  refunded_at timestamptz,
  --   signed_up      → paid (first paid invoice) | rejected_self
  --   paid           → eligible (30 days, no refund, not cancelled, reward amount set)
  --                  | void (refunded, or cancelled within 30 days) | rejected_self (at payment)
  --   eligible       → approved | rejected (admin) | void | paid (reward amount removed)
  status text not null default 'signed_up'
    check (status in ('signed_up', 'paid', 'eligible', 'approved', 'rejected', 'rejected_self', 'void')),
  -- rejected_self: same_profile | same_email | same_stripe_customer | same_card.
  -- void: refunded | cancelled_within_30_days. rejected: the admin's note.
  status_reason text,
  eligible_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, referred_profile_id),
  check (num_nonnulls(referrer_profile_id, referrer_ambassador_id) <= 1),
  check (status <> 'rejected_self' or status_reason in ('same_profile', 'same_email', 'same_stripe_customer', 'same_card'))
);
create index referrals_referrer_profile_idx on public.referrals (referrer_profile_id);
create index referrals_referrer_ambassador_idx on public.referrals (referrer_ambassador_id);
create index referrals_status_idx on public.referrals (status);

-- Who the referrer is, for self-referral checks: their profile (a user's own, or the one
-- an ambassador linked), email and Stripe customer.
create or replace function public.referral_referrer_identity(p_code text)
returns table (kind text, profile_id uuid, ambassador_id uuid, email_key text, stripe_customer_id text)
language sql
stable
security definer
set search_path = public
as $$
  select case when c.ambassador_id is null then 'user' else 'ambassador' end,
         coalesce(c.profile_id, a.profile_id),
         c.ambassador_id,
         public.referral_email_key(coalesce(p.email, a.email)),
         p.stripe_customer_id
  from public.referral_codes c
  left join public.ambassadors a on a.id = c.ambassador_id
  left join public.profiles p on p.id = coalesce(c.profile_id, a.profile_id)
  where c.code = p_code;
$$;

-- Self-referral rules that can be checked at signup; null when none applies.
create or replace function public.referral_self_reason_at_signup(p_code text, p_profile_id uuid, p_email text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when i.profile_id = p_profile_id then 'same_profile'
    when i.email_key = public.referral_email_key(p_email) then 'same_email'
  end
  from public.referral_referrer_identity(p_code) i;
$$;

-- Signup: records the referral for raw_user_meta_data.referral_code. A separate trigger
-- from handle_new_user() (like record_signup_consent); any failure is a warning, never a
-- failed signup. Self-referrals are recorded as rejected_self with the rule that matched.
create or replace function public.record_signup_referral()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(btrim(coalesce(new.raw_user_meta_data ->> 'referral_code', '')));
  v_referrer record;
  v_profile public.profiles%rowtype;
  v_reason text;
begin
  if v_code = '' then
    return new;
  end if;

  begin
    select * into v_referrer from public.referral_referrer_identity(v_code);
    if not found then
      raise log 'record_signup_referral: unknown code % for user %', v_code, new.id;
      return new;
    end if;
    select * into v_profile from public.profiles where auth_user_id = new.id;
    if not found then
      return new;
    end if;

    v_reason := public.referral_self_reason_at_signup(v_code, v_profile.id, coalesce(v_profile.email, new.email));

    insert into public.referrals
      (code, referrer_kind, referrer_profile_id, referrer_ambassador_id, referred_profile_id, status, status_reason)
    values
      (v_code, v_referrer.kind,
       case when v_referrer.kind = 'user' then v_referrer.profile_id end,
       v_referrer.ambassador_id, v_profile.id,
       case when v_reason is null then 'signed_up' else 'rejected_self' end, v_reason)
    on conflict (referred_profile_id) do nothing;

    if v_reason is not null then
      raise log 'record_signup_referral: rejected_self (%) code % profile %', v_reason, v_code, v_profile.id;
    end if;
  exception when others then
    raise warning 'record_signup_referral: referral not recorded for user %: %', new.id, sqlerrm;
  end;

  return new;
end;
$$;

create trigger on_auth_user_created_record_referral
after insert on auth.users
for each row execute function public.record_signup_referral();

-- 6 -------------------------------------------------------------------------------------

-- The referred profile's referral still waiting for a first payment, with the referrer's
-- Stripe customer (stripe-webhook lists that customer's cards for the same_card check).
create or replace function public.referral_awaiting_payment(p_referred_profile_id uuid)
returns table (referral_id uuid, referrer_stripe_customer_id text)
language sql
stable
security definer
set search_path = public
as $$
  select r.id, i.stripe_customer_id
  from public.referrals r
  left join lateral public.referral_referrer_identity(r.code) i on true
  where r.referred_profile_id = p_referred_profile_id
    and r.status = 'signed_up';
$$;

-- First paid invoice. Rejects as self-referral when the payer is the referrer's Stripe
-- customer, or paid with a card whose fingerprint is one of the referrer's. Returns the
-- referral's new status, or null when there was nothing to record.
create or replace function public.record_referral_first_payment(
  p_referred_profile_id uuid,
  p_paid_at timestamptz,
  p_stripe_customer_id text,
  p_card_fingerprint text,
  p_referrer_card_fingerprints text[]
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref public.referrals%rowtype;
  v_referrer record;
  v_reason text;
begin
  select * into v_ref from public.referrals
  where referred_profile_id = p_referred_profile_id and status = 'signed_up'
  for update;
  if not found then
    return null;
  end if;

  select * into v_referrer from public.referral_referrer_identity(v_ref.code);
  v_reason := case
    when p_stripe_customer_id is not null and p_stripe_customer_id = v_referrer.stripe_customer_id then 'same_stripe_customer'
    when p_card_fingerprint is not null and p_card_fingerprint = any (coalesce(p_referrer_card_fingerprints, '{}')) then 'same_card'
  end;

  update public.referrals
  set first_paid_at = p_paid_at,
      status = case when v_reason is null then 'paid' else 'rejected_self' end,
      status_reason = v_reason
  where id = v_ref.id;

  if v_reason is not null then
    raise log 'record_referral_first_payment: rejected_self (%) referral %', v_reason, v_ref.id;
  end if;
  return case when v_reason is null then 'paid' else 'rejected_self' end;
end;
$$;

-- Subscription ended (customer.subscription.deleted). The first cancellation is kept.
create or replace function public.record_referral_cancellation(p_referred_profile_id uuid, p_at timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  update public.referrals set cancelled_at = p_at
  where referred_profile_id = p_referred_profile_id and cancelled_at is null;
$$;

-- Refund on the referred person's Stripe customer (charge.refunded). First refund kept.
create or replace function public.record_referral_refund(p_stripe_customer_id text, p_at timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  update public.referrals r set refunded_at = p_at
  from public.profiles p
  where p.id = r.referred_profile_id
    and p.stripe_customer_id = p_stripe_customer_id
    and r.refunded_at is null;
$$;

-- 7 -------------------------------------------------------------------------------------

-- Moves referrals along the 30-day rule as of p_now. Run before every read of statuses
-- (admin page, dashboard, ambassador page), so no scheduler is needed.
create or replace function public.refresh_referral_eligibility(p_now timestamptz default now())
returns void
language sql
security definer
set search_path = public
as $$
  -- A refund, or a cancellation within 30 days of the first payment, ends it.
  update public.referrals
  set status = 'void',
      status_reason = case when refunded_at is not null then 'refunded' else 'cancelled_within_30_days' end,
      eligible_at = null
  where status in ('paid', 'eligible')
    and (refunded_at is not null or cancelled_at < first_paid_at + interval '30 days');

  -- Eligible only with a reward amount set for the referrer's kind.
  update public.referrals
  set status = 'eligible', eligible_at = p_now
  where status = 'paid'
    and first_paid_at <= p_now - interval '30 days'
    and refunded_at is null
    and (cancelled_at is null or cancelled_at >= first_paid_at + interval '30 days')
    and public.referral_reward_cents(referrer_kind) is not null;

  -- Amount removed after it became eligible: back to waiting.
  update public.referrals
  set status = 'paid', eligible_at = null
  where status = 'eligible' and public.referral_reward_cents(referrer_kind) is null;
$$;

create or replace function public.profile_is_admin(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profile_roles pr
    join public.roles r on r.id = pr.role_id
    where pr.profile_id = p_profile_id and r.name in ('admin', 'super_admin')
  );
$$;

-- One decision per referral and per referred person, both enforced here.
create table public.referral_rewards (
  id uuid primary key default gen_random_uuid(),
  referral_id uuid not null unique,
  referred_profile_id uuid not null unique,
  decision text not null check (decision in ('approved', 'rejected')),
  amount_cents integer check (amount_cents > 0),
  decided_by uuid not null references public.profiles (id),
  decided_at timestamptz not null default now(),
  note text check (length(note) <= 500),
  foreign key (referral_id, referred_profile_id)
    references public.referrals (id, referred_profile_id) on delete restrict,
  check (decision = 'rejected' or amount_cents is not null)
);

-- Approve or reject an eligible referral. Approving snapshots the current reward amount;
-- payout itself is manual.
create or replace function public.decide_referral_reward(
  p_referral_id uuid,
  p_admin_profile_id uuid,
  p_decision text,
  p_note text default null
)
returns public.referral_rewards
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref public.referrals%rowtype;
  v_amount integer;
  v_reward public.referral_rewards%rowtype;
begin
  if not public.profile_is_admin(p_admin_profile_id) then
    raise exception 'only admins can decide referral rewards' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'decision must be approved or rejected' using errcode = '22023';
  end if;

  perform public.refresh_referral_eligibility();
  select * into v_ref from public.referrals where id = p_referral_id for update;
  if not found or v_ref.status <> 'eligible' then
    raise exception 'referral % is not eligible (status %)', p_referral_id, coalesce(v_ref.status, 'missing')
      using errcode = 'P0002';
  end if;

  v_amount := public.referral_reward_cents(v_ref.referrer_kind);
  if p_decision = 'approved' and v_amount is null then
    raise exception 'no reward amount is set for % referrals', v_ref.referrer_kind using errcode = 'P0002';
  end if;

  insert into public.referral_rewards (referral_id, referred_profile_id, decision, amount_cents, decided_by, note)
  values (v_ref.id, v_ref.referred_profile_id, p_decision,
          case when p_decision = 'approved' then v_amount end,
          p_admin_profile_id, nullif(btrim(p_note), ''))
  returning * into v_reward;

  update public.referrals
  set status = p_decision,
      status_reason = case when p_decision = 'rejected' then nullif(btrim(p_note), '') end
  where id = v_ref.id;

  return v_reward;
end;
$$;

-- Public application form. A second pending application from the same person returns the
-- first one's id instead of adding a row.
-- ponytail: no rate limit beyond that dedupe; add one if the form gets spammed.
create or replace function public.submit_ambassador_application(
  p_name text,
  p_email text,
  p_type text,
  p_audience_size integer,
  p_links text[],
  p_why text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_links text[];
begin
  select coalesce(array_agg(btrim(l)) filter (where btrim(l) <> ''), '{}') into v_links
  from unnest(coalesce(p_links, '{}')) l;
  if exists (select 1 from unnest(v_links) l where l !~* '^https?://\S+$' or length(l) > 500) then
    raise exception 'links must be http(s) URLs' using errcode = '22023';
  end if;

  select id into v_id from public.ambassador_applications
  where status = 'pending' and public.referral_email_key(email) = public.referral_email_key(p_email)
  limit 1;
  if found then
    return v_id;
  end if;

  insert into public.ambassador_applications (name, email, ambassador_type, audience_size, links, why)
  values (btrim(p_name), public.normalize_email(p_email), p_type, p_audience_size, v_links,
          nullif(btrim(p_why), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- Approve (creates the ambassador and their code; returns the code) or reject.
create or replace function public.decide_ambassador_application(
  p_application_id uuid,
  p_admin_profile_id uuid,
  p_decision text,
  p_note text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_app public.ambassador_applications%rowtype;
  v_ambassador_id uuid;
begin
  if not public.profile_is_admin(p_admin_profile_id) then
    raise exception 'only admins can decide ambassador applications' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'decision must be approved or rejected' using errcode = '22023';
  end if;

  select * into v_app from public.ambassador_applications where id = p_application_id for update;
  if not found or v_app.status <> 'pending' then
    raise exception 'application % is not pending', p_application_id using errcode = 'P0002';
  end if;

  update public.ambassador_applications
  set status = p_decision, decided_by = p_admin_profile_id, decided_at = now(),
      decision_note = nullif(btrim(p_note), '')
  where id = v_app.id;

  if p_decision = 'rejected' then
    return null;
  end if;

  insert into public.ambassadors (application_id, name, email, email_key, ambassador_type, profile_id, approved_by)
  values (v_app.id, v_app.name, v_app.email, public.referral_email_key(v_app.email), v_app.ambassador_type,
          (select p.id from public.profiles p
           where public.normalize_email(p.email) = public.normalize_email(v_app.email)
             and not exists (select 1 from public.ambassadors a where a.profile_id = p.id)
           limit 1),
          p_admin_profile_id)
  returning id into v_ambassador_id;

  return public.issue_referral_code(null, v_ambassador_id);
end;
$$;

-- 8 -------------------------------------------------------------------------------------

-- Signed-in user's own code (created on first call) and how many people signed up with it.
create or replace function public.get_my_referral()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile_id uuid;
  v_code text;
begin
  select id into v_profile_id from public.profiles where auth_user_id = auth.uid();
  if v_profile_id is null then
    return null;
  end if;
  v_code := public.issue_referral_code(v_profile_id, null);
  return jsonb_build_object(
    'code', v_code,
    'signups', (select count(*) from public.referrals
                where referrer_profile_id = v_profile_id and status <> 'rejected_self')
  );
end;
$$;

-- Signed-in ambassador's page, or null if the caller isn't one. Links the ambassador to the
-- caller's profile on first visit when the confirmed sign-in email matches.
create or replace function public.get_my_ambassador_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
  v_ambassador public.ambassadors%rowtype;
begin
  select * into v_profile from public.profiles where auth_user_id = auth.uid();
  if not found then
    return null;
  end if;

  select * into v_ambassador from public.ambassadors where profile_id = v_profile.id;
  if not found then
    update public.ambassadors a set profile_id = v_profile.id
    from auth.users u
    where u.id = auth.uid() and u.email_confirmed_at is not null
      and a.profile_id is null
      and public.normalize_email(a.email) = public.normalize_email(u.email)
    returning a.* into v_ambassador;
    if v_ambassador.id is null then
      return null;
    end if;
  end if;

  perform public.refresh_referral_eligibility();
  return (
    select jsonb_build_object(
      'name', v_ambassador.name,
      'code', (select code from public.referral_codes where ambassador_id = v_ambassador.id),
      'signups', count(*) filter (where r.status <> 'rejected_self'),
      'paid', count(*) filter (where r.first_paid_at is not null and r.status <> 'rejected_self'),
      'waiting', count(*) filter (where r.status = 'paid'),
      'eligible', count(*) filter (where r.status = 'eligible'),
      'approved', count(*) filter (where r.status = 'approved'),
      'rejected', count(*) filter (where r.status in ('rejected', 'void')),
      'approved_cents', coalesce(sum(w.amount_cents) filter (where w.decision = 'approved'), 0)
    )
    from public.referrals r
    left join public.referral_rewards w on w.referral_id = r.id
    where r.referrer_ambassador_id = v_ambassador.id
  );
end;
$$;

-- /admin/referrals: eligible referrals, pending applications, reward amounts.
create or replace function public.admin_referral_queue()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_referral_eligibility();
  return jsonb_build_object(
    'reward_amounts', (select referral_reward_amounts from public.growth_settings where id = 1),
    'waiting_for_amount', (
      select count(*) from public.referrals
      where status = 'paid' and first_paid_at <= now() - interval '30 days'
        and refunded_at is null
        and (cancelled_at is null or cancelled_at >= first_paid_at + interval '30 days')
        and public.referral_reward_cents(referrer_kind) is null),
    'eligible', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'code', r.code,
        'referrer_kind', r.referrer_kind,
        'referrer_name', coalesce(a.name, nullif(btrim(concat_ws(' ', rp.first_name, rp.last_name)), '')),
        'referrer_email', coalesce(a.email, rp.email),
        'referred_email', fp.email,
        'signed_up_at', r.signed_up_at,
        'first_paid_at', r.first_paid_at,
        'eligible_at', r.eligible_at,
        'amount_cents', public.referral_reward_cents(r.referrer_kind)
      ) order by r.eligible_at)
      from public.referrals r
      join public.profiles fp on fp.id = r.referred_profile_id
      left join public.profiles rp on rp.id = r.referrer_profile_id
      left join public.ambassadors a on a.id = r.referrer_ambassador_id
      where r.status = 'eligible'), '[]'::jsonb),
    'applications', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at)
      from (select id, name, email, ambassador_type, audience_size, links, why, created_at
            from public.ambassador_applications where status = 'pending') x), '[]'::jsonb)
  );
end;
$$;

-- admin-growth-dashboard: referral funnel by referrer kind.
create or replace function public.referral_dashboard_counts()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.refresh_referral_eligibility();
  return (
    select jsonb_object_agg(kind, counts)
    from (
      select k.kind, jsonb_build_object(
        'clicks', (select count(*) from public.referral_clicks c join public.referral_codes rc on rc.code = c.code
                   where (rc.ambassador_id is null) = (k.kind = 'user')),
        'signups', count(r.id) filter (where r.status <> 'rejected_self'),
        'paid', count(r.id) filter (where r.first_paid_at is not null and r.status <> 'rejected_self'),
        'cancelled', count(r.id) filter (where r.cancelled_at is not null and r.status <> 'rejected_self'),
        'rejected_self', count(r.id) filter (where r.status = 'rejected_self'),
        'eligible', count(r.id) filter (where r.status = 'eligible'),
        'approved', count(r.id) filter (where r.status = 'approved'),
        'reward_amount_set', public.referral_reward_cents(k.kind) is not null
      ) as counts
      from (values ('user'), ('ambassador')) k(kind)
      left join public.referrals r on r.referrer_kind = k.kind
      group by k.kind
    ) x
  );
end;
$$;

-- Grants ----------------------------------------------------------------------------------

alter table public.ambassador_applications enable row level security;
alter table public.ambassadors enable row level security;
alter table public.referral_codes enable row level security;
alter table public.referral_clicks enable row level security;
alter table public.referrals enable row level security;
alter table public.referral_rewards enable row level security;

revoke all on public.ambassador_applications, public.ambassadors, public.referral_codes,
  public.referral_clicks, public.referrals, public.referral_rewards from anon, authenticated;
grant all on public.ambassador_applications, public.ambassadors, public.referral_codes,
  public.referral_clicks, public.referrals, public.referral_rewards to service_role;

revoke execute on function
  public.referral_reward_cents(text),
  public.new_referral_code(),
  public.issue_referral_code(uuid, uuid),
  public.record_referral_click(text),
  public.referral_referrer_identity(text),
  public.referral_self_reason_at_signup(text, uuid, text),
  public.record_signup_referral(),
  public.referral_awaiting_payment(uuid),
  public.record_referral_first_payment(uuid, timestamptz, text, text, text[]),
  public.record_referral_cancellation(uuid, timestamptz),
  public.record_referral_refund(text, timestamptz),
  public.refresh_referral_eligibility(timestamptz),
  public.profile_is_admin(uuid),
  public.decide_referral_reward(uuid, uuid, text, text),
  public.submit_ambassador_application(text, text, text, integer, text[], text),
  public.decide_ambassador_application(uuid, uuid, text, text),
  public.get_my_referral(),
  public.get_my_ambassador_summary(),
  public.admin_referral_queue(),
  public.referral_dashboard_counts()
from public, anon, authenticated;

grant execute on function public.record_referral_click(text) to anon, authenticated;
grant execute on function public.submit_ambassador_application(text, text, text, integer, text[], text) to anon, authenticated;
grant execute on function public.get_my_referral() to authenticated;
grant execute on function public.get_my_ambassador_summary() to authenticated;

-- stripe-webhook, admin-referrals and admin-growth-dashboard (service role).
grant execute on function
  public.referral_awaiting_payment(uuid),
  public.record_referral_first_payment(uuid, timestamptz, text, text, text[]),
  public.record_referral_cancellation(uuid, timestamptz),
  public.record_referral_refund(text, timestamptz),
  public.refresh_referral_eligibility(timestamptz),
  public.decide_referral_reward(uuid, uuid, text, text),
  public.decide_ambassador_application(uuid, uuid, text, text),
  public.admin_referral_queue(),
  public.referral_dashboard_counts()
to service_role;
