// node --test scripts/resume-check-ui.test.mjs
// The public /resume-check page must never claim an ATS score or pass/fail. Uses the same
// detector the edge function applies to model output (types are stripped by Node 22.18+).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  RESUME_CHECK_DISCLAIMER,
  RESUME_CHECK_MAX_BYTES as SERVER_MAX,
  hasForbiddenClaim,
} from '../supabase/functions/_shared/resume-check.ts';

const view = await readFile(new URL('../src/views/ResumeCheck.vue', import.meta.url), 'utf8');
const lib = await readFile(new URL('../src/lib/resumeCheck.ts', import.meta.url), 'utf8');

function visibleText(vue) {
  const template = vue.slice(vue.indexOf('<template>'), vue.lastIndexOf('</template>'));
  return template
    .replace(/<[^>]*>/g, '\n')
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .split(/\n|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

test('page copy makes no ATS verdict or score claim', () => {
  const sentences = [...visibleText(view), ...view.matchAll(/placeholder="([^"]+)"/g)].map((s) => (Array.isArray(s) ? s[1] : s));
  assert.ok(sentences.length > 10, 'found the page text');
  for (const s of sentences) assert.equal(hasForbiddenClaim(s), false, s);
  assert.doesNotMatch(view, /\bscore\b/i);
});

test('every result shows the server disclaimer, which says it is not an ATS score', () => {
  assert.match(view, /\{\{ disclaimer \}\}/);
  assert.match(RESUME_CHECK_DISCLAIMER, /not an applicant tracking system \(ATS\) score/);
});

test('client and server agree on the 5 MB limit and file types', () => {
  assert.equal(SERVER_MAX, 5 * 1024 * 1024);
  assert.match(lib, /RESUME_CHECK_MAX_BYTES = 5 \* 1024 \* 1024/);
  assert.match(lib, /RESUME_CHECK_ACCEPT = '\.pdf,\.docx'/);
});

test('signup CTA is tagged utm_source=resume_check', () => {
  assert.match(lib, /utm_source: 'resume_check'/);
  assert.match(view, /query: RESUME_CHECK_SIGNUP_QUERY/);
  assert.match(view, /@click="tagResumeCheckSignup"/);
});
