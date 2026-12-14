import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { buildCallQueue, type CallQueueFacts, exclusionReason, scoreRow } from '../call-queue.ts'
import { createAdminCallQueueHandler } from '../admin-call-queue.ts'

const NOW = Date.parse('2026-12-15T12:00:00Z')
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString()

function facts(over: Partial<CallQueueFacts> = {}): CallQueueFacts {
  return {
    subject_kind: 'prospect', subject_id: crypto.randomUUID(), display_name: 'Priya Shah', organization: null,
    email: 'priya@example.com', phone: '+15125550101', audience: 'job_seeker', lead_stage: null, segments: [],
    target_job_title: 'Data Analyst', ineligible_reason: null, lead_score: null, positive_reply_at: null,
    attempts_14d: 0, last_attempt_at: null, last_contact_at: null, permanent_stop: false, follow_up_due: false,
    suppressed: false, do_not_contact: false, last_next_step: null, past_objections: [],
    ...over,
  }
}

// --- exclusions: each rule on its own ---

Deno.test('exclusion: suppressed', () => assertEquals(exclusionReason(facts({ suppressed: true }), null, NOW), 'suppressed'))
Deno.test('exclusion: do_not_contact', () => assertEquals(exclusionReason(facts({ do_not_contact: true }), null, NOW), 'do_not_contact'))
Deno.test('exclusion: not_interested / opt-out on any past call is permanent', () => {
  // even long ago, and even with a follow-up due or a positive reply since
  assertEquals(exclusionReason(facts({ permanent_stop: true, last_attempt_at: daysAgo(300), follow_up_due: true, positive_reply_at: daysAgo(1) }), null, NOW), 'stopped')
})
Deno.test('exclusion: ineligible prospect (no consent, non-US...) but not leads or profiles', () => {
  assertEquals(exclusionReason(facts({ ineligible_reason: 'no_consent' }), null, NOW), 'ineligible')
  assertEquals(exclusionReason(facts({ subject_kind: 'institutional_lead', lead_stage: 'replied' }), null, NOW), null)
})
Deno.test('exclusion: profile without a recovery segment', () => {
  assertEquals(exclusionReason(facts({ subject_kind: 'profile' }), null, NOW), 'no_segment')
  assertEquals(exclusionReason(facts({ subject_kind: 'profile' }), 'cancelled', NOW), null)
})
Deno.test('exclusion: 3 attempts in 14 days (a 4th would be more than 3)', () => {
  assertEquals(exclusionReason(facts({ attempts_14d: 2, last_attempt_at: daysAgo(3) }), null, NOW), null)
  assertEquals(exclusionReason(facts({ attempts_14d: 3, last_attempt_at: daysAgo(5) }), null, NOW), 'max_attempts')
})
Deno.test('exclusion: called within the last 2 days', () => {
  assertEquals(exclusionReason(facts({ attempts_14d: 1, last_attempt_at: daysAgo(1.9) }), null, NOW), 'too_soon')
  assertEquals(exclusionReason(facts({ attempts_14d: 1, last_attempt_at: daysAgo(2) }), null, NOW), null)
})
Deno.test('exclusion: a clean row is callable', () => assertEquals(exclusionReason(facts(), null, NOW), null))

Deno.test('buildCallQueue counts each exclusion and keeps the rest', () => {
  const { rows, excluded } = buildCallQueue([
    facts({ suppressed: true }), facts({ do_not_contact: true }), facts({ permanent_stop: true }),
    facts({ attempts_14d: 3 }), facts({ last_attempt_at: daysAgo(1) }), facts({ subject_kind: 'profile' }), facts(),
  ], new Map(), NOW)
  assertEquals(rows.length, 1)
  assertEquals(excluded, { suppressed: 1, do_not_contact: 1, stopped: 1, max_attempts: 1, too_soon: 1, no_segment: 1 })
})

// --- ranking ---

