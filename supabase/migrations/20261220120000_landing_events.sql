-- First-party events from the TrafficJunky landing pages (go.job-hopper.io, /landing).
-- Written only by the public landing-events edge function (service role) through
-- record_landing_event(). No IPs or other personal data in landing_events; the per-IP rate
-- limit keeps SHA-256 IP hashes in a separate table that is pruned to the last hour.

create table public.landing_events (
  id bigint generated always as identity primary key,
  page text not null check (page in ('lp1', 'lp2')),
  event text not null check (event in ('page_view', 'video_started', 'video_unmuted', 'video_50', 'video_complete', 'cta_click')),
  tj_click_id text check (char_length(tj_click_id) <= 200),
  utm_campaign text check (char_length(utm_campaign) <= 200),
  utm_content text check (char_length(utm_content) <= 200),
  user_agent_short text check (char_length(user_agent_short) <= 40),
  created_at timestamptz not null default now()
);
create index landing_events_page_created_at_idx on public.landing_events (page, created_at);
create index landing_events_tj_click_id_idx on public.landing_events (tj_click_id) where tj_click_id is not null;
alter table public.landing_events enable row level security;
-- No policies: anon/authenticated can't read or write; service_role bypasses RLS.
grant select, insert on public.landing_events to service_role;

create table public.landing_event_hits (
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index landing_event_hits_ip_created_idx on public.landing_event_hits (ip_hash, created_at);
alter table public.landing_event_hits enable row level security;
grant select, insert, delete on public.landing_event_hits to service_role;

-- Returns false when the IP is over its limit (event dropped). Server-only: no grant.
-- ponytail: count-then-insert can let a burst slip a few events past the limit; fine for
-- analytics. 120 per 10 min per IP is loose on purpose, mobile carriers put many people
-- behind one IP (CGNAT); a page session sends at most ~6 events.
create or replace function public.record_landing_event(
  p_ip_hash text,
  p_page text,
  p_event text,
  p_tj_click_id text,
  p_utm_campaign text,
  p_utm_content text,
  p_user_agent_short text
)
returns boolean
language plpgsql
set search_path = public
as $$
begin
  if (select count(*) from landing_event_hits
      where ip_hash = p_ip_hash and created_at > now() - interval '10 minutes') >= 120 then
    return false;
  end if;

  insert into landing_event_hits (ip_hash) values (p_ip_hash);
  insert into landing_events (page, event, tj_click_id, utm_campaign, utm_content, user_agent_short)
  values (p_page, p_event, p_tj_click_id, p_utm_campaign, p_utm_content, p_user_agent_short);

  -- Keep the hits table to the rate window; ~1 in 50 calls pays for the prune.
  if random() < 0.02 then
    delete from landing_event_hits where created_at < now() - interval '1 hour';
  end if;
  return true;
end;
$$;
