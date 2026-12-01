-- Fixture rows for the closed_at backfill in 20261130120000_hide_closed_jobs.sql. Run
-- AFTER 20261125 (job_vacancy_checks, no host column yet) and BEFORE 20261130, in the
-- same rolled-back transaction as hide_closed_jobs.test.sql (command in its header).
--
--   b1  greenhouse_api closed                         -> closed_at = that check
--   b2  generic closed, then generic closed 21h later -> closed_at = the second
--   b3  one generic closed                            -> null
--   b4  definitive closed, then open (reopened)       -> null
--   b5  only unverified                               -> null

insert into public.job_hopper_live (id, job_title, company_name, role_category, subscription_tier, ai_job_briefing, apply_link, posted_date)
select ('00000000-0000-4000-8000-0000000008b' || n)::uuid, 'Backfill ' || n, 'Closed Jobs Co', 'engineering', 'core', '',
       'https://closedjobs.test/backfill/' || n, now() - interval '10 days'
from generate_series(1, 5) n;

insert into public.job_vacancy_checks (job_id, status, method, checked_at) values
  ('00000000-0000-4000-8000-0000000008b1', 'closed', 'greenhouse_api', '2026-11-20 10:00+00'),
  ('00000000-0000-4000-8000-0000000008b2', 'closed', 'generic_page', '2026-11-20 10:00+00'),
  ('00000000-0000-4000-8000-0000000008b2', 'closed', 'generic_page', '2026-11-21 07:00+00'),
  ('00000000-0000-4000-8000-0000000008b3', 'closed', 'generic_page', '2026-11-21 07:00+00'),
  ('00000000-0000-4000-8000-0000000008b4', 'closed', 'lever_api', '2026-11-20 10:00+00'),
  ('00000000-0000-4000-8000-0000000008b4', 'open', 'lever_api', '2026-11-21 10:00+00'),
  ('00000000-0000-4000-8000-0000000008b5', 'unverified', 'unsupported_host', '2026-11-21 10:00+00');
