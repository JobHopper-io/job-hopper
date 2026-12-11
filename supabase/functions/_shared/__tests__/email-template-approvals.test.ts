import { assert, assertEquals, assertNotEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { createAdminEmailApprovalsHandler, type AdminEmailApprovalsDeps } from '../admin-email-approvals.ts'
import {
  type ApprovalRow,
  approvalStatus,
  approvedKeys,
  contentHash,
  TEMPLATE_REGISTRY,
  templateByKey,
} from '../email-template-registry.ts'
import { campaignByKey } from '../campaigns.ts'
import { GENERIC_TEMPLATES, LEAD_FOLLOWUPS } from '../outbound-templates.mjs'
import { type OutreachDeps, type OutreachRow, type OutreachSubject, runOutreach } from '../outreach-sequences.ts'
import { type RecoveryDeps, runRecovery, type SendState, type SequenceRow } from '../recovery-sequences.ts'
import { candidate, NOW } from './recovery-fixtures.ts'

const approval = (template_key: string, content_hash: string, over: Partial<ApprovalRow> = {}): ApprovalRow => ({
  template_key, content_hash, approved_by: 'profile-admin', approved_at: '2026-11-30T00:00:00Z', note: null, ...over,
})
const hashOf = async (key: string) => await contentHash(templateByKey(key)!)

/** Mutates a template's text for the duration of fn, then restores it. */
async function withEdited(target: Record<string, unknown>, field: string, value: string, fn: () => Promise<void>) {
  const original = target[field]
  target[field] = value
  try {
    await fn()
  } finally {
    target[field] = original
  }
}

// --- registry ---

Deno.test('registry: every recovery, institutional and campaign template (per variant), keyed like email_events.template_key', () => {
  const keys = TEMPLATE_REGISTRY.map((t) => t.key)
  assertEquals(keys.length, 16 + 12 + 7 * 4 * 2 + 3 + 6 + 1 + 7)
  assertEquals(keys.filter((k) => k.startsWith('call_script_')).sort(), ['call_script_career_partner', 'call_script_employer_layoff', 'call_script_international', 'call_script_job_seeker', 'call_script_recent_grad', 'call_script_university'])
  assertEquals(keys.filter((k) => k.startsWith('job_alert')), ['job_alert_v1'])
  assertEquals(keys.filter((k) => k.startsWith('challenge_7day_')), [1, 2, 3, 4, 5, 6, 7].map((d) => `challenge_7day_d${d}`))
  assertEquals(keys.filter((k) => k.startsWith('proposal_')).sort(), ['proposal_career_partner', 'proposal_employer', 'proposal_university'])
  assertEquals(new Set(keys).size, keys.length)
  assertEquals(keys.filter((k) => k.startsWith('recovery_')).length, 16)
  for (const c of ['university', 'employer', 'career_partner']) {
    assertEquals(keys.filter((k) => k.startsWith(`outreach_${c}_s`)).sort(), [1, 2, 3, 4].map((s) => `outreach_${c}_s${s}`))
  }
  const campaigns = ['international_career_search', 'graduate_launchpad', 'career_restart', 'remote_career_access', 'find_your_next_job', 'resume_reality_check', 'interview_accelerator']
  for (const c of campaigns) {
    assertEquals(keys.filter((k) => k.startsWith(`outreach_${c}_s`)).sort(), [1, 2, 3, 4].flatMap((s) => [`outreach_${c}_s${s}_a`, `outreach_${c}_s${s}_b`]))
  }
  assertEquals(TEMPLATE_REGISTRY.filter((t) => t.locked).length, 16, 'both locked campaigns registered')
})

Deno.test('registry: every template renders subject, HTML and text with sample data, no placeholders left', () => {
  for (const t of TEMPLATE_REGISTRY.filter((t) => t.kind !== 'proposal' && t.kind !== 'call_script')) {
    const r = t.render()
    assert(r.subject && r.html && r.text, t.key)
    assertEquals(/\[[A-Z][^\]]*\]/.test(`${r.subject}\n${r.text}`), false, t.key)
    assert(/unsubscribe/i.test(r.html), `${t.key} has its footer`)
  }
})

