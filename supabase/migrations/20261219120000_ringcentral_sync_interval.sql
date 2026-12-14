-- ringcentral-sync runs every growth_settings.ringcentral_sync_interval_hours (default 72,
-- i.e. every 3 days) instead of every 15 minutes. Changing the value takes effect when the
-- next run enqueues the one after it; no deploy needed. Reps can still sync on demand
-- from /admin/calls ("Sync now").
alter table public.growth_settings
  add column ringcentral_sync_interval_hours integer not null default 72
    check (ringcentral_sync_interval_hours between 1 and 720);
