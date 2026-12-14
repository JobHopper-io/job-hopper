-- Checks for 20261218130000_call_queue.sql. Rolled back:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 -c begin \
--     -f supabase/migrations/20261218130000_call_queue.sql \
--     -f supabase/tests/call_queue.test.sql -c rollback
-- (drop the migration line when it's already applied locally)
do $$
declare
  v_prof uuid := gen_random_uuid();
  v_rep uuid := gen_random_uuid();
  v_prosp uuid;
  v_linked uuid;
  v_lead uuid;
  v_lead_new uuid;
  v_started uuid;
  v_call uuid;
  v_t timestamptz := now() - interval '1 hour';
  r jsonb;
  f record;
begin
  insert into public.profiles (id, email, first_name, last_name, phone_number) values
    (v_prof, 'queuetest@example.com', 'Queue', 'Test', '15125550201'),
    (v_rep, 'rep@example.com', 'Rita', 'Rep', null);
  insert into public.prospects (kind, source, source_ref, email, phone, consent_status, country, segments)
    values ('job_seeker', 't', 'q-solo', 'solo@example.com', '+15125550202', 'opted_in', 'US', '{recent_graduate}') returning id into v_prosp;
  insert into public.prospects (kind, source, source_ref, email, phone, consent_status, country, profile_id)
    values ('job_seeker', 't', 'q-linked', 'linked@example.com', '+15125550203', 'opted_in', 'US', v_prof) returning id into v_linked;
  insert into public.institutional_leads (organization_name, source, category, phone, stage, contact_email)
    values ('Queue U', 'test', 'university', '+15125550204', 'replied', 'dean@queue-u.example') returning id into v_lead;
  insert into public.institutional_leads (organization_name, source, category, phone, stage)
    values ('New U', 'test', 'employer', '+15125550205', 'new') returning id into v_lead_new;

  -- a queue-started call is claimed by its outbound RingCentral call (same number, within 30 min)
  insert into public.calls (source, prospect_id, status, direction, counterpart_phone, occurred_at)
    values ('queue', v_prosp, 'scheduled', 'outbound', '+15125550202', v_t) returning id into v_started;
  r := public.upsert_ringcentral_calls(jsonb_build_array(
    jsonb_build_object('ringcentral_call_id', 'rc-q-in', 'occurred_at', v_t + interval '2 minutes', 'direction', 'inbound', 'duration_seconds', 5,
      'result', 'Missed', 'status', 'no_answer', 'counterpart_phone', '+15125550202', 'has_recording', false,
      'recording_consent', null, 'consent_reason', 'not_recorded', 'transcript_status', 'not_recorded'),
    jsonb_build_object('ringcentral_call_id', 'rc-q-late', 'occurred_at', v_t - interval '40 minutes', 'direction', 'outbound', 'duration_seconds', 5,
      'result', 'No Answer', 'status', 'no_answer', 'counterpart_phone', '+15125550202', 'has_recording', false,
      'recording_consent', null, 'consent_reason', 'not_recorded', 'transcript_status', 'not_recorded'),
    jsonb_build_object('ringcentral_call_id', 'rc-q-out', 'occurred_at', v_t + interval '3 minutes', 'direction', 'outbound', 'duration_seconds', 300,
      'result', 'Call connected', 'status', 'completed', 'counterpart_phone', '+15125550202', 'has_recording', false,
      'recording_consent', null, 'consent_reason', 'not_recorded', 'transcript_status', 'not_recorded')));
  assert r = '{"inserted": 2, "updated": 0, "unmatched": 0, "claimed": 1}'::jsonb, 'claim upsert: ' || r::text;
  assert (select ringcentral_call_id = 'rc-q-out' and source = 'queue' and status = 'completed' and prospect_id = v_prosp
          and duration_seconds = 300 from public.calls where id = v_started), 'started call claimed by the outbound call';
  assert (select count(*) from public.calls where prospect_id = v_prosp) = 3, 'inbound and out-of-window calls added as their own rows';
  raise notice 'PASS queue-started call claimed by RingCentral (outbound, within 30 min only)';

  begin
    insert into public.calls (source, status) values ('queue', 'scheduled');
    assert false, 'queue call without a subject accepted';
  exception when check_violation then null;
  end;
  raise notice 'PASS queue call needs a subject';

  -- facts
  select * into f from public.call_queue_facts() where subject_id = v_prosp;
  assert f.subject_kind = 'prospect' and f.audience = 'recent_grad' and f.ineligible_reason is null, 'prospect row: ' || row_to_json(f)::text;
  assert f.attempts_14d = 2, 'outbound attempts in 14 days (inbound not counted): ' || f.attempts_14d;
  assert f.last_attempt_at = v_t + interval '3 minutes', 'last attempt';
  assert not f.permanent_stop and not f.suppressed and not f.do_not_contact, 'no stops yet';

  insert into public.call_extractions (call_id, next_steps, promised_follow_up) values (v_started, '{Send the resume checklist}', 'Email by Friday');
  insert into public.objections (call_id, category, source) values (v_started, 'price', 'call');
  select * into f from public.call_queue_facts() where subject_id = v_prosp;
  assert f.follow_up_due and f.last_next_step = 'Send the resume checklist' and f.past_objections = '{price}', 'extraction facts: ' || row_to_json(f)::text;

  -- not_interested on the linked prospect stops the profile too (and vice versa)
  insert into public.calls (source, prospect_id, status, direction, occurred_at, disposition)
    values ('manual', v_linked, 'completed', 'outbound', now() - interval '20 days', 'not_interested');
  assert (select permanent_stop from public.call_queue_facts() where subject_id = v_linked), 'prospect stopped';

  insert into public.suppressed_emails (email_normalized, scope, reason, source) values ('solo@example.com', 'marketing', 'manual', 'test');
  assert (select suppressed from public.call_queue_facts() where subject_id = v_prosp), 'suppressed flag';

  assert exists (select 1 from public.call_queue_facts() where subject_id = v_lead and audience = 'university' and lead_stage = 'replied'), 'replied lead in';
  assert not exists (select 1 from public.call_queue_facts() where subject_id = v_lead_new), 'new-stage lead out';
  raise notice 'PASS call_queue_facts (attempts, last attempt, follow-up, objections, linked stop, suppression, lead stages)';

  -- funnel: lead call -> meeting in 3 days -> won in 20 days; profile call -> paid in 10 days;
  -- a second profile call whose only checkout is 40 days later counts as a call, not paid
  insert into public.calls (source, institutional_lead_id, status, direction, occurred_at, logged_by)
    values ('manual', v_lead, 'completed', 'outbound', now() - interval '25 days', v_rep) returning id into v_call;
  insert into public.objections (call_id, category, source) values (v_call, 'not_ready', 'call'), (v_call, 'price', 'call');
  insert into public.institutional_lead_stage_events (lead_id, from_stage, to_stage, source, created_at) values
    (v_lead, 'replied', 'meeting', 'test', now() - interval '22 days'),
    (v_lead, 'meeting', 'won', 'test', now() - interval '5 days');
  insert into public.calls (source, profile_id, status, direction, occurred_at, logged_by)
    values ('manual', v_prof, 'completed', 'outbound', now() - interval '60 days', v_rep);
  insert into public.checkout_attempts (profile_id, stripe_checkout_session_id, status, created_at, completed_at)
    values (v_prof, 'cs_test_queue', 'completed', now() - interval '50 days', now() - interval '50 days');
  insert into public.calls (source, profile_id, status, direction, occurred_at)
    values ('manual', v_prof, 'completed', 'outbound', now() - interval '100 days');

  r := public.call_funnel_counts();
  -- completed calls with a subject: rc-q-out (claimed), linked not_interested, lead, profile x2 = 5
  assert r -> 'totals' = '{"calls": 5, "meetings": 1, "paid": 2}'::jsonb, 'totals: ' || (r -> 'totals')::text;
  assert r -> 'by_rep' @> '[{"key": "Rita Rep", "calls": 2, "meetings": 1, "paid": 2}]'::jsonb, 'by_rep: ' || (r -> 'by_rep')::text;
  assert r -> 'by_audience' @> '[{"key": "university", "calls": 1, "meetings": 1, "paid": 1}, {"key": "job_seeker", "calls": 3, "meetings": 0, "paid": 1}]'::jsonb,
    'by_audience: ' || (r -> 'by_audience')::text;
  assert r -> 'by_objection' @> '[{"key": "price", "calls": 2, "meetings": 1, "paid": 1}, {"key": "not_ready", "calls": 1, "meetings": 1, "paid": 1}, {"key": "none", "calls": 3, "meetings": 0, "paid": 1}]'::jsonb,
    'by_objection: ' || (r -> 'by_objection')::text;
  raise notice 'PASS call_funnel_counts (14-day meeting, 30-day paid, by rep / audience / objection)';
end $$;
