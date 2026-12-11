import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  extractSponsorshipQuotes,
  hasHiringClaim,
  type HealthAnswers,
  mentionsSponsorship,
  parseInterviewFeedback,
  parseJdDecode,
  scoreHealth,
  STARTS_PER_IP_PER_DAY,
  UNLOCKS_PER_EMAIL_PER_DAY,
} from '../free-tools.ts'
import { createFreeToolsHandler, type FreeToolsDeps, type StoredRun } from '../free-tools-handler.ts'
import { CHALLENGE_DAYS, renderChallengeDay } from '../job-search-challenge.ts'
import { templateByKey } from '../email-template-registry.ts'
import type { ChatMessage } from '../llm.ts'

const NOW = new Date('2026-12-16T12:00:00Z')
const RUN_ID = '11111111-1111-4111-8111-111111111111'

// --- claims ---------------------------------------------------------------------------------

Deno.test('hiring predictions and scores are detected; ordinary coaching is not', () => {
  for (const s of [
    "You'll definitely get the job with answers like these.",
    'You will be hired quickly.',
    'Your chances of getting an offer are high.',
    'This gives you a 70% chance of success.',
    'I would rate this answer 8/10.',
    'Score: 7',
    'You are very hireable.',
    'This answer guarantees an offer.',
  ]) assert(hasHiringClaim(s), s)
  for (const s of [
    'Use the STAR structure and end with the result.',
    'Mention that you grew sales 30% in a year.',
    'Interviewers for this role usually ask about stakeholder management.',
    'Give one specific example and keep it under two minutes.',
  ]) assertFalse(hasHiringClaim(s), s)
})

Deno.test('interview feedback: prediction and score sentences are removed, the rest kept', () => {
  const content = JSON.stringify({
    summary: "Clear structure throughout. You'll definitely get hired. Work on adding results.",
    feedback: ['Good example. 9/10 answer. Add the outcome.', 'Too short; describe the situation first.', ''],
    tips: ['Practise out loud.', 'Your odds of an offer are great.'],
  })
  const r = parseInterviewFeedback(content, 'Analyst', ['q1', 'q2', 'q3'])!
  assertEquals(r.summary, 'Clear structure throughout. Work on adding results.')
  assertEquals(r.feedback, ['Good example. Add the outcome.', 'Too short; describe the situation first.', ''])
  assertEquals(r.tips, ['Practise out loud.'])
})

// --- sponsorship ----------------------------------------------------------------------------

const JD = `Data Analyst, Acme Corp.
We are looking for an analyst with SQL and Python. Experience with Tableau is a plus.
Candidates must be authorized to work in the United States. We are unable to sponsor H-1B visas at this time.
Tier L1 support rotation once a month. You may opt in to our wellness program.
Benefits include 401k and remote Fridays.`

Deno.test('sponsorship quotes are verbatim sentences from the posting only', () => {
  const quotes = extractSponsorshipQuotes(JD)
  assertEquals(quotes, [
    'Candidates must be authorized to work in the United States.',
    'We are unable to sponsor H-1B visas at this time.',
  ])
  for (const q of quotes) assert(JD.includes(q))
  assertEquals(extractSponsorshipQuotes('We want SQL and Python. Remote friendly team with great benefits.'), [])
  assert(mentionsSponsorship('OPT students welcome'))
  assertFalse(mentionsSponsorship('You may opt in to the program'))
})

Deno.test('jd decoder: the AI never adds sponsorship content; quotes come from the text', () => {
  const content = JSON.stringify({
    summary: 'A junior analytics role. This employer probably sponsors visas.',
    must_haves: ['SQL', 'Python', 'Likely open to H-1B sponsorship'],
    nice_to_haves: ['Tableau'],
    hidden_requirements: ['On-call support rotation'],
    red_flags: [],
  })
  const r = parseJdDecode(content, 'We need SQL and Python skills for this analyst role. '.repeat(5))!
  assertEquals(r.summary, 'A junior analytics role.')
  assertEquals(r.must_haves, ['SQL', 'Python'])
  assertEquals(r.sponsorship_quotes, [])
  const { sponsorship_quotes: _q, ...aiParts } = r
  assertFalse(JSON.stringify(aiParts).match(/sponsor|visa/i))
})

// --- health check ---------------------------------------------------------------------------

