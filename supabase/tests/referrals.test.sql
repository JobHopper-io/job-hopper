-- Checks for 20261210120000_referrals.sql. Needs the migration applied (`supabase migration up`
-- locally); everything here is rolled back:
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     -c 'begin' -f supabase/tests/referrals.test.sql -c 'rollback'

-- Test users: handle_new_user() creates the profiles. u(name) → auth id, profile id.
create temp table u (name text primary key, auth_id uuid, profile_id uuid);

create function pg_temp.signup(p_name text, p_email text, p_meta jsonb default '{}')
returns uuid language plpgsql as $$
declare v_auth uuid := gen_random_uuid(); v_profile uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values (v_auth, p_email, p_meta, now());
  select id into v_profile from public.profiles where auth_user_id = v_auth;
  insert into u values (p_name, v_auth, v_profile);
  return v_profile;
end $$;

create function pg_temp.pid(p_name text) returns uuid language sql as $$ select profile_id from u where name = p_name $$;
create function pg_temp.ref(p_name text) returns public.referrals language sql as $$
  select r.* from public.referrals r where r.referred_profile_id = (select profile_id from u where name = p_name) $$;

-- Dashboard counts are all-time, so later checks compare against this snapshot.
create temp table baseline as select public.referral_dashboard_counts() as counts;

select pg_temp.signup('alice', 'Alice.Smith+jobs@gmail.com');
select pg_temp.signup('admin', 'admin@referrals.test');
insert into public.profile_roles (profile_id, role_id)
select pg_temp.pid('admin'), id from public.roles where name = 'admin';
update public.profiles set stripe_customer_id = 'cus_alice' where id = pg_temp.pid('alice');

-- Code generation -------------------------------------------------------------------------
do $$
declare v_codes text[];
begin
  select array_agg(public.new_referral_code()) into v_codes from generate_series(1, 5000);
  assert (select count(distinct c) from unnest(v_codes) c) = 5000, 'new_referral_code repeats';
  assert (select bool_and(c ~ '^[A-HJKMNP-Z2-9]{8}$') from unnest(v_codes) c), 'code format';
  assert public.issue_referral_code(pg_temp.pid('alice'), null) = public.issue_referral_code(pg_temp.pid('alice'), null),
    'a profile keeps one code';
  raise notice 'PASS code format, 5000 unique, one code per owner';
end $$;

-- Collision: the first candidate is alice's code, the retry gets a fresh one.
create temp sequence collide;
create or replace function public.new_referral_code() returns text language sql volatile as $f$
  select case when nextval('collide') = 1
    then (select code from public.referral_codes where profile_id = (select profile_id from u where name = 'alice'))
    else 'ZZZZ2345' end;
$f$;
do $$
begin
  assert public.issue_referral_code(pg_temp.pid('admin'), null) = 'ZZZZ2345', 'retry after a taken code';
  assert (select count(*) from public.referral_codes where code = 'ZZZZ2345') = 1;
  raise notice 'PASS a colliding code is retried, never shared';
end $$;
-- Back to the real generator (rolled back anyway).
create or replace function public.new_referral_code() returns text language sql volatile as $f$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 8);
$f$;

create temp table codes as
select 'alice'::text as name, public.issue_referral_code(pg_temp.pid('alice'), null) as code;
grant select on codes, u to authenticated, anon;

-- get_my_referral as alice (lazy: same code; signups count) --------------------------------
select set_config('request.jwt.claims', json_build_object('sub', auth_id, 'role', 'authenticated')::text, true)
from u where name = 'alice';
set local role authenticated;
do $$
declare v jsonb := public.get_my_referral();
begin
  assert v ->> 'code' = (select code from codes where name = 'alice'), 'get_my_referral returns the existing code';
  assert (v ->> 'signups')::int = 0;
  raise notice 'PASS get_my_referral (signed-in user)';
end $$;
reset role;

