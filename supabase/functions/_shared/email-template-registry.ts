/**
 * Every marketing and outreach email template, plus the bulk-license proposal documents and the call scripts, in one list: recovery (2 stages per B2C
 * segment), institutional outreach (4 stages per lead category) and job-seeker outreach
 * (4 stages per campaign in campaigns.ts, one template per A/B variant, locked campaigns
 * included so their copy can be reviewed), the /job-alerts email and the 7-day job search challenge (not sent yet). Transactional templates (receipts, match digests,
 * confirmations) are not here and are
 * never gated.
 *
 * A template may be sent only while template_approvals has a row for its key AND its
 * current content hash: any wording change is a new hash, so it needs a new approval.
 * The hash covers the template's own text with placeholders, every variant included
 * (recovery: with and without the optional role/offer/search-count wording; institutional
 * stage 1: the per-lead and the generic merged-contact copy; prospect variants: that
 * variant's subject, the stage body and the offer slot if the variant carries one). Hashing rendered text, not
 * function source, keeps it identical locally and in the deployed (transpiled) bundle.
 *
 * To add a prospect campaign: add it to campaigns.ts; its templates register themselves
 * here and start unapproved.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'
import {
  GENERIC_TEMPLATES,
  LEAD_FOLLOWUPS,
  OUTREACH_STAGES,
  outreachFooter,
  outreachTemplateKey,
  renderOutreach,
  TEMPLATES,
} from './outbound-templates.mjs'
import { type Campaign, PROSPECT_CAMPAIGNS, type Variant, VARIANTS, variantCopy } from './campaigns.ts'
import { buildSegmentCopy, recoveryCampaign, type RecoveryStage, type SegmentCopyContext } from './revenue-recovery-copy.ts'
import { recoverySendOptions } from './recovery-sequences.ts'
import { PROPOSAL_CATEGORIES, type ProposalCategory, type ProposalLead, proposalSource, proposalTemplateKey, renderProposal } from './proposal-template.ts'
import { AUDIENCE_LABELS, CALL_SCRIPT_AUDIENCES, callScriptKey, callScriptSource, renderCallScript, SAMPLE_SCRIPT_CONTEXT } from './call-scripts.ts'
import type { ScriptAudience } from './call-queue.ts'
import { alertTemplateSource, JOB_ALERT_TEMPLATE_KEY, renderAlertEmail } from './job-alerts.ts'
import { CHALLENGE_DAYS, CHALLENGE_SEQUENCE, challengeTemplateKey, challengeTemplateSource, renderChallengeDay } from './job-search-challenge.ts'
import { RECOVERY_SEGMENT_PRIORITY, type RecoveryCandidate, type RevenueRecoverySegmentKey, SEGMENT_LABELS } from './revenue-recovery-segments.ts'

/** proposal: a downloadable bulk-license document, not an email; no footer, and its pricing
 * placeholders are left for management to fill in. call_script: what a rep says on a call
 * (call-scripts.ts), shown in /admin/call-queue. job_alert: the /job-alerts digest. challenge: the 7-day
 * job search challenge (not sent yet). All gated the same way. */
export type TemplateKind = 'recovery' | 'outreach' | 'proposal' | 'call_script' | 'job_alert' | 'challenge'

export interface RenderedPreview {
  subject: string
  html: string
  text: string
}

export interface RegisteredTemplate {
  /** email_events.template_key and template_approvals.template_key. */
  key: string
  /** Sequence the template belongs to (grouping on the approvals page). */
  sequence: string
  sequenceLabel: string
  stage: number
  kind: TemplateKind
  /** A/B variant (prospect campaigns); null for templates without variants. */
  variant: Variant | null
  /** Part of a locked campaign: approvable, but nobody is enrolled in it. */
  locked: boolean
  /** The text the content hash covers: subject and body with placeholders, every variant. */
  source(): unknown
  /** Subject, HTML and plain text exactly as sent, with realistic sample data. */
  render(): RenderedPreview
}

