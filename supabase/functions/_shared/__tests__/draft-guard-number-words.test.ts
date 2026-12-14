import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { draftProblems, guardDraft } from '../reply-assist.ts'
import { renderCallScript, SAMPLE_SCRIPT_CONTEXT } from '../call-scripts.ts'

const SITE = 'https://job-hopper.io'

Deno.test('counts of jobs or matches, in words or digits, are invented jobs', () => {
  for (const s of [
    "I'll send over five junior frontend matches tomorrow.",
    'I will send 5 junior frontend matches tomorrow.',
    'We found five new jobs for you.',
    'There are twelve open roles in Austin.',
    'Here are twenty-five matches.',
    'I lined up a dozen positions.',
    'We have dozens of openings in Texas.',
    'You now have hundreds of matches.',
    'Thousands of jobs are waiting.',
    'We matched you to one hundred and twenty roles.',
    'Three jobs fit your profile.',
  ]) {
    assertEquals(draftProblems(s), ['invented_jobs'], s)
  }
})

Deno.test('number words next to prices or discounts are prices', () => {
  for (const s of [
    'Core is nineteen dollars a month.',
    'It costs twenty bucks.',
    'Just ten euros per month.',
    'Seats are five hundred dollars.',
    'A thousand pounds covers the pilot.',
    'Plans are twelve a month.',
    'Use this code for twenty percent off.',
    'You get fifteen per cent discount this week.',
    'Annual is a hundred dollars.',
  ]) {
    assertEquals(draftProblems(s), ['price'], s)
  }
})

Deno.test('ordinary number words stay allowed', () => {
  for (const s of [
    'Agree one next step and a date.',
    'Thanks for the call, someone will follow up.',
    'It takes about five minutes to set up your profile and see your matches.',
    'Twenty percent of the call was about sponsorship.',
    'One of our team will be in touch within two days.',
    'Tell us about one of your matches that looked off.',
    'We spoke for ten minutes about your search.',
    'What kind of first role are you aiming for?',
  ]) {
    assertEquals(draftProblems(s), [], s)
  }
})

Deno.test('guardDraft falls back on number-word drafts', () => {
  const g = guardDraft('Great news, we found seven new jobs and Core is nine dollars a month.', 'interested', SITE)
  assert(g.usedFallback)
  assertEquals(g.problems, ['price', 'invented_jobs'])
})

Deno.test('call script guard drops slot values with number words', () => {
  for (const bad of ['Send her a dozen matches', 'Offer twenty percent off', 'Mention the nine dollars plan']) {
    const r = renderCallScript('job_seeker', { ...SAMPLE_SCRIPT_CONTEXT, lastNextStep: bad })
    assert(r.text && !r.text.includes(bad), bad)
    assertEquals(r.problems, [])
  }
})
