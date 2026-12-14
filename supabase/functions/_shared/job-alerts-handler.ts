/**
 * Request handling for the public job-alerts edge function (verify_jwt = false). POST JSON:
 *
 *   { action: 'subscribe', email, role, locations, remote, experience_level, frequency, utm_* }
 *       rate limited per IP and per email; saves a pending subscription and emails a confirm
 *       link. Always the same answer, so it can't be used to learn who subscribed. An
 *       active subscription is left as it is (its emails carry the manage link).
 *   { action: 'confirm', token }      double opt-in: pending -> active, consent recorded
 *   { action: 'get' | 'update' | 'unsubscribe', token, ...prefs }
 *       the preferences page; token = the signed unsubscribe token (unsubscribe-token.ts)
 *       from the alert email. unsubscribe writes the suppression list.
 */
import {
  CONFIRM_TTL_HOURS,
  isOverLimit,
  type AlertPreferences,
  type OptIn,
  OPTINS_PER_EMAIL_PER_DAY,
  OPTINS_PER_IP_PER_DAY,
  parseOptIn,
  parsePreferences,
} from './job-alerts.ts'
import { newShortlistToken } from './prospect-shortlist.ts'
import { verifyUnsubscribeToken } from './unsubscribe-token.ts'

export interface StoredSubscription extends AlertPreferences {
  status: 'pending' | 'active' | 'unsubscribed'
}

export interface JobAlertsDeps {
  /** Opt-in requests in the last 24h for this IP hash and for this address. */
  recentAttempts(ipHash: string, email: string): Promise<{ ip: number; email: number }>
  recordAttempt(ipHash: string, email: string): Promise<void>
  findStatus(email: string): Promise<StoredSubscription['status'] | null>
  /** Insert or reset to pending with these preferences and a new confirm token hash. */
  savePending(optIn: OptIn, confirmTokenHash: string): Promise<void>
  sendConfirmEmail(to: string, confirmUrl: string, role: string): Promise<void>
  /** pending row with this hash, confirm sent after notBefore -> active + consent. Returns the address. */
  confirm(confirmTokenHash: string, notBefore: Date): Promise<string | null>
  get(email: string): Promise<StoredSubscription | null>
  /** Only for an active subscription; false when there is none. */
  update(email: string, prefs: AlertPreferences): Promise<boolean>
  unsubscribe(email: string): Promise<void>
  /** UNSUBSCRIBE_EMAIL_SECRET */
  secret: string | undefined
  siteUrl: string
  now?: () => Date
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** First hop of x-forwarded-for: the client as the Supabase edge saw it. */
export const clientIp = (req: Request) => (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'

const CHECK_INBOX = { ok: true, message: 'Check your inbox for a confirmation link.' }

export function createJobAlertsHandler(deps: JobAlertsDeps): (req: Request) => Promise<Response> {
  const now = deps.now ?? (() => new Date())

  async function emailFromToken(token: unknown): Promise<string | null> {
    if (typeof token !== 'string' || !token || !deps.secret) return null
    const v = await verifyUnsubscribeToken(token, deps.secret, Math.floor(now().getTime() / 1000))
    return v?.v === 2 ? v.email_normalized : null
  }

  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

    let body: Record<string, unknown>
    try {
      body = await req.json()
      if (!body || typeof body !== 'object') throw new Error('not an object')
    } catch {
      return json({ error: 'Invalid request' }, 400)
    }

    try {
      switch (body.action) {
        case 'subscribe': {
          const parsed = parseOptIn(body)
          if (!parsed.ok) return json({ error: parsed.error }, 400)
          const { optIn } = parsed
          const ipHash = await sha256Hex(clientIp(req))
          const recent = await deps.recentAttempts(ipHash, optIn.email_normalized)
          if (isOverLimit(recent.ip, OPTINS_PER_IP_PER_DAY) || isOverLimit(recent.email, OPTINS_PER_EMAIL_PER_DAY)) {
            return json({ error: 'Too many requests. Please try again tomorrow.' }, 429)
          }
          await deps.recordAttempt(ipHash, optIn.email_normalized)
          if ((await deps.findStatus(optIn.email_normalized)) === 'active') return json(CHECK_INBOX)
          const token = newShortlistToken()
          await deps.savePending(optIn, await sha256Hex(token))
          await deps.sendConfirmEmail(optIn.email, `${deps.siteUrl}/job-alerts/confirm?token=${token}`, optIn.role)
          return json(CHECK_INBOX)
        }
        case 'confirm': {
          if (typeof body.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.token)) return json({ error: 'invalid_token' }, 400)
          const notBefore = new Date(now().getTime() - CONFIRM_TTL_HOURS * 3_600_000)
          const email = await deps.confirm(await sha256Hex(body.token), notBefore)
          return email ? json({ ok: true }) : json({ error: 'invalid_token' }, 400)
        }
        case 'get':
        case 'update':
        case 'unsubscribe': {
          const email = await emailFromToken(body.token)
          if (!email) return json({ error: 'invalid_token' }, 400)
          if (body.action === 'get') {
            const sub = await deps.get(email)
            return sub ? json({ ok: true, subscription: sub }) : json({ error: 'not_found' }, 404)
          }
          if (body.action === 'unsubscribe') {
            await deps.unsubscribe(email)
            return json({ ok: true })
          }
          const p = parsePreferences(body)
          if (!p.ok) return json({ error: p.error }, 400)
          return (await deps.update(email, p.prefs)) ? json({ ok: true }) : json({ error: 'not_found' }, 404)
        }
        default:
          return json({ error: 'Invalid request' }, 400)
      }
    } catch (err) {
      console.error('[job-alerts] request failed', { action: body.action, error: err instanceof Error ? err.message : String(err) })
      return json({ error: 'Something went wrong. Please try again.' }, 500)
    }
  }
}
