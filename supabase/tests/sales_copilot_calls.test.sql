-- Checks for 20261218120000_sales_copilot_calls.sql. Rolled back:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c begin \
--     -f supabase/migrations/20261218120000_sales_copilot_calls.sql \
--     -f supabase/tests/sales_copilot_calls.test.sql -c rollback
-- (drop the migration line when it's already applied locally)
do $$
declare
  v_prof uuid := gen_random_uuid();
  v_prosp uuid;
  v_linked uuid;
  v_lead uuid;
  v_call uuid;
  r jsonb;
  m record;
begin
  -- phone normalization + E.164 checks
  assert public.normalize_phone_e164('(512) 555-0142') = '+15125550142', 'US 10-digit';
  assert public.normalize_phone_e164('+44 20 7946 0958') = '+442079460958', 'international';
  assert public.normalize_phone_e164('12345') is null and public.normalize_phone_e164('+0123') is null, 'junk -> null';
  begin
    insert into public.prospects (kind, source, source_ref, phone) values ('job_seeker', 't', 'bad-phone', '512-555-0142');
    assert false, 'non-E.164 prospect phone accepted';
  exception when check_violation then null;
  end;
  raise notice 'PASS phone normalization and E.164 checks';

  -- matching: one person -> matched; prospect linked to the same profile -> the profile;
  -- two different people on one number -> ambiguous (no match)
  insert into public.profiles (id, email, first_name, last_name, phone_number) values (v_prof, 'calltest@example.com', 'Call', 'Test', '15125550101');
  insert into public.prospects (kind, source, source_ref, phone, profile_id) values ('job_seeker', 't', 'linked', '+15125550101', v_prof) returning id into v_linked;
  insert into public.prospects (kind, source, source_ref, phone) values ('job_seeker', 't', 'solo', '+15125550102') returning id into v_prosp;
  insert into public.institutional_leads (organization_name, source, category, phone) values ('Calltest U', 'test', 'university', '+15125550103') returning id into v_lead;
  insert into public.prospects (kind, source, source_ref, phone) values ('job_seeker', 't', 'dup', '+15125550103');

  select * into m from public.match_call_subject('512-555-0101');
  assert m.profile_id = v_prof and m.prospect_id is null, 'profile + its own prospect -> profile';
  select * into m from public.match_call_subject('+15125550102');
  assert m.prospect_id = v_prosp, 'single prospect';
  select * into m from public.match_call_subject('+15125550103');
  assert m is null or num_nonnulls(m.profile_id, m.prospect_id, m.institutional_lead_id) = 0, 'ambiguous -> none';
  select * into m from public.match_call_subject('+15125550199');
  assert num_nonnulls(m.profile_id, m.prospect_id, m.institutional_lead_id) = 0, 'unknown -> none';
  raise notice 'PASS match_call_subject (profile wins over its prospect, ambiguous and unknown unmatched)';

  -- upsert: insert matched + unmatched; re-read updates metadata, keeps admin choices
  r := public.upsert_ringcentral_calls(jsonb_build_array(
    jsonb_build_object('ringcentral_call_id', 'rc-t1', 'occurred_at', '2026-12-15T12:00:00Z', 'direction', 'outbound', 'duration_seconds', 57,
      'result', 'Call connected', 'status', 'completed', 'counterpart_phone', '+15125550102', 'has_recording', true,
      'recording_reference', 'rec1', 'recording_consent', false, 'consent_reason', 'outbound_announcement_off', 'transcript_status', 'no_consent'),
    jsonb_build_object('ringcentral_call_id', 'rc-t2', 'occurred_at', '2026-12-15T12:05:00Z', 'direction', 'inbound', 'duration_seconds', 12,
      'result', 'Missed', 'status', 'no_answer', 'counterpart_phone', '+15125550199', 'has_recording', false,
      'recording_consent', null, 'consent_reason', 'not_recorded', 'transcript_status', 'not_recorded')));
  assert r = '{"inserted": 2, "updated": 0, "unmatched": 1, "claimed": 0}'::jsonb, 'first upsert: ' || r::text;
  assert (select prospect_id from public.calls where ringcentral_call_id = 'rc-t1') = v_prosp, 'rc-t1 matched';

  select id into v_call from public.calls where ringcentral_call_id = 'rc-t2';
  update public.calls set institutional_lead_id = v_lead, disposition = 'follow_up', transcript_status = 'manual_notes' where id = v_call;
  r := public.upsert_ringcentral_calls(jsonb_build_array(
    jsonb_build_object('ringcentral_call_id', 'rc-t2', 'occurred_at', '2026-12-15T12:05:00Z', 'direction', 'inbound', 'duration_seconds', 13,
      'result', 'Missed', 'status', 'no_answer', 'counterpart_phone', '+15125550199', 'has_recording', false,
      'recording_consent', null, 'consent_reason', 'not_recorded', 'transcript_status', 'not_recorded')));
  assert r = '{"inserted": 0, "updated": 1, "unmatched": 0, "claimed": 0}'::jsonb, 're-read: ' || r::text;
  assert (select duration_seconds = 13 and institutional_lead_id = v_lead and disposition = 'follow_up' and transcript_status = 'manual_notes'
          from public.calls where id = v_call), 're-read must keep triage assignment, disposition and manual notes';
  raise notice 'PASS upsert_ringcentral_calls (insert, triage, re-read keeps admin choices)';

  -- constraints: manual call needs exactly one subject; never two subjects
  begin
    insert into public.calls (source) values ('manual');
    assert false, 'manual call without a subject accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.calls (source, prospect_id, institutional_lead_id) values ('manual', v_prosp, v_lead);
    assert false, 'two subjects accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.calls (source) values ('ringcentral');
    assert false, 'ringcentral call without an id accepted';
  exception when check_violation then null;
  end;
  raise notice 'PASS calls subject constraints';

  -- transcripts: 90-day default; purge removes only expired ones
  insert into public.call_transcripts (call_id, kind, body) values (v_call, 'manual_notes', 'notes');
  assert (select expires_at::date = (now() + interval '90 days')::date from public.call_transcripts where call_id = v_call), '90-day default';
  insert into public.call_transcripts (call_id, kind, body, expires_at)
  select id, 'manual_notes', 'old', now() - interval '1 minute' from public.calls where ringcentral_call_id = 'rc-t1';
  assert public.purge_expired_call_transcripts() = 1, 'purge count';
  assert (select count(*) from public.call_transcripts where call_id = v_call) = 1, 'unexpired kept';
  raise notice 'PASS call_transcripts 90-day expiry and purge';

  -- server-only functions
  assert not has_function_privilege('authenticated', 'public.upsert_ringcentral_calls(jsonb)', 'execute'), 'upsert exposed';
  assert not has_function_privilege('anon', 'public.match_call_subject(text)', 'execute'), 'match exposed';
  assert not has_table_privilege('authenticated', 'public.call_transcripts', 'select'), 'transcripts readable by authenticated';
  raise notice 'PASS server-only access';
end $$;
