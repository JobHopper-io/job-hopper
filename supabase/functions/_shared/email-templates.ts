/**
 * Email template helpers for job match digest, subscription updates, and system announcements.
 * All templates include a footer with unsubscribe and preferences links.
 */

export interface JobSummary {
  /** `job_hopper_live.id` (string) or legacy numeric ids */
  id: string | number
  title: string | null
  companyName: string | null
  location: string | null
  description?: string | null
  aiBriefing?: string | null
  applyLink: string | null
}

export interface TemplateFooterOptions {
  preferencesUrl: string
  unsubscribeUrl: string
  /** Physical postal address (CAN-SPAM); shown in the footer when set. Required for marketing sends. */
  postalAddress?: string | null
}

const DEFAULT_FOOTER_OPTIONS: TemplateFooterOptions = {
  preferencesUrl: "/profile", // relative; caller should resolve to full URL
  unsubscribeUrl: "#", // caller must replace with signed unsubscribe link
}

function footerHtml(opts: Partial<TemplateFooterOptions> = {}): string {
  const { preferencesUrl, unsubscribeUrl, postalAddress } = { ...DEFAULT_FOOTER_OPTIONS, ...opts }
  return `
<div style="margin-top: 2rem; padding-top: 1rem; border-top: 1px solid #eee; font-size: 12px; color: #666;">
  <p>Job-Hopper – curated job matches for you.</p>${postalAddress ? `\n  <p>Job-Hopper, ${escapeHtml(postalAddress)}</p>` : ""}
  <p>
    <a href="${preferencesUrl}">Manage email preferences</a> ·
    <a href="${unsubscribeUrl}">Unsubscribe from all emails</a>
  </p>
</div>`
}

/**
 * Build HTML and plain text for job match digest.
 */
export function renderJobMatchDigest(params: {
  recipientName: string
  jobs: JobSummary[]
  dashboardUrl: string
  footer?: Partial<TemplateFooterOptions>
}): { html: string; text: string } {
  const { recipientName, jobs, dashboardUrl, footer } = params
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl

  const jobBlocks = jobs
    .map(
      (j) => {
        const preview = jobMatchDigestPreview(j)
        return `
  <div style="margin-bottom: 1.5rem; padding: 1rem; background: #f8f9fa; border-radius: 8px;">
    <h3 style="margin: 0 0 0.25rem 0; font-size: 1.1rem;">${escapeHtml(j.title ?? "Job")} at ${escapeHtml(j.companyName ?? "Company")}</h3>
    <p style="margin: 0 0 0.5rem 0; font-size: 0.9rem; color: #555;">${escapeHtml(j.location ?? "")}</p>
    ${preview ? `<p style="margin: 0 0 0.75rem 0; font-size: 0.9rem;">${escapeHtml(preview)}</p>` : ""}
    <a href="${escapeHtml(j.applyLink ?? "#")}" style="display: inline-block; padding: 0.5rem 1rem; background: #2563eb; color: white; text-decoration: none; border-radius: 6px;">Apply</a>
  </div>`
      }
    )
    .join("")

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Your new job matches</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  <h1 style="font-size: 1.5rem;">Hi ${escapeHtml(recipientName)},</h1>
  <p>Here are new job matches we picked for you.</p>
  ${jobBlocks}
  <p><a href="${escapeHtml(dashboardUrl)}">View all matches in your dashboard</a></p>
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl })}
</body>
</html>`

  const textLines = [
    `Hi ${recipientName},`,
    "Here are new job matches for you.",
    "",
    ...jobs.flatMap((j) => {
      const preview = jobMatchDigestPreview(j)
      const lines = [
        `${j.title ?? "Job"} at ${j.companyName ?? "Company"}`,
        j.location ?? "",
      ]
      if (preview) lines.push(preview)
      lines.push(`Apply: ${j.applyLink ?? ""}`, "")
      return lines
    }),
    `View all: ${dashboardUrl}`,
    "",
    "Manage preferences: " + prefsUrl,
    "Unsubscribe: " + unsubUrl,
  ]
  const text = textLines.join("\n")

  return { html, text }
}

/**
 * Subscription started (welcome) email.
 */
export function renderSubscriptionStarted(params: {
  recipientName: string
  footer?: Partial<TemplateFooterOptions>
}): { html: string; text: string } {
  const { recipientName, footer } = params
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Welcome to Job-Hopper</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  <h1 style="font-size: 1.5rem;">Welcome, ${escapeHtml(recipientName)}</h1>
  <p>Thanks for subscribing. We'll match jobs to your profile and send them to your feed. Depending on your settings, we may also email you new matches (immediate, daily, or weekly).</p>
  <p>You can update your preferences and notification frequency anytime from your profile.</p>
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl })}
</body>
</html>`

  const text = [
    `Welcome, ${recipientName}`,
    "Thanks for subscribing. We'll match jobs to your profile and send them to your feed. You can update notification preferences from your profile.",
    "Manage preferences: " + prefsUrl,
    "Unsubscribe: " + unsubUrl,
  ].join("\n")

  return { html, text }
}