-- Attribution at signup ---------------------------------------------------------------------
do $$
declare v_code text := (select code from codes where name = 'alice');
begin
  -- The code arrives as typed in the URL: case and spaces don't matter.
  perform pg_temp.signup('bob', 'bob@example.com', jsonb_build_object('referral_code', ' ' || lower(v_code) || ' '));
  assert (pg_temp.ref('bob')).status = 'signed_up', 'bob referred';
  assert (pg_temp.ref('bob')).referrer_profile_id = pg_temp.pid('alice');
  assert (pg_temp.ref('bob')).referrer_kind = 'user';

  perform pg_temp.signup('carol', 'carol@example.com', '{"referral_code": "NOPE2345"}');
  assert pg_temp.pid('carol') is not null and (pg_temp.ref('carol')).id is null, 'unknown code: signup works, no referral';

  -- A failing referral insert never blocks signup.
  alter table public.referrals add constraint test_block check (false) not valid;
  perform pg_temp.signup('dave', 'dave@example.com', jsonb_build_object('referral_code', v_code));
  assert pg_temp.pid('dave') is not null and (pg_temp.ref('dave')).id is null, 'trigger error is only a warning';
  alter table public.referrals drop constraint test_block;
  raise notice 'PASS signup attribution, unknown code, failure never blocks signup';
end $$;

-- Self-referral at signup -------------------------------------------------------------------
do $$
declare v_code text := (select code from codes where name = 'alice');
begin
  -- Same person by email: gmail dots, +tags, googlemail.
  perform pg_temp.signup('alice2', 'alicesmith@googlemail.com', jsonb_build_object('referral_code', v_code));
  assert (pg_temp.ref('alice2')).status = 'rejected_self' and (pg_temp.ref('alice2')).status_reason = 'same_email', 'same_email';
  perform pg_temp.signup('alice3', 'a.l.i.c.e.s.m.i.t.h+other@gmail.com', jsonb_build_object('referral_code', v_code));
  assert (pg_temp.ref('alice3')).status_reason = 'same_email', 'gmail dots + tag';
  assert public.referral_email_key('Pat.Lee+x@Example.com ') = 'pat.lee@example.com', 'dots kept outside gmail';
  raise notice 'PASS self-referral: same_email';
end $$;

-- Same profile: handle_new_user() always creates a new profile, so this can't happen through
-- a signup today; the rule is checked directly.
do $$
begin
  assert public.referral_self_reason_at_signup((select code from codes where name = 'alice'), pg_temp.pid('alice'),
                                               'someone-else@example.com') = 'same_profile', 'same_profile';
  assert public.referral_self_reason_at_signup((select code from codes where name = 'alice'), pg_temp.pid('bob'),
                                               'bob@example.com') is null, 'a different person passes';
  raise notice 'PASS self-referral: same_profile';
end $$;

-- Self-referral at first payment ------------------------------------------------------------
do $$
declare v_code text := (select code from codes where name = 'alice');
begin
  perform pg_temp.signup('frank', 'frank@example.com', jsonb_build_object('referral_code', v_code));
  assert public.record_referral_first_payment(pg_temp.pid('frank'), now(), 'cus_alice', 'fp_x', '{}') = 'rejected_self';
  assert (pg_temp.ref('frank')).status_reason = 'same_stripe_customer', 'same_stripe_customer';

  perform pg_temp.signup('gina', 'gina@example.com', jsonb_build_object('referral_code', v_code));
  assert (select referrer_stripe_customer_id from public.referral_awaiting_payment(pg_temp.pid('gina'))) = 'cus_alice',
    'webhook gets the referrer customer to list cards';
  assert public.record_referral_first_payment(pg_temp.pid('gina'), now(), 'cus_gina', 'fp_shared', array['fp_a', 'fp_shared']) = 'rejected_self';
  assert (pg_temp.ref('gina')).status_reason = 'same_card', 'same_card';

  -- A clean payment, recorded once.
  assert public.record_referral_first_payment(pg_temp.pid('bob'), now(), 'cus_bob', 'fp_bob', array['fp_a']) = 'paid';
  assert public.record_referral_first_payment(pg_temp.pid('bob'), now() + interval '30 days', 'cus_bob', 'fp_bob', '{}') is null,
    'later invoices are not a first payment';
  assert (pg_temp.ref('bob')).first_paid_at < now() + interval '1 day';
  raise notice 'PASS self-referral: same_stripe_customer, same_card; first payment recorded once';
