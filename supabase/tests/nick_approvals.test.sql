-- Checks for 20261217120000 / 20261217120100 (Nick approvals 2026-12-14). Rolled back:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c begin \
--     -f supabase/migrations/20261217120000_accept_legacy_marketing_wordings.sql \
--     -f supabase/migrations/20261217120100_hn_prospects_legitimate_interest.sql \
--     -f supabase/tests/nick_approvals.test.sql -c rollback
do $$
declare
  pid uuid;
begin
  -- 1. legacy wordings count; pre-2026-03-05 signups (no row) and later revokes don't
  assert (select count(*) from public.accepted_marketing_wordings
          where wording_version in ('legacy_bundled_v0', 'legacy_bundled_v0_mar2026')) = 2, 'legacy wordings not accepted';
  insert into public.profiles (id, email, first_name, last_name) values (gen_random_uuid(), 'legacy.nick@example.com', 'Legacy', 'Test') returning id into pid;
  assert not coalesce(public.current_marketing_consent(pid), false), 'no consent row must stay not consented';
  insert into public.consent_records (profile_id, email_normalized, channel, purpose, granted, wording_version, source)
  values (pid, 'legacy.nick@example.com', 'email', 'marketing', true, 'legacy_bundled_v0_mar2026', 'test');
  assert public.current_marketing_consent(pid), 'March legacy grant should now count';
  insert into public.consent_records (profile_id, email_normalized, channel, purpose, granted, wording_version, source)
  values (pid, 'legacy.nick@example.com', 'email', 'marketing', false, null, 'test');
  assert not public.current_marketing_consent(pid), 'a later revoke must win';
  raise notice 'PASS legacy marketing wordings';

  -- 2. only US HN prospects at 'none' change (re-run the update on fresh rows)
  insert into public.prospects (kind, source, source_ref, email, country, consent_status) values
    ('job_seeker', 'hn_who_wants_to_be_hired', 't-us', 'us@example.com', ' us ', 'none'),
    ('job_seeker', 'hn_who_wants_to_be_hired', 't-ca', 'ca@example.com', 'CA', 'none'),
    ('job_seeker', 'hn_who_wants_to_be_hired', 't-null', 'nul@example.com', null, 'none'),
    ('job_seeker', 'hn_who_wants_to_be_hired', 't-out', 'out@example.com', 'US', 'opted_out'),
    ('job_seeker', 'other_source', 't-other', 'other@example.com', 'US', 'none');
  update public.prospects set consent_status = 'legitimate_interest'
  where source = 'hn_who_wants_to_be_hired' and upper(btrim(country)) = 'US' and consent_status = 'none';
  assert (select string_agg(source_ref || '=' || consent_status, ',' order by source_ref)
          from public.prospects where source_ref like 't-%')
    = 't-ca=none,t-null=none,t-other=none,t-out=opted_out,t-us=legitimate_interest',
    'unexpected consent statuses';
  assert (select eligible from public.prospect_send_eligibility v join public.prospects p on p.id = v.prospect_id where p.source_ref = 't-us'),
    'US HN prospect should be eligible';
  raise notice 'PASS HN legitimate interest (US only)';
end $$;