/**
 * Subscription updated email.
 */
export function renderSubscriptionUpdated(params: {
  recipientName: string
  planName?: string
  nextBillingDate?: string
  footer?: Partial<TemplateFooterOptions>
}): { html: string; text: string } {
  const { recipientName, planName, nextBillingDate, footer } = params
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Your subscription was updated</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  <h1 style="font-size: 1.5rem;">Hi ${escapeHtml(recipientName)},</h1>
  <p>Your Job-Hopper subscription was updated.</p>
  ${planName ? `<p><strong>Plan:</strong> ${escapeHtml(planName)}</p>` : ""}
  ${nextBillingDate ? `<p><strong>Next billing date:</strong> ${escapeHtml(nextBillingDate)}</p>` : ""}
  <p>If you have questions, contact support.</p>
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl })}
</body>
</html>`

  const text = [
    `Hi ${recipientName},`,
    "Your Job-Hopper subscription was updated.",
    planName ? `Plan: ${planName}` : "",
    nextBillingDate ? `Next billing: ${nextBillingDate}` : "",
    "Manage preferences: " + prefsUrl,
    "Unsubscribe: " + unsubUrl,
  ]
    .filter(Boolean)
    .join("\n")

  return { html, text }
}

/**
 * Payment failed email. Sent when a subscription enters `past_due` (e.g. a trial
 * ends and the card is declined). The customer has NOT been granted paid access;
 * this prompts them to update their payment method before Stripe stops retrying.
 */
export function renderSubscriptionPaymentFailed(params: {
  recipientName: string
  footer?: Partial<TemplateFooterOptions>
}): { html: string; text: string } {
  const { recipientName, footer } = params
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Your payment failed</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  <h1 style="font-size: 1.5rem;">Hi ${escapeHtml(recipientName)},</h1>
  <p>We weren't able to process your payment for Job-Hopper, so your subscription hasn't been activated.</p>
  <p>Please update your payment method in your billing settings to keep (or start) your subscription. We'll retry the charge automatically for a few days before the subscription is canceled.</p>
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl })}
</body>
</html>`

  const text = [
    `Hi ${recipientName},`,
    "We weren't able to process your payment for Job-Hopper, so your subscription hasn't been activated.",
    "Please update your payment method in your billing settings to keep (or start) your subscription. We'll retry the charge automatically for a few days before the subscription is canceled.",
    "Manage preferences: " + prefsUrl,
    "Unsubscribe: " + unsubUrl,
  ].join("\n")

  return { html, text }
}

/**
 * Subscription cancellation scheduled email.
 */
