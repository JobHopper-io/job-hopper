import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  CALL_SCRIPT_AUDIENCES,
  callScriptKey,
  OBJECTION_HANDLERS,
  renderCallScript,
  SAMPLE_SCRIPT_CONTEXT,
  type ScriptContext,
  scriptForQueue,
} from '../call-scripts.ts'
import { approvedKeys, contentHash, TEMPLATE_REGISTRY, templateByKey } from '../email-template-registry.ts'
import { draftProblems } from '../reply-assist.ts'

const EMPTY: ScriptContext = { name: null, organization: null, targetRole: null, segment: null, lastNextStep: null, pastObjections: [] }
const ALL = new Set(CALL_SCRIPT_AUDIENCES.map(callScriptKey))

Deno.test('scripts: one per audience, registered in the approval queue as call_script', () => {
  assertEquals(CALL_SCRIPT_AUDIENCES.length, 6)
  for (const a of CALL_SCRIPT_AUDIENCES) {
    const t = templateByKey(callScriptKey(a))
    assert(t, a)
    assertEquals([t.kind, t.sequence], ['call_script', 'call_scripts'])
    assert(t.render().text.length > 100, a)
  }
})

Deno.test('scripts: the fixed text itself breaks no reply-assist rule (no prices, jobs, sponsorship promises)', () => {
  for (const a of CALL_SCRIPT_AUDIENCES) {
    const all = renderCallScript(a, { ...SAMPLE_SCRIPT_CONTEXT, pastObjections: Object.keys(OBJECTION_HANDLERS) })
    assert(all.text, a)
    assertEquals(draftProblems(all.text), [], a)
  }
})

Deno.test('gating: a script is shown only when approved for its current wording', async () => {
  const key = callScriptKey('international')
  assertEquals(scriptForQueue('international', SAMPLE_SCRIPT_CONTEXT, new Set()).state, 'not_approved')
  assertEquals(scriptForQueue('international', SAMPLE_SCRIPT_CONTEXT, new Set()).text, null)
  assertEquals(scriptForQueue('international', SAMPLE_SCRIPT_CONTEXT, new Set([key])).state, 'approved')
  // approval rows -> keys: the current hash approves it, an older hash doesn't
  const t = TEMPLATE_REGISTRY.find((x) => x.key === key)!
  const row = (hash: string) => ({ template_key: key, content_hash: hash, approved_by: null, approved_at: '2026-12-15T00:00:00Z', note: null })
  assert((await approvedKeys([row(await contentHash(t))])).has(key))
  assert(!(await approvedKeys([row('old-wording-hash')])).has(key))
})

Deno.test('slots: filled only from data; a line whose slot has no data is left out', () => {
  const full = renderCallScript('job_seeker', SAMPLE_SCRIPT_CONTEXT).text!
  assert(full.includes('Hi Priya,') && full.includes('Data Analyst roles') && full.includes('Last time we agreed: Send the resume checklist by Friday'))
  const bare = renderCallScript('job_seeker', EMPTY).text!
  assert(!bare.includes('[') && !bare.includes('Hi ,'), 'no unfilled slots')
  assert(!bare.includes('Before you dial'), 'context section dropped when empty')
  assert(!bare.includes('calling about your search'), 'no target role -> no role line')
  assert(bare.includes('What would a good next role look like for you?'), 'fixed lines stay')
})

Deno.test('slots: past objections pick handler lines; unknown categories are ignored', () => {
  const text = renderCallScript('university', { ...EMPTY, organization: 'Lakeview College', pastObjections: ['sponsorship_concerns', 'made_up'] }).text!
  assert(text.includes('Raised on past calls'))
  assert(text.includes(OBJECTION_HANDLERS.sponsorship_concerns))
  assert(!text.includes(OBJECTION_HANDLERS.price))
  assert(!renderCallScript('university', EMPTY).text!.includes('Raised on past calls'))
})

Deno.test('guardDraft rules: a slot value with a price, invented jobs or a sponsorship promise is dropped', () => {
  for (const bad of ['Send the $29 plan link', 'We found 12 new jobs for them', 'Tell her we will sponsor her visa']) {
    const r = renderCallScript('job_seeker', { ...SAMPLE_SCRIPT_CONTEXT, lastNextStep: bad })
    assert(r.text && !r.text.includes(bad), bad)
    assertEquals(r.problems, [])
  }
  const role = renderCallScript('job_seeker', { ...SAMPLE_SCRIPT_CONTEXT, targetRole: 'Analyst at $90k/year' }).text!
  assert(!role.includes('$90k'), 'bad target role dropped')
})

Deno.test('every approved queue script passes the guard for realistic and hostile data', () => {
  for (const a of CALL_SCRIPT_AUDIENCES) {
    for (const ctx of [SAMPLE_SCRIPT_CONTEXT, EMPTY, { ...SAMPLE_SCRIPT_CONTEXT, name: 'We guarantee sponsorship', segment: '50% off' }]) {
      const s = scriptForQueue(a, ctx, ALL)
      assertEquals(s.state, 'approved', a)
      assertEquals(draftProblems(s.text!), [], a)
    }
  }
})
