-- record_corporate_inquiry (20261212120000_corporate_inquiry.sql). Run inside a transaction
-- after the b2b pipeline migration:
--   psql ... -c begin -f supabase/migrations/20261211120000_b2b_pipeline.sql \
--     -f supabase/migrations/20261212120000_corporate_inquiry.sql -f supabase/tests/corporate_inquiry.test.sql -c rollback

do $$
declare
  r record;
  v_lead public.institutional_leads%rowtype;
  v_id uuid;
begin
  -- New company: a lead is created at 'replied' with the inquiry and an event.
  select * into r from public.record_corporate_inquiry('Zyxw Test Logistics, Inc.', 'employer', 'Dana Park', 'VP People',
    ' Dana@ZyxwTest.example ', 450, 3000, '1_3_months');
  assert r.created and r.to_stage = 'replied' and r.from_stage is null, 'created at replied';
  select * into v_lead from public.institutional_leads where id = r.lead_id;
  assert v_lead.stage = 'replied' and v_lead.status = 'replied', 'stage and status';
  assert v_lead.source = 'landing_page_form' and v_lead.category = 'employer';
  assert v_lead.contact_email = 'dana@zyxwtest.example', 'email trimmed + lowercased';
  assert v_lead.estimated_seats = 450, 'layoff size is the seat estimate';
  assert v_lead.signals -> 'inquiry' ->> 'timeline' = '1_3_months' and (v_lead.signals -> 'inquiry' ->> 'employee_count')::int = 3000;
  assert (select count(*) from public.institutional_lead_stage_events e
          where e.lead_id = r.lead_id and e.to_stage = 'replied' and e.source = 'inquiry_form') = 1, 'logged as inquiry_form';

  -- Same company, different spelling: the same lead is updated, nothing new is created.
  select * into r from public.record_corporate_inquiry('ZYXW TEST LOGISTICS', 'employer', 'Lee Moss', 'HR Director',
    'lee@zyxwtest.example', null, null, 'now');
  assert not r.created and r.lead_id = v_lead.id and r.from_stage = 'replied' and r.to_stage = 'replied', 'matched by normalized name';
  select * into v_lead from public.institutional_leads where id = r.lead_id;
  assert v_lead.contact_email = 'lee@zyxwtest.example' and v_lead.decision_maker_name = 'Lee Moss', 'inquirer becomes the contact';
  assert v_lead.signals -> 'previous_contact' ->> 'email' = 'dana@zyxwtest.example', 'earlier contact kept';
  assert v_lead.estimated_seats = 450, 'missing layoff size leaves the estimate';
  assert (select count(*) from public.institutional_leads where public.normalize_employer_name(organization_name) = 'zyxw test logistics') = 1;
  assert (select count(*) from public.institutional_lead_stage_events where lead_id = v_lead.id) = 1, 'no stage change, no event';

  -- An existing WARN lead at 'researched' moves forward to 'replied'.
  insert into public.institutional_leads (organization_name, category, source, status, opportunity_score)
  values ('Qvtest Semiconductors LLC', 'employer', 'warn', 'researched', 80) returning id into v_id;
  select * into r from public.record_corporate_inquiry('Qvtest Semiconductors', 'employer', 'Ana', 'Talent lead',
    'ana@qvtest.example', 120, null, 'exploring');
  assert r.lead_id = v_id and r.from_stage = 'researched' and r.to_stage = 'replied', 'warn lead advanced';
  assert (select source from public.institutional_leads where id = v_id) = 'warn', 'source kept';

  -- Forward only: a lead in 'meeting' stays there; a won lead stays won.
  perform set_config('app.stage_source', 'test', true);
  update public.institutional_leads set stage = 'meeting' where id = v_id;
  select * into r from public.record_corporate_inquiry('Qvtest Semiconductors', 'employer', null, null, 'ana@qvtest.example', null, null, null);
  assert r.to_stage = 'meeting', 'never moved backwards';

  -- A lost lead (bounced) is reopened at 'replied' and loses its lost reason.
  insert into public.institutional_leads (organization_name, category, source, status)
  values ('Plmtest Outplacement Partners', 'career_partner', 'apollo_career_partner', 'bounced') returning id into v_id;
  assert (select stage from public.institutional_leads where id = v_id) = 'lost';
  select * into r from public.record_corporate_inquiry('Plmtest Outplacement Partners', 'career_partner', 'Sam', 'Managing Director',
    'sam@plmtest.example', null, 40, 'now');
  select * into v_lead from public.institutional_leads where id = v_id;
  assert r.from_stage = 'lost' and v_lead.stage = 'replied' and v_lead.lost_reason is null and v_lead.status = 'replied', 'lost reopened';

  -- University leads are never matched (only employer and career_partner).
  insert into public.institutional_leads (organization_name, category, source, status)
  values ('Wvtest Institute', 'university', 'college_scorecard', 'new') returning id into v_id;
  select * into r from public.record_corporate_inquiry('Wvtest Institute', 'employer', null, null, 'x@wvtest.example', null, null, null);
  assert r.created and r.lead_id <> v_id, 'university lead untouched; employer lead created';

  raise notice 'PASS corporate inquiry: create, match by normalized name, forward only, reopen lost, contact kept';
end $$;

do $$
begin
  begin
    perform public.record_corporate_inquiry('', 'employer', null, null, 'a@b.example', null, null, null);
    assert false, 'empty company accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.record_corporate_inquiry('Acme', 'university', null, null, 'a@b.example', null, null, null);
    assert false, 'university category accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.record_corporate_inquiry('Acme', 'employer', null, null, 'not-an-email', null, null, null);
    assert false, 'bad email accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.record_corporate_inquiry('Acme', 'employer', null, null, 'a@b.example', null, null, 'someday');
    assert false, 'bad timeline accepted';
  exception when sqlstate '22023' then null;
  end;
  raise notice 'PASS corporate inquiry validation';
end $$;

set local role authenticated;
do $$
begin
  perform public.record_corporate_inquiry('Acme', 'employer', null, null, 'a@b.example', null, null, null);
  assert false, 'authenticated could call record_corporate_inquiry';
exception when insufficient_privilege then
  raise notice 'PASS signed-in users cannot call record_corporate_inquiry';
end $$;
reset role;