export function renderSubscriptionCancelScheduled(params: {
  recipientName: string
  cancelAtDate?: string
  footer?: Partial<TemplateFooterOptions>
}): { html: string; text: string } {
  const { recipientName, cancelAtDate, footer } = params
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl

  const dateLine = cancelAtDate
    ? ` Your access will continue until <strong>${escapeHtml(cancelAtDate)}</strong>.`
    : ''

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Your subscription will be canceled</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  <h1 style="font-size: 1.5rem;">Hi ${escapeHtml(recipientName)},</h1>
  <p>You've scheduled your Job-Hopper subscription to be canceled at the end of your current billing period.${dateLine}</p>
  <p>You’ll keep access to Job-Hopper and your job matches until your subscription ends. You can change your mind and update your subscription anytime from your billing settings.</p>
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl })}
</body>
</html>`

  const textParts = [
    `Hi ${recipientName},`,
    "You've scheduled your Job-Hopper subscription to be canceled at the end of your current billing period.",
  ]
  if (cancelAtDate) {
    textParts.push(`Your access will continue until ${cancelAtDate}.`)
  }
  textParts.push(
    "You’ll keep access to Job-Hopper and your job matches until your subscription ends. You can change your mind and update your subscription anytime from your billing settings.",
    "Manage preferences: " + prefsUrl,
    "Unsubscribe: " + unsubUrl,
  )

  const text = textParts.join("\n")

  return { html, text }
}

/**
 * Subscription canceled email.
 */
export function renderSubscriptionCanceled(params: {
  recipientName: string
  footer?: Partial<TemplateFooterOptions>
}): { html: string; text: string } {
  const { recipientName, footer } = params
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Subscription canceled</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  <h1 style="font-size: 1.5rem;">Hi ${escapeHtml(recipientName)},</h1>
  <p>Your Job-Hopper subscription has been canceled. You can re-subscribe anytime from the app.</p>
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl })}
</body>
</html>`

  const text = [
    `Hi ${recipientName},`,
    "Your Job-Hopper subscription has been canceled. You can re-subscribe anytime from the app.",
    "Manage preferences: " + prefsUrl,
    "Unsubscribe: " + unsubUrl,
  ].join("\n")

  return { html, text }
}

/**
 * Sponsor Watch alert (D51-55): an employer's summed DOL LCA filing volume moved enough since
 * the last quarterly check to cross a score bucket (Low/Medium/High) or change by >=25%. Copy
 * must state this is quarterly filing-VOLUME data, not real-time and not an approval-outcome
 * signal - matches the disclaimer language already used in the Real Sponsorship Score rationale
 * (D41-45, job_processor/sponsorship_scoring.py::build_rationale).
 */
