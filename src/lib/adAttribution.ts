/**
 * First-touch ad attribution kept across visits (30 days) in localStorage, so a visitor who
 * clicks an ad, leaves, and signs up days later is still attributed. sessionStorage keeps
 * the current tab's values as before (App.vue); this record wins at signup when present.
 *
 * Rules: the first visit that carries attribution params is kept; a later visit without a
 * tj_click_id never overwrites it; a new paid click (tj_click_id) replaces it; it expires
 * after 30 days and is cleared after a successful signup.
 *
 * Every storage call is wrapped: localStorage can throw (Safari private mode, blocked cookies).
 */
export const AD_ATTRIBUTION_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'tj_click_id', 'lp'] as const
export type AdTouch = Partial<Record<(typeof AD_ATTRIBUTION_KEYS)[number], string>>

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const STORAGE_KEY = 'jh_ad_attribution'
export const AD_ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000

function defaultStorage(): KeyValueStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** The stored touch, or null when there is none, it expired, or storage is unusable. */
export function readAdTouch(storage = defaultStorage(), now = Date.now()): AdTouch | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (!raw) return null
    const { at, touch } = JSON.parse(raw) as { at: number; touch: AdTouch }
    if (typeof at !== 'number' || now - at > AD_ATTRIBUTION_TTL_MS || !touch) return null
    return touch
  } catch {
    return null
  }
}

/** Record this visit's URL params per the first-touch rules above. */
export function captureAdTouch(params: URLSearchParams, storage = defaultStorage(), now = Date.now()): void {
  const touch: AdTouch = {}
  for (const key of AD_ATTRIBUTION_KEYS) {
    const value = params.get(key)?.trim()
    if (value) touch[key] = value.slice(0, 200)
  }
  if (Object.keys(touch).length === 0) return
  if (!touch.tj_click_id && readAdTouch(storage, now)) return
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify({ at: now, touch }))
  } catch {
    // Storage full or blocked: attribution is best-effort.
  }
}

export function clearAdTouch(storage = defaultStorage()): void {
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    // Blocked storage: nothing to clear.
  }
}
