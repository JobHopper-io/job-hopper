// End-to-end referral path against the LOCAL stack: click link → sign up → pay (signed Stripe
// test webhook payloads, delivered to the real stripe-webhook) → 30 days → eligible → approved
// through the real admin-referrals function. Not part of CI (needs the local stack).
//
//   supabase migration up     # local DB, with 20261210120000_referrals.sql
//   supabase functions serve --env-file <file with STRIPE_SECRET_KEY=sk_test_x, STRIPE_WEBHOOK_SECRET=whsec_x>
//   E2E_STRIPE_WEBHOOK_SECRET=whsec_x SUPABASE_URL=http://127.0.0.1:54431 SUPABASE_ANON_KEY=... \
//     SUPABASE_SERVICE_ROLE_KEY=... deno test --allow-env --allow-net supabase/tests/referrals.e2e.test.ts
//
// The invoice has no charge and the referrer no Stripe customer, so the webhook makes no Stripe
// API calls; the same_card / same_stripe_customer rules are covered by referrals.test.sql and
// _shared/__tests__/referrals.test.ts.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'

const url = Deno.env.get('SUPABASE_URL') ?? 'http://127.0.0.1:54431'
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const webhookSecret = Deno.env.get('E2E_STRIPE_WEBHOOK_SECRET')!
assert(url.includes('127.0.0.1') || url.includes('localhost'), 'local stack only')

const service = createClient(url, serviceKey, { auth: { persistSession: false } })
const anon = () => createClient(url, anonKey, { auth: { persistSession: false } })
const run = crypto.randomUUID().slice(0, 8)
const password = `e2e-${crypto.randomUUID()}`

async function userClient(email: string): Promise<SupabaseClient> {
  const c = anon()
  const { error } = await c.auth.signInWithPassword({ email, password })
  if (error) throw error
  return c
}

async function createUser(email: string): Promise<string> {
  const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  const { data: p } = await service.from('profiles').select('id').eq('auth_user_id', data.user.id).single()
  return p!.id as string
}

