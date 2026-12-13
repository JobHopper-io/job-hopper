import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  assignVariant,
  CAMPAIGNS,
  campaignByKey,
  campaignKeyForSegment,
  PROSPECT_CAMPAIGN_PRIORITY,
  PROSPECT_CAMPAIGNS,
  prospectCampaign,
  VARIANTS,
} from '../campaigns.ts'
import { TEMPLATE_REGISTRY } from '../email-template-registry.ts'
import { renderOutreach } from '../outbound-templates.mjs'
import { createOutreachDeps } from '../outreach-deps.ts'
import { type OutreachDeps, type OutreachRow, type OutreachSubject, runOutreach } from '../outreach-sequences.ts'
import { recoverySendOptions } from '../recovery-sequences.ts'
import { RECOVERY_SEGMENT_PRIORITY } from '../revenue-recovery-segments.ts'
import { draftProblems } from '../reply-assist.ts'
import { candidate } from './recovery-fixtures.ts'

const SEGMENTS = ['active_job_seeker', 'recent_graduate', 'remote_seeker', 'career_changer', 'laid_off', 'experienced_professional']
const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`

// --- campaign assignment ---

Deno.test('prospect campaign priority: international > graduate > restart > remote > everyone else', () => {
  assertEquals([...PROSPECT_CAMPAIGN_PRIORITY], ['international_career_search', 'graduate_launchpad', 'career_restart', 'remote_career_access', 'find_your_next_job'])
  const pick = (segments: string[], needs_sponsorship: boolean | null = null) => prospectCampaign({ segments, needs_sponsorship }).key
  assertEquals(pick(['recent_graduate', 'remote_seeker', 'laid_off'], true), 'international_career_search')
  assertEquals(pick(['remote_seeker', 'recent_graduate', 'laid_off'], false), 'graduate_launchpad')
  assertEquals(pick(['remote_seeker', 'career_changer']), 'career_restart')
  assertEquals(pick(['remote_seeker', 'laid_off']), 'career_restart')
  assertEquals(pick(['remote_seeker', 'active_job_seeker']), 'remote_career_access')
  assertEquals(pick(['active_job_seeker', 'experienced_professional']), 'find_your_next_job')
  assertEquals(prospectCampaign({}).key, 'find_your_next_job', 'no segments, unknown sponsorship')
})

Deno.test('locked campaigns are never assigned, for any segment combination', () => {
  const locked = CAMPAIGNS.filter((c) => c.locked).map((c) => c.key).sort()
  assertEquals(locked, ['interview_accelerator', 'resume_reality_check'])
  for (const c of CAMPAIGNS.filter((c) => c.locked)) assert(!(PROSPECT_CAMPAIGN_PRIORITY as readonly string[]).includes(c.key), c.key)
  for (let mask = 0; mask < 1 << SEGMENTS.length; mask++) {
    const segments = SEGMENTS.filter((_, i) => mask & (1 << i))
    for (const needs_sponsorship of [true, false, null]) {
      assertEquals(prospectCampaign({ segments, needs_sponsorship }).locked, false, `${segments} ${needs_sponsorship}`)
    }
  }
})

// --- A/B assignment ---

Deno.test('variant assignment is deterministic and splits about 50/50 over 1,000 ids', () => {
  for (const campaign of PROSPECT_CAMPAIGN_PRIORITY) {
    const variants = Array.from({ length: 1000 }, (_, i) => assignVariant(id(i), campaign))
    const a = variants.filter((v) => v === 'a').length
    assert(a >= 450 && a <= 550, `${campaign}: ${a} a / ${1000 - a} b`)
    assertEquals(Array.from({ length: 1000 }, (_, i) => assignVariant(id(i), campaign)), variants, 'same ids, same variants')
  }
})

// --- runner ---

const T0 = new Date('2026-12-01T09:00:00Z')
const DAY = 86_400_000
const at = (d: number) => new Date(T0.getTime() + d * DAY)
const CLEAN = {
  exists: true, email: 'x', replied: false, unsubscribed: false, bounced: false, complained: false, manual: false,
  signed_up: false, paid: false, ineligible_reason: null, last_outreach_at: null, last_recovery_at: null,
}
const PROSPECT: OutreachSubject = { kind: 'prospect', id: 'p1', prospect: { email_normalized: 'maria@example.com', first_name: 'Maria', target_job_title: 'UX Designer' } }

/** One prospect sequence with followup_sequences semantics; records every send's variant. */
function sequence(campaign: string, variant: string | null, approved: Set<string>) {
  const rows: OutreachRow[] = [{
    id: 'r1', sequence_key: `outreach_${campaign}`, sequence_stage: 1, scheduled_date: T0.toISOString(), sent_date: null,
    claimed_at: null, stop_reason: null, created_at: T0.toISOString(), variant,
  }]
  const sent: { stage: number; variant: string | null }[] = []
  const stops: string[] = []
  const deps: OutreachDeps = {
    approvedTemplates: () => Promise.resolve(approved),
    loadSequences: () => Promise.resolve([{ subject: PROSPECT, sequenceKey: `outreach_${campaign}`, rows: rows.map((r) => ({ ...r })) }]),
    sendState: () => Promise.resolve(CLEAN),
    claim: (rid, t) => (rows.find((r) => r.id === rid)!.claimed_at = t.toISOString(), Promise.resolve(true)),
    release: (rid) => (rows.find((r) => r.id === rid)!.claimed_at = null, Promise.resolve()),
    markSent: (rid, t) => (rows.find((r) => r.id === rid)!.sent_date = t.toISOString(), Promise.resolve()),
    // later stages carry no variant: the stage-1 row is the only place it's stored
    scheduleStage: (_s, key, stage, dueAt) => (rows.push({ id: `r${stage}`, sequence_key: key, sequence_stage: stage, scheduled_date: dueAt, sent_date: null, claimed_at: null, stop_reason: null, created_at: dueAt }), Promise.resolve()),
    stopSequence: (_s, _k, reason) => (stops.push(reason), Promise.resolve()),
    markContacted: () => Promise.resolve(),
    send: (_s, stage, _c, v) => (sent.push({ stage, variant: v }), Promise.resolve({ success: true, emailEventId: `ev${stage}` })),
  }
  return { deps, rows, sent, stops }
}
const allKeys = new Set(TEMPLATE_REGISTRY.map((t) => t.key))

Deno.test('the stored variant is used for every stage', async () => {
  const s = sequence('graduate_launchpad', 'b', allKeys)
  for (const day of [0, 2, 4, 6]) await runOutreach({ mode: 'send', maxSends: 25, now: at(day) }, s.deps)
  assertEquals(s.sent, [1, 2, 3, 4].map((stage) => ({ stage, variant: 'b' })))
})

Deno.test('a sequence enrolled without a stored variant gets the deterministic one, every stage', async () => {
  const s = sequence('remote_career_access', null, allKeys)
  for (const day of [0, 2, 4, 6]) await runOutreach({ mode: 'send', maxSends: 25, now: at(day) }, s.deps)
  assertEquals(new Set(s.sent.map((x) => x.variant)), new Set([assignVariant('p1', 'remote_career_access')]))
  assertEquals(s.sent.length, 4)
})

Deno.test('an unapproved variant is held, never switched to the approved one, and the sequence stays open', async () => {
  const approved = new Set(['outreach_career_restart_s1_a'])
  const s = sequence('career_restart', 'b', approved)
  const held = await runOutreach({ mode: 'send', maxSends: 25, now: T0 }, s.deps)
  assertEquals(held.skipped.template_not_approved, 1)
  assertEquals([s.sent, s.stops, s.rows[0].claimed_at, s.rows[0].stop_reason], [[], [], null, null])
  const preview = await runOutreach({ mode: 'preview', maxSends: 25, now: T0 }, s.deps)
  assertEquals(preview.skipped.template_not_approved, 1)
  approved.add('outreach_career_restart_s1_b')
  const sent = await runOutreach({ mode: 'send', maxSends: 25, now: T0 }, s.deps)
  assertEquals(sent.sent, 1)
  assertEquals(s.sent, [{ stage: 1, variant: 'b' }])
})

Deno.test('a locked campaign is never sent, even if someone were enrolled and its copy approved', async () => {
  for (const campaign of ['resume_reality_check', 'interview_accelerator']) {
    const s = sequence(campaign, 'a', allKeys)
    const result = await runOutreach({ mode: 'send', maxSends: 25, now: T0 }, s.deps)
    assertEquals(result.skipped.campaign_locked, 1, campaign)
    assertEquals([s.sent.length, s.stops.length, s.rows[0].claimed_at], [0, 0, null], campaign)
  }
})

// --- user campaigns are labels on existing recovery segments ---

Deno.test('user campaign labels map to existing recovery segments; no new segments, templates or sends', () => {
  assertEquals(campaignKeyForSegment('no_login_30d'), 'welcome_back')
  assertEquals(campaignKeyForSegment('visa_focused_no_conversion'), 'international_career_search')
  for (const seg of RECOVERY_SEGMENT_PRIORITY.filter((s) => s !== 'no_login_30d' && s !== 'visa_focused_no_conversion')) {
    assertEquals(campaignKeyForSegment(seg), seg, 'other segments keep their names')
  }
  assertEquals(RECOVERY_SEGMENT_PRIORITY.length, 8)
  for (const c of CAMPAIGNS.filter((c) => c.engines.includes('recovery_users'))) {
    assert((RECOVERY_SEGMENT_PRIORITY as readonly string[]).includes(c.recoverySegment!), c.key)
  }
  assertEquals(campaignByKey('welcome_back')!.copy, undefined, 'welcome_back has no copy of its own')
  const recoveryKeys = TEMPLATE_REGISTRY.filter((t) => t.kind === 'recovery').map((t) => t.key).sort()
  assertEquals(recoveryKeys, RECOVERY_SEGMENT_PRIORITY.flatMap((s) => [`recovery_${s}_s1`, `recovery_${s}_s2`]).sort())
  assertEquals(TEMPLATE_REGISTRY.some((t) => t.key.includes('welcome_back')), false)
  // a recovery send is unchanged: segment campaign tag, no variant
  const o = recoverySendOptions({ candidate: candidate({ has_canceled_sub: true }), segment: 'no_login_30d', stage: 1, footer: { siteUrl: 'https://x', unsubscribeUrl: 'https://x/u', preferencesUrl: 'https://x/p', postalAddress: null } })
  assertEquals([o.campaign, o.templateKey, o.variant], ['recovery_no_login_30d_s1', 'recovery_no_login_30d_s1', undefined])
})

// --- copy ---

Deno.test('all campaign copy: both variants differ, fully filled, no prices, invented jobs or sponsorship promises', () => {
  const shortlist = { token: 't'.repeat(43), jobs: [1, 2, 3].map((i) => ({ title: `Designer ${i}`, company: `Co ${i}`, location: 'Remote' })) }
  for (const c of PROSPECT_CAMPAIGNS) {
    for (const stage of [1, 2, 3, 4]) {
      const subjects = new Set<string>()
      for (const variant of VARIANTS) {
        for (const role of ['UX Designer', null]) {
          const r = renderOutreach({ subject: { kind: 'prospect', prospect: { first_name: 'Maria', target_job_title: role }, shortlist }, stage, campaign: c.key, variant, senderName: 'Sam' })
          const where = `${c.key} s${stage} ${variant} role=${role}`
          assertEquals(r.unfilled, [], where)
          assertEquals(draftProblems(`${r.subject}\n${r.body}`), [], where)
          assertEquals(/\$\s?\d|\bfree\b|% off|discount/i.test(`${r.subject}\n${r.body}`), false, where)
          assertEquals(r.templateKey, `outreach_${c.key}_s${stage}_${variant}`, where)
          if (role) subjects.add(r.subject)
        }
      }
      assertEquals(subjects.size, 2, `${c.key} s${stage}: two different subject lines`)
    }
  }
})

Deno.test('international copy talks about filing history, never promises sponsorship', () => {
  const c = campaignByKey('international_career_search')!
  const text = [1, 2, 3, 4].map((s) => JSON.stringify(c.copy![s as 1])).join('\n')
  assert(/DOL and USCIS/.test(text))
  assertEquals(/will sponsor|can sponsor|guarantee(d|s)? (sponsorship|a visa)|sponsors? your visa/i.test(text), false)
})

Deno.test('offers: only the campaign offerVariant carries the configured line; none configured by default', () => {
  assertEquals(CAMPAIGNS.filter((c) => c.offerVariant).length, 0)
  const c = campaignByKey('find_your_next_job') as { offerVariant?: 'a' | 'b' }
  c.offerVariant = 'b'
  try {
    const prospect = { first_name: 'Maria', target_job_title: null }
    const b = renderOutreach({ subject: { kind: 'prospect', prospect }, stage: 2, campaign: 'find_your_next_job', variant: 'b', offer: 'Line from settings', senderName: 'Sam' })
    const a = renderOutreach({ subject: { kind: 'prospect', prospect }, stage: 2, campaign: 'find_your_next_job', variant: 'a', offer: 'Line from settings', senderName: 'Sam' })
    const none = renderOutreach({ subject: { kind: 'prospect', prospect }, stage: 2, campaign: 'find_your_next_job', variant: 'b', offer: null, senderName: 'Sam' })
    assert(b.body.includes('Line from settings\n\nSam'))
    assert(!a.body.includes('Line from settings'))
    assert(!none.body.includes('[Offer'))
  } finally {
    delete c.offerVariant
  }
})

// --- logging: every send records campaign + variant ---

Deno.test('every outreach send logs campaign, template key and variant on email_events', async () => {
  const env: Record<string, string> = {
    SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'k', UNSUBSCRIBE_EMAIL_SECRET: 's'.repeat(32), EMAIL_PROVIDER: 'log',
  }
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, Deno.env.get(k)]))
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v)
  const realFetch = globalThis.fetch
  globalThis.fetch = () => Promise.resolve(new Response('false')) // is_email_suppressed -> not suppressed
  const inserts: Record<string, unknown>[] = []
  const db = { from: () => ({ insert: (row: Record<string, unknown>) => (inserts.push(row), Promise.resolve({ error: null })) }) }
  try {
    const deps = createOutreachDeps(db as never, { get: (n) => (n === 'OUTBOUND_POSTAL_ADDRESS' ? '1 Main St' : undefined) })
    const lead: OutreachSubject = { kind: 'lead', id: 'l1', lead: { organization_name: 'State University', category: 'university', contact_email: 'dean@state.edu', decision_maker_name: 'Pat Lee', student_size: 100, recommended_package: 'x' } }
    assert((await deps.send(PROSPECT, 2, 'graduate_launchpad', 'b')).success)
    assert((await deps.send(lead, 2, 'nov', null)).success)
  } finally {
    globalThis.fetch = realFetch
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) Deno.env.delete(k)
      else Deno.env.set(k, v)
    }
  }
  assertEquals(inserts.map((r) => [r.campaign, r.template_key, r.variant, r.prospect_id ?? r.institutional_lead_id]), [
    ['outreach_graduate_launchpad_s2', 'outreach_graduate_launchpad_s2_b', 'b', 'p1'],
    ['outreach_nov_s2', 'outreach_university_s2', null, 'l1'],
  ])
})
