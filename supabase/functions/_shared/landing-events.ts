/** Input checks for the public landing-events beacon (go.job-hopper.io landing pages). */

const PAGES = ['lp1', 'lp2']
const EVENTS = ['page_view', 'video_started', 'video_unmuted', 'video_50', 'video_complete', 'cta_click']

// Same list as log-seo-page-view, plus empty UAs (real browsers always send one).
const BOT_USER_AGENT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl|wget|python|^$/i
export const isBot = (ua: string) => BOT_USER_AGENT.test(ua.trim())

/** Coarse "os/browser", e.g. "ios/safari". Nothing finer, so it can't identify anyone. */
export function userAgentShort(ua: string): string {
  const os = /iphone|ipad|ipod/i.test(ua) ? 'ios'
    : /android/i.test(ua) ? 'android'
    : /windows/i.test(ua) ? 'windows'
    : /mac os/i.test(ua) ? 'mac'
    : /linux|cros/i.test(ua) ? 'linux' : 'other'
  // Order matters: Edge/Opera/Samsung UAs also say Chrome, Chrome's also says Safari.
  const browser = /edg\//i.test(ua) ? 'edge'
    : /opr\/|opera/i.test(ua) ? 'opera'
    : /samsungbrowser/i.test(ua) ? 'samsung'
    : /fbav|fban|instagram|tiktok|; wv\)/i.test(ua) ? 'in-app'
    : /firefox|fxios/i.test(ua) ? 'firefox'
    : /chrome|crios/i.test(ua) ? 'chrome'
    : /safari/i.test(ua) ? 'safari' : 'other'
  return `${os}/${browser}`
}

const optText = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null)

export type LandingEvent = {
  page: string
  event: string
  tj_click_id: string | null
  utm_campaign: string | null
  utm_content: string | null
}

/** The beacon body (JSON sent as text/plain), or null when it isn't a known page + event. */
export function parseLandingEvent(raw: string): LandingEvent | null {
  if (raw.length > 2000) return null
  let body: Record<string, unknown>
  try {
    body = JSON.parse(raw)
  } catch {
    return null
  }
  if (!body || typeof body !== 'object') return null
  if (!PAGES.includes(body.page as string) || !EVENTS.includes(body.event as string)) return null
  return {
    page: body.page as string,
    event: body.event as string,
    tj_click_id: optText(body.tj_click_id),
    utm_campaign: optText(body.utm_campaign),
    utm_content: optText(body.utm_content),
  }
}
