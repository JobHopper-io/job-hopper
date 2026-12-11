/**
 * Referral tracking from Stripe events (stripe-webhook). The rules live in SQL
 * (migration 20261210120000_referrals.sql); this only feeds them:
 *   invoice.paid (amount > 0)          → record_referral_first_payment (with card fingerprints
 *                                         for the same_card self-referral check)
 *   customer.subscription.deleted      → record_referral_cancellation
 *   charge.refunded                    → record_referral_refund
 * Errors throw, so the webhook returns 500 and Stripe redelivers; every write is idempotent.
 */

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>
}

/** The two Stripe calls the same_card check needs (a Stripe client satisfies this). */
export interface ReferralStripe {
  charges: { retrieve(id: string): Promise<{ payment_method_details?: { card?: { fingerprint?: string | null } | null } | null }> }
  paymentMethods: {
    list(params: { customer: string; type: 'card'; limit: number }): Promise<{ data: { card?: { fingerprint?: string | null } | null }[] }>
  }
}

const LOG_PREFIX = '[referrals]'

async function rpc<T>(db: RpcClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data as T
}

/** Minimal shape of a Stripe invoice used here. */
export interface PaidInvoice {
  amount_paid: number
  customer: string | { id: string } | null
  charge: string | { id: string } | null
  status_transitions?: { paid_at?: number | null } | null
}

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === 'string' ? v : v?.id ?? null)

/** First paid invoice for profileId. Returns the referral's new status, or null if none was waiting. */
export async function recordReferralPayment(
  db: RpcClient,
  stripe: ReferralStripe,
  profileId: string,
  invoice: PaidInvoice,
  eventCreated: number,
): Promise<string | null> {
  if (invoice.amount_paid <= 0) return null // trial / $0 invoices aren't a payment
  const waiting = await rpc<{ referral_id: string; referrer_stripe_customer_id: string | null }[]>(
    db, 'referral_awaiting_payment', { p_referred_profile_id: profileId })
  if (!waiting?.length) return null

  const chargeId = idOf(invoice.charge)
  const referrerCustomer = waiting[0].referrer_stripe_customer_id
  const [cardFingerprint, referrerFingerprints] = await Promise.all([
    chargeId ? stripe.charges.retrieve(chargeId).then((c) => c.payment_method_details?.card?.fingerprint ?? null) : null,
    referrerCustomer
      ? stripe.paymentMethods.list({ customer: referrerCustomer, type: 'card', limit: 100 })
        .then((l) => l.data.map((pm) => pm.card?.fingerprint).filter((f): f is string => !!f))
      : [],
  ])

  const paidAt = new Date(1000 * (invoice.status_transitions?.paid_at ?? eventCreated)).toISOString()
  const status = await rpc<string | null>(db, 'record_referral_first_payment', {
    p_referred_profile_id: profileId,
    p_paid_at: paidAt,
    p_stripe_customer_id: idOf(invoice.customer),
    p_card_fingerprint: cardFingerprint,
    p_referrer_card_fingerprints: referrerFingerprints,
  })
  console.log(`${LOG_PREFIX} first payment recorded`, { profileId, referralId: waiting[0].referral_id, status })
  return status
}

export async function recordReferralCancellation(db: RpcClient, profileId: string, atUnix: number): Promise<void> {
  await rpc(db, 'record_referral_cancellation', {
    p_referred_profile_id: profileId,
    p_at: new Date(atUnix * 1000).toISOString(),
  })
}

export async function recordReferralRefund(db: RpcClient, stripeCustomerId: string | null, atUnix: number): Promise<void> {
  if (!stripeCustomerId) return
  await rpc(db, 'record_referral_refund', {
    p_stripe_customer_id: stripeCustomerId,
    p_at: new Date(atUnix * 1000).toISOString(),
  })
}
