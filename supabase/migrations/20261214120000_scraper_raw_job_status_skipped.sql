-- scraper_raw_job_status: add 'skipped' (rows deliberately set aside, never processed).
-- Already added by hand on hosted 2026-12-11; `if not exists` makes this a no-op there.
-- On 2026-12-11 the feed restart set aside every pending row scraped more than 21 days
-- earlier, plus 18 rows left in 'processing' by runs that never finished. That was a
-- one-off data fix done by hand on hosted, so it isn't repeated here.
alter type public.scraper_raw_job_status add value if not exists 'skipped';
