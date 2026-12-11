-- Resume Check storage and table (20261212130000_resume_check.sql). Local stack, rolled back:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 -q \
--     -c 'begin' -f supabase/migrations/20261212130000_resume_check.sql \
--     -f supabase/tests/resume_check.test.sql -c 'rollback'

do $$
declare
  b record;
begin
  select * into b from storage.buckets where id = 'resume-checks';
  assert b.public = false, 'bucket is private';
  assert b.file_size_limit = 5 * 1024 * 1024, 'bucket caps files at 5 MB';
  assert b.allowed_mime_types = array['application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], 'bucket allows PDF/DOCX only';
  assert not exists (
    select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') || coalesce(with_check, '')) like '%resume-checks%'
  ), 'no storage policy opens resume-checks to anon/authenticated';
  raise notice 'PASS resume-checks bucket: private, 5 MB, PDF/DOCX, service role only';
end $$;

insert into public.resume_checks (ip_hash, file_type, file_path, status, email_normalized, email_captured_at, marketing_consent)
values ('h1', 'pdf', 'a.pdf', 'complete', 'ada@example.com', now(), true),
       ('h1', 'docx', null, 'failed', null, null, false),
       ('h2', 'pdf', 'c.pdf', 'processing', null, null, false);

do $$
declare
  v jsonb := public.resume_check_counts();
begin
  assert (v->>'started')::int = 3 and (v->>'completed')::int = 1 and (v->>'failed')::int = 1, v::text;
  assert (v->>'emails_captured')::int = 1 and (v->>'marketing_opt_ins')::int = 1, v::text;
  raise notice 'PASS resume_check_counts funnel';
end $$;

do $$
begin
  begin
    set local role anon;
    perform 1 from public.resume_checks;
    raise exception 'FAIL: anon can read resume_checks';
  exception when insufficient_privilege then
    reset role;
  end;
  begin
    set local role authenticated;
    perform public.resume_check_counts();
    raise exception 'FAIL: authenticated can call resume_check_counts';
  exception when insufficient_privilege then
    reset role;
  end;
  begin
    insert into public.resume_checks (ip_hash, file_type, email_normalized) values ('h3', 'pdf', ' Ada@Example.com');
    raise exception 'FAIL: unnormalized email accepted';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.resume_checks (ip_hash, file_type) values ('h3', 'exe');
    raise exception 'FAIL: unknown file type accepted';
  exception when check_violation then
    null;
  end;
  raise notice 'PASS resume_checks: service role only, normalized emails, PDF/DOCX only';
end $$;
