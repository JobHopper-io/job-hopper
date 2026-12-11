-- Day 9 job alerts (20261215120100_job_alerts.sql). Run inside a rolled-back transaction:
--   psql ... -c 'begin' -f supabase/migrations/20261215120100_job_alerts.sql \
--     -f supabase/tests/job_alerts.test.sql -c 'rollback'
do $$
declare
  v_sub uuid;
  v_prospect uuid;
  v_job jsonb := '{"job_id":"00000000-0000-0000-0000-000000000001"}';
  v_auth uuid := gen_random_uuid();
  v_profile uuid;
  v_counts jsonb;
  v_rr_before jsonb := public.reverse_recruiting_funnel();
begin
  -- double opt-in: pending until confirmed; a confirm lifts an earlier marketing unsubscribe
  insert into public.job_alert_subscriptions (email_normalized, role, remote, experience_level, frequency, confirm_token_hash, confirm_sent_at, utm_source)
  values ('alerts.test@example.com', 'Data Analyst', true, 'entry_mid', 'daily', 'hash-1', now(), 'tiktok')
  returning id into v_sub;
  perform public.suppress_email('alerts.test@example.com', 'unsubscribe', 'marketing', 'test', null);
  -- the suppression above already flipped the pending row; reset it as a re-subscribe would
  update public.job_alert_subscriptions set status = 'pending', unsubscribed_at = null where id = v_sub;

  assert public.confirm_job_alert('hash-1', now() - interval '72 hours') = 'alerts.test@example.com', 'confirm returns the address';
  assert (select status from public.job_alert_subscriptions where id = v_sub) = 'active', 'confirm activates';
  assert public.confirm_job_alert('hash-1', now() - interval '72 hours') is null, 'a used token does not confirm twice';
  assert not exists (select 1 from public.suppressed_emails where email_normalized = 'alerts.test@example.com'),
    'confirm lifts the marketing unsubscribe';
  assert (select granted and wording_version = 'job_alerts_email_v1' and utm_source = 'tiktok'
          from public.consent_records where email_normalized = 'alerts.test@example.com' and purpose = 'job_alerts'
          order by id desc limit 1), 'job_alerts consent recorded';
  raise notice 'PASS confirm: active, single use, consent, suppression lifted';

  -- expired confirm link
  insert into public.job_alert_subscriptions (email_normalized, role, remote, experience_level, frequency, confirm_token_hash, confirm_sent_at)
  values ('late@example.com', 'Nurse', true, 'entry_mid', 'weekly', 'hash-2', now() - interval '4 days');
  assert public.confirm_job_alert('hash-2', now() - interval '72 hours') is null, 'expired link refused';
  raise notice 'PASS confirm: expired link refused';

  -- active needs confirmed_at
  begin
    insert into public.job_alert_subscriptions (email_normalized, role, remote, experience_level, frequency, status)
    values ('skip@example.com', 'Nurse', true, 'entry_mid', 'daily', 'active');
    raise exception 'active without confirmation was accepted';
  exception when check_violation then null;
  end;
  raise notice 'PASS active requires confirmed_at';

  -- alert snapshots live in prospect_shortlists: 3-8 jobs, exactly one owner
  insert into public.prospect_shortlists (job_alert_subscription_id, token, jobs, status)
  values (v_sub, repeat('a', 43), (select jsonb_agg(v_job) from generate_series(1, 8)), 'ready');
  begin
    insert into public.prospect_shortlists (job_alert_subscription_id, token, jobs, status)
    values (v_sub, repeat('b', 43), (select jsonb_agg(v_job) from generate_series(1, 9)), 'ready');
    raise exception '9 alert jobs accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.prospect_shortlists (token, jobs, status) values (repeat('c', 43), '[]', 'too_few');
    raise exception 'ownerless shortlist accepted';
  exception when check_violation then null;
  end;
  insert into public.prospects (kind, email, first_name, source) values ('job_seeker', 'p.alerts@example.com', 'P', 'manual') returning id into v_prospect;
  begin
    insert into public.prospect_shortlists (prospect_id, token, jobs, status)
    values (v_prospect, repeat('d', 43), (select jsonb_agg(v_job) from generate_series(1, 6)), 'ready');
    raise exception '6 prospect jobs accepted';
  exception when check_violation then null;
  end;
  insert into public.shortlist_events (shortlist_id, job_id, event)
  select id, '00000000-0000-0000-0000-000000000001', 'click' from public.prospect_shortlists where token = repeat('a', 43);
  assert public.reverse_recruiting_funnel() = v_rr_before, 'reverse recruiting counts ignore alerts';
  raise notice 'PASS shortlist reuse: 3-8 alert jobs, one owner, prospects still max 5, funnel unchanged';

  insert into public.job_alert_sent_jobs (subscription_id, job_id) values (v_sub, '00000000-0000-0000-0000-000000000001');
  begin
    insert into public.job_alert_sent_jobs (subscription_id, job_id) values (v_sub, '00000000-0000-0000-0000-000000000001');
    raise exception 'same job recorded twice';
  exception when unique_violation then null;
  end;
  raise notice 'PASS a job is recorded once per subscription';

  -- signup links the subscription by address; dashboard counts it
  insert into auth.users (id, email, email_confirmed_at) values (v_auth, 'Alerts.Test@example.com', now());
  select id into v_profile from public.profiles where auth_user_id = v_auth;
  assert (select profile_id from public.job_alert_subscriptions where id = v_sub) = v_profile, 'signup linked';
  v_counts := public.job_alert_dashboard_counts();
  assert (v_counts ->> 'signups')::int >= 1 and (v_counts ->> 'clicks')::int >= 1 and (v_counts ->> 'alerts_sent')::int >= 1, v_counts::text;
  raise notice 'PASS signup linked and counted: %', v_counts;

  -- unsubscribe (any marketing suppression) ends alerts and appends a job_alerts revoke
  perform public.apply_unsubscribe('alerts.test@example.com', 'marketing', null, 'job_alerts');
  assert (select status from public.job_alert_subscriptions where id = v_sub) = 'unsubscribed', 'unsubscribed';
  assert not (select granted from public.consent_records where email_normalized = 'alerts.test@example.com' and purpose = 'job_alerts'
              order by id desc limit 1), 'job_alerts revoke appended';
  assert exists (select 1 from public.suppressed_emails where email_normalized = 'alerts.test@example.com' and scope = 'marketing'),
    'suppression list written';
  raise notice 'PASS unsubscribe: suppression, status, revoke';

  assert not has_function_privilege('anon', 'public.confirm_job_alert(text, timestamptz)', 'execute'), 'anon cannot confirm';
  assert not has_function_privilege('authenticated', 'public.job_alert_dashboard_counts()', 'execute'), 'counts are service only';
  assert not has_table_privilege('anon', 'public.job_alert_subscriptions', 'select'), 'table is service only';
  raise notice 'PASS grants';
end $$;
