-- Checks for 20261220130000_signup_ad_attribution.sql. Run against the local stack, rolled back:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54432 -U postgres -d postgres -v ON_ERROR_STOP=1 -q \
--     -c 'begin' -f supabase/migrations/20261220130000_signup_ad_attribution.sql \
--     -f supabase/tests/signup_ad_attribution.test.sql -c 'rollback'

-- Signups the way Register.vue sends them: a TrafficJunky click, a junk lp, and an organic one.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000007a1', 'tj@attr.test',
   '{"utm_source":"trafficjunky","utm_medium":"paid","utm_campaign":"tj_dec","utm_content":" ad3 ","tj_click_id":"TJ-777","lp":"LP2"}'),
  ('00000000-0000-4000-8000-0000000007b2', 'junk@attr.test',
   jsonb_build_object('tj_click_id', repeat('x', 500), 'lp', '../admin')),
  ('00000000-0000-4000-8000-0000000007c3', 'organic@attr.test', '{"first_name":"Org"}');

-- 1. Stored on the profile next to the existing utm columns, trimmed and normalized.
do $$
declare p public.profiles%rowtype;
begin
  select * into p from public.profiles where auth_user_id = '00000000-0000-4000-8000-0000000007a1';
  assert p.utm_source = 'trafficjunky' and p.utm_medium = 'paid' and p.utm_campaign = 'tj_dec',
    format('existing utm columns: %s %s %s', p.utm_source, p.utm_medium, p.utm_campaign);
  assert p.utm_content = 'ad3' and p.tj_click_id = 'TJ-777' and p.ad_landing_page = 'lp2',
    format('ad attribution: %s %s %s', p.utm_content, p.tj_click_id, p.ad_landing_page);

  select * into p from public.profiles where auth_user_id = '00000000-0000-4000-8000-0000000007b2';
  assert length(p.tj_click_id) = 200 and p.ad_landing_page is null,
    format('junk: click id length %s, lp %s', length(p.tj_click_id), p.ad_landing_page);

  select * into p from public.profiles where auth_user_id = '00000000-0000-4000-8000-0000000007c3';
  assert p.id is not null and p.utm_content is null and p.tj_click_id is null and p.ad_landing_page is null,
    'organic signup: profile created, no ad attribution';
end $$;

-- 2. Later logins and metadata edits (supabase.auth.updateUser({ data })) never overwrite it.
update auth.users
set last_sign_in_at = now(),
    raw_user_meta_data = raw_user_meta_data || '{"utm_content":"ad9","tj_click_id":"TJ-999","lp":"lp1"}'
where id in ('00000000-0000-4000-8000-0000000007a1', '00000000-0000-4000-8000-0000000007c3');
do $$
begin
  assert (select tj_click_id from public.profiles where auth_user_id = '00000000-0000-4000-8000-0000000007a1') = 'TJ-777',
    'login overwrote tj_click_id';
  assert (select tj_click_id from public.profiles where auth_user_id = '00000000-0000-4000-8000-0000000007c3') is null,
    'login added attribution to an organic signup';
end $$;

-- 3. The user can't edit their own attribution (column allowlist).
set local role authenticated;
do $$ begin perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000007a1","role":"authenticated"}', true); end $$;
do $$
begin
  update public.profiles set tj_click_id = 'forged' where auth_user_id = auth.uid();
  raise exception 'FAIL: user updated their own tj_click_id';
exception when insufficient_privilege then
  null;
end $$;
reset role;

-- 4. The trigger function isn't callable by clients.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.record_signup_ad_attribution()', 'execute');
  assert not has_function_privilege('anon', 'public.record_signup_ad_attribution()', 'execute');
end $$;

select 'signup_ad_attribution: ok';
