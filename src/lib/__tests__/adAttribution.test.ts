// Run: npm run test:unit (node --test; Node 22.18+ strips the types itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AD_ATTRIBUTION_TTL_MS, captureAdTouch, clearAdTouch, readAdTouch } from '../adAttribution.ts'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

const DAY = 24 * 60 * 60 * 1000
const T0 = Date.UTC(2026, 11, 18)
const paidClick = new URLSearchParams('utm_source=trafficjunky&utm_medium=paid&utm_campaign=tj_dec&utm_content=ad3&lp=lp2&tj_click_id=TJ-1')

test('first touch is kept on a later visit without params', () => {
  const s = memoryStorage()
  captureAdTouch(paidClick, s, T0)
  captureAdTouch(new URLSearchParams(''), s, T0 + DAY)
  assert.deepEqual(readAdTouch(s, T0 + 2 * DAY), {
    utm_source: 'trafficjunky', utm_medium: 'paid', utm_campaign: 'tj_dec', utm_content: 'ad3', lp: 'lp2', tj_click_id: 'TJ-1',
  })
})

test('a later organic (utm, no click id) visit does not overwrite it', () => {
  const s = memoryStorage()
  captureAdTouch(paidClick, s, T0)
  captureAdTouch(new URLSearchParams('utm_source=seo&utm_campaign=blog'), s, T0 + 3 * DAY)
  assert.equal(readAdTouch(s, T0 + 3 * DAY)?.tj_click_id, 'TJ-1')
  assert.equal(readAdTouch(s, T0 + 3 * DAY)?.utm_source, 'trafficjunky')
})

test('a new paid click with a tj_click_id replaces it, with no leftover keys', () => {
  const s = memoryStorage()
  captureAdTouch(paidClick, s, T0)
  captureAdTouch(new URLSearchParams('utm_source=trafficjunky&tj_click_id=TJ-2&lp=lp1'), s, T0 + 5 * DAY)
  assert.deepEqual(readAdTouch(s, T0 + 5 * DAY), { utm_source: 'trafficjunky', tj_click_id: 'TJ-2', lp: 'lp1' })
})

test('expires after 30 days, and then an organic visit can take its place', () => {
  const s = memoryStorage()
  captureAdTouch(paidClick, s, T0)
  assert.ok(readAdTouch(s, T0 + AD_ATTRIBUTION_TTL_MS))
  assert.equal(readAdTouch(s, T0 + AD_ATTRIBUTION_TTL_MS + 1), null)
  captureAdTouch(new URLSearchParams('utm_source=seo'), s, T0 + 31 * DAY)
  assert.deepEqual(readAdTouch(s, T0 + 31 * DAY), { utm_source: 'seo' })
})

test('cleared after signup; throwing or missing storage never breaks the page', () => {
  const s = memoryStorage()
  captureAdTouch(paidClick, s, T0)
  clearAdTouch(s)
  assert.equal(readAdTouch(s, T0), null)

  const throwing = { getItem: () => { throw new Error('SecurityError') }, setItem: () => { throw new Error('QuotaExceededError') }, removeItem: () => { throw new Error('SecurityError') } }
  assert.doesNotThrow(() => captureAdTouch(paidClick, throwing, T0))
  assert.equal(readAdTouch(throwing, T0), null)
  assert.doesNotThrow(() => clearAdTouch(throwing))
  assert.doesNotThrow(() => captureAdTouch(paidClick, null, T0))
})
