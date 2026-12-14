import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import type { RankedJob } from '../job-matching-algorithm.ts'
import {
  ALERT_MAX,
  isDue,
  OPTINS_PER_EMAIL_PER_DAY,
  OPTINS_PER_IP_PER_DAY,
  parseOptIn,
  renderAlertEmail,
  selectAlertJobs,
  type SubscriptionRow,
  withAlertUtm,
} from '../job-alerts.ts'
import { createJobAlertsHandler, type JobAlertsDeps, type StoredSubscription } from '../job-alerts-handler.ts'
import { runJobAlerts, type JobAlertsRunDeps } from '../job-alerts-send.ts'
import { contentHash, TEMPLATE_REGISTRY, templateByKey } from '../email-template-registry.ts'
import { createUnsubscribeToken } from '../unsubscribe-token.ts'

const NOW = new Date('2026-12-15T12:00:00Z')
const SECRET = 'test-secret'
const SITE = 'https://job-hopper.io'

const sub = (over: Partial<SubscriptionRow> = {}): SubscriptionRow => ({
  id: 'sub-1',
  email_normalized: 'ana@example.com',
  role: 'Data Analyst',
  locations: ['Austin, TX'],
  remote: true,
  experience_level: 'entry_mid',
  frequency: 'daily',
  status: 'active',
  last_sent_at: null,
  profile_id: null,
  ...over,
})

const job = (id: string, daysOld = 2, over: Partial<RankedJob> = {}): RankedJob => ({
  id,
  title: `Data Analyst ${id}`,
  companyName: 'Acme',
  location: 'Austin, TX',
  isRemote: false,
  applyLink: `https://jobs.lever.co/acme/${id}`,
  postedDate: new Date(NOW.getTime() - daysOld * 86_400_000).toISOString(),
  score: 80,
  subscriptionTier: 'entry_mid',
  ...over,
} as unknown as RankedJob)

// --- opt-in validation and due rules -----------------------------------------------------

Deno.test('parseOptIn: normalizes email, dedupes locations, requires location or remote', () => {
  const ok = parseOptIn({
    email: '  Ana@Example.COM ', role: 'Data Analyst', locations: ['Austin, TX', 'Austin, TX', ' '], remote: false,
    experience_level: 'entry_mid', frequency: 'weekly', utm_source: 'tiktok',
  })
  assert(ok.ok)
  assertEquals(ok.optIn.email_normalized, 'ana@example.com')
  assertEquals(ok.optIn.locations, ['Austin, TX'])
  assertEquals(ok.optIn.utm_source, 'tiktok')

  const base = { email: 'a@b.co', role: 'Analyst', experience_level: 'entry_mid', frequency: 'daily' }
  assertEquals(parseOptIn({ ...base, locations: [], remote: false }).ok, false)
  assertEquals(parseOptIn({ ...base, locations: [], remote: true }).ok, true)
  assertEquals(parseOptIn({ ...base, remote: true, email: 'nope' }).ok, false)
  assertEquals(parseOptIn({ ...base, remote: true, frequency: 'hourly' }).ok, false)
  assertEquals(parseOptIn({ ...base, remote: true, experience_level: 'ceo' }).ok, false)
  assertEquals(parseOptIn({ ...base, remote: true, locations: ['a', 'b', 'c', 'd', 'e', 'f'] }).ok, false)
})

Deno.test('isDue: only active; daily after 20h, weekly after 6.5 days', () => {
  const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
  assert(isDue(sub(), NOW))
  assert(!isDue(sub({ status: 'pending' }), NOW))
  assert(!isDue(sub({ status: 'unsubscribed' }), NOW))
  assert(!isDue(sub({ last_sent_at: ago(19) }), NOW))
  assert(isDue(sub({ last_sent_at: ago(20) }), NOW))
  assert(!isDue(sub({ frequency: 'weekly', last_sent_at: ago(24 * 6) }), NOW))
  assert(isDue(sub({ frequency: 'weekly', last_sent_at: ago(24 * 6.5) }), NOW))
})

// --- job selection ----------------------------------------------------------------------

Deno.test('selectAlertJobs: never closed, sent before or older than 21 days; open first; max 8', () => {
  const candidates = Array.from({ length: 12 }, (_, i) => job(`j${i}`))
  candidates.push(job('stale', 30))
  const latest = new Map([['j0', 'closed'], ['j5', 'open'], ['j6', 'likely_open']])
  const picked = selectAlertJobs(sub(), candidates, latest, new Set(['j1']), NOW)
  const ids = picked.map((j) => j.job_id)
  assertEquals(picked.length, ALERT_MAX)
  assertEquals(ids.slice(0, 2), ['j5', 'j6'])
  assert(!ids.includes('j0') && !ids.includes('j1') && !ids.includes('stale'))
  assertEquals(picked[0].vacancy_status, 'open')
  assertEquals(picked[2].vacancy_status, 'unverified')
})

