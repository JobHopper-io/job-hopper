import { assert, assertEquals, assertFalse } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  CHECKS_PER_IP_PER_DAY,
  RESUME_CHECK_DISCLAIMER,
  RESUME_CHECK_MAX_BYTES,
  RESUME_CHECK_SYSTEM,
  UNLOCKS_PER_EMAIL_PER_DAY,
  detectResumeFileType,
  feedbackPreview,
  hasForbiddenClaim,
  isOverLimit,
  normalizeEmail,
  normalizeJobDescription,
  parseResumeCheckFeedback,
  purgeExpiredResumeCheckFiles,
  stripForbiddenClaims,
  validateResumeUpload,
} from '../resume-check.ts'
import { docxXmlToText } from '../resume-text.ts'

const enc = new TextEncoder()
const PDF = enc.encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n')
// A zip local-file header followed by a .docx part name.
const DOCX = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...enc.encode('....[Content_Types].xml....word/document.xml')])

// --- upload limits and file type ---------------------------------------------------------

Deno.test('PDF and DOCX are accepted by name and magic bytes', () => {
  assertEquals(validateResumeUpload('cv.pdf', PDF), { ok: true, type: 'pdf' })
  assertEquals(validateResumeUpload('CV.DOCX', DOCX), { ok: true, type: 'docx' })
})