Deno.test('transactional email is unaffected: no transactional template is registered or gated', () => {
  const transactional = [
    'job_match_digest_default', 'subscription_started', 'subscription_updated', 'subscription_payment_failed',
    'subscription_cancel_scheduled', 'subscription_canceled', 'sponsor_watch_alert', 'reveal_request_received', 'system_announcement',
  ]
  for (const k of transactional) assertEquals(templateByKey(k), null, k)
  for (const t of TEMPLATE_REGISTRY) assert(t.key.startsWith(`${t.kind}_`), t.key)
})

// --- hash and status ---

Deno.test('approval counts only for the current hash', async () => {
  const key = 'outreach_university_s2'
  const hash = await hashOf(key)
  assertEquals(approvalStatus(key, hash, []), 'never_approved')
  assertEquals(approvalStatus(key, hash, [approval(key, hash)]), 'approved')
  assertEquals(approvalStatus(key, hash, [approval(key, 'f'.repeat(64))]), 'changed')
  assertEquals(approvalStatus(key, hash, [approval('outreach_employer_s2', hash)]), 'never_approved', 'another key never counts')
  assertEquals([...await approvedKeys([approval(key, hash), approval('outreach_employer_s2', 'f'.repeat(64))])], [key])
})

Deno.test('changed wording drops an approved template back to unapproved (subject, body, or a variant)', async () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ['outreach_university_s2', LEAD_FOLLOWUPS.university[2], 'subject'],
    ['outreach_graduate_launchpad_s3_b', campaignByKey('graduate_launchpad')!.copy![3] as unknown as Record<string, unknown>, 'body'],
    ['outreach_career_restart_s1_a', campaignByKey('career_restart')!.copy![1] as unknown as Record<string, unknown>, 'intro'],
    // the generic merged-contact copy is a variant of institutional stage 1
    ['outreach_university_s1', GENERIC_TEMPLATES.university, 'body'],
  ]
  for (const [key, target, field] of cases) {
    const before = await hashOf(key)
    const rows = [approval(key, before)]
    assert((await approvedKeys(rows)).has(key), key)
    await withEdited(target, field, `${target[field]} Edited.`, async () => {
      const after = await hashOf(key)
      assertNotEquals(after, before, key)
      assertEquals(approvalStatus(key, after, rows), 'changed', key)
      assertEquals((await approvedKeys(rows)).has(key), false, key)
    })
    assertEquals(await hashOf(key), before, `${key} restored`)
  }
})

Deno.test('recovery hash covers the optional wording (role, offer, search counts), not per-person values', async () => {
  const t = templateByKey('recovery_heavy_free_usage_s2')!
  const variants = t.source() as { subject: string; body: string }[]
  assert(variants[0].body.includes('[Role]') && variants[0].body.includes('[Offer]'))
  assert(!variants[1].body.includes('[Role]'))
  assertEquals(await contentHash(t), await contentHash(t), 'stable')
})

// --- seeded legacy approvals ---

