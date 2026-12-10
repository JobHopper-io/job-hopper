-- Day 12: corporate inquiry form (employers and outplacement firms, /outplacement).
-- submit-partner-lead calls record_corporate_inquiry with the service role. It finds the
-- lead we already have for the company (same normalize_employer_name match as the WARN
-- sponsor evidence, employer and career_partner leads only) or creates one, and moves it
-- to 'replied': forward only, a lost lead is reopened, a won lead keeps its stage.
-- The inquirer becomes the lead's contact; a different earlier contact is kept in
-- signals.previous_contact. Every stage change is logged with source 'inquiry_form'.

create or replace function public.record_corporate_inquiry(
  p_company text,
  p_category text,
  p_name text,
  p_title text,
  p_email text,
  p_layoff_size integer,
  p_employee_count integer,
  p_timeline text
)
returns table (lead_id uuid, created boolean, from_stage text, to_stage text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_company text := btrim(p_company);
  v_key text := public.normalize_employer_name(p_company);
  v_lead public.institutional_leads%rowtype;
  v_inquiry jsonb;
  v_to text;
begin
  if v_company = '' or v_key = '' then
    raise exception 'company is required' using errcode = '22023';
  end if;
  if p_category not in ('employer', 'career_partner') then
    raise exception 'category must be employer or career_partner' using errcode = '22023';
  end if;
  if coalesce(btrim(p_email), '') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'a valid email is required' using errcode = '22023';
  end if;
  if p_timeline is not null and p_timeline not in ('now', '1_3_months', '3_6_months', 'exploring') then
    raise exception 'unknown timeline %', p_timeline using errcode = '22023';
  end if;

  v_inquiry := jsonb_strip_nulls(jsonb_build_object(
    'submitted_at', now(),
    'role', nullif(btrim(p_title), ''),
    'layoff_size', p_layoff_size,
    'employee_count', p_employee_count,
    'timeline', p_timeline
  ));

  perform set_config('app.stage_source', 'inquiry_form', true);
  perform set_config('app.stage_note', 'Inquiry form', true);

  -- Open leads first, then the highest-scored, then the oldest.
  select l.* into v_lead
  from public.institutional_leads l
  where l.category in ('employer', 'career_partner')
    and public.normalize_employer_name(l.organization_name) = v_key
  order by (l.stage in ('won', 'lost')), l.opportunity_score desc nulls last, l.created_at
  limit 1
  for update;

  if not found then
    insert into public.institutional_leads (
      organization_name, category, source, status, contact_email, decision_maker_name, decision_maker_title,
      estimated_seats, signals
    ) values (
      v_company, p_category, 'landing_page_form', 'replied', lower(btrim(p_email)), nullif(btrim(p_name), ''),
      nullif(btrim(p_title), ''), p_layoff_size, jsonb_build_object('inquiry', v_inquiry)
    )
    returning * into v_lead;
    perform set_config('app.stage_source', '', true);
    perform set_config('app.stage_note', '', true);
    return query select v_lead.id, true, null::text, v_lead.stage;
    return;
  end if;

  v_to := case
    when v_lead.stage = 'lost' then 'replied'
    when public.institutional_stage_rank(v_lead.stage) < public.institutional_stage_rank('replied') then 'replied'
    else v_lead.stage
  end;

  update public.institutional_leads l
  set stage = v_to,
      contact_email = lower(btrim(p_email)),
      decision_maker_name = coalesce(nullif(btrim(p_name), ''), l.decision_maker_name),
      decision_maker_title = coalesce(nullif(btrim(p_title), ''), l.decision_maker_title),
      estimated_seats = coalesce(p_layoff_size, l.estimated_seats),
      signals = coalesce(l.signals, '{}'::jsonb)
        || jsonb_build_object('inquiry', v_inquiry)
        || case
             when l.contact_email is not null and l.contact_email <> lower(btrim(p_email)) then
               jsonb_build_object('previous_contact', jsonb_strip_nulls(jsonb_build_object(
                 'email', l.contact_email, 'name', l.decision_maker_name, 'title', l.decision_maker_title)))
             else '{}'::jsonb
           end
  where l.id = v_lead.id;

  perform set_config('app.stage_source', '', true);
  perform set_config('app.stage_note', '', true);
  return query select v_lead.id, false, v_lead.stage, v_to;
end;
$$;

revoke all on function public.record_corporate_inquiry(text, text, text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.record_corporate_inquiry(text, text, text, text, text, integer, integer, text) to service_role;