const answers = (over: Partial<HealthAnswers> = {}): HealthAnswers => ({
  applications_per_week: 15, response_rate: 'over_15', tailoring: 'always', networking: 'weekly', hours_per_week: 12, needs_sponsorship: false, ...over,
})

Deno.test('health check: rule-based scoring with suggestions only for weak and ok areas', () => {
  const good = scoreHealth(answers())
  assertEquals([good.score, good.max], [10, 10])
  assert(good.areas.every((a) => a.suggestions.length === 0))

  const weak = scoreHealth(answers({ applications_per_week: 2, response_rate: 'none', tailoring: 'never', networking: 'none', hours_per_week: 2 }))
  assertEquals(weak.score, 0)
  assert(weak.areas.every((a) => a.status === 'weak' && a.suggestions.length > 0))
  assert(weak.summary.includes('Biggest gains'))

  const tooMany = scoreHealth(answers({ applications_per_week: 80 }))
  assert(tooMany.areas.find((a) => a.key === 'volume')!.suggestions[0].startsWith('Over 40'))

  const visa = scoreHealth(answers({ needs_sponsorship: true }))
  assertEquals(visa.max, 10, 'sponsorship need is advice, not scored')
  assert(visa.areas.some((a) => a.key === 'sponsorship' && a.suggestions.length === 3))
  for (const r of [good, weak, visa]) assertFalse(hasHiringClaim(JSON.stringify(r)))
})

// --- handler: limits, email gate, tracking --------------------------------------------------

