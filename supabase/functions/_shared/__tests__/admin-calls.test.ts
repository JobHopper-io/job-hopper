import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { type AdminCallsDeps, createAdminCallsHandler, type SubjectRef } from '../admin-calls.ts'
import type { CallExtraction } from '../call-extraction.ts'

const PROSPECT = '11111111-1111-4111-8111-111111111111'
const CALL = '22222222-2222-4222-8222-222222222222'
const NOTES = 'Recent grad, CS degree May 2026. Wants junior frontend roles in Austin. Said budget is tight right now.'
const LLM_JSON = JSON.stringify({
  goals: ['Junior frontend role in Austin'], needs: ['Entry-level job matches'],
  objections: [{ category: 'price', quote: 'budget is tight right now' }], next_steps: [],
  suggested_disposition: 'follow_up', confidence: 0.8,
})

const DRAFT_TEXT = 'Hi Maria,\n\nThanks for the call today. As agreed, we will send you tips for junior frontend searches.\n\nThe Job-Hopper team'
const DRAFT = '33333333-3333-4333-8333-333333333333'

type DraftRow = { id: string; callId: string; subject: string; body: string; status: string; usedFallback: boolean }

function harness(over: Partial<AdminCallsDeps> = {}, draftReply: string = DRAFT_TEXT) {
  const log = {
    created: [] as unknown[], notes: [] as [string, string, string][], extractions: [] as [string, CallExtraction][],
    assigned: [] as [string, SubjectRef][], dispositions: [] as [string, string][],
    drafts: [] as DraftRow[], sent: [] as [string, string, string][],
    syncs: 0,
  }
  const deps: AdminCallsDeps = {
    getCallerUserId: () => Promise.resolve('u1'),
    isAdmin: () => Promise.resolve(true),
    getProfileId: () => Promise.resolve('admin-profile'),
    searchSubjects: (q) => Promise.resolve([{ kind: 'prospect', id: PROSPECT, label: q, detail: null }]),
    subjectAudience: (s) => Promise.resolve(s.id === PROSPECT ? 'job_seeker' : null),
    callAudience: (id) => Promise.resolve(id === CALL ? 'job_seeker' : null),
    createManualCall: (row) => (log.created.push(row), Promise.resolve(CALL)),
    saveNotes: (id, kind, body) => (log.notes.push([id, kind, body]), Promise.resolve()),
    saveExtraction: (id, e) => (log.extractions.push([id, e]), Promise.resolve()),
    listCalls: (view) => Promise.resolve([{ view }]),
    assignSubject: (id, s) => (log.assigned.push([id, s]), Promise.resolve(true)),
    setDisposition: (id, d) => (log.dispositions.push([id, d]), Promise.resolve(true)),
    followUpRecipient: (id) => Promise.resolve(id === CALL ? { email: 'maria@example.com', firstName: 'Maria', audience: 'b2c' as const } : null),
    saveFollowUpDraft: (callId, d) => {
      if (log.drafts.some((r) => r.callId === callId && ['sending', 'sent'].includes(r.status))) return Promise.resolve(null)
      log.drafts = log.drafts.filter((r) => r.callId !== callId)
      log.drafts.push({ id: DRAFT, callId, subject: d.subject, body: d.body, status: 'pending_approval', usedFallback: d.usedFallback })
      return Promise.resolve({ id: DRAFT })
    },
    listFollowUpDrafts: () => Promise.resolve(log.drafts.filter((r) => ['pending_approval', 'send_failed'].includes(r.status))),
    claimFollowUpDraft: (id, _by, subject, body) => {
      const r = log.drafts.find((d) => d.id === id && ['pending_approval', 'send_failed'].includes(d.status))
      if (!r) return Promise.resolve(null)
      Object.assign(r, { status: 'sending', subject, body })
      return Promise.resolve({ callId: r.callId })
    },
    sendFollowUp: (callId, subject, body) => (log.sent.push([callId, subject, body]), Promise.resolve({ success: true, emailEventId: 'ev1' })),
    finishFollowUpDraft: (id, r) => {
      const d = log.drafts.find((x) => x.id === id)!
      d.status = r.sent ? 'sent' : 'send_failed'
      return Promise.resolve()
    },
    discardFollowUpDraft: (id) => {
      const d = log.drafts.find((x) => x.id === id && ['pending_approval', 'send_failed'].includes(x.status))
      if (d) d.status = 'discarded'
      return Promise.resolve(!!d)
    },
    syncNow: () => (log.syncs++, Promise.resolve({ purgedTranscripts: 0, fetched: 3, inserted: 2, updated: 1, unmatched: 1, claimed: 0 })),
    chat: (messages) => Promise.resolve({ ok: true, content: messages[0].content.includes('follow-up email after a phone call') ? draftReply : LLM_JSON }),
    model: 'lite',
    siteUrl: 'https://job-hopper.io',
    now: () => new Date('2026-12-15T12:00:00Z'),
    ...over,
  }
  const handler = createAdminCallsHandler(deps)
  const call = (body: unknown, auth = 'Bearer x') =>
    handler(new Request('http://x/admin-calls', { method: 'POST', headers: auth ? { Authorization: auth } : {}, body: JSON.stringify(body) }))
  return { call, log }
}

