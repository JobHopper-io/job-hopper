## Database overview (Supabase)

- **Primary schema source**: `src/types/supabase.ts` (Supabase‑generated `Database` type, regenerated via `npm run db:types`).
- **Convenience type aliases**: `src/types/database.ts` provides shorter type names (`Profile`, `Subscription`, `Product`, etc.) and globally-used custom types (`AddonType`, `Addon`). This file imports from `supabase.ts` where applicable and is safe to edit (won't be overwritten when regenerating types).
- **This document** only captures high‑level entities, relationships, and business rules that are not obvious from raw types.
- For exact columns, types, and enums, always refer to `src/types/supabase.ts`. When writing code, prefer importing convenience aliases from `@/types/database`.

## Core entities

### profiles
- **Meaning**: End-user profiles for the app; each profile may have a Stripe customer and uses job‑hopping features.
- **Key relationships**:
  - Each profile has at most one `stripe_customer_id` (set when the user completes checkout or is created by the checkout flow).
  - `subscriptions` rows reference `profile_id`; there is no `profiles.subscription_id`. A profile can have **multiple active subscriptions**: all such rows are considered active; the app uses every active subscription when deriving products, tier, and addons.
- **Non‑obvious rules**:
  - Profile fields (e.g. `resume_bucket_key`, preferences, target roles) should be treated as part of a single logical profile object when updating to avoid partial, inconsistent saves.
  - Phone number is stored on profiles and must be unique (normalized to digits for comparison).
  - `onboarding_completed` is set when the user finishes onboarding: via the Stripe webhook on `checkout.session.completed` (paid path), or via the `complete-onboarding` Edge Function (free path). It is not set by direct client updates to `profiles`.
  - **Acquisition attribution**: `landing_path`, `utm_source`, `referrer_host`, `utm_campaign`, `utm_medium` are first-touch signup attribution, captured client-side into `sessionStorage` (`src/App.vue`'s `onMounted`) and written **once**, at profile creation, by the `handle_new_user()` trigger — nothing ever updates them afterward, so "first touch wins" is inherent, not something application code has to enforce. `created_at` doubles as the first-touch timestamp; there's no separate field for it. Paid-ad clicks from the TrafficJunky landing pages also carry `utm_content` (the ad), `tj_click_id` (TrafficJunky click id, for the trial-start postback) and `ad_landing_page` (`lp1`/`lp2`, from the `lp` param); these are written once by the separate `record_signup_ad_attribution()` trigger right after `handle_new_user()`, and aren't user-editable. Priority for deriving a human-readable channel (`utm_source` > `landing_path` → `"seo"` > `referrer_host` → `"<host> (organic)"` > `"direct"`) lives in `supabase/functions/_shared/acquisition-channel.ts`, not stored as a column. `referred_by_institutional_lead_id` is a best-effort link (same trigger, email match against `institutional_leads.contact_email`) from a signup back to the specific outbound lead it came from — expected to be null most of the time, since real institutional signups usually come from a student/employee, not the decision-maker who was actually emailed.

### institutional_leads
- **Meaning**: B2B/institutional sales pipeline — universities, employers doing layoffs, career-partner businesses, and workforce organizations — fed by both outbound connectors and inbound partner-page form fills. Not related to `profiles`/B2C signups except via the best-effort `profiles.referred_by_institutional_lead_id` link above.
- **RLS**: enabled with **no policies** — inaccessible to `anon`/`authenticated`. All writes go through service-role code: the outbound connector scripts (`scripts/*.mjs`) or the `submit-partner-lead` Edge Function (public partner-page form submissions).
- **`category`** (plain text, no CHECK constraint or enum — this list is enforced only in application code, currently `submit-partner-lead`'s `VALID_CATEGORIES`): `university` (career-services offices *and* international-student offices — same category, different outreach persona/copy), `employer` (WARN-notice layoffs *and* outplacement/transition firms), `career_partner` (career coaches, resume businesses, and Apollo-discovered career-partner orgs), `workforce_org` (workforce development organizations — added for the `/workforce` partner page since none of the other three fit).
- **`source`**: distinguishes how a row originated — `college_scorecard`, `warn`, `apollo_career_partner` (outbound connectors, see `scripts/`), `landing_page_form` (inbound, from a partner page). `UNIQUE (organization_name, source)` is the upsert key everywhere a row for this org/source pair might already exist.
- **Non-obvious rules**:
  - A partner-page resubmission for an org that already has a `landing_page_form` row resets `status` to `'new'` — a fresh inbound fill is treated as a real re-engagement signal, not a duplicate to ignore.
  - Because the upsert key is `(organization_name, source)` and not `organization_name` alone, a landing-page fill for an org that already has an *outbound-sourced* row (e.g. `college_scorecard`) does **not** update that row — it inserts a second row for the same real-world org, one per source. This matches the build spec's own literal upsert SQL; org-level (cross-source) dedup was not built.
  - **Sales stage** (Day 12, `20261211120000_b2b_pipeline.sql`): `stage` is `new → researched → contacted → replied → meeting → proposal_sent → negotiating → won / lost`, and `lost` requires a `lost_reason` (`no_budget`, `no_need`, `bad_timing`, `chose_competitor`, `no_response`, `unreachable`, `not_a_fit`, `other`). `stage` and the older `status` are kept in step by a trigger: a status-only write (outbound scripts, reply classifier, bounce webhook) moves the stage forward only, never out of won/lost (`bounced`/`dead` → `lost`); a stage write mirrors into status (keeping `bounced`). Outbound selection takes `status in ('new', 'researched')`. Admins move stages with `set_institutional_lead_stage` (via `admin-institutional-leads`). Every change is logged in `institutional_lead_stage_events` (who, when, source, note). `institutional_pipeline_counts()` feeds the pipeline view and growth dashboard.
  - **Sponsor evidence** (WARN employers): `refresh_warn_sponsor_evidence()` matches WARN leads to `employers` by `normalize_employer_name` (the SQL port of `sponsorship_scope.normalize_employer_name`), then a single-employer alias; umbrella filers are never matched. It stores `sponsor_evidence` (filings and certified filings in the last 2 years, top roles) and `sponsor_score_boost` (+10/15/20 for 3/10/50+ certified). `opportunity_score = least(100, opportunity_score_base + sponsor_score_boost)`, kept by a trigger, so a connector rewrite of the score keeps the boost. The evidence is about the employer's filing history only; nothing says or implies that any employee holds a visa. The WARN connector refreshes it after each import.
  - **Corporate inquiry** (`/outplacement`, `20261212120000_corporate_inquiry.sql`): `submit-partner-lead` with an `inquiry` calls `record_corporate_inquiry`, which reuses the employer/career_partner lead with the same normalized name (any source) or creates a `landing_page_form` one, and moves it to `replied` (forward only; a lost lead is reopened, a won one is left). The inquirer becomes the contact; a different earlier contact is kept in `signals.previous_contact`, and the inquiry details in `signals.inquiry`.
  - **Research notes** (Day 12, `scripts/day12-research-orgs.mjs`): `signals.research` = `{why, package, angle, researched_at}`, built only from data on the lead.
  - `status = 'bounced'` (Build 07-08, Deliverability Monitoring) is set by the `mailtrap-bounce-webhook` Edge Function when Mailtrap reports a hard bounce for `contact_email`. Since `scripts/outbound-live-send.mjs` only queries `status in ('new', 'researched')`, a bounced lead is never picked up again — it isn't reset back to `'new'`, so no separate suppression check is needed to stop re-sending it. `provider_message_id` (set on a successful live send), `last_send_error`, and `last_send_attempted_at` are also tracked directly on the row — this plus `status`/`campaign` is the whole audit trail at current volume; no separate log table was built for live sends (only the dry-run path writes to `outbound_dry_run_log`).

### calls, call_extractions, call_transcripts, objections, call_followup_drafts (sales copilot)
- **calls**: one row per phone call, with at most one subject: a `prospect_id`, `institutional_lead_id` or `profile_id`. There are three sources:
  - **manual**: a rep pasted notes in `/admin/calls`. The call must have a subject.
  - **queue**: a rep pressed "Start call" in `/admin/call-queue`. The row (status `scheduled`) exists before the call, and the RingCentral sync fills it in when an outbound call to the same number shows up within 30 minutes. Pasting notes marks it `completed`.
  - **ringcentral**: copied by `ringcentral-sync` every `growth_settings.ringcentral_sync_interval_hours` (default 72, i.e. every 3 days), or on demand with "Sync now" on `/admin/calls` (metadata only), keyed by `ringcentral_call_id`. Each run reads everything since `ringcentral_sync_state.synced_through` minus a 1-day overlap, so re-reads are idempotent upserts. A RingCentral call whose number matches nobody, or more than one person, has no subject; that's the triage list.
- **Per-call recording consent**: `recording_consent` and `consent_reason`. Only recordings where the other party heard an announcement count. `transcript_status` is never `transcribed`: there's no speech-to-text, because midium has none.
- **`disposition`** (`interested`, `follow_up`, `not_interested`, `do_not_call`, `wrong_number`) is what the rep confirmed. `not_interested` and `do_not_call` stop all future calls to that person.
- **call_extractions**: one per call. Goals, needs, preferences (location, relocation, remote), next steps, pain point, timing (only the person's own timeline) and suggested disposition, extracted by the LLM from the call's notes (`_shared/call-extraction.ts`), plus the model and prompt version.
- **objections**: one row per objection, with a `category` and the verbatim quote in `notes`. An objection whose quote isn't in the notes is never stored.
- **call_transcripts**: the text an extraction ran on (pasted notes today), deleted after 90 days.
- **call_followup_drafts**: one per call, a follow-up email drafted after the extraction. It's sent only when a rep approves it (`pending_approval` → `sending` → `sent`/`send_failed`, or `discarded`), through `sendEmail` as marketing.
- **Call queue and funnel**: `call_queue_facts()` lists who can be called and the facts behind it (attempts in 14 days, permanent stop, follow-up due, suppression). Exclusions and ranking are applied in `_shared/call-queue.ts`. `call_funnel_counts()` measures completed calls → meeting within 14 days → paid within 30 days, by rep, audience and objection category.
- **Phone numbers**: `prospects.phone` and `institutional_leads.phone` are nullable E.164 (`+15125550142`), checked by a constraint. `profiles.phone_number` stays digits-only. `match_call_subject()` compares all three through `normalize_phone_e164()`.

### University partners (partner_staff, partner_seat_releases, institutional_leads.email_domains)
- **Meaning**: A *partner* is an `institutional_leads` row with a pilot (`trial_grants`) and/or paid license (`org_accounts`); both already hang off `institutional_lead_id`, so the portal works across the pilot → paid lifecycle. `/partner` is the university staff view, `/admin/partners` and `/admin/partner-dashboard/:leadId` are ours; all three read through the `partner-portal` Edge Function.
- **Seat claiming**: `institutional_leads.email_domains` lists student email domains. `claim_partner_seat()` (RPC, called by the router guard after sign-in) links the caller to a seat — a named `org_seat_invites` row first, then by domain: paid org seats before the running pilot. It **only runs for a confirmed email** (never from `handle_new_user()`), so unverified signups can't burn a university's seats. Also covers users who had an account before their university partnered. `profiles.partner_seat_claimed_at` records when (null = claimed at signup).
- **`partner_staff`**: university staff emails (lowercase enforced) allowed into `/partner`; matched by exact email, never `ilike`. Staff are excluded from the domain claim and are routed to `/partner` instead of seeker onboarding (`is_partner_staff()` RPC).
- **`partner_seat_releases`**: seats a partner freed up (graduated students). Blocks the domain claim from re-granting; delete the row to let the student back in. Releasing keeps the purchased seat count/Stripe quantity (unlike admin `revoke_seat`, which shrinks the license).
- **Engagement signal**: `profiles.last_active_at`, bumped by `touch_last_active()` (router guard, once per page load, throttled to one write/hour). "Active" everywhere in partner analytics = latest of that and `auth.users.last_sign_in_at` within 30 days — sign-in alone undercounts, since sessions refresh silently.
- **Admin list**: `partner_summaries()` (service_role only) — per-partner seat holders / onboarded / activated / active-30d / applications-30d in one query. Monthly value = seats × base-plan `products.price_cents`, the same amount `admin-org-accounts` invoices via Stripe quantity.
- **Analytics**: `partner_insights(lead_id, since)` (service_role only; `since` scopes activity to a period, null = all time) returns the roster (counts/status per seat holder — never which companies a given student applied to), 12-week trends, and a cohort-level top-employers aggregate. Only seat holders count, not `referred_by_institutional_lead_id` (that links the emailed decision-maker, not students).
- **License grace period**: `org_account_is_live(org_id)` is the single rule for whether a paid license grants access: `org_accounts.status = 'active'` and its subscription is `trial`/`active`, or `past_due` for under 30 days (universities pay by PO and are routinely late). `subscriptions.past_due_since` is set/cleared by the `subscriptions_track_past_due` trigger, so all three status writers (stripe-webhook, reconcile-subscriptions, admin-stripe-reconcile) maintain it. Used by `resolveBaseTier`, `daily-job-matching` and the partner dashboards.
- **Pilot reminders**: `partner-pilot-reminders` (daily, self-rescheduling via `scheduled_jobs`) emails a pilot's `partner_staff` and the team 14 and 3 days before `trial_grants.expires_at` and once after it ends (within 7 days), skipping partners with a live license. `trial_grants.reminder_14d_sent_at` / `reminder_3d_sent_at` / `ended_notice_sent_at` make each send once; a reminder is only stamped when at least one email succeeded.
- **Seat holders get matching**: `daily-job-matching` enqueues onboarded seat holders of live pilots/licenses (not just personal subscriptions) and skips license billing contacts; `run-job-search` gates on `resolveBaseTier`.
- **Pay-first licenses**: no new free pilots are offered; `create_org_account` inserts the license as `org_accounts.status = 'pending_payment'` and it becomes `active` (seats claimable and usable) only when its first invoice is paid: stripe-webhook `invoice.paid`, with `partner-portal` overview as a fallback that checks Stripe on dashboard load. Existing `trial_grants` pilots keep running until they expire.
- **Pilot → paid**: `admin-org-accounts` `create_org_account` moves the lead's pilot students onto the new paid seats (and rejects a license smaller than the pilot's headcount).
- **RLS**: both tables enabled with no policies (service-role only).

### subscriptions
- **Meaning**: One row per Stripe subscription; Stripe is the source of truth. Subscription and product data are written only by the `stripe-webhook` Edge Function.
- **Key relationships**:
  - Each subscription belongs to one profile
  - Subscription items (recurring products) are stored in `subscription_product` (subscription_id + product_id → `products`).
- **Non‑obvious rules**:
  - `status` uses enum `subscription_status`: `trial` | `active` | `past_due` | `canceled`. Map Stripe `trialing` → `trial`, `active` → `active`, `past_due` → `past_due` (its own status since migration `20260720120000_subscription_status_past_due.sql` — before that it was folded into `active`, which wrongly granted paid access on a failed payment), `canceled`/`unpaid`/`expired` → `canceled`.
  - **Entitled subscriptions**: any row with `status IN ('trial','active')` is entitled (grants base-tier access); `past_due` is deliberately non-entitling (see `_shared/base-tier.ts`). A profile can have multiple entitled subscriptions; the app does not choose a single “current” one—it considers all entitled rows when deriving products and entitlements.
  - Rows are not deleted when Stripe cancels; status is set to `canceled` for history.

### products
- **Meaning**: Catalog of products used for display, pricing, and gating. The catalog is **DB-only**; Supabase products are the source of truth, and each product may have a canonical Stripe Product referenced by `stripe_product_id`. Stripe products/prices are created as a projection of this table and are looked up by `stripe_product_id`.
- **Columns**: `id`, `key`, `display_name`, `description` (text), `price_cents` (integer), `category` (enum `product_category`), `stripe_product_id` (text, nullable), `available_for_purchase` (boolean, default `true`).
- **Key relationships**:
  - Referenced by `subscription_product` (products on a subscription) and `resume_products` (resume upgrade and per-job resume advice purchases).
- **Non‑obvious rules**:
  - `category = 'base_plan'` for recurring base subscription plans.
  - `category = 'subscription_addon'` for recurring add-ons attached to a subscription (billed monthly alongside the base plan).
  - `category = 'one_time_addon'` for one-time purchase add-ons that complement a subscription/profile (e.g. resume upgrade).
  - `category = 'one_time_item'` for one-time purchase products that are not conceptually part of a subscription bundle (e.g. per-job resume advice, bought from a job match with `job_match_id` in checkout metadata).
  - For billing semantics, `base_plan` and `subscription_addon` map to recurring Stripe prices; `one_time_addon` and `one_time_item` map to one-time prices.
  - `stripe_product_id` is **derived** and used only as an operational mapping to Stripe. Supabase remains the source of truth for the catalog; Stripe is a projection/cache.
  - `available_for_purchase`: when `false`, the product is hidden from catalog UIs (`getBasePlanProducts` / `getAddonProducts` filter) and rejected by `create-checkout-session` and `modify-subscription` so it cannot be newly purchased; rows are retained for existing subscribers and Stripe ID mapping (e.g. retired subscription add-ons such as `premium_insights` / `interview_prep`).
  - Frontend derives tier (base plan) and addons from these rows; use `key`, `display_name`, `description`, and `price_cents` from the DB. Use `getBasePlanProducts()` and `subscriptionAPI.getAddonProducts()` for subscription bundle catalog; use `resumeProductsAPI.getResumeAdviceProduct()` for the per-job resume advice row (`one_time_item`). Checkout accepts our product ids; the create-checkout-session Edge Function loads products by id, ensures a canonical Stripe Product per Supabase product, and builds Stripe line items with `price_data.product = stripe_product_id`. The Stripe webhook maps subscription items and one-time lines back to Supabase products by joining on `products.stripe_product_id`.

### subscription_product
- **Meaning**: Join table: which products are on each subscription (one row per subscription × product).
- **Key relationships**:
  - `subscription_id` → `subscriptions.id`, `product_id` → `products.id`. UNIQUE(`subscription_id`, `product_id`).
- **Non‑obvious rules**:
  - Updated by webhook `customer.subscription.updated` to match Stripe subscription items exactly (add missing, remove extras).
  - Stores `stripe_subscription_item_id` for each `(subscription_id, product_id)` so Stripe subscription items can be updated or cancelled individually without treating Stripe as a source of truth.

### resume_products
- **Meaning**: Lifecycle records for resume-related one-time purchases: initial resume overhaul (`resume_upgrade`) and per-job resume advice (`per_job_resume_advice`). Each row represents a single purchase and its status through fulfillment.
- **Key relationships**:
  - `profile_id` → `profiles.id`, `product_id` → `products.id`, `job_match_id` → `job_matches.id` (nullable).
  - UNIQUE(`profile_id`, `job_match_id`, `product_id`): at most one per-job purchase per job per profile; resume upgrade uses `job_match_id` null.
- **Non‑obvious rules**:
  - Populated by webhook `checkout.session.completed` from one-time line items for products with `key IN ('resume_upgrade', 'per_job_resume_advice')`. For `per_job_resume_advice`, `job_match_id` is set from session metadata; for `resume_upgrade` it stays null.
  - `improvements_text` stores plain-text LLM output: `freemium-resume-advice` awaits `fulfillResumeAdvice` (`_shared/resume-advice-fulfillment.ts`), which calls the LLM directly and sets `improvements_text`, `status = 'complete'`, `completed_at` (or `status = 'failed'` + a user-facing `error_message`).
  - `status` enum: `pending` | `complete` | `failed` | `cancelled`; default `pending`. `completed_at` set when fulfillment ends.
  - Every failure is refunded by `refund_resume_advice()` (idempotent): the Core/Premium daily credit (`daily_usage_date`, cleared on refund) or the Free lifetime credit (`freemium_credit_held`, cleared on refund). A retry of a failed row that still holds its credit costs nothing; a retry of a refunded one consumes a fresh credit.
  - `requested_at` is when the current attempt started (insert, and every time the row goes back to `pending`, via trigger). The `run-scheduled-jobs` sweeper fails and refunds rows still `pending` 10 minutes after `requested_at` (the worker died mid-request).
  - Only service_role (e.g. edge functions) writes; authenticated users can SELECT their own rows via RLS.

### resume_checks
- **Meaning**: One row per run of the free public Resume Reality Check (`/resume-check`, edge function `resume-check`). No account involved.
- **Non‑obvious rules**:
  - `ip_hash` is sha256 of the client IP, the per-IP rate-limit key (3 checks per 24h). The IP itself is never stored.
  - The uploaded file sits in the private `resume-checks` storage bucket (5 MB, PDF/DOCX, no storage policies, so service role only) at `file_path`. `run-scheduled-jobs` deletes it 24h after upload and sets `file_path` null + `file_deleted_at`. The extracted text is never stored; `feedback` (jsonb: summary, skills, formatting, achievements, alignment) is.
  - `email_normalized` / `email_captured_at` are set when the visitor gives an email to see full results (3 unlocks per email per 24h). `marketing_consent` mirrors the optional opt-in; an opt-in is also written to `consent_records` (source `resume_check`). No "not granted" row is written, so an opt-in given elsewhere is never revoked here.
  - Service role only (RLS on, no grants). `resume_check_counts()` feeds `/admin/growth-dashboard`.

### freemium_settings
- **Meaning**: Single-row table (`id = 1`) with platform-wide caps: `max_job_searches` (manual match runs for users without an active subscription), `max_resume_advice` (free per-job resume advice redemptions before Stripe checkout), and `max_premium_insights` (free Hiring Intel / hiring-contact lookups per profile before requiring the subscription add-on or waiting for quota).
- **Non‑obvious rules**: Any authenticated user may read the row (for UI counts). Only `admin` or `super_admin` may update it (RLS). A cap of `0` disables that freemium feature. Defaults are `3` / `3` / `3` at install; admins change values in **Admin → System Settings**.

### freemium_usage
- **Meaning**: One row per `profile_id` tracking freemium usage and the tier key used for manual job searches when the user does not have an active subscription.
- **Key columns**: `selected_tier_key` (`products.key` for a base plan tier), `job_searches_used`, `resume_advice_used`, `premium_insights_used`, timestamps.
- **Non‑obvious rules**:
  - Row is created when a user completes onboarding (free `complete-onboarding` path or paid `checkout.session.completed` webhook) or by backfill for existing onboarded profiles. Counters are incremented only by backend (Edge Functions / SECURITY DEFINER RPCs); authenticated users may **SELECT** only their own row (RLS). There is no client `INSERT`/`UPDATE` on this table.
  - Atomic consumption for job searches uses `try_consume_freemium_job_search(profile_id)` (service_role only). Free resume advice uses `redeem_freemium_resume_advice(profile_id, job_match_id, product_id)` which increments quota and inserts a `pending` `resume_products` row in one transaction. Hiring Intel uses `redeem_freemium_premium_insights` / `refund_freemium_premium_insights` with `job_hiring_contacts` (see `docs/apollo-limits.md`).

### apollo_limits
- **Meaning**: One row per backend **process** that calls paid Apollo APIs (`name` e.g. `premium_insights`, `job_processor`). Columns include `usage` (credits consumed in the current billing period) and `credit_limit` (monthly cap; `0` disables that process).
- **Non‑obvious rules**: Authenticated users may **SELECT** all rows (for UI gating and admin display). Only admins may **UPDATE** `credit_limit` (RLS). `usage` is updated only via SECURITY DEFINER RPCs (`try_consume_apollo_credits`, `refund_apollo_credits`) and the monthly reset (`reset_apollo_limits_usage`, service role). See **`docs/apollo-limits.md`** for consume/refund semantics and cron reset.

### job_hiring_contacts
- **Meaning**: Per profile and job match, stores Hiring Intel pipeline status and results: `status` (`pending` | `complete` | `failed` | `cancelled`), `contacts` (JSON array of hiring contacts), optional `company_summary`, `error_code`, optional `org_disambiguation_options` (JSON array of Apollo org candidates when scores fall in the ambiguity band and the user must pick an employer), timestamps. At most one `pending` row per profile (partial unique index).
- **Non‑obvious rules**: Users may **SELECT** their own rows (RLS). Writes are performed by the `premium-insights` Edge Function (service role). Freemium redemption increments `freemium_usage.premium_insights_used` in the same transaction as creating or re-opening a row; `refund_freemium_premium_insights` deletes a still-`pending` row and decrements usage if the pipeline fails before completion. When `org_disambiguation_options` is set, the client should prompt the user to choose among those Apollo orgs (or decline); the list includes every candidate above the configured ambiguity floor (see `docs/apollo-limits.md`). The edge function clears it after selection, decline, or terminal failure.

### company_apollo_cache
- **Meaning**: Deduplicates Apollo organization resolution by `cache_key` (normalized company name + location region) with `apollo_organization_id`, `primary_domain`, and TTL (`expires_at`).
- **Non‑obvious rules**: Written only by service role (e.g. `premium-insights`). Not exposed to the client.

### company_apollo_search_miss
- **Meaning**: Short-lived negative cache keyed by the **same** `cache_key` as `company_apollo_cache`. When org/contact resolution recently failed for that company/region, the row prevents repeat Hiring Intel runs from redeeming freemium quota or spending Apollo credits until `expires_at` (typically about a week).
- **Non‑obvious rules**: Written only by service role (`premium-insights` on definitive resolution failures). Not exposed to the client. Rows are not a substitute for `company_apollo_cache` positive hits.

## Job and lead data (job_hopper_live, raw_jobs, bd_leads, exclusion_lists, enriched_lead)
- **Meaning**: Various tables representing job postings, lead enrichment, and exclusions for outreach/processing pipelines.
- **Key relationships**:
  - These tables currently have no explicit foreign‑key links to `profiles` or `subscriptions` in the generated types; linkages are done via shared fields (e.g. company name, job metadata) or app‑level logic.
- **Non‑obvious rules**:
  - `bd_leads` rows consist of `id`, `created_at`, `company_name`, and `status`, with a unique constraint on `company_name`. `status` uses the `bd_leads_status` enum (see enum values in `supabase.ts`); default is `'Ready to Process'`.
  - `exclusion_lists` rows should be treated as “do not contact”/“do not process” markers when matching jobs or companies for outbound flows. Each row consists of `id`, `created_at`, and `company_name`, with a unique constraint on `company_name`.
  - `enriched_lead` and `raw_jobs` often contain semi‑structured JSON metadata (`apollo_metadata`, `icypeas_meta_data`, `"apollo data"`, `"Meta Data"`); downstream logic should treat these as opaque blobs unless there is explicit parsing logic.
  - `scraper_raw_jobs.status` (`scraper_raw_job_status`) is the job processor's queue state:
    - `pending`: scraped, waiting to be claimed.
    - `processing`: claimed by `claim_scraper_raw_jobs()`, which takes the oldest pending rows first. A row stays here if its run dies.
    - `processed`: done, whether it was inserted into `job_hopper_live`, `bd_leads` or the exclusion list.
    - `skipped`: deliberately set aside and never processed, usually because the posting was too old to be worth processing. Nothing claims `skipped` rows, and nothing moves them back automatically. The first use was the 2026-12-11 feed restart: pending rows scraped more than 21 days earlier, plus 18 rows stuck in `processing`.
  - `job_hopper_live.subscription_tier` references `products.key` (which base-plan bucket the posting belongs to). The job-matching algorithm only considers jobs whose tier equals at least one `products.key` for a `base_plan` row on the profile’s trial/active subscriptions, **or** (for manual freemium runs) the tier key on `freemium_usage.selected_tier_key` when `match-jobs` is invoked with an explicit tier override.

### job_matches
- **Meaning**: Records which jobs have been matched to which profile over time; this is the primary source for the user-facing “Recent job matches” and Job Browsing UI.
- **Key relationships**:
  - `profile_id` → `profiles.id`
  - `job_id` → `job_hopper_live.id`
- **Non‑obvious rules**:
  - A `(profile_id, job_id)` pair appears at most once; the matching pipeline skips any job that has already been matched in the past, even across multiple scheduled runs.
  - Rows are written only by backend edge functions (service_role), not by the frontend. Authenticated users can read only rows for their own profile.

### saved_jobs
- **Meaning**: Explicit favorites/saved jobs for a profile; separate from `job_matches` so that a user can star or un-star matches without affecting matching history.
- **Key relationships**:
  - `profile_id` → `profiles.id`
  - `match_id` → `job_matches.id` (and therefore indirectly to `job_hopper_live.id` via `job_matches.job_id`)
- **Non‑obvious rules**:
  - Authenticated users can insert/delete rows only for their own profile (enforced via RLS).
  - The frontend typically joins `saved_jobs` → `job_matches` → `job_hopper_live` to show saved matches with full job details.

### notification_settings
- **Meaning**: One row per profile; controls email notification preferences and when the last job-match digest was sent.
- **Key relationships**: `profile_id` → `profiles.id` (unique).
- **Non‑obvious rules**:
  - Created on first read or when the user opens email preferences; edge functions may also insert a row when sending job-match emails so that `last_job_match_email_sent_at` can be updated.
  - When `email_unsubscribed_at` is set, no transactional or marketing emails are sent regardless of per-channel toggles.
  - `job_match_email_frequency`: `immediate` | `daily` | `weekly`; with the current daily matching cadence, immediate and daily both send on each run when there are new matches; weekly sends only if `last_job_match_email_sent_at` is older than 7 days.

### email_events
- **Meaning**: Log of every email send attempt (job match digest, subscription update, system announcement) for debugging and metrics.
- **Key relationships**: `profile_id` → `profiles.id` (nullable for system-wide sends).
- **Non‑obvious rules**: Written by edge functions via the shared `sendEmail` helper; status is `sent` or `failed`. Not exposed for direct client writes.

### system_announcements
- **Meaning**: Broadcast announcements sent to opted-in users via the `send-system-announcement` edge function.
- **Key columns**: `slug`, `title`, `email_subject`, `email_body_html`, `published_at`. When `published_at` is set, the announcement can be sent.
- **Non‑obvious rules**: Only published rows are sent; target audience is derived from `notification_settings` (system_announcements_email_enabled = true and email_unsubscribed_at is null).

### dashboard_banner
- **Meaning**: Single-row table (`id = 1`) holding an optional in-app dashboard notice: `message` (Markdown in the app; rendered with sanitization) plus optional `starts_at` / `ends_at` (timestamptz).
- **Non‑obvious rules**: Any authenticated user may read the row; only profiles with the `admin` or `super_admin` role may update it (RLS). The dashboard shows the message when it is non-empty and the current time is within `[starts_at, ends_at)` (null start means “already started”; null end means “no end yet”).

### matching_algorithm_config
- **Meaning**: Named tuning presets for the job-matching scorer (category weights, phrase/pay/location/recency parameters, hard gates). One row may be `active` at a time; others are inactive or `archived`.
- **Key columns**: Flattened `cat_weight_*` (phrase, pay, location, recency, filter_matches), `phrase_*`, `pay_*`, `loc_*`, `recency_max_age_days`, `threshold_min_total_score`, `phrase_gate_require_primary_or_industry`. See `src/types/supabase.ts` for the full list.
- **Non‑obvious rules**:
  - Production `match-jobs` loads the single row where `active = true` and `archived = false`, then merges with any request overrides.
  - Phrase relevance uses subscriber phrase length in code; there is no fixed “specificity word count” column.
  - Admins manage rows via the `admin-matching-configs` edge function; archived configs are hidden from the picker but retained in the database.

### match_synonyms
- **Meaning**: Canonical phrase → alias list used only during phrase matching (e.g. expand `RN` to match `registered nurse` on jobs). Not shown to end users.
- **Key columns**: `canonical` (text), `aliases` (text array).
- **Non‑obvious rules**: Loaded on each match run by edge functions; empty table is valid. Matching behavior is documented in `docs/job-matching-rules.md`.

## Referrals (referral_codes, referrals, referral_rewards, ambassadors)

### qr_scans
- **Meaning**: One row per visit to a printed QR code's `/go/<campaign>` link (`record_qr_scan()`, callable signed-out; malformed slugs ignored). Campaign → landing page lives in `src/lib/qrCampaigns.ts`, not the DB. Anyone can add a scan, so counts are indicative. Signups from a scan carry `utm_source = 'qr'` and `utm_campaign = <campaign>` on the profile. `organic_growth_counts()` (service role) aggregates it with SEO views and seo/qr/widget signups for `/admin/growth-dashboard`.

### landing_events, landing_event_hits
- **Meaning**: First-party funnel events from the TrafficJunky paid landing pages (`/landing`, go.job-hopper.io/1 and /2): `page_view`, `video_started`, `video_unmuted`, `video_50`, `video_complete`, `cta_click`, with `page` (`lp1`/`lp2`), the TrafficJunky `tj_click_id`, and the visitor's incoming `utm_campaign`/`utm_content` (the ad, not the page). `user_agent_short` is a coarse `os/browser` only.
- **Non‑obvious rules**: Written only by the public `landing-events` edge function via `record_landing_event()` (service role, no grant); bots are dropped and each IP is limited to 120 events per 10 minutes. `landing_event_hits` holds only SHA-256 IP hashes for that limit and is pruned to the last hour. Anyone can send events, so counts are indicative. No public read (RLS, no policies).

### referral_codes, referral_clicks
- **Meaning**: One public 8-character code per profile or per ambassador (links are `/r/CODE`), issued on first use (`get_my_referral()`, ambassador approval). `referral_clicks` counts link visits (anyone can add one, so it's indicative only).

### referrals
- **Meaning**: One row per referred profile (unique: only the first referral counts), written at signup by the `on_auth_user_created_record_referral` trigger from `raw_user_meta_data.referral_code`. `referrer_kind` is `user` or `ambassador`.
- **Lifecycle** (`status`): `signed_up` → `paid` (first paid invoice, `first_paid_at`) → `eligible` (30+ days after first payment, no refund, not cancelled within 30 days, and a reward amount set for the kind) → `approved` / `rejected` (admin). `void` = refunded or cancelled within 30 days. `rejected_self` = self-referral, with the rule in `status_reason`: `same_profile` / `same_email` (gmail dots and +tags ignored, `referral_email_key()`) at signup; `same_stripe_customer` / `same_card` at first payment.
- **Non‑obvious rules**: Eligibility is recomputed by `refresh_referral_eligibility()` whenever statuses are read (admin page, dashboard, ambassador page); there's no cron. `first_paid_at`, `cancelled_at` and `refunded_at` come from `stripe-webhook` (`invoice.paid` with an amount, `customer.subscription.deleted`, `charge.refunded`).

### referral_rewards
- **Meaning**: The admin decision on an eligible referral: who, when, and the amount at approval. Unique per referral and per referred profile. Payouts are manual. Amounts come from `growth_settings.referral_reward_amounts` (cents per kind, empty by default: nothing is payable).

### ambassador_applications, ambassadors
- **Meaning**: Public applications (`submit_ambassador_application()`, anon) reviewed on `/admin/referrals`. Approval creates the `ambassadors` row and its code; `profile_id` links on the ambassador's first visit to `/ambassador` signed in with the same confirmed email.
- **Access**: every table here is service-role only; users go through the security-definer functions in migration `20261210120000_referrals.sql`.

## Job alerts (job_alert_subscriptions, job_alert_sent_jobs, job_alert_signup_attempts)

### job_alert_subscriptions
- **Meaning**: One row per address that asked for job alerts at `/job-alerts` (no account needed): role, up to 5 locations, remote, `experience_level` (the `career_level` matching tier), `frequency` daily/weekly, first-touch UTMs.
- **Lifecycle** (`status`): `pending` (confirm email sent; `confirm_token_hash` = sha256 of the emailed token, valid 72h) → `active` (`confirm_job_alert()`, which also writes the `job_alerts` consent grant and lifts an earlier marketing-scope unsubscribe of the address) → `unsubscribed`, set by a trigger whenever `suppressed_emails` gets a row for the address (alert footer link, manage page, bounces, complaints), with a `job_alerts` consent revoke. Opting in again goes back to `pending`.
- **Non‑obvious rules**: `profile_id` is linked at signup by email (`on_auth_user_created_link_job_alerts`). Alerts are sent by `job-alerts-send` only while `growth_settings.job_alerts_auto_send` is on and template `job_alert_v1` is approved.

### job_alert_sent_jobs, prospect_shortlists (alert rows)
- **Meaning**: Every job ever emailed to a subscription (primary key subscription + job), so none is sent twice. Each alert's job snapshot is a `prospect_shortlists` row with `job_alert_subscription_id` set (instead of `prospect_id`; 3-8 jobs, 30-day expiry), so apply links reuse the shortlist click tracking (`shortlist_events`). `reverse_recruiting_funnel()` counts prospect rows only.

### job_alert_signup_attempts
- **Meaning**: Opt-in requests (hashed IP, address) for the per-IP and per-email daily limits.

## Free tools (free_tool_runs)

### free_tool_runs
- **Meaning**: One row per run of the public tools `/interview-check` (`interview_check`), `/job-search-check` (`health_check`) and `/jd-decoder` (`jd_decoder`), written by the `free-tools` edge function: hashed IP (per-IP, per-tool daily limit), `status` started → complete/failed, the `result` JSON, and the email once someone unlocks the full result (per-email daily limit). Interview runs keep `{role, questions}` in `context` between start and submit; typed answers and pasted job descriptions are not stored.
- **Non‑obvious rules**: Marketing consent is written to `consent_records` (wording `marketing_email_v1`, source = tool) only when the opt-in is ticked. `free_tool_counts()` is the dashboard funnel (signups: `profiles.utm_source` = tool name or the same email as an unlocked run). Service role only.

## Function scheduling (scheduled_jobs)

- **Meaning**: Table of jobs to run at a given time. The `run-scheduled-jobs` edge function is invoked every 15 minutes by pg_cron + pg_net, selects pending rows (up to a limit), and HTTP-invokes the target edge function with the stored payload. Only system/cron-designed edge functions (no user JWT) should be scheduled.
- **Key columns**: `function_name` (edge function name), `payload` (jsonb, POST body), `run_at` (timestamptz), `status` (`pending` | `running` | `completed` | `failed`), `error_message` (set on failure), `started_at` / `finished_at` (for execution and stale-job recovery).
- **Non‑obvious rules**:
  - Only the scheduler (edge function using service_role) reads and updates this table. RLS has no policies for anon/authenticated; access is via service_role only.
  - Stale jobs (left `running` after a crash or timeout) are marked `failed` at the start of each scheduler run (e.g. `started_at` older than 20 minutes).
  - Insert rows from backend code (e.g. another edge function or a server process) with `status = 'pending'` and `run_at` set to the desired execution time.
