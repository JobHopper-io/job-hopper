-- Checks for 20261130120000_hide_closed_jobs.sql. Rolled back (the 20261125 migration
-- is only needed where job_vacancy_checks doesn't exist yet; the seed feeds the backfill):
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     -c 'begin' -f supabase/migrations/20261125120000_reverse_recruiting_shortlists.sql \
--     -f supabase/tests/hide_closed_jobs.seed.sql \
--     -f supabase/migrations/20261130120000_hide_closed_jobs.sql \
--     -f supabase/tests/hide_closed_jobs.test.sql -c 'rollback'

-- Backfill (hide_closed_jobs.seed.sql rows, written before the migration ran).
do $$
begin
  assert (select array_agg(substr(id::text, 36) || '=' || coalesce(closed_at::text, 'null') order by id)
          from public.job_hopper_live where id::text like '00000000-0000-4000-8000-0000000008b_') =
         array['1=' || '2026-11-20 10:00+00'::timestamptz::text, '2=' || '2026-11-21 07:00+00'::timestamptz::text,
               '3=null', '4=null', '5=null'],
         format('backfill: %s', (select array_agg(substr(id::text, 36) || '=' || coalesce(closed_at::text, 'null') order by id)
                                 from public.job_hopper_live where id::text like '00000000-0000-4000-8000-0000000008b_'));
  raise notice 'PASS closed_at backfill';
end $$;

-- u1 has a trial (live access), u2 has nothing. handle_new_user creates the profiles.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000009a1', 'u1@closedjobs.test', now()),
  ('00000000-0000-4000-8000-0000000009a2', 'u2@closedjobs.test', now());
create temp table u as
select n, p.id from (values (1), (2)) v(n) join public.profiles p on p.email = 'u' || n || '@closedjobs.test';
insert into public.subscriptions (profile_id, status, stripe_subscription_id)
select id, 'trial', 'sub_closedjobs_test' from u where n = 1;

-- j1..j12, posted 10 days ago unless changed below.
insert into public.job_hopper_live (id, job_title, company_name, role_category, subscription_tier, ai_job_briefing, apply_link, posted_date)
select ('00000000-0000-4000-8000-0000000009' || lpad(n::text, 2, '0'))::uuid, 'Job ' || n, 'Closed Jobs Co', 'engineering', 'core', '',
       'https://closedjobs.test/jobs/' || n, now() - interval '10 days'
from generate_series(1, 12) n;
create temp table j as
select n, ('00000000-0000-4000-8000-0000000009' || lpad(n::text, 2, '0'))::uuid as id from generate_series(1, 12) n;

create function pg_temp.chk(job integer, st text, meth text, ago interval) returns void language sql as $$
  insert into public.job_vacancy_checks (job_id, status, method, checked_at, host)
  select id, st, meth, now() - ago, 'closedjobs.test' from j where n = job
$$;
create function pg_temp.closed(job integer) returns boolean language sql as $$
  select public.job_is_closed(id) from j where n = job
$$;

do $$
begin
  -- definitive closed: closed right away
  perform pg_temp.chk(1, 'closed', 'greenhouse_api', '1 hour');
  perform pg_temp.chk(2, 'closed', 'bamboohr_page', '1 hour');
  assert pg_temp.closed(1) and pg_temp.closed(2), 'definitive closed should close at once';

  -- a single generic closed doesn't
  perform pg_temp.chk(3, 'closed', 'generic_page', '1 hour');
  assert not pg_temp.closed(3), 'one generic closed closed the job';

  -- two generic closed under 20 hours apart don't
  perform pg_temp.chk(4, 'closed', 'generic_page', '19 hours');
  perform pg_temp.chk(4, 'closed', 'generic_page', '1 hour');
  assert not pg_temp.closed(4), 'generic closed 18h apart closed the job';

  -- two generic closed 20+ hours apart do, even with an unverified in between
  perform pg_temp.chk(5, 'closed', 'generic_page', '22 hours');
  perform pg_temp.chk(5, 'unverified', 'error', '10 hours');
  perform pg_temp.chk(5, 'closed', 'generic_page', '1 hour');
  assert pg_temp.closed(5), 'generic closed 21h apart should close';

  -- an open result between the two resets the count
  perform pg_temp.chk(6, 'closed', 'generic_page', '30 hours');
  perform pg_temp.chk(6, 'likely_open', 'generic_page', '25 hours');
  perform pg_temp.chk(6, 'closed', 'generic_page', '1 hour');
  assert not pg_temp.closed(6), 'open in between should reset generic closed';

  -- unverified never closes, however many there are
  perform pg_temp.chk(7, 'unverified', 'unsupported_host', '50 hours');
  perform pg_temp.chk(7, 'unverified', 'error', '1 hour');
  assert not pg_temp.closed(7), 'unverified closed the job';
  -- ...and doesn't reopen a closed one
  perform pg_temp.chk(1, 'unverified', 'error', '1 minute');
  assert pg_temp.closed(1), 'later unverified reopened a closed job';

  -- a newer open answer wins over an older definitive closed
  perform pg_temp.chk(8, 'closed', 'lever_api', '2 days');
  perform pg_temp.chk(8, 'open', 'lever_api', '1 hour');
  assert not pg_temp.closed(8), 'newer open should win';

  raise notice 'PASS job_is_closed';
end $$;

-- Priority: j9 matched to u1 (live access), j10 matched to u2 recently, j11 only posted
-- recently, j12 posted 60 days ago and unmatched (not in the pool). j3 (generic closed
-- 1h ago, not due) and j1 (closed) are matched to u1 too.
update public.job_hopper_live set posted_date = now() - interval '60 days' where id = (select id from j where n = 12);
insert into public.job_matches (profile_id, job_id)
select (select id from u where n = 1), id from j where n in (1, 3, 9)
union all
select (select id from u where n = 2), id from j where n = 10;

do $$
declare
  got uuid[];
  mine uuid[];
  t1 integer;
begin
  select array_agg(c.job_id order by ord) into got
  from (select c.*, row_number() over () as ord from public.vacancy_check_candidates(100000) c) c;
  select array_agg(id order by array_position(got, id)) into mine from j where id = any(got);

  assert (select id from j where n = 9) = mine[1], 'live-access match should come first';
  assert (select id from j where n = 10) = mine[2], 'recent match should come second';
  assert array_position(mine, (select id from j where n = 11)) > 2, 'recent unmatched job should come after matches';
  assert not ((select id from j where n = 12) = any(got)), 'job older than 45 days and unmatched was a candidate';
  select tier into t1 from public.vacancy_check_candidates(100000) where job_id = (select id from j where n = 9);
  assert t1 = 1, 'live-access match should be tier 1';

  -- never recheck closed (hidden) jobs, however old the check; don't recheck fresh checks
  update public.job_vacancy_checks set checked_at = now() - interval '5 days' where job_id = (select id from j where n = 2);
  assert not ((select id from j where n = 2) in (select job_id from public.vacancy_check_candidates(100000))), 'closed job with a 5-day-old check offered for recheck';
  assert not ((select id from j where n = 1) = any(got)), 'closed job offered for recheck';
  assert not ((select id from j where n = 5) = any(got)), 'generic-confirmed closed job offered for recheck';
  assert not ((select id from j where n = 3) = any(got)), 'generic closed under 20h offered for recheck';
  assert not ((select id from j where n = 8) = any(got)), 'open job checked 1h ago offered for recheck';

  -- due rules: generic closed 20h+ ago is due (confirmation); open is due after 3 days
  perform pg_temp.chk(11, 'closed', 'generic_page', '21 hours');
  assert (select id from j where n = 11) in (select job_id from public.vacancy_check_candidates(100000)), 'pending generic closed not due after 20h';
  perform pg_temp.chk(10, 'open', 'generic_page', '2 days');
  assert not ((select id from j where n = 10) in (select job_id from public.vacancy_check_candidates(100000))), 'open job rechecked before 3 days';
  update public.job_vacancy_checks set checked_at = now() - interval '73 hours' where job_id = (select id from j where n = 10);
  assert (select id from j where n = 10) in (select job_id from public.vacancy_check_candidates(100000)), 'open job not rechecked after 3 days';

  assert (select count(*) from public.vacancy_check_candidates(1)) = 1, 'limit not applied';
  raise notice 'PASS vacancy_check_candidates';
end $$;

-- Trigger: closed_at always equals job_is_closed(), and only writes when it flips.
-- j13 is a fresh job; ctid tells whether its job_hopper_live row was rewritten (xmin
-- can't: the whole test is one transaction).
insert into public.job_hopper_live (id, job_title, company_name, role_category, subscription_tier, ai_job_briefing, apply_link, posted_date)
values ('00000000-0000-4000-8000-000000000913', 'Job 13', 'Closed Jobs Co', 'engineering', 'core', '', 'https://closedjobs.test/jobs/13', now());
insert into j values (13, '00000000-0000-4000-8000-000000000913');

create function pg_temp.closed_at(job integer) returns timestamptz language sql as $$
  select l.closed_at from public.job_hopper_live l join j on j.id = l.id where j.n = job
$$;
create function pg_temp.row_version(job integer) returns tid language sql as $$
  select l.ctid from public.job_hopper_live l join j on j.id = l.id where j.n = job
$$;

do $$
declare
  v tid;
begin
  -- every job the earlier sections closed or didn't got closed_at to match
  assert (select count(*) from j join public.job_hopper_live l on l.id = j.id
          where (l.closed_at is not null) <> public.job_is_closed(j.id)) = 0, 'closed_at out of step with job_is_closed';

  -- first generic closed: nothing; second 20h+ later: set to that second check
  perform pg_temp.chk(13, 'closed', 'generic_page', '30 hours');
  assert pg_temp.closed_at(13) is null, 'one generic closed set closed_at';
  perform pg_temp.chk(13, 'closed', 'generic_page', '2 hours');
  assert pg_temp.closed_at(13) = (select max(checked_at) from public.job_vacancy_checks where job_id = (select id from j where n = 13)),
         'second generic closed 28h later did not set closed_at';

  -- unverified: no change and no write; a repeat closed result: no rewrite either
  v := pg_temp.row_version(13);
  perform pg_temp.chk(13, 'unverified', 'error', '1 hour');
  perform pg_temp.chk(13, 'closed', 'generic_page', '30 minutes');
  assert pg_temp.closed_at(13) is not null and pg_temp.row_version(13) = v, 'unverified or repeat closed rewrote the job row';

  -- open clears it; unverified after that keeps it open
  perform pg_temp.chk(13, 'open', 'generic_page', '10 minutes');
  assert pg_temp.closed_at(13) is null, 'open result did not clear closed_at';
  v := pg_temp.row_version(13);
  perform pg_temp.chk(13, 'unverified', 'error', '5 minutes');
  assert pg_temp.closed_at(13) is null and pg_temp.row_version(13) = v, 'unverified after open changed the job row';

  -- definitive closed sets it at once; deleting that check reopens
  perform pg_temp.chk(13, 'closed', 'workday_api', '1 minute');
  assert pg_temp.closed_at(13) is not null, 'definitive closed did not set closed_at';
  delete from public.job_vacancy_checks where job_id = (select id from j where n = 13) and method = 'workday_api';
  assert pg_temp.closed_at(13) is null, 'deleting the closing check did not clear closed_at';
  raise notice 'PASS closed_at trigger';
end $$;

-- Hiding: u1 matches j1 (closed), j3 (not closed), j9 (never checked).
do $$
declare
  r jsonb;
begin
  r := public.closed_jobs_report();
  assert (r->>'hide_closed_jobs')::boolean = false;
  assert (r->>'would_hide_users')::int >= 1, 'report should count u1 while the flag is off';
  assert (r->'closed_by_host'->>'closedjobs.test')::int = 3, format('closed by host: %s', r->'closed_by_host');

  assert (select array_agg(x order by x) from unnest(public.closed_job_ids_among(array(select id from j))) as t(x)) =
         (select array_agg(id order by id) from j where n in (1, 2, 5)), 'closed_job_ids_among';

  assert not has_function_privilege('authenticated', 'public.job_is_closed(uuid)', 'execute');
  assert not has_function_privilege('authenticated', 'public.closed_jobs_report()', 'execute');
  assert not has_function_privilege('anon', 'public.job_closed(uuid)', 'execute');
  assert not has_function_privilege('anon', 'public.hide_closed_jobs_on()', 'execute');
  assert not has_function_privilege('authenticated', 'public.sync_job_closed_at()', 'execute');

  -- every function reads job_vacancy_checks as its owner, with a pinned search_path
  assert (select count(*) from pg_proc
          where oid in ('public.job_is_closed(uuid)'::regprocedure,
                        'public.job_closed(uuid)'::regprocedure,
                        'public.hide_closed_jobs_on()'::regprocedure,
                        'public.sync_job_closed_at()'::regprocedure,
                        'public.vacancy_check_candidates(integer)'::regprocedure,
                        'public.closed_job_ids_among(uuid[])'::regprocedure,
                        'public.closed_jobs_report()'::regprocedure)
            and prosecdef
            and proconfig = array['search_path=public']) = 7, 'a function is not security definer with search_path=public';
  raise notice 'PASS report, grants, security definer';
end $$;

-- u2 also matches closed j2 (u2 already matches open j10).
insert into public.job_matches (profile_id, job_id) select (select id from u where n = 2), id from j where n = 2;

create temp table seen (who text, phase text, n integer);
grant insert on seen to authenticated;
grant select on j to authenticated;

-- As each user, through PostgREST's role (authenticated, never service_role), flag off then on.
create function pg_temp.as_user(who text, sub text, phase text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', sub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into seen select who, phase, j.n from public.job_matches m join j on j.id = m.job_id;
  reset role;
end $$;
select pg_temp.as_user('u1', '00000000-0000-4000-8000-0000000009a1', 'off'),
       pg_temp.as_user('u2', '00000000-0000-4000-8000-0000000009a2', 'off');
update public.growth_settings set hide_closed_jobs = true where id = 1;
select pg_temp.as_user('u1', '00000000-0000-4000-8000-0000000009a1', 'on'),
       pg_temp.as_user('u2', '00000000-0000-4000-8000-0000000009a2', 'on');

do $$
begin
  assert current_user = 'postgres', 'role not reset';
  assert (select array_agg(n order by n) from seen where who = 'u1' and phase = 'off') = array[1, 3, 9], 'flag off should change nothing (u1)';
  assert (select array_agg(n order by n) from seen where who = 'u2' and phase = 'off') = array[2, 10], 'flag off should change nothing (u2)';
  assert (select array_agg(n order by n) from seen where who = 'u1' and phase = 'on') = array[3, 9], 'flag on should hide only the closed job (u1)';
  assert (select array_agg(n order by n) from seen where who = 'u2' and phase = 'on') = array[10], 'flag on should hide only the closed job (u2)';
  assert (select count(*) from public.job_matches where profile_id = (select id from u where n = 1)) = 3, 'a match was deleted';
  raise notice 'PASS feed hiding behind hide_closed_jobs';
end $$;
