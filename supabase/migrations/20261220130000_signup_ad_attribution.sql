-- Paid-ad attribution on the profile, from the TrafficJunky landing pages' CTA
-- (/register?utm_*&tj_click_id&lp). utm_source / utm_medium / utm_campaign already live on
-- profiles (handle_new_user); this adds the rest next to them:
--   utm_content      the ad (TrafficJunky ad id / variant), not the landing page
--   tj_click_id      TrafficJunky click id, for the trial-start postback (not built yet)
--   ad_landing_page  which landing page the visitor came through: lp1 / lp2
--
-- Write-once: set only by an after-insert trigger on auth.users, so later logins or
-- auth metadata edits never touch them. Users can't update them either: profile UPDATE
-- is a per-column allowlist (20261119120000_profiles_column_grants.sql) and these
-- columns aren't on it.

alter table public.profiles
  add column utm_content text,
  add column tj_click_id text,
  add column ad_landing_page text;

-- Named to fire after on_auth_user_created (same-event triggers fire in name order), so
-- the profile exists; handle_new_user() itself is untouched. Values come from the signup
-- request's user metadata (attacker-controlled): trimmed, capped, lp must look like a
-- slug. Never blocks a signup.
create or replace function public.record_signup_ad_attribution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_content text := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'utm_content', '')), 200), '');
  v_click text := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'tj_click_id', '')), 200), '');
  v_lp text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'lp', '')));
begin
  if v_lp !~ '^[a-z0-9_-]{1,32}$' then
    v_lp := null;
  end if;
  if v_content is null and v_click is null and v_lp is null then
    return new;
  end if;

  begin
    update public.profiles
    set utm_content = v_content, tj_click_id = v_click, ad_landing_page = v_lp
    where auth_user_id = new.id
      and utm_content is null and tj_click_id is null and ad_landing_page is null;
  exception when others then
    raise warning 'record_signup_ad_attribution: not recorded for user %: %', new.id, sqlerrm;
  end;

  return new;
end;
$$;

revoke execute on function public.record_signup_ad_attribution() from public, anon, authenticated;

create trigger on_auth_user_created_record_ad_attribution
after insert on auth.users
for each row execute function public.record_signup_ad_attribution();

-- The trial-start postback will look clicks up by id.
create index profiles_tj_click_id_idx on public.profiles (tj_click_id) where tj_click_id is not null;