Deno.test('log: manual call + 90-day notes + extraction, in that order', async () => {
  const h = harness()
  const res = await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES, notesKind: 'ringcentral_ai_notes', direction: 'outbound' })
  assertEquals(res.status, 200)
  const body = await res.json()
  assertEquals(body.callId, CALL)
  assertEquals(body.extraction.objections, [{ category: 'price', quote: 'budget is tight right now' }])
  assertEquals(h.log.created, [{ subject: { kind: 'prospect', id: PROSPECT }, direction: 'outbound', occurredAt: '2026-12-15T12:00:00.000Z', loggedBy: 'admin-profile' }])
  assertEquals(h.log.notes, [[CALL, 'ringcentral_ai_notes', NOTES]])
  assertEquals(h.log.extractions.length, 1)
})

Deno.test('log: LLM failure keeps the call and notes, returns 502 with the callId to retry', async () => {
  const h = harness({ chat: () => Promise.resolve({ ok: false, error: 'LLM request failed', status: 502 }) })
  const res = await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })
  assertEquals(res.status, 502)
  assertEquals((await res.json()).callId, CALL)
  assertEquals([h.log.notes.length, h.log.extractions.length], [1, 0])
})

Deno.test('log: validation (subject, notes length, kind, time, missing subject)', async () => {
  const h = harness()
  const base = { action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES }
  for (const [body, status] of [
    [{ ...base, subject: { kind: 'lead', id: PROSPECT } }, 400],
    [{ ...base, subject: { kind: 'prospect', id: 'nope' } }, 400],
    [{ ...base, notes: 'too short' }, 400],
    [{ ...base, notes: 'x'.repeat(20_001) }, 400],
    [{ ...base, notesKind: 'transcript' }, 400],
    [{ ...base, occurredAt: '2027-01-01T00:00:00Z' }, 400],
    [{ ...base, subject: { kind: 'profile', id: CALL } }, 404],
  ] as const) {
    assertEquals((await h.call(body)).status, status, JSON.stringify(body).slice(0, 80))
  }
  assertEquals(h.log.created.length, 0)
})

Deno.test('extract on an existing call; unknown call is 404', async () => {
  const h = harness()
  assertEquals((await h.call({ action: 'extract', callId: CALL, notes: NOTES })).status, 200)
  assertEquals((await h.call({ action: 'extract', callId: PROSPECT, notes: NOTES })).status, 404)
  assertEquals(h.log.created.length, 0)
})

Deno.test('auth: no header 401, not admin 403, role check error 500', async () => {
  assertEquals((await harness().call({ action: 'list' }, '')).status, 401)
  assertEquals((await harness({ getCallerUserId: () => Promise.resolve(null) }).call({ action: 'list' })).status, 401)
  assertEquals((await harness({ isAdmin: () => Promise.resolve(false) }).call({ action: 'list' })).status, 403)
  assertEquals((await harness({ isAdmin: () => Promise.reject(new Error('rpc down')) }).call({ action: 'list' })).status, 500)
})

Deno.test('triage list, assign, disposition, search', async () => {
  const h = harness()
  assertEquals(await (await h.call({ action: 'list', view: 'triage' })).json(), { calls: [{ view: 'triage' }] })
  assertEquals((await h.call({ action: 'assign', callId: CALL, subject: { kind: 'prospect', id: PROSPECT } })).status, 200)
  assertEquals((await h.call({ action: 'disposition', callId: CALL, disposition: 'not_interested' })).status, 200)
  assertEquals((await h.call({ action: 'disposition', callId: CALL, disposition: 'maybe' })).status, 400)
  assertEquals(await (await h.call({ action: 'search', query: 'a' })).json(), { subjects: [] })
  assert((await (await h.call({ action: 'search', query: 'Maria' })).json()).subjects.length === 1)
  assertEquals([h.log.assigned.length, h.log.dispositions], [1, [[CALL, 'not_interested']]])
})

// --- follow-up drafts ---

Deno.test('follow-up: extraction stores a pending_approval draft and sends nothing', async () => {
  const h = harness()
  const body = await (await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })).json()
  assertEquals(body.followUp, { id: DRAFT, subject: 'Following up on our call', body: DRAFT_TEXT, usedFallback: false, status: 'pending_approval' })
  assertEquals(h.log.drafts.map((d) => d.status), ['pending_approval'])
  assertEquals(h.log.sent, [])
  // re-extracting replaces the unsent draft; still nothing sent
  await h.call({ action: 'extract', callId: CALL, notes: NOTES })
  assertEquals([h.log.drafts.length, h.log.sent.length], [1, 0])
  // nothing else in the API sends: list, disposition and discard never call sendFollowUp
  await h.call({ action: 'followups' })
  await h.call({ action: 'disposition', callId: CALL, disposition: 'interested' })
  assertEquals((await h.call({ action: 'discard_followup', draftId: DRAFT })).status, 200)
  assertEquals(h.log.sent, [])
  assertEquals((await h.call({ action: 'approve_followup', draftId: DRAFT, subject: 'Hi', body: 'Thanks' })).status, 409, 'discarded draft cannot be sent')
  assertEquals(h.log.sent, [])
})