Deno.test('ranking: follow-up due > positive reply > lead stage > segment; lead score adds', () => {
  const followUp = facts({ display_name: 'followUp', follow_up_due: true, last_next_step: 'Send the checklist' })
  const replied = facts({ display_name: 'replied', positive_reply_at: daysAgo(3) })
  const negotiating = facts({ display_name: 'negotiating', subject_kind: 'institutional_lead', lead_stage: 'negotiating' })
  const repliedLead = facts({ display_name: 'repliedLead', subject_kind: 'institutional_lead', lead_stage: 'replied' })
  const abandoned = facts({ display_name: 'abandoned', subject_kind: 'profile' })
  const neverActivated = facts({ display_name: 'neverActivated', subject_kind: 'profile' })
  const scored = facts({ display_name: 'scored', lead_score: 90 })
  const segs = new Map([[abandoned.subject_id, 'abandoned_checkout' as const], [neverActivated.subject_id, 'never_activated' as const]])
  const { rows } = buildCallQueue([neverActivated, repliedLead, scored, abandoned, negotiating, replied, followUp], segs, NOW)
  assertEquals(rows.map((r) => r.facts.display_name), ['scored', 'followUp', 'replied', 'negotiating', 'abandoned', 'repliedLead', 'neverActivated'])
  assertEquals(rows.map((r) => r.score), [45, 40, 30, 25, 20, 15, 6])
  assertEquals(rows[1].why, ['Follow-up due: Send the checklist'])
  assertEquals(rows[4].why, ['Recovery: Abandoned checkout'])
})

Deno.test('ranking: signals add up; lead score is capped at 100 -> 50 points', () => {
  assertEquals(scoreRow(facts({ follow_up_due: true, positive_reply_at: daysAgo(1), lead_score: 150 }), null).score, 120)
  assertEquals(scoreRow(facts({ lead_score: 0 }), null), { score: 0, why: [] })
})

Deno.test('ranking: ties go to whoever we contacted longest ago (never first)', () => {
  const recent = facts({ display_name: 'recent', last_contact_at: daysAgo(3) })
  const old = facts({ display_name: 'old', last_contact_at: daysAgo(30) })
  const never = facts({ display_name: 'never' })
  assertEquals(buildCallQueue([recent, old, never], new Map(), NOW).rows.map((r) => r.facts.display_name), ['never', 'old', 'recent'])
})

// --- start_call ---

function queueHarness(rows: CallQueueFacts[]) {
  const created: unknown[] = []
  const handler = createAdminCallQueueHandler({
    getCallerUserId: () => Promise.resolve('u1'),
    isAdmin: () => Promise.resolve(true),
    getProfileId: () => Promise.resolve('rep-profile'),
    loadFacts: () => Promise.resolve(rows),
    loadSegments: () => Promise.resolve(new Map()),
    loadApprovedKeys: () => Promise.resolve(new Set(['call_script_job_seeker'])),
    createQueueCall: (row) => (created.push(row), Promise.resolve('call-1')),
    now: () => new Date(NOW),
  })
  const call = (body: unknown) => handler(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: JSON.stringify(body) }))
  return { call, created }
}

Deno.test('start_call creates the call row first (outbound, logged by the rep) and returns the number to dial', async () => {
  const f = facts()
  const h = queueHarness([f])
  const res = await h.call({ action: 'start_call', subject: { kind: 'prospect', id: f.subject_id } })
  assertEquals(res.status, 200)
  assertEquals(await res.json(), { callId: 'call-1', phone: '+15125550101' })
  assertEquals(h.created, [{ subject: { kind: 'prospect', id: f.subject_id }, phone: '+15125550101', loggedBy: 'rep-profile', occurredAt: new Date(NOW).toISOString() }])
})

Deno.test('start_call refuses anyone not in the queue right now (excluded or unknown)', async () => {
  const stopped = facts({ permanent_stop: true })
  const h = queueHarness([stopped])
  assertEquals((await h.call({ action: 'start_call', subject: { kind: 'prospect', id: stopped.subject_id } })).status, 409)
  assertEquals((await h.call({ action: 'start_call', subject: { kind: 'prospect', id: crypto.randomUUID() } })).status, 409)
  assertEquals((await h.call({ action: 'start_call', subject: { kind: 'lead', id: stopped.subject_id } })).status, 400)
  assertEquals(h.created, [])
})

Deno.test('list masks numbers and shows the script only when approved', async () => {
  const seeker = facts()
  const grad = facts({ audience: 'recent_grad' })
  const body = await (await queueHarness([seeker, grad]).call({ action: 'list' })).json()
  assertEquals(body.rows.length, 2)
  assert(!JSON.stringify(body).includes('+15125550101') && !JSON.stringify(body).includes('priya@example.com'), 'masked')
  assertEquals(body.rows[0].phoneMasked, '+1•••0101')
  const bySubject = Object.fromEntries(body.rows.map((r: { subject: { id: string } }) => [r.subject.id, r]))
  assertEquals(bySubject[seeker.subject_id].script.state, 'approved')
  assert(bySubject[seeker.subject_id].script.text.includes('Hi Priya'))
  assertEquals(bySubject[grad.subject_id].script, { key: 'call_script_recent_grad', label: 'Recent graduate', state: 'not_approved', text: null })
})