end $$;

-- Duplicates --------------------------------------------------------------------------------
do $$
begin
  begin
    insert into public.referrals (code, referrer_kind, referrer_profile_id, referred_profile_id)
    values ((select code from codes where name = 'alice'), 'user', pg_temp.pid('alice'), pg_temp.pid('bob'));
    assert false, 'second referral for bob was accepted';
  exception when unique_violation then null;
  end;
  raise notice 'PASS one referral per referred person';
end $$;

-- 30-day rule, refunds, cancellations, empty amounts ---------------------------------------
do $$
declare v_code text := (select code from codes where name = 'alice');
begin
  update public.growth_settings set referral_reward_amounts = '{}' where id = 1;
  foreach v_code in array array['h1', 'h2', 'h3', 'h4', 'h5'] loop
    perform pg_temp.signup(v_code, v_code || '@example.com', jsonb_build_object('referral_code', (select code from codes where name = 'alice')));
  end loop;
  perform public.record_referral_first_payment(pg_temp.pid('h1'), now() - interval '31 days', 'cus_h1', null, null);
  perform public.record_referral_first_payment(pg_temp.pid('h2'), now() - interval '10 days', 'cus_h2', null, null);
  perform public.record_referral_first_payment(pg_temp.pid('h3'), now() - interval '31 days', 'cus_h3', null, null);
  perform public.record_referral_first_payment(pg_temp.pid('h4'), now() - interval '40 days', 'cus_h4', null, null);
  perform public.record_referral_first_payment(pg_temp.pid('h5'), now() - interval '40 days', 'cus_h5', null, null);
  update public.profiles set stripe_customer_id = 'cus_' || u.name from u where u.profile_id = profiles.id and u.name like 'h_';

  perform public.record_referral_refund('cus_h3', now() - interval '5 days');
  perform public.record_referral_cancellation(pg_temp.pid('h4'), now() - interval '20 days');  -- 20 days after paying
  perform public.record_referral_cancellation(pg_temp.pid('h5'), now() - interval '5 days');   -- 35 days after paying

  -- No amount set: nothing becomes payable.
  perform public.refresh_referral_eligibility();
  assert (pg_temp.ref('h1')).status = 'paid', 'no amount: h1 stays paid';
  assert (public.admin_referral_queue() ->> 'waiting_for_amount')::int >= 2, 'waiting_for_amount counts h1 and h5';
  begin
    perform public.decide_referral_reward((pg_temp.ref('h1')).id, pg_temp.pid('admin'), 'approved');
    assert false, 'approved with no amount';
  exception when sqlstate 'P0002' then null;
  end;
  assert not exists (select 1 from public.referral_rewards where referred_profile_id in (select profile_id from u)),
    'no reward rows while amounts are empty';

  update public.growth_settings set referral_reward_amounts = '{"user": 2500}' where id = 1;
  perform public.refresh_referral_eligibility();
  assert (pg_temp.ref('h1')).status = 'eligible', '31 days, no refund: eligible';
  assert (pg_temp.ref('h2')).status = 'paid', '10 days: still waiting';
  assert (pg_temp.ref('h3')).status = 'void' and (pg_temp.ref('h3')).status_reason = 'refunded', 'refund voids';
  assert (pg_temp.ref('h4')).status = 'void' and (pg_temp.ref('h4')).status_reason = 'cancelled_within_30_days', 'early cancel voids';
  assert (pg_temp.ref('h5')).status = 'eligible', 'cancelled after 30 days still counts';
  assert (pg_temp.ref('h4')).cancelled_at is not null and (pg_temp.ref('h3')).refunded_at is not null;

  -- A refund after becoming eligible voids it too.
  perform public.record_referral_refund('cus_h5', now());
  perform public.refresh_referral_eligibility();
  assert (pg_temp.ref('h5')).status = 'void', 'refund after eligibility voids';

  -- Amount removed again: eligible goes back to waiting.
  update public.growth_settings set referral_reward_amounts = '{}' where id = 1;
  perform public.refresh_referral_eligibility();
  assert (pg_temp.ref('h1')).status = 'paid', 'amount removed: back to paid';
  update public.growth_settings set referral_reward_amounts = '{"user": 2500, "ambassador": 5000}' where id = 1;
  perform public.refresh_referral_eligibility();
  raise notice 'PASS 30-day rule, refund, cancellation, nothing payable without an amount';
