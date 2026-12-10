# Deploying growth/day12-corporate

Branch `growth/day12-corporate`, cut from `growth/day11-referrals` (neither is in main yet).
Already done on hosted (2026-12-10): migrations `20261210120000_referrals` and
`20261211120000_b2b_pipeline` are pushed, and the 39 Day 12 leads were researched
(`docs/growth/day12-researched-orgs.md`). Nothing else is deployed.

## Order

1. **Migration** `20261212120000_corporate_inquiry.sql` (`supabase db push`; the dry run
   should list only this one). Adds `record_corporate_inquiry`, called only by
   `submit-partner-lead`.
2. **Edge functions**, after the migration:
   - `submit-partner-lead`: the corporate inquiry path. The plain partner form behaves as
     before. Deployed before step 1, inquiries fail with a 500 (the plain form still works).
   - `admin-institutional-leads`: stages, stage moves with lost reason, pipeline counts,
     sponsor history line, proposal download. The deployed version keeps working until
     then (its status writes are mapped to stages by the trigger).
   - `admin-email-approvals`: lists the three proposal templates for approval.
   - `admin-growth-dashboard`: B2B pipeline section. Its Day 11 referral section also
     needs `referral_dashboard_counts`, which is already on hosted.
   - `outreach-sequences` and `classify-replies`: accept `researched` leads.
3. **Frontend** (Netlify): pipeline view on `/admin/institutional-leads`, the
   `/outplacement` inquiry form, the dashboard section, the approvals page note.
4. `npm run db:types` against hosted and commit `src/types/supabase.ts`; then move the stage
   columns into the `Pick` in `AdminInstitutionalLeadRow` (`src/lib/admin.ts`).

## After deploy

- **Approve the proposals** on Email Approvals (`proposal_employer`, `proposal_university`,
  `proposal_career_partner`). Until then "Download proposal" is refused. Any wording change
  needs a fresh approval.
- **Pricing comes from management.** Proposals leave per-seat price, total, term and the
  pilot terms as `[... set by management]` placeholders. Fill them in on the downloaded
  document (print to PDF from the browser) before sending.
- After sending a proposal, move the lead to `proposal_sent` so the dashboard counts it.
- Submit one test inquiry on `/outplacement` with an internal address, check the alert
  email and that the lead shows at `replied`, then move it to `lost` (`other`).

## Known limits

- The pipeline view lists 25 leads per page; the stage counts above it cover all leads.
- A plain partner-page fill still creates a separate `landing_page_form` row per org;
  only the corporate inquiry matches an existing lead across sources.
- The Apollo monthly reset (`reset-apollo-limits`, 10th of the month) fires but has not
  reset usage since at least September; the cause is not confirmed. Check the function's
  logs and the `cron_secret` vault value against its `CRON_SECRET` secret.
