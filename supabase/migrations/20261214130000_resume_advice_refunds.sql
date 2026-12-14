-- Resume advice: every failure is refunded, and the stale sweeper times each attempt.
--
-- Before this, only the Core/Premium daily credit was refunded on failure. A Free user's
-- lifetime credit stayed spent, usable only to retry the same job. And the sweeper aged rows
-- off created_at, but a retry reuses the failed row, so a retry of an old failure could be
-- swept as "stale" while it was still running.
--
--   requested_at          when the current attempt started (set on insert, and whenever a
--                         row goes back to 'pending'); the sweeper ages rows off this.
--   freemium_credit_held  the row holds one Free lifetime credit (freemium_usage) that a
--                         failure must give back, like daily_usage_date for daily credits.
--   refund_resume_advice  gives back whichever credit a failed row holds. Idempotent.

alter table public.resume_products
  add column if not exists requested_at timestamptz not null default now(),
  add column if not exists freemium_credit_held boolean not null default false;

update public.resume_products set requested_at = created_at where created_at is not null;

-- Existing Free failures (no daily stamp) still hold their credit: before this, a retry of
-- the same job reused it without a new charge. Keeping it held preserves that retry.
-- ponytail: a refunded daily failure also has no stamp, so it's marked too; a later failure
-- of such a row gives a subscriber one extra Free credit. 19 failed rows on 2026-12-12.
update public.resume_products
set freemium_credit_held = true
where status in ('failed', 'pending') and daily_usage_date is null;

create or replace function public.resume_products_set_requested_at()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'pending' and old.status is distinct from 'pending' then
    new.requested_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists resume_products_set_requested_at on public.resume_products;
create trigger resume_products_set_requested_at
before update of status on public.resume_products
for each row execute function public.resume_products_set_requested_at();

create or replace function public.refund_resume_advice(p_resume_product_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile uuid;
  v_status public.resume_product_status;
  v_stamp date;
  v_held boolean;
begin
  select rp.profile_id, rp.status, rp.daily_usage_date, rp.freemium_credit_held
    into v_profile, v_status, v_stamp, v_held
  from public.resume_products rp
  where rp.id = p_resume_product_id
  for update;

  -- Only failures are refunded; a completed row keeps its charge.
  if v_profile is null or v_status <> 'failed' then
    return;
  end if;

  if v_stamp is not null then
    update public.resume_advice_daily_usage rd
    set count = greatest(rd.count - 1, 0)
    where rd.profile_id = v_profile and rd.usage_date = v_stamp;
  end if;

  if v_held then
    update public.freemium_usage fu
    set resume_advice_used = greatest(fu.resume_advice_used - 1, 0), updated_at = now()
    where fu.profile_id = v_profile;
  end if;

  if v_stamp is not null or v_held then
    update public.resume_products rp
    set daily_usage_date = null, freemium_credit_held = false
    where rp.id = p_resume_product_id;
  end if;
end;
$$;

revoke execute on function public.refund_resume_advice(uuid) from public, anon, authenticated;
grant execute on function public.refund_resume_advice(uuid) to service_role;

-- Same as 20260710120200, except the Free credit is tracked on the row: a failed row that
-- still holds its credit is retried without a new charge; a refunded one consumes a fresh
-- credit (capped), like the daily path.
create or replace function public.redeem_freemium_resume_advice(
  p_profile_id uuid,
  p_job_match_id uuid,
  p_product_id uuid
)
returns table (
  ok boolean,
  resume_product_id uuid,
  resume_advice_used int,
  max_resume_advice int,
  err text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max int;
  v_used int;
  v_new_id uuid;
  v_existing_id uuid;
  v_existing_status public.resume_product_status;
  v_existing_held boolean;
begin
  select coalesce(fs.max_resume_advice, 3) into v_max
  from public.freemium_settings fs
  where fs.id = 1;

  if v_max is null then
    v_max := 3;
  end if;

  if v_max <= 0 then
    return query select false, null::uuid, 0, v_max, 'disabled'::text;
    return;
  end if;

  if not exists (
    select 1 from public.job_matches jm
    where jm.id = p_job_match_id and jm.profile_id = p_profile_id
  ) then
    return query select false, null::uuid, 0, v_max, 'not_found'::text;
    return;
  end if;

  select rp.id, rp.status, rp.freemium_credit_held
    into v_existing_id, v_existing_status, v_existing_held
  from public.resume_products rp
  where rp.profile_id = p_profile_id
    and rp.job_match_id = p_job_match_id
    and rp.product_id = p_product_id;

  -- Pending or complete: nothing to redeem.
  if v_existing_id is not null and v_existing_status not in ('failed', 'cancelled') then
    return query select false, null::uuid, 0, v_max, 'already_purchased'::text;
    return;
  end if;

  -- Failed row whose credit wasn't refunded yet: reuse it, no new charge.
  if v_existing_status = 'failed' and v_existing_held then
    update public.resume_products rp
    set status = 'pending', error_message = null, completed_at = null, improvements_text = null
    where rp.id = v_existing_id;

    select fu.resume_advice_used into v_used
    from public.freemium_usage fu
    where fu.profile_id = p_profile_id;

    return query select true, v_existing_id, coalesce(v_used, 0), v_max, null::text;
    return;
  end if;

  -- New purchase, cancelled row, or a refunded failure: consume a credit.
  update public.freemium_usage fu
  set resume_advice_used = fu.resume_advice_used + 1, updated_at = now()
  where fu.profile_id = p_profile_id and fu.resume_advice_used < v_max
  returning fu.resume_advice_used into v_used;

  if not found then
    select fu.resume_advice_used into v_used
    from public.freemium_usage fu
    where fu.profile_id = p_profile_id;

    return query select false, null::uuid, coalesce(v_used, 0), v_max, 'quota_exceeded'::text;
    return;
  end if;

  if v_existing_id is not null then
    update public.resume_products rp
    set status = 'pending', error_message = null, completed_at = null,
        improvements_text = null, freemium_credit_held = true
    where rp.id = v_existing_id;

    v_new_id := v_existing_id;
  else
    insert into public.resume_products (profile_id, product_id, job_match_id, status, freemium_credit_held)
    values (p_profile_id, p_product_id, p_job_match_id, 'pending', true)
    returning id into v_new_id;
  end if;

  return query select true, v_new_id, v_used, v_max, null::text;
end;
$$;

revoke execute on function public.redeem_freemium_resume_advice(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.redeem_freemium_resume_advice(uuid, uuid, uuid) to service_role;