export function renderSponsorWatchAlert(params: {
  recipientName: string
  employerName: string
  previousPositions: number
  currentPositions: number
  previousScore: string | null
  currentScore: string
  direction: "up" | "down"
  pctChange: number
  dashboardUrl: string
  footer?: Partial<TemplateFooterOptions>
}): { html: string; text: string } {
  const {
    recipientName,
    employerName,
    previousPositions,
    currentPositions,
    previousScore,
    currentScore,
    direction,
    pctChange,
    dashboardUrl,
    footer,
  } = params
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl

  const verb = direction === "up" ? "increased" : "decreased"
  const scoreLine =
    previousScore && previousScore !== currentScore
      ? `Its sponsorship score moved from ${previousScore} to ${currentScore}.`
      : `Its sponsorship score is ${currentScore}.`
  const summary = `${employerName}'s DOL filing volume ${verb} ${pctChange.toFixed(0)}% since we last checked - from ${previousPositions.toLocaleString()} to ${currentPositions.toLocaleString()} sponsored positions.`
  const disclaimer =
    "This reflects DOL Labor Condition Application filing volume, checked quarterly - not real-time activity, and not H-1B petition approval outcomes."

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Sponsor Watch: ${escapeHtml(employerName)}</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  <h1 style="font-size: 1.5rem;">Hi ${escapeHtml(recipientName)},</h1>
  <p>You're watching <strong>${escapeHtml(employerName)}</strong> on Job-Hopper. Here's what changed.</p>
  <div style="margin: 1rem 0; padding: 1rem; background: #f8f9fa; border-radius: 8px;">
    <p style="margin: 0 0 0.5rem 0;">${escapeHtml(summary)}</p>
    <p style="margin: 0;">${escapeHtml(scoreLine)}</p>
  </div>
  <p style="font-size: 0.85rem; color: #666;">${escapeHtml(disclaimer)}</p>
  <p><a href="${escapeHtml(dashboardUrl)}">View jobs at ${escapeHtml(employerName)} in your dashboard</a></p>
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl })}
</body>
</html>`

  const text = [
    `Hi ${recipientName},`,
    `You're watching ${employerName} on Job-Hopper. Here's what changed.`,
    "",
    summary,
    scoreLine,
    "",
    disclaimer,
    "",
    `View jobs: ${dashboardUrl}`,
    "",
    "Manage preferences: " + prefsUrl,
    "Unsubscribe: " + unsubUrl,
  ].join("\n")

  return { html, text }
}

/**
 * Reveal request received: an employer wants to learn more about a seeker's (anonymized-to-them)
 * candidate profile. Never mentions what happens on decline - the seeker just doesn't respond,
 * or responds and nothing more is said either way.
 */
function formatPayRangeForEmail(
  payMin: number | null | undefined,
  payMax: number | null | undefined,
  payType: string | null | undefined,
): string | null {
  if ((payMin == null && payMax == null) || !payType) return null
  const fmt = (n: number) => (payType === "year" ? `$${Math.round(n / 1000)}k` : `$${Math.round(n)}`)
  const suffix =
    payType === "hour" ? "hr" : payType === "month" ? "mo" : payType === "week" ? "wk" : payType === "day" ? "day" : "yr"
  if (payMin != null && payMax != null) return `${fmt(payMin)}–${fmt(payMax)}/${suffix}`
  if (payMin != null) return `${fmt(payMin)}+/${suffix}`
  return `Up to ${fmt(payMax as number)}/${suffix}`
}

export function renderRevealRequestReceived(params: {
  recipientName: string
  employerCompanyName: string
  roleTitle: string
  payMin?: number | null
  payMax?: number | null
  payType?: string | null
  requestsUrl: string
  footer?: Partial<TemplateFooterOptions>
}): { html: string; text: string } {
  const { recipientName, employerCompanyName, roleTitle, payMin, payMax, payType, requestsUrl, footer } = params
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl

  const payRange = formatPayRangeForEmail(payMin, payMax, payType)
  const summary = `${employerCompanyName} found your anonymized profile through recruiter search on Job-Hopper and would like to learn more about you for their ${roleTitle} role${payRange ? ` (${payRange})` : ""}.`
  const reassurance =
    "Nothing about you is shared unless you approve. You can review the request and approve or decline it any time."

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>An employer wants to learn more about you</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  <h1 style="font-size: 1.5rem;">Hi ${escapeHtml(recipientName)},</h1>
  <div style="margin: 1rem 0; padding: 1rem; background: #f8f9fa; border-radius: 8px;">
    <p style="margin: 0;">${escapeHtml(summary)}</p>
  </div>
  <p style="font-size: 0.85rem; color: #666;">${escapeHtml(reassurance)}</p>
  <p><a href="${escapeHtml(requestsUrl)}">Review the request</a></p>
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl })}
</body>
</html>`

  const text = [
    `Hi ${recipientName},`,
    "",
    summary,
    reassurance,
    "",
    `Review the request: ${requestsUrl}`,
    "",
    "Manage preferences: " + prefsUrl,
    "Unsubscribe: " + unsubUrl,
  ].join("\n")

  return { html, text }
}

/**
 * System announcement: body is pre-rendered HTML from system_announcements.email_body_html.
 * We only wrap with footer.
 */
export function wrapAnnouncementWithFooter(
  bodyHtml: string,
  footer?: Partial<TemplateFooterOptions>
): string {
  const prefsUrl = footer?.preferencesUrl ?? DEFAULT_FOOTER_OPTIONS.preferencesUrl
  const unsubUrl = footer?.unsubscribeUrl ?? DEFAULT_FOOTER_OPTIONS.unsubscribeUrl
  const postalAddress = footer?.postalAddress ?? null
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: system-ui, sans-serif; max-width: 600px; margin: 0 auto; padding: 1rem;">
  ${bodyHtml}
  ${footerHtml({ preferencesUrl: prefsUrl, unsubscribeUrl: unsubUrl, postalAddress })}
</body>
</html>`
}

/** Short blurb for digest: prefer AI briefing over raw job description (often HTML). */
function jobMatchDigestPreview(j: JobSummary): string | null {
  const briefing = j.aiBriefing?.trim()
  if (briefing) return truncate(briefing, 200)
  const plain = j.description?.trim()
  if (plain) return truncate(stripHtmlToPlain(plain), 200)
  return null
}

function stripHtmlToPlain(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function truncate(s: string, maxLen: number): string {
  if (s.length <= maxLen) return s
  return s.slice(0, maxLen - 3) + "..."
}
