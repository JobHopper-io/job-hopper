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

function harness(over: Partial<AdminCallsDeps> = {}) {
  const log = {
    created: [] as unknown[], notes: [] as [string, string, string][], extractions: [] as [string, CallExtraction][],
    assigned: [] as [string, SubjectRef][], dispositions: [] as [string, string][],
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
    chat: () => Promise.resolve({ ok: true, content: LLM_JSON }),
    model: 'lite',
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
