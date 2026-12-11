/**
 * Public job alerts (/job-alerts): opt-in validation, due rules, job selection and email
 * copy. Pure; the job-alerts (public) and job-alerts-send (scheduled) functions do the I/O.
 *
 * Matching reuses the prospect matcher (prospect-matching.ts) with the live config: a
 * subscription is mapped to ProspectMatchingFields. Jobs: never closed, never sent to this
 * subscription before, posted within ALERT_WINDOW_DAYS; verified open first, then
 * likely_open, then not yet checked. Fewer than ALERT_MIN means no email.
 */
import type { RankedJob } from './job-matching-algorithm.ts'
import { escapeHtml, outreachFooter } from './outbound-templates.mjs'
import type { ProspectMatchingFields } from './prospect-matching.ts'
import { fallbackWhyFit, type ShortlistJobSnapshot } from './prospect-shortlist.ts'
import { normalizeEmail } from './unsubscribe-token.ts'

export const ALERT_MIN = 3
export const ALERT_MAX = 8
export const ALERT_WINDOW_DAYS = 21
/** Alert shortlists (click tracking) stay live this long. */
export const ALERT_LINK_TTL_DAYS = 30
export const OPTINS_PER_IP_PER_DAY = 10
export const OPTINS_PER_EMAIL_PER_DAY = 3
/** A confirm link works this long. */
export const CONFIRM_TTL_HOURS = 72
/** Must match src/lib/consent.ts JOB_ALERTS_EMAIL_WORDING_VERSION. */
export const JOB_ALERTS_WORDING_VERSION = 'job_alerts_email_v1'
export const JOB_ALERT_TEMPLATE_KEY = 'job_alert_v1'

export const EXPERIENCE_LEVELS = ['entry_mid', 'senior_management', 'director_vp_c_level'] as const
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number]
export type Frequency = 'daily' | 'weekly'

export interface AlertPreferences {
  role: string
  locations: string[]
  remote: boolean
  experience_level: ExperienceLevel
  frequency: Frequency
}

