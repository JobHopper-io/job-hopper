-- Public bucket for the TrafficJunky landing-page videos (go.job-hopper.io), so large media
-- stays out of git. Read is public via /storage/v1/object/public/landing-media/<file>; there
-- are no storage.objects policies, so only the service role (supabase storage cp --linked)
-- can upload. Files are versioned by name (lp1-v1.mp4, lp1-v2.mp4) and uploaded with
-- Cache-Control "max-age=31536000, immutable": a swap is a new name, never a stale cache.
-- landing/scripts/prepare-video.sh prints the exact upload command and URL.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('landing-media', 'landing-media', true, 52428800, array['video/mp4', 'video/webm', 'image/jpeg'])
on conflict (id) do nothing;
