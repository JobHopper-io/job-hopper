-- Resume advice refunds (20261212120000_resume_advice_refunds.sql). Local stack, rolled back:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 -q \
--     -c 'begin' -f supabase/migrations/20261212120000_resume_advice_refunds.sql \
--     -f supabase/tests/resume_advice_refunds.test.sql -c 'rollback'

insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-4000-8000-0000000ad71c', 'advice-refund-test@example.com',
        '{"first_name": "Ada", "last_name": "Test"}');

do $$
declare
  v_profile uuid;
  v_product uuid := (select id from public.products where key = 'per_job_resume_advice');
  v_job1 uuid := (select id from public.job_hopper_live order by id limit 1);
  v_job2 uuid := (select id from public.job_hopper_live order by id offset 1 limit 1);
  v_match1 uuid;
  v_match2 uuid;
  v_row record;
  v_rp uuid;
  v_used int;
  v_before timestamptz;
begin
  select id into v_profile from public.profiles where auth_user_id = '00000000-0000-4000-8000-0000000ad71c';
  if v_profile is null then
    insert into public.profiles (auth_user_id, first_name, last_name, email)
    values ('00000000-0000-4000-8000-0000000ad71c', 'Ada', 'Test', 'advice-refund-test@example.com')
    returning id into v_profile;
  end if;
  insert into public.job_matches (profile_id, job_id) values (v_profile, v_job1) returning id into v_match1;
  insert into public.job_matches (profile_id, job_id) values (v_profile, v_job2) returning id into v_match2;
  insert into public.freemium_usage (profile_id, selected_tier_key, job_searches_used, resume_advice_used, premium_insights_used)
  values (v_profile, 'entry_mid', 0, 0, 0)
  on conflict (profile_id) do update set resume_advice_used = 0;
  update public.freemium_settings set max_resume_advice = 1 where id = 1;

  -- Free credit: consumed, then given back on failure.
  select * into v_row from public.redeem_freemium_resume_advice(v_profile, v_match1, v_product);
  assert v_row.ok and v_row.resume_advice_used = 1, 'free redeem consumes a credit';
  v_rp := v_row.resume_product_id;
  assert (select freemium_credit_held from public.resume_products where id = v_rp), 'row holds the credit';

  -- Out of credits: a second job is refused.
  select * into v_row from public.redeem_freemium_resume_advice(v_profile, v_match2, v_product);
  assert not v_row.ok and v_row.err = 'quota_exceeded', 'cap enforced';

  -- A completed row is never refunded.
  update public.resume_products set status = 'complete' where id = v_rp;
  perform public.refund_resume_advice(v_rp);
  select resume_advice_used into v_used from public.freemium_usage where profile_id = v_profile;
  assert v_used = 1, 'complete row not refunded';

  -- Failure: refunded once (idempotent).
  update public.resume_products set status = 'failed' where id = v_rp;
  perform public.refund_resume_advice(v_rp);
  perform public.refund_resume_advice(v_rp);
  select resume_advice_used into v_used from public.freemium_usage where profile_id = v_profile;
  assert v_used = 0, format('failure refunded exactly once, used = %s', v_used);
  assert not (select freemium_credit_held from public.resume_products where id = v_rp), 'credit marker cleared';

  -- Retrying a refunded failure consumes a fresh credit and restarts the stale timer.
  update public.resume_products set requested_at = now() - interval '3 days' where id = v_rp;
  v_before := (select requested_at from public.resume_products where id = v_rp);
  select * into v_row from public.redeem_freemium_resume_advice(v_profile, v_match1, v_product);
  assert v_row.ok and v_row.resume_product_id = v_rp and v_row.resume_advice_used = 1, 'retry charges again';
  assert (select requested_at from public.resume_products where id = v_rp) > v_before, 'requested_at restarted';
  assert (select freemium_credit_held from public.resume_products where id = v_rp), 'retry holds the credit';

  -- A failure whose refund hasn't run yet is retried without a new charge.
  update public.resume_products set status = 'failed' where id = v_rp;
  select * into v_row from public.redeem_freemium_resume_advice(v_profile, v_match1, v_product);
  assert v_row.ok and v_row.resume_advice_used = 1, 'unrefunded failure retried for free';

  -- Daily credit: refunded on failure too.
  insert into public.resume_products (profile_id, product_id, job_match_id, status, daily_usage_date)
  values (v_profile, v_product, v_match2, 'failed', (now() at time zone 'utc')::date)
  returning id into v_rp;
  insert into public.resume_advice_daily_usage (profile_id, usage_date, count)
  values (v_profile, (now() at time zone 'utc')::date, 1);
  perform public.refund_resume_advice(v_rp);
  assert (select count from public.resume_advice_daily_usage
          where profile_id = v_profile and usage_date = (now() at time zone 'utc')::date) = 0, 'daily refunded';
  assert (select daily_usage_date from public.resume_products where id = v_rp) is null, 'daily stamp cleared';

  raise notice 'PASS resume advice refunds: free + daily refunded once on failure, never on complete; retries charge correctly; requested_at restarts';
end $$;

do $$
begin
  set local role authenticated;
  perform public.refund_resume_advice(gen_random_uuid());
  raise exception 'FAIL: authenticated can call refund_resume_advice';
exception when insufficient_privilege then
  raise notice 'PASS refund_resume_advice is service-role only';
end $$;
