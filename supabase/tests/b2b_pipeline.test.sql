-- Checks for 20261211120000_b2b_pipeline.sql. Rolled back:
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     -c 'begin' -f supabase/migrations/20261211120000_b2b_pipeline.sql \
--     -f supabase/tests/b2b_pipeline.test.sql -c 'rollback'
--
-- (Once the migration is applied locally, drop the migration -f.)

-- Name normalization: identical to the Python normalize_employer_name (outputs taken from it).
do $$
declare v record;
begin
  for v in select * from (values
    ('Workday, Inc.', 'workday'), ('Qualcomm Incorporated', 'qualcomm incorporated'),
    ('JPMorgan Chase & Co.', 'jpmorgan chase'), ('ServiceNow, Inc.', 'servicenow'),
    ('  Acme   Widgets LLC ', 'acme widgets'), ('Inc', ''), ('Co-op Foods Co', 'coop foods'),
    ('Café Ltd', 'café'), ('A_B Corp', 'a_b'), ('Citibank, N.A', 'citibank na'),
    ('Inc. Holdings Inc', 'inc holdings'), ('AT&T', 'att')) t(input, expected)
  loop
    assert public.normalize_employer_name(v.input) = v.expected,
      format('normalize_employer_name(%L) = %L, expected %L', v.input, public.normalize_employer_name(v.input), v.expected);
  end loop;
  raise notice 'PASS normalize_employer_name matches the Python normalizer';
end $$;

-- Test admin and a non-admin.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000b2a1', 'admin@b2b.test', now()),
  ('00000000-0000-4000-8000-00000000b2a2', 'user@b2b.test', now());
create temp table who as
select (select id from public.profiles where email = 'admin@b2b.test') as admin_id,
       (select id from public.profiles where email = 'user@b2b.test') as user_id;
insert into public.profile_roles (profile_id, role_id)
select (select admin_id from who), id from public.roles where name = 'admin';

create function pg_temp.lead(p_name text) returns public.institutional_leads language sql as $$
  select * from public.institutional_leads where organization_name = p_name $$;
create function pg_temp.events(p_name text) returns text language sql as $$
  select string_agg(coalesce(e.from_stage, '∅') || '>' || e.to_stage || '@' || e.source, ', ' order by e.id)
  from public.institutional_lead_stage_events e join public.institutional_leads l on l.id = e.lead_id
  where l.organization_name = p_name $$;

-- Stage transitions -------------------------------------------------------------------------
do $$
begin
  insert into public.institutional_leads (organization_name, category, source, status)
  values ('B2B Test U', 'university', 'test', 'new'), ('B2B Test Corp', 'employer', 'test', 'new');

  -- Legacy writers still only set status; the stage follows, forward only.
  update public.institutional_leads set status = 'contacted' where organization_name = 'B2B Test U' and status = 'new';
  assert (pg_temp.lead('B2B Test U')).stage = 'contacted';
  update public.institutional_leads set status = 'replied' where organization_name = 'B2B Test U' and status in ('new', 'contacted');
  assert (pg_temp.lead('B2B Test U')).stage = 'replied';
  update public.institutional_leads set status = 'bounced' where organization_name = 'B2B Test U';
  assert (pg_temp.lead('B2B Test U')).stage = 'replied', 'a bounce after a reply does not lose the deal';
  assert pg_temp.events('B2B Test U') = '∅>new@status:new, new>contacted@status:contacted, contacted>replied@status:replied',
    pg_temp.events('B2B Test U');

  update public.institutional_leads set status = 'bounced' where organization_name = 'B2B Test Corp';
  assert (pg_temp.lead('B2B Test Corp')).stage = 'lost' and (pg_temp.lead('B2B Test Corp')).lost_reason = 'unreachable'
     and (pg_temp.lead('B2B Test Corp')).status = 'bounced', 'bounce before a reply: lost, unreachable, status kept';
  raise notice 'PASS legacy statuses map onto stages (forward only)';
end $$;