Deno.test('selectAlertJobs: fewer than 3 qualifying jobs -> nothing (never padded with stale ones)', () => {
  const candidates = [job('a'), job('b'), job('old1', 25), job('old2', 40), job('c', 1)]
  const latest = new Map([['c', 'closed']])
  assertEquals(selectAlertJobs(sub(), candidates, latest, new Set(), NOW), [])
})

Deno.test('alert email: tracked links, manage link, one CTA with utm_source=job_alerts, unsubscribe footer', () => {
  const email = renderAlertEmail({
    role: 'Data Analyst',
    frequency: 'daily',
    jobs: [1, 2, 3].map((i) => ({ title: `Job ${i}`, company: 'Acme', location: 'Remote', clickUrl: `https://x.supabase.co/functions/v1/shortlist/click?token=t&job=${i}` })),
    manageUrl: withAlertUtm(`${SITE}/job-alerts/manage?token=abc`, 'job_alert_daily'),
    ctaUrl: withAlertUtm(`${SITE}/resume-check`, 'job_alert_daily'),
    unsubscribeUrl: 'https://x.supabase.co/functions/v1/unsubscribe-email?token=abc',
    postalAddress: '1 Main St',
  })
  assertEquals(email.subject, '3 new Data Analyst jobs for you')
  assertStringIncludes(email.text, '/shortlist/click?token=t&job=2')
  assertStringIncludes(email.text, '/resume-check?utm_source=job_alerts&utm_medium=email&utm_campaign=job_alert_daily')
  assertStringIncludes(email.html, '/job-alerts/manage?token=abc&amp;utm_source=job_alerts')
  assertStringIncludes(email.text, 'Unsubscribe: https://x.supabase.co/functions/v1/unsubscribe-email?token=abc')
  assertEquals(email.text.match(/resume-check/g)?.length, 1)
})

Deno.test('the job alert template is in the approval queue', async () => {
  const t = templateByKey('job_alert_v1')
  assert(t)
  assertEquals(t.kind, 'job_alert')
  assertEquals(TEMPLATE_REGISTRY.filter((r) => r.key === 'job_alert_v1').length, 1)
  assertEquals((await contentHash(t)).length, 64)
})

// --- public handler ---------------------------------------------------------------------

function fakeDeps(over: Partial<JobAlertsDeps> = {}) {
  const calls = { attempts: 0, saved: [] as string[], confirmEmails: [] as string[], updates: 0, unsubscribed: [] as string[] }
  const subs = new Map<string, StoredSubscription>()
  const deps: JobAlertsDeps = {
    secret: SECRET,
    siteUrl: SITE,
    now: () => NOW,
    recentAttempts: () => Promise.resolve({ ip: 0, email: 0 }),
    recordAttempt: () => { calls.attempts++; return Promise.resolve() },
    findStatus: (email) => Promise.resolve(subs.get(email)?.status ?? null),
    savePending: (o) => { calls.saved.push(o.email_normalized); return Promise.resolve() },
    sendConfirmEmail: (_to, url) => { calls.confirmEmails.push(url); return Promise.resolve() },
    confirm: () => Promise.resolve(null),
    get: (email) => Promise.resolve(subs.get(email) ?? null),
    update: (email) => { calls.updates++; return Promise.resolve(subs.get(email)?.status === 'active') },
    unsubscribe: (email) => { calls.unsubscribed.push(email); return Promise.resolve() },
    ...over,
  }
  return { deps, calls, subs }
}

const post = (body: unknown, ip = '203.0.113.7') =>
  new Request('https://x/functions/v1/job-alerts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `${ip}, 10.0.0.1` },
    body: JSON.stringify(body),
  })
const optIn = { action: 'subscribe', email: 'Ana@example.com', role: 'Data Analyst', locations: ['Austin, TX'], remote: false, experience_level: 'entry_mid', frequency: 'daily' }

Deno.test('subscribe: saves pending and emails a confirm link; nothing else is sent', async () => {
  const { deps, calls } = fakeDeps()
  const res = await createJobAlertsHandler(deps)(post(optIn))
  assertEquals(res.status, 200)
  assertEquals(calls.saved, ['ana@example.com'])
  assertEquals(calls.confirmEmails.length, 1)
  assert(/^https:\/\/job-hopper\.io\/job-alerts\/confirm\?token=[A-Za-z0-9_-]{43}$/.test(calls.confirmEmails[0]))
})

Deno.test('subscribe: rate limited per IP and per email (429, not recorded, no email)', async () => {
  for (const recent of [{ ip: OPTINS_PER_IP_PER_DAY, email: 0 }, { ip: 0, email: OPTINS_PER_EMAIL_PER_DAY }]) {
    const { deps, calls } = fakeDeps({ recentAttempts: () => Promise.resolve(recent) })
    const res = await createJobAlertsHandler(deps)(post(optIn))
    assertEquals(res.status, 429)
    assertEquals(calls.attempts, 0)
    assertEquals(calls.confirmEmails.length, 0)
  }
})

