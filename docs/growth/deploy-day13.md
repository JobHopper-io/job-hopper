# Day 13: organic growth (SEO pages, QR, widget)

Branch `growth/day13-organic`, built on `growth/day12-corporate`. Not deployed.

## What exists (step 0, read on hosted 2026-12-11)

- **`seo_pages`**: 679 rows, all `indexed = true`. Filled by n8n, not by a migration in this repo.
  - 607 `listing` rows (`/jobs/{role}` and `/jobs/{role}/{city}`), all last generated on 2026-07-13.
  - 72 `content` rows (ghost-job stats per city, and a resume-advice page), generated 2026-07-14 to 2026-07-22.
  - Stored `job_count`, `meta_description` and `intro_copy` are five months old, and `sample_listings` can include jobs that have since closed.
- **Generator**: `scripts/generate-seo-pages.mjs` already runs on every Netlify build (`netlify.toml`) and writes static pages, `/jobs/browse` and `sitemap.xml`. Before Day 13 it rendered the stored rows as they were. There was no `robots.txt`.
- **Beacon**: the `log-seo-page-view` edge function calls `increment_seo_page_view`, which writes to `seo_page_views` (daily rows). It skips bots and only counts paths that are in `seo_pages`. `/admin/seo-performance` and `/admin/acquisition-channels` already report views and signups.
- **Jobs**: `job_hopper_live` has 21,924 jobs, 21,623 with `closed_at` null. No job has been added since 2026-11-12, and no open job was posted in the last 30 days. Most open jobs were posted between March and October 2026. Vacancy checks (`job_vacancy_checks`) have covered about 5,000 jobs so far.
- **Slug rule**: role slug = `role_category`; city slug = the slugified text before the first comma of `location`. This reproduces the stored pages (live Cleveland operations count: 518 vs 507 stored).

## Step 1: SEO pages

- Listing pages are rebuilt at build time from jobs that aren't closed (`closed_at is null`) and were posted within `MAX_JOB_AGE_DAYS` (45) days. When `posted_date` is null, `created_at` is used instead. Stored `sample_listings` and `job_count` are ignored.
- Up to 10 jobs are shown. Jobs whose latest vacancy check is `open` come first, then `likely_open`, then the rest, newest first within each group.
- Pages with fewer than 5 such jobs aren't generated, linked or put in the sitemap. On hosted data on 2026-12-11, that's **1 listing page** (Engineering in New York, 6 jobs) and 606 dropped. Only 22 jobs qualify, all engineering, posted 2026-10-27 to 2026-11-08. They age out by 2026-12-23, so the page count reaches 0 unless job ingestion (stopped 2026-11-12) resumes. `netlify.toml` sends a missing `/jobs/*` page to `/jobs/browse` (302), so a crawler never gets an empty SPA shell for it.
- Stored text is used only if it's under 30 days old and complete. Otherwise the page uses a plain template with the live count: for example, "518 open operations jobs in Cleveland, OH, updated December 2026." Today every page uses the template.
- No `JobPosting` schema; the page markup is `ItemList` + `BreadcrumbList` only, as before.
- The signup CTA carries `utm_source=seo&utm_medium=organic`. The beacon is unchanged.
- `sitemap.xml` now also lists the public marketing pages. The new `robots.txt` blocks app-only and redirect paths and points to the sitemap.
- Content (ghost-jobs) pages are still rendered from their July stats. They contain no job listings, so the threshold doesn't apply, but their numbers are stale too. Refreshing them is n8n's job.

## Step 2: QR codes

- `/go/<campaign>` (Vue route) calls `record_qr_scan`, which writes a row to `qr_scans` (anon may execute; malformed slugs are ignored). It then redirects to the campaign's landing page with `utm_source=qr&utm_medium=qr&utm_campaign=<campaign>`, and sets the same values as first touch in sessionStorage.
- Campaigns and their landing pages live in `src/lib/qrCampaigns.ts`. An unknown but well-formed campaign still counts, and lands on `/`.
- `node scripts/generate-qr-codes.mjs [campaign ...]` writes a PNG (1024 px) and an SVG per campaign into `qr-codes/` (gitignored). It uses the `qrcode` dev dependency, with no external service. `SITE_URL` and `OUT_DIR` override the defaults.

## Step 3: widget prototype

- `public/widget/job-hopper-widget.js` is one script tag. It renders a role + location box in a shadow DOM. Submitting opens `/register?role=…&location=…&utm_source=widget&utm_medium=embed&utm_campaign=<embedding host>` in a new tab.
- The demo page is `/widget/demo.html` (noindex).
- There's no tracking beyond the UTMs.
- There's no public job search, so the widget lands on signup. `/register` doesn't read `role` or `location` yet. Prefilling onboarding with them is the next step if the widget gets used.

## Step 5: salary and career-transition tools: deferred

The data isn't reliable enough:

- There are no BLS, O*NET, SOC or other salary/occupation tables in the DB.
- Pay fields: 13,519 of 21,623 open jobs (63%) have `pay_min` or `pay_max`. They mix hourly (7,375) and yearly (5,967) pay, plus a few monthly, weekly and daily figures. The rows are scraped postings, not wage surveys.
- `role_category` has 6 buckets. "Operations" covers everything from fish-counter clerks to operations managers, so a "salary for operations in Cleveland" figure would be misleading.
- Career transitions need an occupation taxonomy with skills, such as O*NET, and we have none.
- No new jobs since 2026-11-12, so even posting-based ranges would be a snapshot.

Revisit once an O*NET/BLS import exists (both are public data), or once jobs carry a SOC code.

## Step 6: dashboard

`/admin/growth-dashboard` has an "Organic: SEO, QR and widget" section. It shows:

- SEO page views (30 days and all time) and the top pages
- signups by `utm_source` (seo, qr, widget), all time and 30 days. SEO also counts signups with an SEO `landing_path` and no UTM, the same rule as `_shared/acquisition-channel.ts`.
- QR scans and signups per campaign
- widget signups per host

The data comes from `organic_growth_counts()`, which only the service role can execute.

## Deploy (not done)

1. `supabase db push`: applies `20261213120000_qr_scans.sql` (`qr_scans`, `record_qr_scan`, `organic_growth_counts`), after the Day 12 corporate inquiry migration.
2. `supabase functions deploy admin-growth-dashboard`.
3. `npm run db:types` against hosted. Then remove the `record_qr_scan` cast in `src/lib/qrScans.ts`.
4. Netlify build. It needs `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SITE_URL` and `SIGNUP_URL`, which are already set for the existing generator. The generator now also reads `job_hopper_live` (about 22 paged requests).
5. After deploy, check:
   - `curl -sI https://job-hopper.io/robots.txt`
   - `/sitemap.xml`
   - a dropped page redirects to `/jobs/browse`
   - `/go/campus-fair` lands on `/international-students?utm_source=qr…`
   - `/widget/demo.html` works
6. Submit the sitemap in Google Search Console.

## Tests

- `node --test scripts/generate-seo-pages.test.mjs scripts/qr-and-widget.test.mjs` covers:
  - threshold
  - closed jobs excluded
  - stale-text fallback
  - canonical/meta/CTA/beacon, and no JobPosting
  - sitemap/robots
  - QR redirect and script
  - widget URL
- `supabase/tests/qr_scans.test.sql` checks that anon can record scans, malformed campaigns are ignored, and anon can't read `qr_scans` or the counts.