do $$
declare v public.institutional_leads;
begin
  -- Admin moves: recorded with who, note and source; status mirrors the stage.
  v := public.set_institutional_lead_stage((pg_temp.lead('B2B Test U')).id, 'meeting', (select admin_id from who), null, 'call booked');
  assert v.stage = 'meeting' and v.status = 'meeting', 'status mirrors stage';
  assert (select changed_by = (select admin_id from who) and note = 'call booked' and source = 'admin'
          from public.institutional_lead_stage_events where lead_id = v.id order by id desc limit 1), 'event records who and note';
  perform public.set_institutional_lead_stage(v.id, 'proposal_sent', (select admin_id from who));
  perform public.set_institutional_lead_stage(v.id, 'negotiating', (select admin_id from who));
  perform public.set_institutional_lead_stage(v.id, 'won', (select admin_id from who));

  -- Terminal stages ignore legacy writers.
  update public.institutional_leads set status = 'contacted' where id = v.id;
  assert (pg_temp.lead('B2B Test U')).stage = 'won', 'won is not moved by a legacy status';

  -- Lost needs a reason, and only lost has one.
  begin
    perform public.set_institutional_lead_stage(v.id, 'lost', (select admin_id from who));
    assert false, 'lost without a reason';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.set_institutional_lead_stage(v.id, 'meeting', (select admin_id from who), 'no_budget');
    assert false, 'reason without lost';
  exception when sqlstate '22023' then null;
  end;
  v := public.set_institutional_lead_stage(v.id, 'lost', (select admin_id from who), 'no_budget');
  assert v.lost_reason = 'no_budget' and v.status = 'lost';
  -- Correcting a mistake: back to negotiating clears the reason.
  v := public.set_institutional_lead_stage(v.id, 'negotiating', (select admin_id from who));
  assert v.lost_reason is null and v.stage = 'negotiating';
  begin
    update public.institutional_leads set stage = 'lost', status = 'negotiating' where id = v.id;
    assert false, 'lost without a reason via a direct write';
  exception when check_violation then null;
  end;

  -- Non-admins can't move stages; unknown stages are refused.
  begin
    perform public.set_institutional_lead_stage(v.id, 'won', (select user_id from who));
    assert false, 'non-admin moved a stage';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_institutional_lead_stage(v.id, 'closed', (select admin_id from who));
    assert false, 'unknown stage';
  exception when sqlstate '22023' then null;
  end;

  -- Moving a 'new' lead on takes it out of the outbound sender's status = 'new' pool.
  perform public.set_institutional_lead_stage((pg_temp.lead('B2B Test Corp')).id, 'researched', (select admin_id from who));
  assert (pg_temp.lead('B2B Test Corp')).status = 'researched' and (pg_temp.lead('B2B Test Corp')).lost_reason is null;
  raise notice 'PASS admin stage changes: who/when/note, lost reason, terminal stages, status mirror';
end $$;

set local role authenticated;
do $$
begin
  begin
    perform public.set_institutional_lead_stage(gen_random_uuid(), 'won', gen_random_uuid());
    assert false, 'authenticated can call set_institutional_lead_stage';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.institutional_lead_stage_events;
    assert false, 'authenticated can read stage events';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS signed-in users cannot move stages or read the log';
end $$;
reset role;

-- Sponsor evidence -------------------------------------------------------------------------
do $$
declare
  v_acme uuid; v_umbrella uuid; v_a uuid; v_b uuid; v public.institutional_leads;
