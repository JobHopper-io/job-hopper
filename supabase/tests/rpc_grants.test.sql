-- Checks for 20261211130000_rpc_grants_and_apollo_reset.sql. Rolled back:
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     -c 'begin' -f supabase/migrations/20261211130000_rpc_grants_and_apollo_reset.sql \
--     -f supabase/tests/rpc_grants.test.sql -c 'rollback'
--
-- The reset through PostgREST (where safeupdate is loaded) is covered by
-- supabase/tests/apollo_reset_rest.test.sh against the local API.

create temp table revoked_fns (sig text) on commit drop;
insert into revoked_fns
select f from unnest(array[
  'public.handle_new_user()',
  'public.create_user_profile(uuid, text, text, text, text)',
  'public.create_user_profile_and_organization(uuid, text, text, text, text, text, text)',
  'public.enable_premium_addon(uuid, text)',
  'public.try_consume_apollo_credits(text, integer)',
  'public.refund_apollo_credits(text, integer)',
  'public.reset_apollo_limits_usage()',
  'public.claim_premium_insights_for_addon(uuid, uuid, integer)',
  'public.redeem_freemium_premium_insights(uuid, uuid)',
  'public.refund_freemium_premium_insights(uuid, uuid)',
  'public.refund_daily_premium_insights(uuid)',
  'public.redeem_freemium_resume_advice(uuid, uuid, uuid)',
  'public.redeem_daily_resume_advice(uuid, uuid, uuid, integer)',
  'public.refund_daily_resume_advice(uuid)',
  'public.try_consume_freemium_job_search(uuid)',
  'public.try_consume_interview_question(uuid, integer)',
  'public.bump_employer_daily_search_count(uuid, integer)',
  'public.bump_employer_daily_reveal_count(uuid, integer)',
  'public.increment_seo_page_view(text)'
]) f
where to_regprocedure(f) is not null;
grant select on revoked_fns to anon, authenticated;

-- 1. Privileges: revoked functions are closed to anon and authenticated, open to service_role.
do $$
declare
  r record;
begin
  assert (select count(*) from revoked_fns) >= 16, 'the revoked functions exist';
  for r in select sig from revoked_fns loop
    assert not has_function_privilege('anon', r.sig, 'execute'), 'anon can execute ' || r.sig;
    assert not has_function_privilege('authenticated', r.sig, 'execute'), 'authenticated can execute ' || r.sig;
    assert has_function_privilege('service_role', r.sig, 'execute'), 'service_role lost ' || r.sig;
  end loop;

  assert not has_function_privilege('anon', 'public.current_user_has_role(text)', 'execute'), 'anon: current_user_has_role';
  assert has_function_privilege('authenticated', 'public.current_user_has_role(text)', 'execute');
  assert has_function_privilege('service_role', 'public.current_user_has_role(text)', 'execute');
  assert has_function_privilege('anon', 'public.check_phone_available(text)', 'execute'), 'sign-up form needs it';
  assert has_function_privilege('authenticated', 'public.check_phone_available(text)', 'execute');
  raise notice 'PASS privileges: % revoked, current_user_has_role authenticated only, check_phone_available public', (select count(*) from revoked_fns);
end $$;

-- 2. Calls actually fail for anon and a signed-in user (as PostgREST would run them).
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-4000-8000-00000000a11c', 'grants@rpc.test', '{"first_name":"Grants"}');

set local role anon;
do $$
declare
  r record;
  denied int := 0;
begin
  for r in select sig from revoked_fns loop
    begin
      -- Arguments are irrelevant: the privilege check happens before the call.
      execute format('select %s(%s)', split_part(r.sig, '(', 1),
        (select coalesce(string_agg('null', ', '), '') from unnest(string_to_array(nullif(rtrim(split_part(r.sig, '(', 2), ')'), ''), ',')) x));
      raise exception 'anon could call %', r.sig;
    exception when insufficient_privilege then
      denied := denied + 1;
    end;
  end loop;
  begin
    perform public.current_user_has_role('admin');
    raise exception 'anon could call current_user_has_role';
  exception when insufficient_privilege then null;
  end;
  assert public.check_phone_available('5550000000') is not null, 'anon can still check a phone at sign-up';
  raise notice 'PASS anon: % revoked calls refused, current_user_has_role refused, check_phone_available works', denied;
end $$;
reset role;

set local role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true); end $$;
do $$
declare
  r record;
  denied int := 0;
begin
  for r in select sig from revoked_fns loop
    begin
      execute format('select %s(%s)', split_part(r.sig, '(', 1),
        (select coalesce(string_agg('null', ', '), '') from unnest(string_to_array(nullif(rtrim(split_part(r.sig, '(', 2), ')'), ''), ',')) x));
      raise exception 'authenticated could call %', r.sig;
    exception when insufficient_privilege then
      denied := denied + 1;
    end;
  end loop;
  assert public.current_user_has_role('admin') = false, 'signed-in non-admin: role check works and says no';
  assert public.check_phone_available('5550000000') is not null;
  raise notice 'PASS signed-in user: % revoked calls refused, current_user_has_role and check_phone_available work', denied;
end $$;
reset role;

-- 3. The service role can still use the Apollo budget functions, and the reset works.
set local role service_role;
do $$
declare
  v_before int;
begin
  insert into public.apollo_limits (name, usage, credit_limit) values ('rpc_grants_test', 0, 10);
  assert (select ok from public.try_consume_apollo_credits('rpc_grants_test', 4)), 'consume';
  perform public.refund_apollo_credits('rpc_grants_test', 1);
  assert (select usage from public.apollo_limits where name = 'rpc_grants_test') = 3, 'consume 4, refund 1';
  perform public.reset_apollo_limits_usage();
  assert not exists (select 1 from public.apollo_limits where usage <> 0), 'every counter reset';
  perform public.reset_apollo_limits_usage();
  raise notice 'PASS service_role: consume, refund and reset (idempotent) work';
end $$;
reset role;

-- 4. New functions in public are no longer executable by anon/authenticated by default.
create function public.rpc_grants_default_probe() returns int language sql as 'select 1';
do $$
begin
  assert not has_function_privilege('anon', 'public.rpc_grants_default_probe()', 'execute'), 'anon gets new functions';
  assert not has_function_privilege('authenticated', 'public.rpc_grants_default_probe()', 'execute'), 'authenticated gets new functions';
  assert has_function_privilege('service_role', 'public.rpc_grants_default_probe()', 'execute'), 'service_role keeps new functions';
  raise notice 'PASS default privileges: new functions need an explicit grant for anon/authenticated';
end $$;
