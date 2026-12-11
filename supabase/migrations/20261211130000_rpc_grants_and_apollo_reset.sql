-- SECURITY DEFINER functions that anon/authenticated could execute through PostgREST
-- (Supabase's default privileges grant EXECUTE to anon and authenticated on every new
-- function in public; revoking from PUBLIC alone doesn't remove those grants).
--
-- Kept, on purpose:
--   anon + authenticated: check_phone_available (sign-up form), and the Day 11
--     record_referral_click / submit_ambassador_application (public pages; not touched here).
--   authenticated: current_user_has_role (frontend, admin edge functions with the user's JWT,
--     and 13 RLS policies for authenticated); checks auth.uid() itself.
-- Everything else below is called only with the service role (edge functions, scripts,
-- job-processor-service), by triggers or by other SQL, so anon and authenticated lose it.
-- service_role gets an explicit grant: it may only have had EXECUTE through PUBLIC.

revoke execute on function public.current_user_has_role(text) from public, anon;
grant execute on function public.current_user_has_role(text) to authenticated, service_role;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.handle_new_user()',
    'public.create_user_profile(uuid, text, text, text, text)',
    'public.create_user_profile_and_organization(uuid, text, text, text, text, text, text)',
    'public.enable_premium_addon(uuid, text)',
    'public.try_consume_apollo_credits(text, integer)',
    'public.refund_apollo_credits(text, integer)',
    'public.reset_apollo_limits_usage()',
    'public.claim_premium_insights_for_addon(uuid, uuid, integer)',
    'public.redeem_freemium_premium_insights(uuid, uuid)',
    'public.refund_freemium_premium_insights(uuid, uuid)',
    'public.refund_daily_premium_insights(uuid)',
    'public.redeem_freemium_resume_advice(uuid, uuid, uuid)',
    'public.redeem_daily_resume_advice(uuid, uuid, uuid, integer)',
    'public.refund_daily_resume_advice(uuid)',
    'public.try_consume_freemium_job_search(uuid)',
    'public.try_consume_interview_question(uuid, integer)',
    'public.bump_employer_daily_search_count(uuid, integer)',
    'public.bump_employer_daily_reveal_count(uuid, integer)',
    'public.increment_seo_page_view(text)'
  ] loop
    -- Legacy functions may be missing from a database built only from migrations.
    if to_regprocedure(f) is null then
      raise notice 'skipping %, not present', f;
      continue;
    end if;
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

-- The monthly reset (reset-apollo-limits, via PostgREST) failed every month: PostgREST's
-- authenticator preloads safeupdate, which rejects an UPDATE without a WHERE clause.
create or replace function public.reset_apollo_limits_usage()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.apollo_limits set usage = 0 where usage <> 0;
end;
$$;

-- From now on, functions created in public by postgres (the migration role) are not executable by
-- anon or authenticated unless a migration grants it explicitly. Existing grants are not
-- changed. The PUBLIC default can only be revoked database-wide, not per schema.
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
-- service_role keeps EXECUTE on new functions (hosted already grants it explicitly; on a
-- local stack it only came through PUBLIC).
alter default privileges for role postgres in schema public grant execute on functions to service_role;
