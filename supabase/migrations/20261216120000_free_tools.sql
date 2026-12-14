-- Growth day 10: free public tools (same setup as the Resume Reality Check: per-IP and
-- per-email limits, summary first, full result behind an email gate, optional unticked
-- marketing opt-in). Edge function free-tools.
--
--   free_tool_runs     one row per run of /interview-check, /job-search-check or
--                      /jd-decoder: rate-limit key (hashed IP), status, the result, and the
--                      email once captured. The pasted answers / job description are not
--                      stored. Service role only.
--   free_tool_counts() per-tool funnel for /admin/growth-dashboard.

create table public.free_tool_runs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  tool text not null check (tool in ('interview_check', 'health_check', 'jd_decoder')),
  -- sha256 of the client IP. The IP itself is never stored.
  ip_hash text not null,
  status text not null default 'started' check (status in ('started', 'complete', 'failed')),
  -- interview_check: { role, questions[] } between start and submit.
  context jsonb,
  result jsonb,
  completed_at timestamptz,
  email_normalized text check (email_normalized is null or email_normalized = public.normalize_email(email_normalized)),
  email_captured_at timestamptz,
  marketing_consent boolean not null default false,
  utm_source text,
  utm_campaign text
);
create index free_tool_runs_ip_idx on public.free_tool_runs (tool, ip_hash, created_at);
create index free_tool_runs_email_idx on public.free_tool_runs (email_normalized, email_captured_at);

alter table public.free_tool_runs enable row level security;
revoke all on table public.free_tool_runs from anon, authenticated;
grant select, insert, update on table public.free_tool_runs to service_role;

-- Per tool: started / completed / emails captured, then signups (utm_source = the tool, or
-- the same email as a captured run of that tool) and how many of those have an active
-- subscription now (same rules as resume_check_counts()).
create or replace function public.free_tool_counts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with tools(tool) as (values ('interview_check'), ('health_check'), ('jd_decoder')),
  signups as (
    select t.tool, p.id as profile_id
    from tools t
    join public.profiles p
      on p.utm_source = t.tool
      or public.normalize_email(p.email) in (
        select r.email_normalized from public.free_tool_runs r where r.tool = t.tool and r.email_normalized is not null)
  )
  select jsonb_object_agg(t.tool, jsonb_build_object(
    'started', (select count(*) from public.free_tool_runs r where r.tool = t.tool),
    'completed', (select count(*) from public.free_tool_runs r where r.tool = t.tool and r.status = 'complete'),
    'emails', (select count(distinct r.email_normalized) from public.free_tool_runs r where r.tool = t.tool and r.email_normalized is not null),
    'marketing_opt_ins', (select count(distinct r.email_normalized) from public.free_tool_runs r where r.tool = t.tool and r.marketing_consent),
    'signups', (select count(*) from signups s where s.tool = t.tool),
    'paid', (select count(distinct s.profile_id) from signups s
             join public.subscriptions sub on sub.profile_id = s.profile_id and sub.status = 'active'
             where s.tool = t.tool)
  ))
  from tools t;
$$;

revoke execute on function public.free_tool_counts() from public, anon, authenticated;
grant execute on function public.free_tool_counts() to service_role;
