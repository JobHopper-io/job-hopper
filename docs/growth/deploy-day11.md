# Deploying growth/day11-referrals

Branch `growth/day11-referrals`, cut from `growth/day4-campaigns` (not yet in main). Deploy
Day 4 first. Nothing here is deployed yet.

## Order

1. **Migration** `20261210120000_referrals.sql` (`supabase db push`; the dry run should list
   only this one once Day 4 is in). It adds the tables, the signup trigger
   `on_auth_user_created_record_referral` (failures are warnings, never a failed signup) and
   `growth_settings.referral_reward_amounts` (empty).
2. **Stripe dashboard**: subscribe the webhook endpoint to `charge.refunded`. Without it,
   refunds are never recorded, and a refunded referral could still become eligible.
   `invoice.paid` and `customer.subscription.deleted` are already subscribed.
3. **Edge functions**, after the migration:
   - `stripe-webhook`: first paid invoice, cancellation and refund for referrals. Deployed
     before the migration, every `invoice.paid` for a subscription fails, and Stripe retries.
   - `admin-referrals` (new): `/admin/referrals`.
   - `admin-growth-dashboard`: referrals section.
4. **Frontend** (Netlify): `/r/:code`, `/ambassadors/apply`, `/ambassador`, `/admin/referrals`,
   the referral card on `/profile`, the dashboard section.
5. `npm run db:types` against hosted, commit `src/types/supabase.ts`, and drop the
   `PendingRpcs` cast in `src/lib/referrals.ts`.

## After deploy

- No reward is payable until management sets amounts (cents):
  `update public.growth_settings set referral_reward_amounts = '{"user": 2500, "ambassador": 5000}' where id = 1;`
  Referrals that met the 30-day rule before then show as "waiting for an amount" on
  `/admin/referrals` and become eligible as soon as an amount is set.
- Approving a reward records who and when, with the amount at that moment. Payouts are
  manual; nothing is sent to Stripe.
- Fill in the placeholders in `docs/growth/referral-kits.md` before ambassadors use it.

## Known limits

- Link clicks can be inflated by anyone who knows a code (dashboard number only).
- The application form has no rate limit beyond one pending application per email.
- The same-card check compares the payer's card with the cards saved on the referrer's
  Stripe customer now; a card the referrer removed earlier isn't seen.
- Approving an application doesn't email the ambassador; tell them by hand. They see their
  link once they sign in with the email they applied with (confirmed).

## Tests

- `supabase/tests/referrals.test.sql` (rolled back; needs the migration applied locally).
- `supabase/functions/_shared/__tests__/referrals.test.ts` (in CI).
- `supabase/tests/referrals.e2e.test.ts`: link click → signup → signed Stripe test events
  to the local `stripe-webhook` → 30 days → eligible → approved via `admin-referrals`. Run
  instructions are at the top of the file.
