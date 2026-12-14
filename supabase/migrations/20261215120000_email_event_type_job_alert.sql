-- email_events.type for job alert emails (job-alerts-send). Its own file: a new enum value
-- can't be used in the transaction that adds it.
alter type public.email_event_type add value if not exists 'job_alert';