Deno.test('subscribe: an active subscription is untouched and the answer is identical', async () => {
  const { deps, calls, subs } = fakeDeps()
  subs.set('ana@example.com', { status: 'active', role: 'X', locations: [], remote: true, experience_level: 'entry_mid', frequency: 'daily' })
  const res = await createJobAlertsHandler(deps)(post(optIn))
  assertEquals(res.status, 200)
  assertEquals(await res.json(), { ok: true, message: 'Check your inbox for a confirmation link.' })
  assertEquals(calls.saved.length, 0)
  assertEquals(calls.confirmEmails.length, 0)
})

Deno.test('confirm: hashes the token and passes the 72h cutoff; bad tokens are 400', async () => {
  let seen: { hash: string; notBefore: Date } | null = null
  const { deps } = fakeDeps({ confirm: (hash, notBefore) => { seen = { hash, notBefore }; return Promise.resolve('ana@example.com') } })
  const h = createJobAlertsHandler(deps)
  assertEquals((await h(post({ action: 'confirm', token: 'short' }))).status, 400)
  const token = 'a'.repeat(43)
  assertEquals((await h(post({ action: 'confirm', token }))).status, 200)
  assertEquals(seen!.hash.length, 64)
  assertEquals(seen!.notBefore.toISOString(), '2026-12-12T12:00:00.000Z')
})

Deno.test('preferences: signed token required; update validates; unsubscribe goes to the suppression path', async () => {
  const { deps, calls, subs } = fakeDeps()
  subs.set('ana@example.com', { status: 'active', role: 'X', locations: [], remote: true, experience_level: 'entry_mid', frequency: 'daily' })
  const h = createJobAlertsHandler(deps)
  const token = await createUnsubscribeToken({ email: 'ana@example.com', scope: 'marketing' }, SECRET)
  const forged = await createUnsubscribeToken({ email: 'ana@example.com', scope: 'marketing' }, 'other-secret')

  assertEquals((await h(post({ action: 'get', token: forged }))).status, 400)
  const got = await h(post({ action: 'get', token }))
  assertEquals((await got.json()).subscription.role, 'X')
  assertEquals((await h(post({ action: 'update', token, role: '' }))).status, 400)
  assertEquals((await h(post({ action: 'update', token, role: 'Analyst', remote: true, experience_level: 'entry_mid', frequency: 'weekly' }))).status, 200)
  assertEquals((await h(post({ action: 'unsubscribe', token }))).status, 200)
  assertEquals(calls.unsubscribed, ['ana@example.com'])
})

// --- sender -----------------------------------------------------------------------------

function runDeps(subs: SubscriptionRow[], over: Partial<JobAlertsRunDeps> = {}) {
  const delivered: string[] = []
  const deps: JobAlertsRunDeps = {
    activeSubscriptions: () => Promise.resolve(subs),
    templateApproved: () => Promise.resolve(true),
    candidates: (s) => Promise.resolve(s.role === 'none' ? [job('x')] : [job(`${s.id}-1`), job(`${s.id}-2`), job(`${s.id}-3`), job(`${s.id}-4`)]),
    latestVacancy: () => Promise.resolve(new Map()),
    sentJobIds: () => Promise.resolve(new Set()),
    deliver: (s) => { delivered.push(s.id); return Promise.resolve({ success: true }) },
    ...over,
  }
  return { deps, delivered }
}

Deno.test('runJobAlerts: preview (auto-send off) plans but sends nothing', async () => {
  const { deps, delivered } = runDeps([sub(), sub({ id: 'sub-2', role: 'none' })])
  const r = await runJobAlerts({ autoSend: false, maxSends: 10, now: NOW }, deps)
  assertEquals([r.mode, r.due, r.ready, r.tooFew, r.sent], ['preview', 2, 1, 1, 0])
  assertEquals(delivered, [])
})

Deno.test('runJobAlerts: unapproved template blocks every send', async () => {
  const { deps, delivered } = runDeps([sub()], { templateApproved: () => Promise.resolve(false) })
  const r = await runJobAlerts({ autoSend: true, maxSends: 10, now: NOW }, deps)
  assertEquals(r.blockedReason, 'job alert template not approved')
  assertEquals(delivered, [])
})

Deno.test('runJobAlerts: per-run cap, not-due and too-few subscriptions are skipped', async () => {
  const subs = [sub({ id: 'a' }), sub({ id: 'b' }), sub({ id: 'c' }), sub({ id: 'd', last_sent_at: NOW.toISOString() }), sub({ id: 'e', role: 'none' })]
  const { deps, delivered } = runDeps(subs)
  const r = await runJobAlerts({ autoSend: true, maxSends: 2, now: NOW }, deps)
  assertEquals(delivered, ['a', 'b'])
  assertEquals([r.due, r.sent, r.deferred, r.tooFew], [4, 2, 1, 1])
})
