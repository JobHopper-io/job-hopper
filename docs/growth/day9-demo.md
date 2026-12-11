# Day 9 job alerts: local end-to-end demo

Run on 2026-12-12, branch `growth/day9-job-alerts`, against the local Supabase only
(`supabase functions serve`, `EMAIL_PROVIDER=log`, so no email reached Mailtrap). Nothing
was deployed or pushed to hosted.

## Setup (local only)

- `supabase migration up --local`: main's three pending migrations, then
  `20261215120000_email_event_type_job_alert` and `20261215120100_job_alerts`.
- Env file for `supabase functions serve --env-file …`: `EMAIL_PROVIDER=log`,
  `EMAIL_LOG_BODY=1` (new: the log provider also prints the text body and headers, so the
  confirm and unsubscribe links can be followed), a throwaway `UNSUBSCRIBE_EMAIL_SECRET`,
  `SITE_URL=http://localhost:5173`, `OUTBOUND_POSTAL_ADDRESS`.
- Six `entry_mid` "Data Analyst" jobs in `job_hopper_live`, posted 1 to 6 days ago; latest
  vacancy checks: jobs 2 and 4 `open`, job 6 `closed`, the rest never checked.
- `template_approvals` row for `job_alert_v1` at its current hash (what an admin does on
  `/admin/email-approvals`) and `growth_settings.job_alerts_auto_send = true`.
- Local-only grant: `grant select on template_approvals to service_role`. Tables created
  without explicit grants get no service_role DML on the current local Supabase image (the
  hosted project predates that change). Without it, every gated sender
  (outreach, recovery, job alerts) fails locally with "permission denied".

## Run

The opt-in and confirm go through the public `job-alerts` function (anon key), the send
through `job-alerts-send` (service role, as `run-scheduled-jobs` calls it), the click and
unsubscribe through the links in the logged email. Tokens are masked below.

```
== 1. opt in
{"ok":true,"message":"Check your inbox for a confirmation link."}
status: pending
-- before confirming, a send run sends nothing:
{"mode":"send","due":0,"ready":0,"tooFew":0,"sent":0,"failed":0,"deferred":0,"blockedReason":null}
confirm email logged with: http://localhost:5173/job-alerts/confirm?token=…
== 2. confirm
{"ok":true}
status: active confirmed_at set: true
consent: job_alerts granted=true job_alerts_email_v1
== 3. alert run
{"mode":"send","due":1,"ready":1,"tooFew":0,"sent":1,"failed":0,"deferred":0,"blockedReason":null}
subject: "5 new Data Analyst jobs for you"
"List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
jobs in email: Senior Data Analyst [open]; Marketing Data Analyst [open]; Data Analyst [unverified]; Data Analyst II [unverified]; Business Data Analyst [unverified]
sent jobs recorded: 5
-- run again right away: not due, nothing sent
{"mode":"send","due":0,"ready":0,"tooFew":0,"sent":0,"failed":0,"deferred":0,"blockedReason":null}
== 4. click
click -> HTTP 302 Location: https://jobs.lever.co/demo/5
clicks logged: 1
== 5. unsubscribe (one-click List-Unsubscribe POST to the footer link)
{"ok":true,"email":"…","scope":"marketing"}
status: unsubscribed
suppression: unsubscribe/marketing
consent: job_alerts granted=false
== 6. no more alerts (even with last_sent_at cleared)
{"mode":"send","due":0,"ready":0,"tooFew":0,"sent":0,"failed":0,"deferred":0,"blockedReason":null}
== dashboard counts
{"paid": 0, "active": 0, "clicks": 1, "pending": 0, "signups": 0, "jobs_sent": 5, "alerts_sent": 1, "unsubscribed": 1}
```

The email as the log provider printed it (links shortened):

```
5 new jobs matching "Data Analyst" since your last daily alert.

- Senior Data Analyst · Contoso · Austin, TX
  Apply: …/functions/v1/shortlist/click?token=…&job=…0002
- Marketing Data Analyst · Tailspin · Austin, TX
  Apply: …/functions/v1/shortlist/click?token=…&job=…0004
- Data Analyst · Northwind · Remote
  Apply: …/functions/v1/shortlist/click?token=…&job=…0001
- Data Analyst II · Fabrikam · Remote
  Apply: …/functions/v1/shortlist/click?token=…&job=…0003
- Business Data Analyst · Litware · Remote
  Apply: …/functions/v1/shortlist/click?token=…&job=…0005

Before you apply: run your resume through the free Resume Reality Check: http://localhost:5173/resume-check?utm_source=job_alerts&utm_medium=email&utm_campaign=job_alert_daily

Change your role, locations or frequency: http://localhost:5173/job-alerts/manage?token=…&utm_source=job_alerts&utm_medium=email&utm_campaign=job_alert_daily

--
Job-Hopper, 123 Demo St, Austin, TX 78701
Don't want emails like this? Unsubscribe: …/functions/v1/unsubscribe-email?token=…
```

What it shows:

- Double opt-in: nothing but the confirm email goes out while the row is `pending`; the
  `job_alerts` consent row (wording `job_alerts_email_v1`, with the opt-in's UTMs) is
  written when the link is confirmed.
- Matching: the two verified-open jobs come first, the closed one (job 6) is left out, and
  the unchecked ones follow. All 5 are recorded in `job_alert_sent_jobs`, so none can be
  sent again.
- The apply link is the shortlist click redirect (302 to the stored apply link; the click is
  in `shortlist_events`). Our own links carry `utm_source=job_alerts`.
- The footer's one-click unsubscribe writes `suppressed_emails` (unsubscribe/marketing); the
  trigger flips the subscription to `unsubscribed` and appends a `job_alerts` revoke; later
  runs skip it.

## Covered by tests, not by this run

- `supabase/tests/job_alerts.test.sql`: single-use and 72-hour confirm tokens, a confirm
  lifting an earlier marketing unsubscribe, the 3-8 job limit on alert rows (prospect rows
  still 3-5), reverse recruiting counts unchanged by alerts, signup linking by email and
  the signups/paid counts, grants.
- `supabase/functions/_shared/__tests__/job-alerts.test.ts`: per-IP and per-email rate limits
  (429, nothing recorded, no email), the same answer for an already-active address, fewer
  than 3 jobs means no email (never padded with stale ones), the 21-day window, the per-run
  cap, preview mode (auto-send off: nothing sent), and the unapproved-template block.

## Before turning it on in production

1. Deploy `job-alerts` (verify_jwt off, in `config.toml`), `job-alerts-send`,
   `run-scheduled-jobs` (the new chain; its watchdog seeds the first run and sends one
   "re-seeded" ops alert), `admin-growth-dashboard`, `shortlist` unchanged.
2. `supabase db push` the two migrations.
3. `/resume-check` (the alert email's CTA and the confirm page's button) only exists once
   `growth/day8-resume-check` is merged; ship that first or swap the CTA.
4. Approve `job_alert_v1` on `/admin/email-approvals`, then set
   `growth_settings.job_alerts_auto_send = true` (and `job_alerts_max_per_run`, default 100).
