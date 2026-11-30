-- Hide closed jobs (fix/hide-closed-jobs).
--
--   1. job_vacancy_checks.host: ATS family of the apply link, for "closed by host".
--   2. job_is_closed(job_id): the one rule for "this job is closed".
--   3. vacancy_check_candidates(limit): what the check-job-vacancies run checks next.
--   4. growth_settings.hide_closed_jobs (off) + a restrictive RLS policy on job_matches,
--      so the feed and saved jobs (both read job_matches) skip closed jobs while it's on.
--      Nothing is deleted; turning the flag off brings every match back.
--   5. closed_job_ids_among(ids): for fetch-jobs-for-matching.
--   6. closed_jobs_report(): admin numbers; works while the flag is off.

-- 1 -------------------------------------------------------------------------------------

alter table public.job_vacancy_checks add column if not exists host text;

-- "Would be hidden" counts and tier lookups go from job to matches.
create index if not exists job_matches_job_id_idx on public.job_matches (job_id);

-- 2 -------------------------------------------------------------------------------------

-- Closed when the latest check that isn't 'unverified' says closed, and either
--   * it came from a definitive method (a platform API, or iCIMS/BambooHR gone/redirect), or
--   * it's a generic page check and another closed check at least 20 hours earlier has no
--     open/likely_open check after it (two generic closed results 20+ hours apart).
-- 'unverified' never counts either way: it neither closes nor reopens a job.
create or replace function public.job_is_closed(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  with known as (
    select status, method, checked_at
    from public.job_vacancy_checks
    where job_id = p_job_id and status <> 'unverified'
  ),
  latest as (
    select * from known order by checked_at desc limit 1
  ),
  last_open as (
    select max(checked_at) as at from known where status in ('open', 'likely_open')
  )
  select coalesce((
    select l.status = 'closed' and (
      l.method in ('greenhouse_api', 'lever_api', 'ashby_api', 'smartrecruiters_api',
                   'workable_api', 'workday_api', 'icims_page', 'bamboohr_page')
      or exists (
        select 1 from known k
        where k.status = 'closed'
          and k.checked_at <= l.checked_at - interval '20 hours'
          and k.checked_at > coalesce((select at from last_open), '-infinity'::timestamptz)
      )
    )
    from latest l
  ), false)
$$;

revoke execute on function public.job_is_closed(uuid) from public, anon, authenticated;
grant execute on function public.job_is_closed(uuid) to service_role;

-- 3 -------------------------------------------------------------------------------------

-- Up to p_limit jobs due a check, most important first:
--   tier 1  in job_matches of a profile with live access (paid, trial or seat)
--   tier 2  in anyone's job_matches created in the last 30 days
--   tier 3  any other job posted (or, undated, created) in the last 45 days
-- Within a tier: never checked first, then the oldest check.
-- Due: never checked; latest check 'closed' (a generic result waiting for its 20-hour
-- confirmation) at least 20 hours old; anything else at least 3 days old.
-- Never returns a job that job_is_closed() already says is closed.
-- ponytail: computes job_is_closed() for the whole pool every run; fine for ~10k recent
-- jobs, materialize a closed_at column if the pool grows by an order of magnitude.
create or replace function public.vacancy_check_candidates(p_limit integer)
returns table (job_id uuid, apply_link text, tier integer, last_checked_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with live as (
    select p.id from public.profiles p where public.profile_has_live_access(p.id)
  ),
  pool as (
    select m.job_id, 1 as tier from public.job_matches m where m.profile_id in (select id from live)
    union all
    select m.job_id, 2 from public.job_matches m where m.created_at >= now() - interval '30 days'
    union all
    select j.id, 3 from public.job_hopper_live j
    where coalesce(j.posted_date, j.created_at) >= now() - interval '45 days'
  ),
  best as (
    select pool.job_id, min(pool.tier) as tier from pool group by pool.job_id
  ),
  latest as (
    select distinct on (c.job_id) c.job_id, c.status, c.checked_at
    from public.job_vacancy_checks c
    join best b on b.job_id = c.job_id
    order by c.job_id, c.checked_at desc
  )
  select b.job_id, j.apply_link, b.tier, l.checked_at
  from best b
  join public.job_hopper_live j on j.id = b.job_id
  left join latest l on l.job_id = b.job_id
  where (
      l.checked_at is null
      or (l.status = 'closed' and l.checked_at <= now() - interval '20 hours')
      or (l.status <> 'closed' and l.checked_at <= now() - interval '3 days')
    )
    and not public.job_is_closed(b.job_id)
  order by b.tier, l.checked_at nulls first, b.job_id
  limit greatest(p_limit, 0)
$$;

revoke execute on function public.vacancy_check_candidates(integer) from public, anon, authenticated;
grant execute on function public.vacancy_check_candidates(integer) to service_role;

-- 4 -------------------------------------------------------------------------------------

alter table public.growth_settings
  add column if not exists hide_closed_jobs boolean not null default false;

-- Callable by authenticated only because the RLS policy below runs it as the reader.
-- The flag is read first, so with it off no check history is touched.
create or replace function public.job_hidden_as_closed(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when coalesce((select hide_closed_jobs from public.growth_settings where id = 1), false)
      then public.job_is_closed(p_job_id)
    else false
  end
$$;

revoke execute on function public.job_hidden_as_closed(uuid) from public, anon;
grant execute on function public.job_hidden_as_closed(uuid) to authenticated, service_role;

-- Restrictive: ANDed with "Users can view their job_matches rows". The service role
-- (matching, emails, admin functions) bypasses RLS and still sees every match.
drop policy if exists "Hide matches for closed jobs" on public.job_matches;
create policy "Hide matches for closed jobs" on public.job_matches
  as restrictive
  for select
  to authenticated
  using (not public.job_hidden_as_closed(job_id));

-- 5 -------------------------------------------------------------------------------------

-- The closed jobs among p_job_ids, as one array (no PostgREST row cap) (one page of matching candidates). Ignores the flag:
-- fetch-jobs-for-matching checks hide_closed_jobs before calling it.
create or replace function public.closed_job_ids_among(p_job_ids uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct id), '{}') from unnest(p_job_ids) as id where public.job_is_closed(id)
$$;

revoke execute on function public.closed_job_ids_among(uuid[]) from public, anon, authenticated;
grant execute on function public.closed_job_ids_among(uuid[]) to service_role;

-- 6 -------------------------------------------------------------------------------------

-- Per checked job, from its latest check: closed (job_is_closed), confirming (latest
-- non-unverified check is a generic closed still waiting for its second result), open
-- (open/likely_open), unverified (only unverified results, or the latest one is).
-- closed_by_host: closed jobs by the host of their latest check.
-- would_hide_users / _matches: distinct profiles / matches pointing at a closed job --
-- what the feed would lose with hide_closed_jobs on, counted whether it's on or not.
create or replace function public.closed_jobs_report()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with latest as (
    select distinct on (job_id) job_id, status, coalesce(host, 'unknown') as host
    from public.job_vacancy_checks
    order by job_id, checked_at desc
  ),
  judged as (
    select l.*, public.job_is_closed(l.job_id) as closed from latest l
  ),
  closed as (select job_id, host from judged where closed)
  select jsonb_build_object(
    'checked', (select count(*) from judged),
    'open', (select count(*) from judged where not closed and status in ('open', 'likely_open')),
    'confirming', (select count(*) from judged where not closed and status = 'closed'),
    'unverified', (select count(*) from judged where not closed and status = 'unverified'),
    'closed', (select count(*) from closed),
    'closed_by_host', (select coalesce(jsonb_object_agg(host, n), '{}'::jsonb)
                       from (select host, count(*) as n from closed group by host) h),
    'would_hide_users', (select count(distinct m.profile_id) from public.job_matches m join closed c on c.job_id = m.job_id),
    'would_hide_matches', (select count(*) from public.job_matches m join closed c on c.job_id = m.job_id),
    'hide_closed_jobs', coalesce((select hide_closed_jobs from public.growth_settings where id = 1), false)
  )
$$;

revoke execute on function public.closed_jobs_report() from public, anon, authenticated;
grant execute on function public.closed_jobs_report() to service_role;