begin
  insert into public.employers (canonical_name, normalized_name) values ('Acme Widgets, Inc.', 'acme widgets') returning id into v_acme;
  insert into public.employers (canonical_name, normalized_name, excluded_from_scoring) values ('State Umbrella', 'state umbrella', true) returning id into v_umbrella;
  insert into public.employers (canonical_name, normalized_name) values ('Twin One', 'twin one') returning id into v_a;
  insert into public.employers (canonical_name, normalized_name) values ('Twin Two', 'twin two') returning id into v_b;
  -- An alias that points at two employers is ambiguous: never matched.
  insert into public.employer_name_aliases (employer_id, raw_name, normalized_name, source) values
    (v_acme, 'ACME WIDGETS HOLDINGS LLC', 'acme widgets holdings', 'dol_lca'),
    (v_a, 'Twins Group', 'twins group', 'dol_lca'), (v_b, 'Twins Group Inc', 'twins group', 'dol_lca');

  -- Acme: 12 certified filings this year (2 roles), 2 withdrawn, 5 certified but 3 years old.
  insert into public.lca_filings (case_number, employer_id, employer_name_raw, case_status, received_date, soc_title, total_worker_positions, fiscal_year, source_file)
  select 'B2B-' || g, v_acme, 'Acme Widgets, Inc.',
         case when g <= 12 then 'Certified' when g <= 14 then 'Withdrawn' else 'Certified' end,
         case when g <= 14 then current_date - 30 else current_date - interval '3 years' end,
         case when g <= 8 then 'Software Developers' else 'Data Scientists' end, 1, 2026, 'test'
  from generate_series(1, 19) g;
  insert into public.lca_filings (case_number, employer_id, employer_name_raw, case_status, received_date, fiscal_year, source_file)
  select 'B2B-U' || g, v_umbrella, 'State Umbrella', 'Certified', current_date - 10, 2026, 'test' from generate_series(1, 60) g;

  insert into public.institutional_leads (organization_name, category, source, opportunity_score) values
    ('Acme Widgets LLC', 'employer', 'warn', 70),
    ('ACME WIDGETS HOLDINGS LLC', 'employer', 'warn', 40),
    ('State Umbrella', 'employer', 'warn', 50),
    ('Twins Group', 'employer', 'warn', 50),
    ('Nobody Sponsors Co', 'employer', 'warn', 50),
    ('Acme Widgets', 'university', 'test', 50);

  perform public.refresh_warn_sponsor_evidence();

  v := pg_temp.lead('Acme Widgets LLC');
  assert v.sponsor_employer_id = v_acme and v.sponsor_evidence ->> 'matched_on' = 'employer_name';
  assert (v.sponsor_evidence ->> 'lca_filings_2y')::int = 14 and (v.sponsor_evidence ->> 'certified_2y')::int = 12
     and (v.sponsor_evidence ->> 'positions_2y')::int = 12, format('counts %s', v.sponsor_evidence);
  assert v.sponsor_evidence -> 'top_roles' = '[{"role": "Software Developers", "filings": 8}, {"role": "Data Scientists", "filings": 4}]'::jsonb,
    format('top roles %s', v.sponsor_evidence -> 'top_roles');
  assert (v.sponsor_evidence ->> 'real_sponsor')::boolean and v.sponsor_score_boost = 15;
  assert v.opportunity_score = 85 and v.opportunity_score_base = 70, 'boosted on top of the base';
  -- Employer-level facts only: nothing about the laid-off workers.
  assert (select array_agg(k order by k) from jsonb_object_keys(v.sponsor_evidence) k) =
    array['as_of', 'certified_2y', 'employer_name', 'latest_filing', 'lca_filings_2y', 'matched_on', 'positions_2y',
          'real_sponsor', 'sponsorship_score', 'top_roles'], 'evidence keys';

  assert (pg_temp.lead('ACME WIDGETS HOLDINGS LLC')).sponsor_evidence ->> 'matched_on' = 'alias';
  assert (pg_temp.lead('ACME WIDGETS HOLDINGS LLC')).opportunity_score = 55;
  assert (pg_temp.lead('State Umbrella')).sponsor_evidence is null, 'umbrella filers are not matched';
  assert (pg_temp.lead('Twins Group')).sponsor_evidence is null, 'ambiguous alias is not matched';
  assert (pg_temp.lead('Nobody Sponsors Co')).sponsor_evidence is null
     and (pg_temp.lead('Nobody Sponsors Co')).opportunity_score = 50;
  assert (pg_temp.lead('Acme Widgets')).sponsor_evidence is null, 'only WARN leads';

  -- Re-runs don't stack; a connector rewrite is the new base and keeps the boost.
  perform public.refresh_warn_sponsor_evidence();
  assert (pg_temp.lead('Acme Widgets LLC')).opportunity_score = 85, 'refresh is idempotent';
  update public.institutional_leads set opportunity_score = 90 where organization_name = 'Acme Widgets LLC';
  assert (pg_temp.lead('Acme Widgets LLC')).opportunity_score = 100 and (pg_temp.lead('Acme Widgets LLC')).opportunity_score_base = 90;
  update public.institutional_leads set opportunity_score = 60 where organization_name = 'Acme Widgets LLC';
  assert (pg_temp.lead('Acme Widgets LLC')).opportunity_score = 75;

  assert (public.institutional_pipeline_counts() ->> 'real_sponsor_warn_leads')::int >= 2, 'Acme and its alias lead';

  -- Filings ageing out drop the boost back to the base.
  delete from public.lca_filings where employer_id = v_acme and case_number <> 'B2B-1';
  perform public.refresh_warn_sponsor_evidence();
  v := pg_temp.lead('Acme Widgets LLC');
  assert not (v.sponsor_evidence ->> 'real_sponsor')::boolean and v.sponsor_score_boost = 0 and v.opportunity_score = 60,
    'below 3 certified filings: evidence kept, no boost';

  raise notice 'PASS WARN sponsor evidence: name/alias match, umbrella + ambiguous skipped, boost on base, idempotent';
end $$;

-- Counts.
do $$
declare v jsonb := public.institutional_pipeline_counts();
begin
  assert v ? 'by_stage' and v ? 'lost_by_reason' and v ? 'proposals_sent' and v ? 'won_seats', format('counts %s', v);
  assert (v ->> 'proposals_sent')::int >= 1, 'B2B Test U went through proposal_sent';
  raise notice 'PASS pipeline counts';
end $$;