Deno.test('follow-up: a draft that breaks a rule is replaced by the safe fallback', async () => {
  for (const bad of ['Premium is $29/month, 20% off this week.', 'We found 12 new jobs for you!', 'Good news: we will sponsor your visa.']) {
    const h = harness({}, bad)
    const body = await (await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })).json()
    assertEquals(body.followUp.usedFallback, true, bad)
    assert(body.followUp.body.startsWith('Hi Maria,') && !body.followUp.body.includes('$'), bad)
  }
})

Deno.test('follow-up: none after not_interested / do_not_call / wrong_number, or without an email', async () => {
  for (const d of ['not_interested', 'do_not_call', 'wrong_number']) {
    const h = harness({ chat: (m) => Promise.resolve({ ok: true, content: m[0].content.includes('follow-up email') ? DRAFT_TEXT : JSON.stringify({ goals: [], suggested_disposition: d }) }) })
    const body = await (await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })).json()
    assertEquals([body.followUp, h.log.drafts.length], [null, 0], d)
  }
  const h = harness({ followUpRecipient: () => Promise.resolve(null) })
  const body = await (await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })).json()
  assertEquals([body.followUp, h.log.drafts.length], [null, 0])
})

Deno.test('follow-up: drafting failure never fails the extraction', async () => {
  const h = harness({ saveFollowUpDraft: () => Promise.reject(new Error('db down')) })
  const res = await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })
  assertEquals(res.status, 200)
  assertEquals((await res.json()).followUp, null)
})

Deno.test('follow-up: approve sends the edited text once; a second approve is refused', async () => {
  const h = harness()
  await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })
  const edited = { action: 'approve_followup', draftId: DRAFT, subject: 'Thanks for the call', body: 'Hi Maria, edited by the rep.' }
  const res = await h.call(edited)
  assertEquals(res.status, 200)
  assertEquals(h.log.sent, [[CALL, 'Thanks for the call', 'Hi Maria, edited by the rep.']])
  assertEquals(h.log.drafts[0].status, 'sent')
  assertEquals((await h.call(edited)).status, 409)
  assertEquals(h.log.sent.length, 1)
})

Deno.test('follow-up: edited text is re-checked; rule-breaking edits are refused before sending', async () => {
  const h = harness()
  await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })
  for (const body of ['Plans start at $19 per month.', 'We matched 5 jobs for you.', 'We guarantee sponsorship.', '']) {
    assertEquals((await h.call({ action: 'approve_followup', draftId: DRAFT, subject: 'Hi', body })).status, 422, body)
  }
  assertEquals((await h.call({ action: 'approve_followup', draftId: DRAFT, subject: 'Our $10 offer', body: 'Hi' })).status, 422)
  assertEquals([h.log.sent.length, h.log.drafts[0].status], [0, 'pending_approval'])
})

Deno.test('follow-up: a failed send is kept as send_failed and can be approved again', async () => {
  let fail = true
  const h = harness({
    sendFollowUp: () => Promise.resolve(fail ? { success: false, emailEventId: null, error: 'Recipient is suppressed' } : { success: true, emailEventId: 'ev2' }),
  })
  await h.call({ action: 'log', subject: { kind: 'prospect', id: PROSPECT }, notes: NOTES })
  const approve = { action: 'approve_followup', draftId: DRAFT, subject: 'Hi', body: 'Thanks for the call.' }
  const res = await h.call(approve)
  assertEquals(res.status, 502)
  assert((await res.json()).error.includes('suppressed'))
  assertEquals(h.log.drafts[0].status, 'send_failed')
  fail = false
  assertEquals((await h.call(approve)).status, 200)
  assertEquals(h.log.drafts[0].status, 'sent')
})

// --- Sync now ---

Deno.test('sync: admins run one RingCentral sync right away; failures are 502 with the counts', async () => {
  const h = harness()
  const res = await h.call({ action: 'sync' })
  assertEquals(res.status, 200)
  assertEquals((await res.json()).result.inserted, 2)
  assertEquals(h.log.syncs, 1)
  const skipped = harness({ syncNow: () => Promise.resolve({ purgedTranscripts: 0, skipped: 'not_configured' as const }) })
  assertEquals(await (await skipped.call({ action: 'sync' })).json(), { result: { purgedTranscripts: 0, skipped: 'not_configured' } })
  const failing = harness({ syncNow: () => Promise.resolve({ purgedTranscripts: 0, error: 'RingCentral auth failed (401 OAU-123)' }) })
  const bad = await failing.call({ action: 'sync' })
  assertEquals(bad.status, 502)
  assert((await bad.json()).error.includes('OAU-123'))
  const notAdmin = harness({ isAdmin: () => Promise.resolve(false) })
  assertEquals((await notAdmin.call({ action: 'sync' })).status, 403)
  assertEquals(notAdmin.log.syncs, 0)
})