Deno.test('seeded legacy approvals: exactly recovery s1 and institutional s1, at their current hashes', async () => {
  const sql = await Deno.readTextFile(new URL('../../../migrations/20261130130000_template_approvals.sql', import.meta.url))
  const seeded = [...sql.matchAll(/\('([a-z0-9_]+)', '([0-9a-f]{64})', '([^']*)'\)/g)].map((m) => ({ key: m[1], hash: m[2], note: m[3] }))
  // Proposals (Day 12), call scripts (Day 6), job alerts (Day 9) and the 7-day challenge (Day 10) are new wording, so they start unapproved.
  const expected = TEMPLATE_REGISTRY.filter((t) => t.stage === 1 && t.variant === null && (t.kind === 'recovery' || t.kind === 'outreach')).map((t) => t.key)
  assertEquals(seeded.map((s) => s.key).sort(), expected.sort())
  for (const s of seeded) {
    assertEquals(s.note, 'legacy, already live')
    assertEquals(s.hash, await hashOf(s.key), `${s.key}: wording changed since the seed; it needs a fresh approval`)
  }
  const approved = await approvedKeys(seeded.map((s) => approval(s.key, s.hash, { approved_by: null })))
  assertEquals([...approved].sort(), expected.sort())
  for (const k of ['recovery_cancelled_s2', 'outreach_university_s2', 'outreach_find_your_next_job_s1_a', 'proposal_employer', 'job_alert_v1', 'challenge_7day_d1']) assertEquals(approved.has(k), false, k)
})

// --- runners hold unapproved templates without stopping the sequence ---

const OK: SendState = { exists: true, live_access: false, past_due: false, unsubscribed: false, bounced: false, complained: false, manual: false, marketing_consent: true }

function recoveryDeps(approved: Set<string>, rows: SequenceRow[]) {
  const sent: string[] = []
  const stops: string[] = []
  const deps: RecoveryDeps = {
    approvedTemplates: () => Promise.resolve(approved),
    loadCandidates: () => Promise.resolve([candidate({ profile_id: 'a', email: 'a@example.com', has_canceled_sub: true })]),
    loadSequences: () => Promise.resolve(rows.map((r) => ({ ...r }))),
    sendState: () => Promise.resolve(OK),
    claim: (profile_id, sequence_key, sequence_stage) => {
      const id = `r${rows.length + 1}`
      rows.push({ id, profile_id, sequence_key, sequence_stage, sent_date: null, stop_reason: null })
      return Promise.resolve(id)
    },
    release: () => Promise.resolve(),
    markSent: (id, now) => (rows.find((r) => r.id === id)!.sent_date = now.toISOString(), Promise.resolve()),
    stopSequence: (_p, _k, reason) => (stops.push(reason), Promise.resolve()),
    send: (_c, segment, stage) => (sent.push(`${segment}_s${stage}`), Promise.resolve({ success: true, emailEventId: 'ev' })),
  }
  return { deps, sent, stops, rows }
}

Deno.test('recovery: an unapproved stage 2 is skipped (preview and send), the sequence stays open, and goes out once approved', async () => {
  const approved = new Set(['recovery_cancelled_s1'])
  const s1: SequenceRow = { id: 's1', profile_id: 'a', sequence_key: 'recovery_cancelled', sequence_stage: 1, sent_date: new Date(NOW.getTime() - 8 * 86_400_000).toISOString(), stop_reason: null }
  const h = recoveryDeps(approved, [s1])

  const preview = await runRecovery({ mode: 'preview', maxSends: 25, now: NOW }, h.deps)
  assertEquals(preview.skipped.template_not_approved, 1)
  assertEquals(preview.planned, [])

  const held = await runRecovery({ mode: 'send', maxSends: 25, now: NOW }, h.deps)
  assertEquals(held.skipped.template_not_approved, 1)
  assertEquals([held.sent, h.sent.length, h.stops.length, h.rows.length], [0, 0, 0, 1], 'nothing claimed, sent or stopped')

  approved.add('recovery_cancelled_s2')
  const after = await runRecovery({ mode: 'send', maxSends: 25, now: NOW }, h.deps)
  assertEquals(after.sent, 1)
  assertEquals(h.sent, ['cancelled_s2'])
})

Deno.test('recovery: an unapproved stage 1 does not start the sequence', async () => {
  const h = recoveryDeps(new Set(), [])
  const result = await runRecovery({ mode: 'send', maxSends: 25, now: NOW }, h.deps)
  assertEquals(result.skipped.template_not_approved, 1)
  assertEquals(h.rows.length + h.sent.length + h.stops.length, 0)
})

const LEAD: OutreachSubject = { kind: 'lead', id: 'l1', lead: { organization_name: 'State University', category: 'university', contact_email: 'dean@state.edu' } }
const PROSPECT: OutreachSubject = { kind: 'prospect', id: 'p1', prospect: { email_normalized: 'maria@example.com', first_name: 'Maria', target_job_title: null } }

function outreachDeps(approved: Set<string>, subjects: OutreachSubject[]) {
  const T = NOW.toISOString()
  const rows = subjects.map((subject, i): OutreachRow & { subject: OutreachSubject } => ({
    id: `o${i}`, sequence_key: subject.kind === 'lead' ? 'outreach_nov' : 'outreach_find_your_next_job', variant: subject.kind === 'lead' ? null : 'b', sequence_stage: 1, scheduled_date: T, sent_date: null, claimed_at: null, stop_reason: null, created_at: T, subject,
  }))
  const sent: string[] = []
  const stops: string[] = []
  const deps: OutreachDeps = {
    approvedTemplates: () => Promise.resolve(approved),
    loadSequences: () => Promise.resolve(rows.map((r) => ({ subject: r.subject, sequenceKey: r.sequence_key, rows: [{ ...r }] }))),
    sendState: () => Promise.resolve({
      exists: true, email: 'x', replied: false, unsubscribed: false, bounced: false, complained: false, manual: false,
      signed_up: false, paid: false, ineligible_reason: null, last_outreach_at: null, last_recovery_at: null,
    }),
    claim: (id) => (rows.find((r) => r.id === id)!.claimed_at = T, Promise.resolve(true)),
    release: () => Promise.resolve(),
    markSent: (id) => (rows.find((r) => r.id === id)!.sent_date = T, Promise.resolve()),
    scheduleStage: () => Promise.resolve(),
    stopSequence: (_s, _k, reason) => (stops.push(reason), Promise.resolve()),
    markContacted: () => Promise.resolve(),
    send: (s, stage, _campaign, variant) => (sent.push(`${s.kind}_s${stage}${variant ? `_${variant}` : ''}`), Promise.resolve({ success: true, emailEventId: 'ev' })),
  }
  return { deps, rows, sent, stops }
}

Deno.test('outreach: unapproved templates are skipped without claiming or stopping; sent once approved', async () => {
  const approved = new Set(['outreach_university_s1'])
  const h = outreachDeps(approved, [LEAD, PROSPECT])

  const preview = await runOutreach({ mode: 'preview', maxSends: 25, now: NOW }, h.deps)
  assertEquals(preview.skipped.template_not_approved, 1)
  assertEquals(preview.planned.map((p) => p.kind), ['lead'])

  const first = await runOutreach({ mode: 'send', maxSends: 25, now: NOW }, h.deps)
  assertEquals(first.skipped.template_not_approved, 1)
  assertEquals(h.sent, ['lead_s1'])
  assertEquals(h.stops, [])
  const prospectRow = h.rows.find((r) => r.subject.kind === 'prospect')!
  assertEquals([prospectRow.claimed_at, prospectRow.sent_date, prospectRow.stop_reason], [null, null, null], 'still due')

  approved.add('outreach_find_your_next_job_s1_b')
  await runOutreach({ mode: 'send', maxSends: 25, now: NOW }, h.deps)
  assertEquals(h.sent, ['lead_s1', 'prospect_s1_b'])
})

// --- admin page backend ---

function adminHarness(overrides: Partial<AdminEmailApprovalsDeps> = {}) {
  const rows: ApprovalRow[] = []
  const inserts: unknown[] = []
  const handler = createAdminEmailApprovalsHandler({
    getCallerUserId: (auth) => Promise.resolve(['Bearer admin', 'Bearer super', 'Bearer user'].includes(auth) ? `uid-${auth.slice(7)}` : null),
    isAdmin: (auth) => Promise.resolve(auth === 'Bearer admin' || auth === 'Bearer super'),
    getProfileId: (uid) => Promise.resolve(uid === 'uid-user' ? 'profile-user' : `profile-${uid.slice(4)}`),
    listApprovals: () => Promise.resolve([...rows]),
    insertApproval: (row) => {
      inserts.push(row)
      if (!rows.some((r) => r.template_key === row.template_key && r.content_hash === row.content_hash)) {
        rows.push({ ...row, approved_at: '2026-11-30T12:00:00Z' })
      }
      return Promise.resolve()
    },
    ...overrides,
  })
  return { handler, rows, inserts }
}
const get = (h: (r: Request) => Promise<Response>, auth: string | null = 'Bearer admin') =>
  h(new Request('https://x/admin-email-approvals', { headers: auth ? { Authorization: auth } : {} }))
const post = (h: (r: Request) => Promise<Response>, body: unknown, auth: string | null = 'Bearer admin') =>
  h(new Request('https://x/admin-email-approvals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
    body: JSON.stringify(body),
  }))