export interface OptIn extends AlertPreferences {
  email: string
  email_normalized: string
  landing_path: string | null
  utm_source: string | null
  utm_medium: string | null
  utm_campaign: string | null
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const short = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null

/** Preferences from a request body, or the first problem found. */
export function parsePreferences(body: Record<string, unknown>): { ok: true; prefs: AlertPreferences } | { ok: false; error: string } {
  const role = typeof body.role === 'string' ? body.role.trim() : ''
  if (role.length < 2 || role.length > 120) return { ok: false, error: 'Enter the role you want alerts for.' }
  const rawLocations = Array.isArray(body.locations) ? body.locations : []
  const locations = [...new Set(rawLocations.filter((l): l is string => typeof l === 'string').map((l) => l.trim()).filter(Boolean))]
  if (locations.length > 5 || locations.some((l) => l.length > 80)) return { ok: false, error: 'Up to 5 locations, please.' }
  const remote = body.remote === true
  if (!locations.length && !remote) return { ok: false, error: 'Add a location or choose remote.' }
  if (!EXPERIENCE_LEVELS.includes(body.experience_level as ExperienceLevel)) return { ok: false, error: 'Choose your experience level.' }
  if (body.frequency !== 'daily' && body.frequency !== 'weekly') return { ok: false, error: 'Choose daily or weekly.' }
  return {
    ok: true,
    prefs: { role, locations, remote, experience_level: body.experience_level as ExperienceLevel, frequency: body.frequency },
  }
}

export function parseOptIn(body: Record<string, unknown>): { ok: true; optIn: OptIn } | { ok: false; error: string } {
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  if (!EMAIL_RE.test(email) || email.length > 254) return { ok: false, error: 'Enter a valid email address.' }
  const p = parsePreferences(body)
  if (!p.ok) return p
  return {
    ok: true,
    optIn: {
      ...p.prefs,
      email,
      email_normalized: normalizeEmail(email),
      landing_path: short(body.landing_path, 300),
      utm_source: short(body.utm_source, 100),
      utm_medium: short(body.utm_medium, 100),
      utm_campaign: short(body.utm_campaign, 100),
    },
  }
}

export function isOverLimit(recentCount: number, limit: number): boolean {
  return recentCount >= limit
}

/** Hours between sends: daily alerts a little under a day so a 6-hourly run never drifts a day. */
const MIN_GAP_HOURS: Record<Frequency, number> = { daily: 20, weekly: 6 * 24 + 12 }

export function isDue(sub: { status: string; frequency: Frequency; last_sent_at: string | null }, now: Date): boolean {
  if (sub.status !== 'active') return false
  if (!sub.last_sent_at) return true
  return now.getTime() - Date.parse(sub.last_sent_at) >= MIN_GAP_HOURS[sub.frequency] * 3_600_000
}

export interface SubscriptionRow extends AlertPreferences {
  id: string
  email_normalized: string
  status: string
  last_sent_at: string | null
  profile_id: string | null
}

/** The prospect matcher's input for a subscription. */
export function subscriptionToMatchingFields(sub: SubscriptionRow): ProspectMatchingFields {
  return {
    id: sub.id,
    target_job_title: sub.role,
    target_role_categories: [],
    preferred_locations: sub.locations,
    open_to_remote: sub.remote,
    career_level: sub.experience_level,
  }
}

const RANK: Record<string, number> = { open: 0, likely_open: 1 }

/**
 * Up to ALERT_MAX jobs from the ranked candidates, or [] when fewer than ALERT_MIN qualify.
 * latest: latest vacancy status per job id (absent = never checked).
 */
export function selectAlertJobs(
  sub: SubscriptionRow,
  candidates: RankedJob[],
  latest: Map<string, string>,
  alreadySent: Set<string>,
  now: Date,
): ShortlistJobSnapshot[] {
  const cutoff = now.getTime() - ALERT_WINDOW_DAYS * 86_400_000
  const eligible = candidates
    .map((job, i) => ({ job, i, status: latest.get(job.id) ?? 'unverified' }))
    .filter(({ job, status }) => {
      if (status === 'closed' || alreadySent.has(job.id) || !job.applyLink) return false
      const posted = job.postedDate ? Date.parse(job.postedDate) : NaN
      return Number.isNaN(posted) || posted >= cutoff
    })
    .sort((a, b) => (RANK[a.status] ?? 2) - (RANK[b.status] ?? 2) || a.i - b.i)
    .slice(0, ALERT_MAX)
  if (eligible.length < ALERT_MIN) return []
  const fields = subscriptionToMatchingFields(sub)
  return eligible.map(({ job, status }) => ({
    job_id: job.id,
    title: job.title,
    company: job.companyName,
    location: job.isRemote ? (job.location ? `${job.location} (remote)` : 'Remote') : job.location,
    apply_link: job.applyLink,
    posted_date: job.postedDate,
    bullets: fallbackWhyFit(fields, job),
    vacancy_status: status as ShortlistJobSnapshot['vacancy_status'],
  }))
}

/** Adds utm_source=job_alerts (and medium/campaign) to a link to our own site. */
export function withAlertUtm(url: string, campaign: string): string {
  const u = new URL(url)
  u.searchParams.set('utm_source', 'job_alerts')
  u.searchParams.set('utm_medium', 'email')
  u.searchParams.set('utm_campaign', campaign)
  return u.toString()
}

// --- emails -----------------------------------------------------------------------------

export interface RenderedEmail {
  subject: string
  text: string
  html: string
}

export function renderConfirmEmail(input: { confirmUrl: string; role: string }): RenderedEmail {
  const subject = 'Confirm your Job-Hopper job alerts'
  const lines = [
    `You asked for job alerts for "${input.role}".`,
    'Confirm your email to start them. Nothing is sent until you do.',
  ]
  const ignore = "Didn't ask for this? Ignore this email and you won't hear from us."
  return {
    subject,
    text: `${lines.join('\n')}\n\nConfirm: ${input.confirmUrl}\n\nThe link works for ${CONFIRM_TTL_HOURS} hours. ${ignore}`,
    html: `<p>${lines.map(escapeHtml).join('<br>')}</p>` +
      `<p><a href="${escapeHtml(input.confirmUrl)}">Confirm my job alerts</a></p>` +
      `<p style="font-size:12px;color:#6b7280;">The link works for ${CONFIRM_TTL_HOURS} hours. ${escapeHtml(ignore)}</p>`,
  }
}

export interface AlertEmailInput {
  role: string
  frequency: Frequency
  jobs: { title: string | null; company: string | null; location: string | null; clickUrl: string }[]
  manageUrl: string
  ctaUrl: string
  unsubscribeUrl: string
  postalAddress: string
}

const CTA_TEXT = 'Before you apply: run your resume through the free Resume Reality Check'

/** Template wording with placeholders: what the approval hash covers. */
export function alertTemplateSource() {
  return renderAlertEmail({
    role: '[Role]',
    frequency: 'daily',
    jobs: [{ title: '[Job title]', company: '[Company]', location: '[Location]', clickUrl: '[Apply link]' }],
    manageUrl: '[Manage link]',
    ctaUrl: '[Resume check link]',
    unsubscribeUrl: '[Unsubscribe link]',
    postalAddress: '[Postal address]',
  })
}

export function renderAlertEmail(input: AlertEmailInput): RenderedEmail {
  const n = input.jobs.length
  const subject = `${n} new ${input.role} jobs for you`
  const intro = `${n} new jobs matching "${input.role}" since your last ${input.frequency === 'daily' ? 'daily' : 'weekly'} alert.`
  const line = (j: AlertEmailInput['jobs'][number]) =>
    [j.title ?? 'Untitled role', j.company, j.location].filter(Boolean).join(' · ')
  const footer = outreachFooter(input.unsubscribeUrl, input.postalAddress)
  const text = [
    intro,
    '',
    ...input.jobs.map((j) => `- ${line(j)}\n  Apply: ${j.clickUrl}`),
    '',
    `${CTA_TEXT}: ${input.ctaUrl}`,
    '',
    `Change your role, locations or frequency: ${input.manageUrl}`,
  ].join('\n') + footer.text
  const html = `<p>${escapeHtml(intro)}</p><ul>` +
    input.jobs.map((j) => `<li><a href="${escapeHtml(j.clickUrl)}">${escapeHtml(line(j))}</a></li>`).join('') +
    `</ul><p><a href="${escapeHtml(input.ctaUrl)}">${escapeHtml(CTA_TEXT)}</a></p>` +
    `<p><a href="${escapeHtml(input.manageUrl)}">Manage preferences</a></p>` + footer.html
  return { subject, text, html }
}
