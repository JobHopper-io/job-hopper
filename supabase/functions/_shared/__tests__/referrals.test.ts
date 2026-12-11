import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { type PaidInvoice, recordReferralCancellation, recordReferralPayment, recordReferralRefund, type ReferralStripe } from '../referrals.ts'
import { type AdminReferralsDeps, createAdminReferralsHandler, parseDecisionBody } from '../admin-referrals.ts'

// --- webhook glue -------------------------------------------------------------------------

function fakeDb(responses: Record<string, unknown> = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  return {
    calls,
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      return Promise.resolve({ data: responses[fn] ?? null, error: null })
    },
  }
}

function fakeStripe(chargeFingerprint: string | null, referrerFingerprints: string[]) {
  const calls: string[] = []
  const stripe: ReferralStripe = {
    charges: {
      retrieve: (id) => (calls.push(`charge:${id}`), Promise.resolve({ payment_method_details: { card: { fingerprint: chargeFingerprint } } })),
    },
    paymentMethods: {
      list: (p) => (calls.push(`pms:${p.customer}`), Promise.resolve({ data: referrerFingerprints.map((f) => ({ card: { fingerprint: f } })) })),
    },
  }
  return { stripe, calls }
}

const invoice = (over: Partial<PaidInvoice> = {}): PaidInvoice => ({
  amount_paid: 1900,
  customer: 'cus_referred',
  charge: 'ch_1',
  status_transitions: { paid_at: 1_800_000_000 },
  ...over,
})

Deno.test('referral payment: $0 (trial) invoices are not a first payment', async () => {
  const db = fakeDb()
  const { stripe, calls } = fakeStripe('fp', [])
  assertEquals(await recordReferralPayment(db, stripe, 'p1', invoice({ amount_paid: 0 }), 1), null)
  assertEquals(db.calls.length, 0)
  assertEquals(calls.length, 0)
})

Deno.test('referral payment: nothing waiting means no Stripe calls and no write', async () => {
  const db = fakeDb({ referral_awaiting_payment: [] })
  const { stripe, calls } = fakeStripe('fp', [])
  assertEquals(await recordReferralPayment(db, stripe, 'p1', invoice(), 1), null)
  assertEquals(db.calls.map((c) => c.fn), ['referral_awaiting_payment'])
  assertEquals(calls.length, 0)
})

Deno.test('referral payment: passes payer customer, card and the referrer\'s card fingerprints', async () => {
  const db = fakeDb({
    referral_awaiting_payment: [{ referral_id: 'r1', referrer_stripe_customer_id: 'cus_referrer' }],
    record_referral_first_payment: 'rejected_self',
  })
  const { stripe, calls } = fakeStripe('fp_shared', ['fp_other', 'fp_shared'])
  assertEquals(await recordReferralPayment(db, stripe, 'p1', invoice(), 1), 'rejected_self')
  assertEquals(calls.sort(), ['charge:ch_1', 'pms:cus_referrer'])
  assertEquals(db.calls[1], {
    fn: 'record_referral_first_payment',
    args: {
      p_referred_profile_id: 'p1',
      p_paid_at: new Date(1_800_000_000_000).toISOString(),
      p_stripe_customer_id: 'cus_referred',
      p_card_fingerprint: 'fp_shared',
      p_referrer_card_fingerprints: ['fp_other', 'fp_shared'],
    },
  })
})

Deno.test('referral payment: referrer with no Stripe customer skips the card list', async () => {
  const db = fakeDb({ referral_awaiting_payment: [{ referral_id: 'r1', referrer_stripe_customer_id: null }], record_referral_first_payment: 'paid' })
  const { stripe, calls } = fakeStripe('fp', ['never'])
  assertEquals(await recordReferralPayment(db, stripe, 'p1', invoice({ status_transitions: null }), 1_700_000_000), 'paid')
  assertEquals(calls, ['charge:ch_1'])
  assertEquals(db.calls[1].args.p_referrer_card_fingerprints, [])
  assertEquals(db.calls[1].args.p_paid_at, new Date(1_700_000_000_000).toISOString(), 'falls back to the event time')
})