Deno.test('non-admins cannot list or approve: 401 without a user, 403 for a non-admin, nothing written', async () => {
  const { handler, inserts } = adminHarness()
  const body = { templateKey: 'outreach_university_s2', contentHash: await hashOf('outreach_university_s2') }
  for (const auth of [null, 'Bearer stranger']) {
    assertEquals((await get(handler, auth)).status, 401)
    assertEquals((await post(handler, body, auth)).status, 401)
  }
  assertEquals((await get(handler, 'Bearer user')).status, 403)
  assertEquals((await post(handler, body, 'Bearer user')).status, 403)
  assertEquals(inserts.length, 0)
  const failing = adminHarness({ isAdmin: () => Promise.reject(new Error('rpc down')) })
  assertEquals((await post(failing.handler, body)).status, 500)
  assertEquals(failing.inserts.length, 0)
})

Deno.test('admin GET: every template with sample render and status', async () => {
  const { handler, rows } = adminHarness()
  rows.push(approval('recovery_cancelled_s1', await hashOf('recovery_cancelled_s1')), approval('recovery_cancelled_s2', 'f'.repeat(64)))
  const { templates } = await (await get(handler)).json()
  assertEquals(templates.length, TEMPLATE_REGISTRY.length)
  const byKey = Object.fromEntries(templates.map((t: { key: string }) => [t.key, t]))
  assertEquals(byKey.recovery_cancelled_s1.status, 'approved')
  assertEquals(byKey.recovery_cancelled_s2.status, 'changed')
  assertEquals(byKey.outreach_find_your_next_job_s1_a.status, 'never_approved')
  assert(byKey.outreach_find_your_next_job_s1_a.preview.html.includes('See your shortlist'))
  assertEquals([byKey.outreach_find_your_next_job_s1_b.variant, byKey.outreach_interview_accelerator_s2_a.locked], ['b', true])
})

