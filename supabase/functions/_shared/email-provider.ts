/**
 * Email provider abstraction: stable interface for sending email.
 * This implementation uses the Mailtrap Email Sending HTTP API.
 *
 * EMAIL_PROVIDER=log (local demos/tests only): never calls Mailtrap; logs the recipient,
 * subject and campaign and reports success with a "log-" message id; with EMAIL_LOG_BODY=1
 * also the plain-text body and headers (to follow links in a local demo). Unset or
 * "mailtrap": real sends.
 */

export interface SendEmailParams {
  to: string
  subject: string
  text?: string
  html?: string
  category?: string
  metadata?: Record<string, unknown>
  /** Extra MIME headers, e.g. List-Unsubscribe. Sent as Mailtrap's `headers` object
   * (Record<string, string>, per the official mailtrap-nodejs SDK types). */
  headers?: Record<string, string>
  /** email_events.campaign, shown by the log provider. */
  campaign?: string | null
  /** Display name; overrides any name in MAILTRAP_FROM (the address never changes). */
  fromName?: string | null
  /** Reply-To address, e.g. a monitored job-hopper.co inbox routed into reply-ingest. */
  replyTo?: string | null
}

export interface SendEmailResult {
  messageId: string | null
  success: boolean
  error?: string
}

const DEFAULT_MAILTRAP_URL = 'https://send.api.mailtrap.io/api/send'
const DEFAULT_FROM_NAME = 'Job-Hopper'

// MAILTRAP_FROM may be a bare address ("no-reply@job-hopper.io") or an RFC 5322-style
// "Display Name <email>" ("Job-Hopper <no-reply@job-hopper.com>") -- Mailtrap's API wants
// those as separate from.email/from.name fields, not one combined string. Feeding the raw
// combined string into from.email fails with a 400 "'from' address is invalid" (confirmed
// against a real send) -- every email would silently stop sending the moment this env var
// picked up a display name.
export function parseFromAddress(raw: string, fallbackName: string): { email: string; name: string } {
  const match = raw.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/)
  if (match) {
    const name = match[1].replace(/^"(.*)"$/, '$1').trim()
    return { email: match[2].trim(), name: name || fallbackName }
  }
  return { email: raw.trim(), name: fallbackName }
}

export async function sendEmailViaProvider(params: SendEmailParams): Promise<SendEmailResult> {
  if (Deno.env.get('EMAIL_PROVIDER') === 'log') {
    // Full address on purpose: this mode exists to see who would have been emailed.
    console.log('[email-provider:log] not sent', { to: params.to, subject: params.subject, campaign: params.campaign ?? null, category: params.category ?? null, replyTo: params.replyTo ?? null })
    if (Deno.env.get('EMAIL_LOG_BODY') === '1') console.log('[email-provider:log] body', { headers: params.headers ?? null, text: params.text ?? null })
    return { messageId: `log-${crypto.randomUUID()}`, success: true }
  }
  const apiToken = Deno.env.get('MAILTRAP_API_TOKEN')
  const url = (Deno.env.get('MAILTRAP_URL') ?? DEFAULT_MAILTRAP_URL).replace(/\/+$/, '')
  const fromEnv = Deno.env.get('MAILTRAP_FROM') ?? 'no-reply@job-hopper.io'

  if (!apiToken) {
    const missing = []
    if (!apiToken) missing.push('MAILTRAP_API_TOKEN')
    const error = `Mailtrap api token is missing`
    console.error('[email-provider] send failed –', error)
    return {
      messageId: null,
      success: false,
      error,
    }
  }

  const parsedFrom = parseFromAddress(fromEnv, DEFAULT_FROM_NAME)
  const fromAddress = params.fromName?.trim() ? { email: parsedFrom.email, name: params.fromName.trim() } : parsedFrom

  // Log the recipient's domain only (spots provider-specific rejections) — never the address.
  const toDomain = params.to.split('@')[1] ?? null

  const toAddress = { email: params.to.trim() }

  const payload: Record<string, unknown> = {
    from: fromAddress,
    to: [toAddress],
    subject: params.subject,
  }

  if (params.html) {
    payload.html = params.html
  }
  if (params.text) {
    payload.text = params.text
  }

  if (params.category) {
    payload.category = params.category
  }

  if (params.replyTo?.trim()) {
    payload.reply_to = { email: params.replyTo.trim() }
  }

  if (params.metadata && Object.keys(params.metadata).length > 0) {
    payload.custom_variables = params.metadata
  }

  if (params.headers && Object.keys(params.headers).length > 0) {
    payload.headers = params.headers
  }


  try {
    const send = () =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + apiToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        // A hung provider must not stall match-jobs or the Stripe webhook, which send inline.
        signal: AbortSignal.timeout(10_000),
      })

    let resp = await send()
    // One retry for rate limiting / gateway errors, where Mailtrap did not accept the send.
    // Not other 5xx: the message may already be queued, and a retry would duplicate it.
    if ([429, 502, 503, 504].includes(resp.status)) {
      const retryAfterSec = Number(resp.headers.get('retry-after'))
      const waitMs = retryAfterSec > 0 ? Math.min(retryAfterSec * 1000, 5000) : 1000
      await resp.body?.cancel()
      await new Promise((resolve) => setTimeout(resolve, waitMs))
      resp = await send()
    }

    let messageId: string | null = null

    let bodyText = ''
    try {
      bodyText = await resp.text()
    } catch {
      // ignore
    }

    if (resp.ok) {
      try {
        const parsed = bodyText ? JSON.parse(bodyText) : null
        // Mailtrap's actual response shape is { success, message_ids: [...] } (plural,
        // array) -- not the singular message_id this used to check for, which meant
        // messageId (and therefore email_events.provider_message_id) was always null
        // even on a successful send. Confirmed against a real Mailtrap response.
        if (parsed && Array.isArray(parsed.message_ids) && typeof parsed.message_ids[0] === 'string') {
          messageId = parsed.message_ids[0]
        }
      } catch {
        // Non-JSON or unexpected; leave messageId as null
      }
      console.log('[email-provider] Mailtrap send ok', {
        toDomain,
        category: params.category,
        messageId,
        status: resp.status,
      })
      return {
        messageId,
        success: true,
      }
    }

    const truncatedBody = bodyText.length > 500 ? `${bodyText.slice(0, 500)}…` : bodyText
    const errorMessage = `Mailtrap error ${resp.status}: ${truncatedBody || resp.statusText}`
    console.error('[email-provider] Mailtrap send failed', {
      toDomain,
      category: params.category,
      status: resp.status,
      url,
      body: truncatedBody,
    })

    return {
      messageId: null,
      success: false,
      error: errorMessage,
    }
  } catch (err) {
    const error =
      err instanceof Error ? `Mailtrap request failed: ${err.message}` : 'Mailtrap request failed'
    console.error('[email-provider] Mailtrap send threw', {
      toDomain,
      category: params.category,
      error,
    })
    return {
      messageId: null,
      success: false,
      error,
    }
  }
}
