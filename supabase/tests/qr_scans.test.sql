-- QR scans (20261213120000_qr_scans.sql). Run against the local stack, rolled back:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 -q \
--     -c 'begin' -f supabase/migrations/20261213120000_qr_scans.sql -f supabase/tests/qr_scans.test.sql -c 'rollback'

set local role anon;
select public.record_qr_scan(' Campus-Fair ');
select public.record_qr_scan('../admin');
select public.record_qr_scan('');
do $$
begin
  perform public.organic_growth_counts();
  raise exception 'FAIL: anon can call organic_growth_counts';
exception when insufficient_privilege then
  null;
end $$;
do $$
begin
  perform 1 from public.qr_scans;
  raise exception 'FAIL: anon can read qr_scans';
exception when insufficient_privilege then
  null;
end $$;
reset role;

do $$
declare
  v jsonb;
begin
  if (select array_agg(campaign) from public.qr_scans) is distinct from array['campus-fair'] then
    raise exception 'FAIL: expected one normalized campus-fair scan, got %', (select array_agg(campaign) from public.qr_scans);
  end if;
  v := public.organic_growth_counts();
  if v->'qr_campaigns'->0->>'campaign' <> 'campus-fair' or (v->'qr_campaigns'->0->>'scans')::int <> 1 then
    raise exception 'FAIL: organic_growth_counts qr_campaigns = %', v->'qr_campaigns';
  end if;
  raise notice 'PASS qr_scans: anon records well-formed scans only, cannot read them or the counts';
end $$;
