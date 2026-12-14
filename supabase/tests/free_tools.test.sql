-- Day 10 free tools (20261216120000_free_tools.sql). Run inside a rolled-back transaction:
--   psql ... -c 'begin' -f supabase/migrations/20261216120000_free_tools.sql \
--     -f supabase/tests/free_tools.test.sql -c 'rollback'
do $$
declare
  v_auth uuid := gen_random_uuid();
  v_auth2 uuid := gen_random_uuid();
  v_profile uuid;
  c jsonb;
begin
  insert into public.free_tool_runs (tool, ip_hash, status, email_normalized, email_captured_at, marketing_consent) values
    ('interview_check', 'ip1', 'complete', 'ft.one@example.com', now(), true),
    ('interview_check', 'ip1', 'started', null, null, false),
    ('jd_decoder', 'ip2', 'failed', null, null, false),
    ('health_check', 'ip3', 'complete', 'ft.two@example.com', now(), false);

  -- signup by email match (interview_check) and by utm_source (jd_decoder), one of them paid
  insert into auth.users (id, email, email_confirmed_at) values (v_auth, 'FT.One@example.com', now());
  select id into v_profile from public.profiles where auth_user_id = v_auth;
  insert into public.subscriptions (profile_id, status, stripe_subscription_id) values (v_profile, 'active', 'sub_free_tools_test');
  insert into auth.users (id, email, email_confirmed_at) values (v_auth2, 'ft.three@example.com', now());
  update public.profiles set utm_source = 'jd_decoder' where auth_user_id = v_auth2;

  c := public.free_tool_counts();
  assert c -> 'interview_check' = '{"started": 2, "completed": 1, "emails": 1, "marketing_opt_ins": 1, "signups": 1, "paid": 1}'::jsonb, c::text;
  assert c -> 'jd_decoder' = '{"started": 1, "completed": 0, "emails": 0, "marketing_opt_ins": 0, "signups": 1, "paid": 0}'::jsonb, c::text;
  assert c -> 'health_check' = '{"started": 1, "completed": 1, "emails": 1, "marketing_opt_ins": 0, "signups": 0, "paid": 0}'::jsonb, c::text;
  raise notice 'PASS per-tool counts: %', c;

  begin
    insert into public.free_tool_runs (tool, ip_hash) values ('resume_check', 'ip4');
    raise exception 'unknown tool accepted';
  exception when check_violation then null;
  end;
  raise notice 'PASS tool list enforced';

  assert not has_table_privilege('anon', 'public.free_tool_runs', 'select'), 'runs are service only';
  assert not has_function_privilege('authenticated', 'public.free_tool_counts()', 'execute'), 'counts are service only';
  raise notice 'PASS grants';
end $$;