// --- sample data (previews only) --------------------------------------------------------

const SITE = 'https://job-hopper.io'
const SAMPLE_POSTAL = '123 Sample St, Austin, TX 78701'
const SAMPLE_FOOTER = {
  siteUrl: SITE,
  unsubscribeUrl: `${SITE}/unsubscribe?token=sample`,
  preferencesUrl: `${SITE}/settings/notifications`,
  postalAddress: SAMPLE_POSTAL,
}
const SAMPLE_SENDER = 'Sam at Job-Hopper'
/** Shown only in a campaign's offerVariant preview (real offers come from growth_settings). */
const SAMPLE_OFFER = '[Offer line from growth_settings, if one is configured]'

const sampleCandidate: RecoveryCandidate = {
  profile_id: 'sample', email: 'maria.lopez@example.com', first_name: 'Maria', target_job_title: 'UX Designer',
  created_at: '2026-10-01T00:00:00Z', email_confirmed: true, onboarding_completed: true, has_resume: false,
  requires_us_sponsorship: true, last_seen_at: '2026-10-20T00:00:00Z', has_any_sub: false, has_canceled_sub: false,
  job_searches_used: 3, max_job_searches: 3, abandoned_checkout_at: null, abandoned_checkout_proxy: false,
}

const SAMPLE_LEADS: Record<string, Record<string, unknown>> = {
  university: { category: 'university', organization_name: 'State University', decision_maker_name: 'Pat Lee', student_size: 31250, recommended_package: '500+ seat custom cohort' },
  employer: { category: 'employer', organization_name: 'Acme Corp', decision_maker_name: 'Jo Kim', signals: { workers_affected: 240 }, city: 'Austin', state: 'TX', recommended_package: '100-499 seats' },
  career_partner: { category: 'career_partner', organization_name: 'Bright Careers', decision_maker_name: 'Ana Ruiz' },
}
const SAMPLE_PROSPECT = { first_name: 'Maria', target_job_title: 'UX Designer' }
const SAMPLE_SHORTLIST = {
  token: 'sample-shortlist-token',
  jobs: [
    { title: 'Product Designer', company: 'Northwind', location: 'Remote' },
    { title: 'UX Designer', company: 'Contoso', location: 'Austin, TX' },
    { title: 'Senior UX Designer', company: 'Fabrikam', location: 'New York, NY' },
  ],
}

// --- recovery ---------------------------------------------------------------------------

// Placeholder tokens stand in for per-person values, so the hash is the wording only.
// Numbers are typed as number in the context; tokens make "[Used] of the [Limit]" visible.
const token = (t: string) => t as unknown as number
const RECOVERY_VARIANTS = (campaign: string): SegmentCopyContext[] => [
  { firstName: '[Name]', siteUrl: SITE, campaign, searchesUsed: token('[Used]'), searchLimit: token('[Limit]'), hasResume: false, targetJobTitle: '[Role]', offer: '[Offer]' },
  { firstName: null, siteUrl: SITE, campaign, hasResume: false, targetJobTitle: null, offer: null },
]

function recoveryEntry(segment: RevenueRecoverySegmentKey, stage: RecoveryStage): RegisteredTemplate {
  const key = recoveryCampaign(segment, stage)
  return {
    key,
    sequence: `recovery_${segment}`,
    sequenceLabel: `Recovery: ${SEGMENT_LABELS[segment]}`,
    stage,
    kind: 'recovery',
    variant: null,
    locked: false,
    source: () => RECOVERY_VARIANTS(key).map((ctx) => buildSegmentCopy(segment, stage, ctx)),
    render: () => {
      const o = recoverySendOptions({ candidate: sampleCandidate, segment, stage, footer: SAMPLE_FOOTER })
      return { subject: o.subject, html: o.html ?? '', text: o.text ?? '' }
    },
  }
}

// --- outreach ---------------------------------------------------------------------------

