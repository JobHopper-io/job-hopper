-- Campaign A/B variants (supabase/functions/_shared/campaigns.ts).
--   1. followup_sequences.variant: a prospect's variant, set on their stage-1 row at
--      enrollment (scripts/outbound-live-send.mjs) and used for every stage.
--   2. email_events.variant: logged on every send (null where a send has no variants:
--      recovery, institutional outreach, transactional).
--   3. campaign_variant_funnel(): per prospect campaign and variant, for the growth
--      dashboard. Counts only; nobody picks a winner automatically.

alter table public.followup_sequences
  add column if not exists variant text check (variant is null or variant in ('a', 'b'));

alter table public.email_events
  add column if not exists variant text check (variant is null or variant in ('a', 'b'));

-- Rows: one per (campaign key, variant) that has had a successful prospect send.
--   sent / delivered    emails (not people) that didn't fail / that Mailtrap delivered
--   replies             people with any reply after their first send in it
--   positive_replies    of those, a reply classed interested, role_request, pricing or assistance
--   signups             people whose prospect row links a profile created after their first send
--   paid                people whose linked profile completed a checkout after their first send
create or replace function public.campaign_variant_funnel()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with sends as (
    select e.prospect_id,
           regexp_replace(e.campaign, '^outreach_(.+)_s[0-9]+$', '\1') as campaign,
           e.variant,
           e.sent_at,
           e.delivered_at
    from public.email_events e
    where e.type = 'outbound'
      and e.status <> 'failed'
      and e.prospect_id is not null
      and e.campaign ~ '^outreach_.+_s[0-9]+$'
  ),
  emails as (
    select campaign, variant, count(*) as sent, count(delivered_at) as delivered
    from sends group by campaign, variant
  ),
  people as (
    select s.campaign, s.variant, s.prospect_id, min(s.sent_at) as first_sent_at
    from sends s group by s.campaign, s.variant, s.prospect_id
  ),
  outcomes as (
    select pe.campaign, pe.variant,
           count(*) filter (where exists (
             select 1 from public.reply_events r
             where r.prospect_id = pe.prospect_id and r.received_at >= pe.first_sent_at)) as replies,
           count(*) filter (where exists (
             select 1 from public.reply_events r
             where r.prospect_id = pe.prospect_id and r.received_at >= pe.first_sent_at
               and r.reply_class in ('interested', 'role_request', 'pricing', 'assistance'))) as positive_replies,
           count(*) filter (where pf.created_at >= pe.first_sent_at) as signups,
           count(*) filter (where exists (
             select 1 from public.checkout_attempts ca
             where ca.profile_id = pr.profile_id and ca.status = 'completed'
               and ca.completed_at >= pe.first_sent_at)) as paid
    from people pe
    join public.prospects pr on pr.id = pe.prospect_id
    left join public.profiles pf on pf.id = pr.profile_id
    group by pe.campaign, pe.variant
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'campaign', em.campaign, 'variant', em.variant, 'sent', em.sent, 'delivered', em.delivered,
           'replies', o.replies, 'positive_replies', o.positive_replies, 'signups', o.signups, 'paid', o.paid)
         order by em.campaign, em.variant), '[]'::jsonb)
  from emails em
  join outcomes o on o.campaign = em.campaign and o.variant is not distinct from em.variant
$$;

revoke execute on function public.campaign_variant_funnel() from public, anon, authenticated;
grant execute on function public.campaign_variant_funnel() to service_role;