/** Stripe's signature scheme: t=<ts>,v1=HMAC-SHA256(secret, "<ts>.<payload>"). */
async function sendStripeEvent(type: string, object: Record<string, unknown>): Promise<Response> {
  const payload = JSON.stringify({
    id: `evt_e2e_${crypto.randomUUID().replaceAll('-', '')}`,
    object: 'event',
    api_version: '2023-10-16',
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    type,
    data: { object },
  })
  const t = Math.floor(Date.now() / 1000)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(webhookSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`))
  const hex = Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
  return await fetch(`${url}/functions/v1/stripe-webhook`, {
    method: 'POST',
    headers: { 'stripe-signature': `t=${t},v1=${hex}`, 'Content-Type': 'application/json' },
    body: payload,
  })
}

const referral = async (profileId: string) =>
  (await service.from('referrals').select('*').eq('referred_profile_id', profileId).single()).data!

Deno.test('referral end to end: click → signup → paid → 30 days → eligible → approved', async () => {
  // Setup: a referrer and an admin; no reward amount yet.
  const referrerEmail = `referrer-${run}@referrals.test`
  const adminEmail = `admin-${run}@referrals.test`
  const referrerId = await createUser(referrerEmail)
  const adminId = await createUser(adminEmail)
  const { data: role } = await service.from('roles').select('id').eq('name', 'admin').single()
  await service.from('profile_roles').insert({ profile_id: adminId, role_id: role!.id })
  const { data: settingsBefore } = await service.from('growth_settings').select('referral_reward_amounts').eq('id', 1).single()
  await service.from('growth_settings').update({ referral_reward_amounts: {} }).eq('id', 1)

  try {
    // 1. The referrer's link (code created on first view).
    const referrer = await userClient(referrerEmail)
    const { data: mine, error: mineError } = await referrer.rpc('get_my_referral')
    assertEquals(mineError, null)
    const code = (mine as { code: string }).code
    assert(/^[A-HJKMNP-Z2-9]{8}$/.test(code))

    // 2. A visitor clicks /r/CODE (captureReferral: count the click, keep the code).
    assertEquals((await anon().rpc('record_referral_click', { p_code: code.toLowerCase() })).error, null)
    const { count: clicks } = await service.from('referral_clicks').select('id', { count: 'exact', head: true }).eq('code', code)
    assertEquals(clicks, 1)

    // 3. They sign up; authAPI.signUp sends the stored code and utm_source=referral as metadata.
    const referredEmail = `referred-${run}@referrals.test`
    const { data: signUp, error: signUpError } = await anon().auth.signUp({
      email: referredEmail,
      password,
      options: { data: { first_name: '', last_name: '', utm_source: 'referral', referral_code: code } },
    })
    assertEquals(signUpError, null)
    const { data: referredProfile } = await service.from('profiles').select('id, utm_source').eq('auth_user_id', signUp.user!.id).single()
    const referredId = referredProfile!.id as string
    assertEquals(referredProfile!.utm_source, 'referral')
    assertEquals((await referral(referredId)).status, 'signed_up')
    assertEquals((await referral(referredId)).referrer_profile_id, referrerId)
    assertEquals(((await referrer.rpc('get_my_referral')).data as { signups: number }).signups, 1, 'shows on the Profile card')

    // 4. They subscribe; the first paid invoice arrives through the real webhook. paid_at is 31
    //    days ago: "30 days later" without touching the database clock.
    const subId = `sub_e2e_${run}`
    await service.from('profiles').update({ stripe_customer_id: `cus_e2e_${run}` }).eq('id', referredId)
    assertEquals((await service.from('subscriptions').insert({ profile_id: referredId, status: 'active', stripe_subscription_id: subId })).error, null)
    const paidAt = Math.floor(Date.now() / 1000) - 31 * 86400
    const trial = await sendStripeEvent('invoice.paid', {
      id: `in_trial_${run}`, object: 'invoice', subscription: subId, customer: `cus_e2e_${run}`,
      amount_paid: 0, charge: null, status_transitions: { paid_at: paidAt - 7 * 86400 },
    })
    assertEquals(trial.status, 200, await trial.text())
    assertEquals((await referral(referredId)).status, 'signed_up', 'the $0 trial invoice is not a payment')
    const paid = await sendStripeEvent('invoice.paid', {
      id: `in_${run}`, object: 'invoice', subscription: subId, customer: `cus_e2e_${run}`,
      amount_paid: 1900, charge: null, status_transitions: { paid_at: paidAt },
    })
    assertEquals(paid.status, 200, await paid.text())
    const afterPay = await referral(referredId)
    assertEquals(afterPay.status, 'paid')
    assertEquals(new Date(afterPay.first_paid_at).getTime(), paidAt * 1000)

    // 5. 30 days have passed, but with no reward amount nothing is payable.
    const adminClient = await userClient(adminEmail)
    const listEmpty = await adminClient.functions.invoke('admin-referrals', { method: 'GET' })
    assertEquals(listEmpty.error, null)
    assert(!listEmpty.data.eligible.some((r: { id: string }) => r.id === afterPay.id), 'not eligible without an amount')
    assert(listEmpty.data.waiting_for_amount >= 1)

    // 6. Management sets the amount: eligible.
    await service.from('growth_settings').update({ referral_reward_amounts: { user: 2500 } }).eq('id', 1)
    const list = await adminClient.functions.invoke('admin-referrals', { method: 'GET' })
    const row = list.data.eligible.find((r: { id: string }) => r.id === afterPay.id)
    assert(row, 'eligible after 30 days with an amount set')
    assertEquals(row.amount_cents, 2500)

    // 7. A non-admin can't approve; the admin can, once.
    const denied = await referrer.functions.invoke('admin-referrals', {
      method: 'POST', body: { kind: 'reward', id: afterPay.id, decision: 'approved' },
    })
    assertEquals((denied.error as { context?: Response })?.context?.status, 403)
    const approved = await adminClient.functions.invoke('admin-referrals', {
      method: 'POST', body: { kind: 'reward', id: afterPay.id, decision: 'approved', note: 'e2e' },
    })
    assertEquals(approved.error, null)
    const again = await adminClient.functions.invoke('admin-referrals', {
      method: 'POST', body: { kind: 'reward', id: afterPay.id, decision: 'approved' },
    })
    assertEquals((again.error as { context?: Response })?.context?.status, 409, 'second approval refused')

    assertEquals((await referral(referredId)).status, 'approved')
    const { data: rewards } = await service.from('referral_rewards').select('*').eq('referral_id', afterPay.id)
    assertEquals(rewards!.length, 1)
    assertEquals(rewards![0].decided_by, adminId)
    assertEquals(rewards![0].amount_cents, 2500)
    assert(rewards![0].decided_at)

    // 8. The dashboard sees it.
    const { data: counts } = await service.rpc('referral_dashboard_counts')
    assert((counts as { user: { approved: number } }).user.approved >= 1)

    // 9. Later cancellation and refund events are recorded (an approved reward stays approved;
    //    before approval they would void it, see referrals.test.sql).
    const cancelled = await sendStripeEvent('customer.subscription.deleted', {
      id: subId, object: 'subscription', customer: `cus_e2e_${run}`, status: 'canceled',
      ended_at: Math.floor(Date.now() / 1000), canceled_at: Math.floor(Date.now() / 1000),
      cancel_at_period_end: false, cancellation_details: { reason: 'cancellation_requested', feedback: null, comment: null },
      items: { data: [] },
    })
    assertEquals(cancelled.status, 200, await cancelled.text())
    const refunded = await sendStripeEvent('charge.refunded', {
      id: `ch_${run}`, object: 'charge', customer: `cus_e2e_${run}`, amount_refunded: 1900, refunded: true,
    })
    assertEquals(refunded.status, 200, await refunded.text())
    const final = await referral(referredId)
    assert(final.cancelled_at && final.refunded_at, 'cancelled_at and refunded_at recorded')
    assertEquals(final.status, 'approved')
  } finally {
    await service.from('growth_settings').update({ referral_reward_amounts: settingsBefore?.referral_reward_amounts ?? {} }).eq('id', 1)
  }
})