const CATEGORY_LABELS: Record<string, string> = { university: 'Universities', employer: 'Employers (WARN)', career_partner: 'Career partners' }
type Copy = { subject: string; body: string }
const LEAD_STAGE_1 = TEMPLATES as Record<string, Copy>
const LEAD_GENERIC = GENERIC_TEMPLATES as Record<string, Copy>
const LEAD_LATER = LEAD_FOLLOWUPS as Record<string, Record<number, Copy>>

function outreachPreview(who: Record<string, unknown>, stage: number, campaign = 'preview', variant: Variant | null = null): RenderedPreview {
  const r = renderOutreach({ subject: who, stage, campaign, senderName: SAMPLE_SENDER, variant, offer: SAMPLE_OFFER })
  const footer = outreachFooter(SAMPLE_FOOTER.unsubscribeUrl, SAMPLE_POSTAL)
  return { subject: r.subject, html: r.html + footer.html, text: r.body + footer.text }
}

function leadEntry(category: string, stage: number): RegisteredTemplate {
  const lead = SAMPLE_LEADS[category]
  return {
    key: outreachTemplateKey({ kind: 'lead', lead: { category } }, stage),
    sequence: `outreach_${category}`,
    sequenceLabel: `Outreach: ${CATEGORY_LABELS[category]}`,
    stage,
    kind: 'outreach',
    variant: null,
    locked: false,
    source: () => (stage === 1 ? { lead: LEAD_STAGE_1[category], generic: LEAD_GENERIC[category] } : LEAD_LATER[category][stage]),
    render: () => outreachPreview({ kind: 'lead', lead }, stage),
  }
}

function campaignEntry(c: Campaign, stage: number, variant: Variant): RegisteredTemplate {
  return {
    key: outreachTemplateKey({ kind: 'prospect' }, stage, c.key, variant),
    sequence: `outreach_${c.key}`,
    sequenceLabel: `Campaign: ${c.name}${c.locked ? ' (locked)' : ''}`,
    stage,
    kind: 'outreach',
    variant,
    locked: c.locked,
    source: () => {
      const v = variantCopy(c, stage, variant)
      return { subject: v.subject, body: v.body, offer: v.offer ? '[Offer]' : null }
    },
    render: () =>
      outreachPreview({ kind: 'prospect', prospect: SAMPLE_PROSPECT, shortlist: stage === 1 ? SAMPLE_SHORTLIST : null }, stage, c.key, variant),
  }
}

function proposalEntry(category: ProposalCategory): RegisteredTemplate {
  return {
    key: proposalTemplateKey(category),
    sequence: 'proposal',
    sequenceLabel: 'Proposals: bulk license',
    stage: 1,
    kind: 'proposal',
    variant: null,
    locked: false,
    source: () => proposalSource(category),
    render: () => renderProposal(SAMPLE_LEADS[category] as unknown as ProposalLead, category),
  }
}

function callScriptEntry(audience: ScriptAudience): RegisteredTemplate {
  return {
    key: callScriptKey(audience),
    sequence: 'call_scripts',
    sequenceLabel: 'Call scripts',
    stage: 1,
    kind: 'call_script',
    variant: null,
    locked: false,
    source: () => callScriptSource(audience),
    render: () => {
      const text = renderCallScript(audience, SAMPLE_SCRIPT_CONTEXT).text ?? '(withheld: breaks a script rule)'
      const html = `<pre style="white-space: pre-wrap; font-family: inherit;">${
        text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      }</pre>`
      return { subject: `Call script: ${AUDIENCE_LABELS[audience]}`, html, text }
    },
  }
}