function fake(over: Partial<FreeToolsDeps> = {}, run: Partial<StoredRun> = {}) {
  const calls = { created: [] as unknown[], updates: [] as Record<string, unknown>[], consents: [] as string[], llm: 0 }
  const stored: StoredRun = {
    id: RUN_ID, tool: 'health_check', status: 'started', created_at: NOW.toISOString(), context: null, result: null, email_normalized: null, ...run,
  }
  const deps: FreeToolsDeps = {
    now: () => NOW,
    recentStarts: () => Promise.resolve(0),
    createRun: (row) => { calls.created.push(row); return Promise.resolve(RUN_ID) },
    getRun: () => Promise.resolve(stored),
    updateRun: (_id, patch) => { calls.updates.push(patch); Object.assign(stored, patch); return Promise.resolve() },
    recentUnlocks: () => Promise.resolve(0),
    recordMarketingConsent: (email) => { calls.consents.push(email); return Promise.resolve() },
    llm: (_m: ChatMessage[]) => {
      calls.llm++
      return Promise.resolve({ ok: true as const, content: JSON.stringify({ questions: ['a?', 'b?', 'c?'] }) })
    },
    ...over,
  }
  return { h: createFreeToolsHandler(deps), calls, stored }
}
const post = (body: unknown) =>
  new Request('https://x/functions/v1/free-tools', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5' }, body: JSON.stringify(body) })

Deno.test('start: per-IP limit per tool; no AI call and no run when over it', async () => {
  const { h, calls } = fake({ recentStarts: (tool) => Promise.resolve(STARTS_PER_IP_PER_DAY[tool]) })
  const res = await h(post({ action: 'start', tool: 'interview_check', role: 'Data Analyst' }))
  assertEquals(res.status, 429)
  assertEquals([calls.llm, calls.created.length], [0, 0])
})

Deno.test('start: interview check returns 3 questions and records the run with its UTM', async () => {
  const { h, calls } = fake()
  const res = await h(post({ action: 'start', tool: 'interview_check', role: 'Data Analyst', utmSource: 'tiktok' }))
  assertEquals((await res.json()).questions, ['a?', 'b?', 'c?'])
  assertEquals((calls.created[0] as { tool: string; utm_source: string }).utm_source, 'tiktok')
  assertEquals((await h(post({ action: 'start', tool: 'interview_check' }))).status, 400)
  assertEquals((await h(post({ action: 'start', tool: 'nope' }))).status, 400)
})

Deno.test('email gate: submit returns only the preview; unlock needs an email and returns the full result', async () => {
  const { h, calls } = fake()
  const sub = await h(post({ action: 'submit', runId: RUN_ID, applications_per_week: 3, response_rate: 'none', tailoring: 'never', networking: 'none', hours_per_week: 2, needs_sponsorship: true }))
  const body = await sub.json()
  assertEquals(body.preview.score, 0)
  assertFalse(JSON.stringify(body).includes('suggestions'), 'no suggestions before the email gate')

  assertEquals((await h(post({ action: 'unlock', runId: RUN_ID, email: 'nope' }))).status, 400)
  const full = await (await h(post({ action: 'unlock', runId: RUN_ID, email: ' Ana@Example.com ', marketingConsent: false }))).json()
  assert(full.result.areas[0].suggestions.length > 0)
  assertEquals(full.scoreNote, 'A score of your search habits, not a prediction of hiring outcomes.')
  assertEquals(calls.consents, [], 'unticked: no consent row')
  assertEquals(calls.updates.at(-1)!.email_normalized, 'ana@example.com')

  await h(post({ action: 'unlock', runId: RUN_ID, email: 'ana@example.com', marketingConsent: true }))
  assertEquals(calls.consents, ['ana@example.com'])
})

Deno.test('email gate: per-email limit, but re-opening with the same email is free', async () => {
  const done = { status: 'complete' as const, result: scoreHealth(answers()) }
  const over = fake({ recentUnlocks: () => Promise.resolve(UNLOCKS_PER_EMAIL_PER_DAY) }, done)
  assertEquals((await over.h(post({ action: 'unlock', runId: RUN_ID, email: 'b@example.com' }))).status, 429)
  const same = fake({ recentUnlocks: () => Promise.resolve(UNLOCKS_PER_EMAIL_PER_DAY) }, { ...done, email_normalized: 'b@example.com' })
  assertEquals((await same.h(post({ action: 'unlock', runId: RUN_ID, email: 'b@example.com' }))).status, 200)
})

Deno.test('unlock before completion and submit after 24h are refused', async () => {
  assertEquals((await fake().h(post({ action: 'unlock', runId: RUN_ID, email: 'a@example.com' }))).status, 404)
  const old = fake({}, { created_at: new Date(NOW.getTime() - 25 * 3_600_000).toISOString() })
  assertEquals((await old.h(post({ action: 'submit', runId: RUN_ID, ...answers() }))).status, 404)
})

Deno.test('jd decoder: full result carries verbatim quotes and the never-guess note', async () => {
  const { h } = fake({
    llm: () => Promise.resolve({ ok: true as const, content: JSON.stringify({ summary: 'Analyst role.', must_haves: ['SQL'], nice_to_haves: [], hidden_requirements: [], red_flags: [] }) }),
  }, { tool: 'jd_decoder' })
  assertEquals((await h(post({ action: 'submit', runId: RUN_ID, jobDescription: 'short' }))).status, 400)
  const p = await (await h(post({ action: 'submit', runId: RUN_ID, jobDescription: JD + ' More detail about the team and the tools we use daily.'.repeat(3) }))).json()
  assertEquals(p.preview.counts.sponsorship_quotes, 2)
  const full = await (await h(post({ action: 'unlock', runId: RUN_ID, email: 'a@example.com' }))).json()
  assertEquals(full.result.sponsorship_quotes[1], 'We are unable to sponsor H-1B visas at this time.')
  assert(full.sponsorshipNote.includes('never guess'))
})

Deno.test('AI failure marks the run failed and says so', async () => {
  const { h, stored } = fake({ llm: () => Promise.resolve({ ok: false as const, error: 'down', status: 502 }) }, {
    tool: 'interview_check', context: { role: 'Analyst', questions: ['a', 'b', 'c'] },
  })
  const res = await h(post({ action: 'submit', runId: RUN_ID, answers: ['I led a project that cut costs by a lot.', '', ''] }))
  assertEquals(res.status, 503)
  assertEquals(stored.status, 'failed')
})

// --- 7-day challenge ------------------------------------------------------------------------

Deno.test('7-day challenge: 7 days, each one tip + one action, unsubscribe footer, in the approval queue', () => {
  assertEquals(CHALLENGE_DAYS.length, 7)
  for (let d = 1; d <= 7; d++) {
    const t = templateByKey(`challenge_7day_d${d}`)
    assert(t && t.kind === 'challenge' && t.stage === d)
    const e = renderChallengeDay(d, { firstName: null, ctaUrl: 'https://x/register', unsubscribeUrl: 'https://x/unsub?token=t', postalAddress: '1 Main St' })
    assert(e.text.includes("Today's action:") && e.text.includes('Unsubscribe: https://x/unsub?token=t'))
    assertFalse(hasHiringClaim(e.text), `day ${d}`)
  }
})
