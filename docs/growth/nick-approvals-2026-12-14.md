# Nick's approvals, 2026-12-14

Nick approved three things on 2026-12-14. No sending was turned on: `growth_settings`
auto-send flags are unchanged.

## 1. Legacy bundled signup wordings count as marketing consent

Migration `20261217120000_accept_legacy_marketing_wordings.sql` adds `legacy_bundled_v0` and
`legacy_bundled_v0_mar2026` to `accepted_marketing_wordings`. This affects only people whose
latest marketing row is a legacy grant (the 2026-03-05 onward backfill). People who signed up
before 2026-03-05 have no consent row and stay not consented, and a later unsubscribe or
toggle-off still wins. To undo it, delete the two rows.

Hosted, 2026-12-14: 330 of the 332 recovery candidates now have `current_marketing_consent = true`.
The other 2 (both `never_activated`) revoked consent.

## 2. HN "Who wants to be hired" prospects: legitimate interest, US only

Migration `20261217120100_hn_prospects_legitimate_interest.sql` is a one-off data update. It sets
`consent_status = 'legitimate_interest'` for prospects with source `hn_who_wants_to_be_hired`,
country `US` and status still `none`. `opted_in` and `opted_out` rows are untouched, and so are
non-US and unknown-country rows.

**HN prospects imported later stay at `none`** until someone applies the same rule again (re-run
the migration's `update`).

Hosted, 2026-12-14: 174 HN prospects, all US. 153 are now eligible in
`prospect_send_eligibility`. The other 21 are `no_email`.

## 3. Postal address on every marketing email (CAN-SPAM)

Before this change, recovery emails and system announcements had no postal address in their footers.
Recovery emails also had no plain-text footer. Now:

- `sendEmail` refuses any `kind: 'marketing'` send unless the `OUTBOUND_POSTAL_ADDRESS` secret is
  set and the address appears in every body part (text and/or HTML).
- `getFooterLinksForProfile` returns `postalAddress`. The recovery and announcement footers show
  it, and recovery emails now have a text footer with the address and the unsubscribe link.
- Transactional email is unaffected.

**Before any marketing send:** set `OUTBOUND_POSTAL_ADDRESS` as a Supabase secret (it isn't set on
hosted as of 2026-12-14), then deploy the functions that send marketing email:

- `recovery-sequences`
- `outreach-sequences`
- `admin-revenue-recovery-segments`
- `send-system-announcement`
- `admin-send-announcement`
- `admin-send-test-email`