end $$;

-- Approvals: admins only, one reward per referred person -----------------------------------
do $$
declare v_reward public.referral_rewards;
begin
  begin
    perform public.decide_referral_reward((pg_temp.ref('h1')).id, pg_temp.pid('alice'), 'approved');
    assert false, 'non-admin approved';
  exception when insufficient_privilege then null;
  end;

  v_reward := public.decide_referral_reward((pg_temp.ref('h1')).id, pg_temp.pid('admin'), 'approved', 'ok');
  assert v_reward.amount_cents = 2500 and v_reward.decided_by = pg_temp.pid('admin') and v_reward.decided_at is not null;
  assert (pg_temp.ref('h1')).status = 'approved';

  begin
    perform public.decide_referral_reward((pg_temp.ref('h1')).id, pg_temp.pid('admin'), 'approved');
    assert false, 'approved twice';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    insert into public.referral_rewards (referral_id, referred_profile_id, decision, amount_cents, decided_by)
    values ((pg_temp.ref('h1')).id, pg_temp.pid('h1'), 'approved', 2500, pg_temp.pid('admin'));
    assert false, 'second reward row for h1';
  exception when unique_violation then null;
  end;
  begin
    -- Another referral's id paired with h1: the composite key refuses it.
    insert into public.referral_rewards (referral_id, referred_profile_id, decision, amount_cents, decided_by)
    values ((pg_temp.ref('h2')).id, pg_temp.pid('h1'), 'approved', 2500, pg_temp.pid('admin'));
    assert false, 'reward for h1 through another referral';
  exception when unique_violation or foreign_key_violation then null;
  end;
  raise notice 'PASS admin-only approval, records who/when/amount, one reward per referred person';
end $$;

-- Signed-in users and anon get nothing beyond their own functions.
set local role authenticated;
do $$
begin
  begin
    perform public.decide_referral_reward(gen_random_uuid(), gen_random_uuid(), 'approved');
    assert false, 'authenticated can call decide_referral_reward';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.decide_ambassador_application(gen_random_uuid(), gen_random_uuid(), 'approved');
    assert false, 'authenticated can call decide_ambassador_application';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.referrals;
    assert false, 'authenticated can read referrals';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.referral_rewards (referral_id, referred_profile_id, decision, amount_cents, decided_by)
    values (gen_random_uuid(), gen_random_uuid(), 'approved', 1, gen_random_uuid());
    assert false, 'authenticated can insert rewards';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS signed-in users cannot approve, read or write referral data';
end $$;
reset role;

-- Ambassadors -------------------------------------------------------------------------------
set local role anon;
do $$
declare v_id uuid;
begin
  v_id := public.submit_ambassador_application('Coach Kim', 'Coach.Kim@Example.com', 'career_coach', 1200,
                                               array['https://coachkim.example', ' '], 'I help new grads');
  assert public.submit_ambassador_application('Coach Kim', 'coach.kim+again@example.com', 'career_coach', null, null, null) = v_id,
    'a second pending application from the same person is not a new row';
  begin
    perform public.submit_ambassador_application('X', 'x@example.com', 'creator', null, array['javascript:alert(1)'], null);
    assert false, 'non-http link accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.submit_ambassador_application('X', 'x@example.com', 'influencer', null, null, null);
    assert false, 'unknown type accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.record_referral_click('NOPE2345');  -- allowed, records nothing for an unknown code
  end;
  raise notice 'PASS public application form (anon), dedupe, validation';