Deno.test('referral cancellation and refund pass ISO times; refund without a customer is a no-op', async () => {
  const db = fakeDb()
  await recordReferralCancellation(db, 'p1', 1_800_000_000)
  await recordReferralRefund(db, 'cus_1', 1_800_000_000)
  await recordReferralRefund(db, null, 1_800_000_000)
  assertEquals(db.calls, [
    { fn: 'record_referral_cancellation', args: { p_referred_profile_id: 'p1', p_at: '2027-01-15T08:00:00.000Z' } },
    { fn: 'record_referral_refund', args: { p_stripe_customer_id: 'cus_1', p_at: '2027-01-15T08:00:00.000Z' } },
  ])
})

Deno.test('referral rpc errors throw so Stripe redelivers', async () => {
  const db = { rpc: () => Promise.resolve({ data: null, error: { message: 'boom' } }) }
  let threw = false
  try {
    await recordReferralCancellation(db, 'p1', 1)
  } catch (e) {
    threw = (e as Error).message.includes('boom')
  }
  assert(threw)
})

// --- admin-referrals handler -------------------------------------------------------------

const ID = '11111111-2222-4333-8444-555555555555'

function handlerWith(over: Partial<AdminReferralsDeps> = {}) {
  const decided: unknown[] = []
  const deps: AdminReferralsDeps = {
    getCallerUserId: () => Promise.resolve('user-1'),
    isAdmin: () => Promise.resolve(true),
    getProfileId: () => Promise.resolve('admin-profile'),
    loadQueue: () => Promise.resolve({ data: { eligible: [], applications: [] }, error: null }),
    decide: (kind, args) => (decided.push({ kind, ...args }), Promise.resolve({ data: null, error: null })),
    ...over,
  }
  return { h: createAdminReferralsHandler(deps), decided }
}

const post = (body: unknown, auth = 'Bearer t') =>
  new Request('https://x/admin-referrals', { method: 'POST', headers: { Authorization: auth }, body: JSON.stringify(body) })

Deno.test('admin-referrals: no auth 401, non-admin 403 and nothing decided', async () => {
  const { h, decided } = handlerWith({ isAdmin: () => Promise.resolve(false) })
  assertEquals((await h(new Request('https://x/admin-referrals'))).status, 401)
  assertEquals((await h(post({ kind: 'reward', id: ID, decision: 'approved' }))).status, 403)
  assertEquals(decided.length, 0)
})

Deno.test('admin-referrals: approve passes the caller\'s profile as the decider', async () => {
  const { h, decided } = handlerWith()
  const res = await h(post({ kind: 'application', id: ID, decision: 'approved', note: '  welcome ' }))
  assertEquals(res.status, 200)
  assertEquals(decided, [{ kind: 'application', id: ID, adminProfileId: 'admin-profile', decision: 'approved', note: 'welcome' }])
})

Deno.test('admin-referrals: database refusals map to 403 / 409', async () => {
  const notAdmin = handlerWith({ decide: () => Promise.resolve({ data: null, error: { message: 'only admins', code: '42501' } }) })
  assertEquals((await notAdmin.h(post({ kind: 'reward', id: ID, decision: 'approved' }))).status, 403)
  const notEligible = handlerWith({ decide: () => Promise.resolve({ data: null, error: { message: 'not eligible', code: 'P0002' } }) })
  const res = await notEligible.h(post({ kind: 'reward', id: ID, decision: 'approved' }))
  assertEquals(res.status, 409)
  assertEquals((await res.json()).error, 'not eligible')
})

Deno.test('admin-referrals: body validation', () => {
  assertEquals(parseDecisionBody({ kind: 'payout', id: ID, decision: 'approved' }).ok, false)
  assertEquals(parseDecisionBody({ kind: 'reward', id: 'x', decision: 'approved' }).ok, false)
  assertEquals(parseDecisionBody({ kind: 'reward', id: ID, decision: 'maybe' }).ok, false)
  assertEquals(parseDecisionBody({ kind: 'reward', id: ID, decision: 'rejected', note: 'x'.repeat(501) }).ok, false)
  assertEquals(parseDecisionBody({ kind: 'reward', id: ID, decision: 'rejected', note: '  ' }), {
    ok: true, kind: 'reward', id: ID, decision: 'rejected', note: null,
  })
})