Deno.test('admin or super_admin approves the current hash with approver and note; a stale hash is a 409', async () => {
  for (const who of ['admin', 'super']) {
    const { handler, inserts } = adminHarness()
    const key = 'outreach_employer_s3'
    const hash = await hashOf(key)
    const stale = await post(handler, { templateKey: key, contentHash: 'a'.repeat(64) }, `Bearer ${who}`)
    assertEquals(stale.status, 409)
    assertEquals(inserts.length, 0)
    const res = await post(handler, { templateKey: key, contentHash: hash, note: '  Reviewed copy  ' }, `Bearer ${who}`)
    assertEquals(res.status, 200)
    assertEquals(inserts, [{ template_key: key, content_hash: hash, approved_by: `profile-${who}`, note: 'Reviewed copy' }])
    assertEquals((await res.json()).template.status, 'approved')
  }
})

Deno.test('admin POST validation: unknown key, bad hash, oversized note', async () => {
  const { handler, inserts } = adminHarness()
  const hash = await hashOf('outreach_employer_s3')
  assertEquals((await post(handler, { templateKey: 'subscription_started', contentHash: hash })).status, 400)
  assertEquals((await post(handler, { templateKey: 'outreach_employer_s3', contentHash: 'nope' })).status, 400)
  assertEquals((await post(handler, { templateKey: 'outreach_employer_s3', contentHash: hash, note: 'x'.repeat(501) })).status, 400)
  assertEquals(inserts.length, 0)
})