end $$;
reset role;

do $$
declare
  v_app uuid := (select id from public.ambassador_applications where email = 'coach.kim@example.com');
  v_code text;
  v_summary jsonb;
begin
  assert (select links from public.ambassador_applications where id = v_app) = array['https://coachkim.example'], 'blank links dropped';
  begin
    perform public.decide_ambassador_application(v_app, pg_temp.pid('alice'), 'approved');
    assert false, 'non-admin approved an ambassador';
  exception when insufficient_privilege then null;
  end;

  v_code := public.decide_ambassador_application(v_app, pg_temp.pid('admin'), 'approved', 'welcome');
  assert v_code ~ '^[A-HJKMNP-Z2-9]{8}$', 'approval returns a code';
  assert (select status from public.ambassador_applications where id = v_app) = 'approved';
  assert (select decided_by from public.ambassador_applications where id = v_app) = pg_temp.pid('admin');

  -- The code works: a signup through it is the ambassador's referral; a click is counted.
  perform public.record_referral_click(lower(v_code));
  perform pg_temp.signup('ivy', 'ivy@example.com', jsonb_build_object('referral_code', v_code));
  assert (pg_temp.ref('ivy')).referrer_kind = 'ambassador' and (pg_temp.ref('ivy')).referrer_ambassador_id is not null;
  perform pg_temp.signup('kim2', 'coach.kim+me@example.com', jsonb_build_object('referral_code', v_code));
  assert (pg_temp.ref('kim2')).status_reason = 'same_email', 'ambassador self-referral by email';

  -- Reject path.
  perform public.submit_ambassador_application('Spam', 'spam@example.com', 'creator', null, null, null);
  assert public.decide_ambassador_application(
    (select id from public.ambassador_applications where email = 'spam@example.com'), pg_temp.pid('admin'), 'rejected') is null;
  assert not exists (select 1 from public.ambassadors where email = 'spam@example.com');
  begin
    perform public.decide_ambassador_application(v_app, pg_temp.pid('admin'), 'approved');
    assert false, 'decided twice';
  exception when sqlstate 'P0002' then null;
  end;

  -- Change since the baseline snapshot.
  select jsonb_object_agg(k, (select jsonb_object_agg(m, (now_c -> k ->> m)::int - (base_c -> k ->> m)::int)
                              from jsonb_object_keys(now_c -> k) m where m <> 'reward_amount_set'))
  into v_summary
  from (select public.referral_dashboard_counts() as now_c, (select counts from baseline) as base_c) x,
       jsonb_object_keys(now_c) k;
  assert v_summary -> 'ambassador' = '{"clicks": 1, "signups": 1, "paid": 0, "cancelled": 0, "rejected_self": 1, "eligible": 0, "approved": 0}'::jsonb,
    format('ambassador counts %s', v_summary -> 'ambassador');
  -- Users: signups bob, h1-h5 (all paid; h4, h5 cancelled); rejected alice2, alice3, frank, gina.
  assert (v_summary -> 'user' ->> 'approved')::int = 1 and (v_summary -> 'user' ->> 'rejected_self')::int = 4
     and (v_summary -> 'user' ->> 'signups')::int = 6 and (v_summary -> 'user' ->> 'paid')::int = 6
     and (v_summary -> 'user' ->> 'cancelled')::int = 2,
    format('user counts %s', v_summary -> 'user');
  raise notice 'PASS ambassador approval creates a working code; rejection; dashboard counts';
end $$;

-- The ambassador signs in with the applied email: their page links and shows results.
select pg_temp.signup('kim', 'coach.kim@example.com');
select set_config('request.jwt.claims', json_build_object('sub', auth_id, 'role', 'authenticated')::text, true)
from u where name = 'kim';
set local role authenticated;
do $$
declare v jsonb := public.get_my_ambassador_summary();
begin
  assert v ->> 'name' = 'Coach Kim' and (v ->> 'signups')::int = 1 and (v ->> 'paid')::int = 0, format('summary %s', v);
  raise notice 'PASS ambassador page';
end $$;
reset role;
