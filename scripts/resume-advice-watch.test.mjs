// node --test scripts/resume-advice-watch.test.mjs
// Loads src/lib/resumeAdviceWatch.ts directly (Node 22.18+ strips the types).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADVICE_SLOW_AFTER_MS,
  adviceFailureText,
  watchAdviceUntilTerminal,
} from '../src/lib/resumeAdviceWatch.ts';

/** A load() that returns the given rows/errors in order, and a sleep() that only counts. */
function fake(responses) {
  const slept = [];
  let i = 0;
  return {
    slept,
    sleep: async (ms) => {
      slept.push(ms);
    },
    load: async () => responses[Math.min(i++, responses.length - 1)],
  };
}
const row = (status, extra = {}) => ({ data: { status, error_message: null, ...extra }, error: null });

test('keeps watching past the old 12-minute cap until the row is terminal', async () => {
  const pending = Array.from({ length: 100 }, () => row('pending'));
  const f = fake([...pending, row('failed', { error_message: 'LLM down.' })]);
  let slow = 0;
  const result = await watchAdviceUntilTerminal('m1', { isCancelled: () => false, load: f.load, sleep: f.sleep, onSlow: () => slow++ });
  assert.equal(result.status, 'failed');
  const total = f.slept.reduce((a, b) => a + b, 0);
  assert.ok(total > 12 * 60 * 1000, `watched ${total} ms`);
  assert.equal(slow, 1, 'slow reported once');
  assert.ok(Math.max(...f.slept) <= 15000, 'backoff capped at 15s');
  assert.equal(f.slept[0], 3000);
});

test('a failed read is retried, not treated as the end', async () => {
  const f = fake([{ data: null, error: new Error('network') }, row('pending'), row('complete')]);
  const result = await watchAdviceUntilTerminal('m1', { isCancelled: () => false, load: f.load, sleep: f.sleep });
  assert.equal(result.status, 'complete');
});

test('stops when cancelled (component unmounted)', async () => {
  let cancelled = false;
  const f = fake([row('pending')]);
  const result = await watchAdviceUntilTerminal('m1', {
    isCancelled: () => cancelled,
    load: async (id) => {
      cancelled = true;
      return f.load(id);
    },
    sleep: f.sleep,
  });
  assert.equal(result, null);
});

test('slow notice only after the slow threshold', async () => {
  const f = fake([row('pending'), row('pending'), row('complete')]);
  let slow = 0;
  await watchAdviceUntilTerminal('m1', { isCancelled: () => false, load: f.load, sleep: f.sleep, onSlow: () => slow++ });
  assert.ok(f.slept.reduce((a, b) => a + b, 0) < ADVICE_SLOW_AFTER_MS);
  assert.equal(slow, 0);
});

test('failure text always says the credit came back, without repeating it', () => {
  assert.equal(
    adviceFailureText({ error_message: 'This job has no description to tailor against.' }),
    'This job has no description to tailor against. No credit was used, so you can try again.',
  );
  const swept = 'Resume advice took too long and was stopped. Your credit was returned; please try again.';
  assert.equal(adviceFailureText({ error_message: swept }), swept);
  assert.match(adviceFailureText(null), /^Resume advice could not be generated\. No credit was used/);
});