const jobAlertEntry: RegisteredTemplate = {
  key: JOB_ALERT_TEMPLATE_KEY,
  sequence: 'job_alerts',
  sequenceLabel: 'Job alerts (/job-alerts subscribers)',
  stage: 1,
  kind: 'job_alert',
  variant: null,
  locked: false,
  source: alertTemplateSource,
  render: () =>
    renderAlertEmail({
      role: 'UX Designer',
      frequency: 'weekly',
      jobs: SAMPLE_SHORTLIST.jobs.map((j) => ({ ...j, clickUrl: `${SITE}/apply-sample` })),
      manageUrl: `${SITE}/job-alerts/manage?token=sample`,
      ctaUrl: `${SITE}/resume-check?utm_source=job_alerts&utm_medium=email&utm_campaign=job_alert_weekly`,
      unsubscribeUrl: SAMPLE_FOOTER.unsubscribeUrl,
      postalAddress: SAMPLE_POSTAL,
    }),
}

/** 7-day job search challenge (growth day 10): registered for review, not sent anywhere yet. */
function challengeEntry(day: number): RegisteredTemplate {
  return {
    key: challengeTemplateKey(day),
    sequence: CHALLENGE_SEQUENCE,
    sequenceLabel: '7-day job search challenge (not sent yet)',
    stage: day,
    kind: 'challenge',
    variant: null,
    locked: false,
    source: () => challengeTemplateSource(day),
    render: () =>
      renderChallengeDay(day, {
        firstName: 'Maria',
        ctaUrl: `${SITE}/register?utm_source=job_search_challenge&utm_campaign=challenge_7day`,
        unsubscribeUrl: SAMPLE_FOOTER.unsubscribeUrl,
        postalAddress: SAMPLE_POSTAL,
      }),
  }
}

const STAGES = Array.from({ length: OUTREACH_STAGES }, (_, i) => i + 1)

export const TEMPLATE_REGISTRY: readonly RegisteredTemplate[] = [
  ...RECOVERY_SEGMENT_PRIORITY.flatMap((segment) => ([1, 2] as const).map((stage) => recoveryEntry(segment, stage))),
  ...Object.keys(CATEGORY_LABELS).flatMap((category) => STAGES.map((stage) => leadEntry(category, stage))),
  ...PROSPECT_CAMPAIGNS.flatMap((c) => STAGES.flatMap((stage) => VARIANTS.map((v) => campaignEntry(c, stage, v)))),
  ...PROPOSAL_CATEGORIES.map(proposalEntry),
  ...CALL_SCRIPT_AUDIENCES.map(callScriptEntry),
  jobAlertEntry,
  ...CHALLENGE_DAYS.map((_, i) => challengeEntry(i + 1)),
]

export const templateByKey = (key: string) => TEMPLATE_REGISTRY.find((t) => t.key === key) ?? null

// --- hashing and approval status ----------------------------------------------------------

export async function contentHash(t: RegisteredTemplate): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(t.source()))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface ApprovalRow {
  template_key: string
  content_hash: string
  approved_by: string | null
  approved_at: string
  note: string | null
}

export type ApprovalStatus = 'approved' | 'changed' | 'never_approved'

/** approved: a row for this exact hash; changed: rows only for older wording; else never. */
export function approvalStatus(key: string, hash: string, rows: readonly ApprovalRow[]): ApprovalStatus {
  const mine = rows.filter((r) => r.template_key === key)
  if (mine.some((r) => r.content_hash === hash)) return 'approved'
  return mine.length ? 'changed' : 'never_approved'
}

/** Keys of registered templates approved for their current wording. */
export async function approvedKeys(rows: readonly ApprovalRow[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const t of TEMPLATE_REGISTRY) {
    if (approvalStatus(t.key, await contentHash(t), rows) === 'approved') out.add(t.key)
  }
  return out
}

export async function loadApprovals(db: SupabaseClient): Promise<ApprovalRow[]> {
  const { data, error } = await db
    .from('template_approvals')
    .select('template_key, content_hash, approved_by, approved_at, note')
    .order('approved_at', { ascending: false })
  if (error) throw new Error(`template_approvals: ${error.message}`)
  return (data ?? []) as ApprovalRow[]
}

export async function loadApprovedTemplateKeys(db: SupabaseClient): Promise<Set<string>> {
  return approvedKeys(await loadApprovals(db))
}
