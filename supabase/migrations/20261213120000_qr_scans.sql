-- Day 13 organic growth: QR code scans. A printed QR code points at /go/<campaign>; the SPA
-- records the scan here, then redirects to the campaign's landing page tagged
-- utm_source=qr&utm_campaign=<campaign> (src/lib/qrCampaigns.ts).

-- ponytail: anyone can record a scan, so counts can be inflated; it's a dashboard number
-- only (same trade-off as referral_clicks). Add a per-visitor dedupe if it drives decisions.
create table public.qr_scans (
  id bigint generated always as identity primary key,
  campaign text not null check (campaign ~ '^[a-z0-9][a-z0-9-]{0,47}$'),
  scanned_at timestamptz not null default now()
);
create index qr_scans_campaign_scanned_at_idx on public.qr_scans (campaign, scanned_at);
alter table public.qr_scans enable row level security;

-- Called from the signed-out /go/:campaign route, so anon needs execute (see
-- supabase/migrations/README.md). Malformed campaigns are ignored, not raised.
create or replace function public.record_qr_scan(p_campaign text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.qr_scans (campaign)
  select lower(btrim(p_campaign))
  where lower(btrim(p_campaign)) ~ '^[a-z0-9][a-z0-9-]{0,47}$';
$$;

revoke execute on function public.record_qr_scan(text) from public;
grant execute on function public.record_qr_scan(text) to anon, authenticated, service_role;

-- Organic channels for /admin/growth-dashboard (admin-growth-dashboard edge function, service
-- role; no grant). "seo" signups follow _shared/acquisition-channel.ts: utm_source=seo, or no
-- utm_source but a landing_path from a static SEO page.
create or replace function public.organic_growth_counts()
returns jsonb
language sql
stable
set search_path = public
as $$
  with signups as (
    select
      case
        when utm_source in ('seo', 'qr', 'widget') then utm_source
        when utm_source is null and landing_path is not null then 'seo'
      end as source,
      utm_campaign,
      created_at
    from public.profiles
  )
  select jsonb_build_object(
    'seo_views_30d', (select coalesce(sum(views), 0) from public.seo_page_views where day > current_date - 30),
    'seo_views_total', (select coalesce(sum(views), 0) from public.seo_page_views),
    'seo_top_pages_30d', coalesce((
      select jsonb_agg(jsonb_build_object('url_path', url_path, 'views', views) order by views desc)
      from (
        select url_path, sum(views)::int as views from public.seo_page_views
        where day > current_date - 30 group by url_path order by 2 desc limit 10
      ) t
    ), '[]'::jsonb),
    'signups_by_source', coalesce((
      select jsonb_object_agg(source, jsonb_build_object(
        'total', total, 'last_30d', last_30d))
      from (
        select source, count(*)::int as total,
          count(*) filter (where created_at > now() - interval '30 days')::int as last_30d
        from signups where source is not null group by source
      ) t
    ), '{}'::jsonb),
    'qr_campaigns', coalesce((
      select jsonb_agg(jsonb_build_object('campaign', campaign, 'scans', scans,
        'scans_30d', scans_30d, 'signups', signups) order by scans desc)
      from (
        select c.campaign,
          (select count(*)::int from public.qr_scans q where q.campaign = c.campaign) as scans,
          (select count(*)::int from public.qr_scans q where q.campaign = c.campaign
             and q.scanned_at > now() - interval '30 days') as scans_30d,
          (select count(*)::int from signups s where s.source = 'qr' and s.utm_campaign = c.campaign) as signups
        from (
          select campaign from public.qr_scans
          union select utm_campaign from signups where source = 'qr' and utm_campaign is not null
        ) c
      ) t
    ), '[]'::jsonb),
    'widget_hosts', coalesce((
      select jsonb_agg(jsonb_build_object('host', host, 'signups', n) order by n desc)
      from (
        select coalesce(utm_campaign, 'unknown') as host, count(*)::int as n
        from signups where source = 'widget' group by 1
      ) t
    ), '[]'::jsonb)
  );
$$;

revoke execute on function public.organic_growth_counts() from public, anon, authenticated;
grant execute on function public.organic_growth_counts() to service_role;
