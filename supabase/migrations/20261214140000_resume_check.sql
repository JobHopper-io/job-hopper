-- Free public Resume Reality Check (/resume-check, edge function resume-check).
--
--   storage bucket resume-checks   private; 5 MB; PDF/DOCX only. No storage policies, so only
--                                  the service role (the edge function) can read or write it.
--                                  run-scheduled-jobs deletes each file after 24 hours.
--   resume_checks                  one row per check: rate-limit key (hashed IP), status, the
--                                  feedback, and the email once captured. Service role only.
--   resume_check_counts()          funnel for /admin/growth-dashboard.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'resume-checks', 'resume-checks', false, 5242880,
  array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table public.resume_checks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- sha256 of the client IP: the per-IP rate limit key. The IP itself is never stored.
  ip_hash text not null,
  file_type text not null check (file_type in ('pdf', 'docx')),
  -- Null once the file is deleted (24h after upload) or if it was never stored.
  file_path text,
  file_deleted_at timestamptz,
  has_job_description boolean not null default false,
  status text not null default 'processing' check (status in ('processing', 'complete', 'failed')),
  error_message text,
  feedback jsonb,
  completed_at timestamptz,
  email_normalized text check (email_normalized is null or email_normalized = public.normalize_email(email_normalized)),
  email_captured_at timestamptz,
  marketing_consent boolean not null default false
);
create index resume_checks_ip_created_idx on public.resume_checks (ip_hash, created_at);
create index resume_checks_email_captured_idx on public.resume_checks (email_normalized, email_captured_at);
create index resume_checks_file_created_idx on public.resume_checks (created_at) where file_path is not null;

alter table public.resume_checks enable row level security;
revoke all on table public.resume_checks from anon, authenticated;
grant select, insert, update on table public.resume_checks to service_role;

-- Funnel: checks started / completed / failed, emails captured, then signups (utm_source
-- resume_check, or the same email as a captured check) and how many of those pay now.
create or replace function public.resume_check_counts()
returns jsonb
language sql
stable
set search_path = public
as $$
  with captured as (
    select distinct email_normalized from public.resume_checks where email_normalized is not null
  ),
  signups as (
    select p.id from public.profiles p
    where p.utm_source = 'resume_check'
       or public.normalize_email(p.email) in (select email_normalized from captured)
  )
  select jsonb_build_object(
    'started', (select count(*) from public.resume_checks),
    'completed', (select count(*) from public.resume_checks where status = 'complete'),
    'failed', (select count(*) from public.resume_checks where status = 'failed'),
    'emails_captured', (select count(*) from captured),
    'marketing_opt_ins', (select count(distinct email_normalized) from public.resume_checks where marketing_consent),
    'signups', (select count(*) from signups),
    'paid', (
      select count(distinct s.profile_id) from public.subscriptions s
      where s.profile_id in (select id from signups) and s.status = 'active'
    ),
    'started_30d', (select count(*) from public.resume_checks where created_at > now() - interval '30 days')
  );
$$;

revoke execute on function public.resume_check_counts() from public, anon, authenticated;
grant execute on function public.resume_check_counts() to service_role;