Deno.test('a renamed file of another type is refused', () => {
  assertEquals(detectResumeFileType('cv.pdf', DOCX), null)
  assertEquals(detectResumeFileType('cv.docx', PDF), null)
  assertEquals(detectResumeFileType('cv.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])), null, 'zip, not a docx')
  assertEquals(detectResumeFileType('cv.exe', PDF), null)
  assertEquals(detectResumeFileType('cv.doc', PDF), null)
  const r = validateResumeUpload('evil.pdf', enc.encode('<html><script>'))
  assertEquals(r.ok ? 0 : r.status, 415)
})

Deno.test('size limit: 5 MB inclusive, empty refused', () => {
  const atLimit = new Uint8Array(RESUME_CHECK_MAX_BYTES)
  atLimit.set(PDF)
  assert(validateResumeUpload('cv.pdf', atLimit).ok)
  const over = new Uint8Array(RESUME_CHECK_MAX_BYTES + 1)
  over.set(PDF)
  const r = validateResumeUpload('cv.pdf', over)
  assertEquals(r.ok ? 0 : r.status, 413)
  const empty = validateResumeUpload('cv.pdf', new Uint8Array())
  assertEquals(empty.ok ? 0 : empty.status, 400)
})

Deno.test('job description is optional, trimmed and capped', () => {
  assertEquals(normalizeJobDescription(undefined), null)
  assertEquals(normalizeJobDescription('   '), null)
  assertEquals(normalizeJobDescription('x'.repeat(20_000))?.length, 15_000)
})

Deno.test('email normalization', () => {
  assertEquals(normalizeEmail('  Ada@Example.COM '), 'ada@example.com')
  assertEquals(normalizeEmail('not-an-email'), null)
  assertEquals(normalizeEmail(42), null)
})

// --- rate limiting -----------------------------------------------------------------------

Deno.test('rate limits: the Nth check in 24h is the last one allowed', () => {
  assertEquals(CHECKS_PER_IP_PER_DAY, 3)
  assertFalse(isOverLimit(CHECKS_PER_IP_PER_DAY - 1, CHECKS_PER_IP_PER_DAY))
  assert(isOverLimit(CHECKS_PER_IP_PER_DAY, CHECKS_PER_IP_PER_DAY))
  assert(isOverLimit(CHECKS_PER_IP_PER_DAY + 5, CHECKS_PER_IP_PER_DAY))
  assertFalse(isOverLimit(UNLOCKS_PER_EMAIL_PER_DAY - 1, UNLOCKS_PER_EMAIL_PER_DAY))
  assert(isOverLimit(UNLOCKS_PER_EMAIL_PER_DAY, UNLOCKS_PER_EMAIL_PER_DAY))
})

// --- no ATS claims -----------------------------------------------------------------------

Deno.test('ATS verdicts and resume scores are detected', () => {
  for (const claim of [
    'Your resume will pass most ATS filters.',
    'This resume is ATS-friendly.',
    'ATS score: 82/100',
    'It would likely fail an applicant tracking system.',
    'Your ATS compatibility is high.',
    'Overall score: 7/10.',
    'You are an 85% match for this role.',
    'Grade: B',
    'This should get past the ATS.',
  ]) {
    assert(hasForbiddenClaim(claim), claim)
  }
})

Deno.test('ordinary advice, including results with percentages, is kept', () => {
  for (const ok of [
    'Increased quarterly revenue by 30% by renegotiating vendor contracts.',
    'Use standard section headings so the layout stays easy to read.',
    'Tables and text boxes can be hard for some systems to read; keep a simple layout.',
    'You are passionate about data, so show one project that proves it.',
    'Cut the resume to two pages.',
  ]) {
    assertFalse(hasForbiddenClaim(ok), ok)
  }
})

Deno.test('model output: forbidden sentences are stripped, the rest is kept', () => {
  const content = '```json\n' + JSON.stringify({
    summary: 'Strong technical background. Your ATS score is 91%. Lead with impact.',
    skills: ['List Python and SQL near the top.', 'This will pass the ATS.'],
    formatting: ['Two pages max.'],
    achievements: ['Rewrite: "Cut processing time 40% by automating reports."'],
    alignment: ['Mention stakeholder management, which the posting asks for.'],
  }) + '\n```'
  const f = parseResumeCheckFeedback(content, true)
  assert(f)
  assertEquals(f.summary, 'Strong technical background. Lead with impact.')
  assertEquals(f.skills, ['List Python and SQL near the top.'])
  assertEquals(f.achievements, ['Rewrite: "Cut processing time 40% by automating reports."'])
  for (const text of [f.summary, ...f.skills, ...f.formatting, ...f.achievements, ...f.alignment]) {
    assertFalse(hasForbiddenClaim(text), text)
  }
})

Deno.test('alignment is dropped without a job description; junk output is rejected', () => {
  const f = parseResumeCheckFeedback(JSON.stringify({ summary: 'Fine.', alignment: ['x'] }), false)
  assertEquals(f?.alignment, [])
  assertEquals(parseResumeCheckFeedback('Sorry, I cannot help with that.', false), null)
  assertEquals(parseResumeCheckFeedback('{}', false), null)
})

Deno.test('the prompt forbids scores and ATS verdicts; the disclaimer says it is not an ATS score', () => {
  assert(/Never give a score/.test(RESUME_CHECK_SYSTEM))
  assert(/applicant tracking system \(ATS\)/.test(RESUME_CHECK_SYSTEM))
  assert(/not an applicant tracking system \(ATS\) score/.test(RESUME_CHECK_DISCLAIMER))
  assertEquals(stripForbiddenClaims('Good. You will pass ATS screening. Keep going.'), 'Good. Keep going.')
})

Deno.test('preview shows the summary and section sizes only', () => {
  const p = feedbackPreview({ summary: 'S', skills: ['a', 'b'], formatting: [], achievements: ['c'], alignment: [] })
  assertEquals(p, { summary: 'S', counts: { skills: 2, formatting: 0, achievements: 1, alignment: 0 } })
})

// --- 24-hour deletion ----------------------------------------------------------------------

type PurgeClient = Parameters<typeof purgeExpiredResumeCheckFiles>[0]

function fakeAdmin(rows: { id: string; file_path: string; created_at: string }[]) {
  const calls: { removed: string[][]; updated: { values: Record<string, unknown>; ids: string[] }[]; cutoff?: string } = {
    removed: [],
    updated: [],
  }
  const admin = {
    from: (_table: string) => ({
      select: () => {
        const q = {
          not: () => q,
          lt: (_col: string, cutoff: string) => {
            calls.cutoff = cutoff
            return q
          },
          limit: () => Promise.resolve({ data: rows.filter((r) => r.created_at < calls.cutoff!), error: null }),
        }
        return q
      },
      update: (values: Record<string, unknown>) => ({
        in: (_col: string, ids: string[]) => {
          calls.updated.push({ values, ids })
          return Promise.resolve({ error: null })
        },
      }),
    }),
    storage: {
      from: (bucket: string) => ({
        remove: (paths: string[]) => {
          assertEquals(bucket, 'resume-checks')
          calls.removed.push(paths)
          return Promise.resolve({ error: null })
        },
      }),
    },
  }
  return { admin, calls }
}

Deno.test('files older than 24h are deleted from storage and marked; newer ones stay', async () => {
  const now = new Date('2026-12-12T12:00:00Z')
  const { admin, calls } = fakeAdmin([
    { id: 'old', file_path: 'old.pdf', created_at: '2026-12-11T11:59:00.000Z' },
    { id: 'new', file_path: 'new.docx', created_at: '2026-12-11T12:01:00.000Z' },
  ])
  const n = await purgeExpiredResumeCheckFiles(admin as unknown as PurgeClient, now)
  assertEquals(n, 1)
  assertEquals(calls.cutoff, '2026-12-11T12:00:00.000Z')
  assertEquals(calls.removed, [['old.pdf']])
  assertEquals(calls.updated, [{ values: { file_path: null, file_deleted_at: now.toISOString() }, ids: ['old'] }])
})

Deno.test('nothing expired: no storage call', async () => {
  const { admin, calls } = fakeAdmin([])
  assertEquals(await purgeExpiredResumeCheckFiles(admin as unknown as PurgeClient), 0)
  assertEquals(calls.removed, [])
})

// --- DOCX text ------------------------------------------------------------------------------

Deno.test('docx XML becomes plain text with paragraphs and entities', () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Ada &amp; Co</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>Led</w:t><w:tab/><w:t>team &lt;5&gt;</w:t><w:br/><w:t>&#233;t&#xE9;</w:t></w:r></w:p></w:body></w:document>'
  assertEquals(docxXmlToText(xml), 'Ada & Co\nLed\tteam <5>\nété')
})
