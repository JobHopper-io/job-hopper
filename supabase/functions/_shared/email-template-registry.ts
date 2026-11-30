/**
 * Every marketing and outreach email template, in one list: recovery (2 stages per B2C
 * segment), institutional outreach (4 stages per lead category) and job-seeker outreach
 * (4 stages). Transactional templates (receipts, digests, alerts) are not here and are
 * never gated.
 *
 * A template may be sent only while template_approvals has a row for its key AND its
 * current content hash: any wording change is a new hash, so it needs a new approval.
 * The hash covers the template's own text with placeholders, every variant included
 * (recovery: with and without the optional role/offer/search-count wording; institutional
 * stage 1: the per-lead and the generic merged-contact copy). Hashing rendered text, not
 * function source, keeps it identical locally and in the deployed (transpiled) bundle.
 *
 * To add a campaign: add its entries to TEMPLATE_REGISTRY. It starts unapproved.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'
import {
  GENERIC_TEMPLATES,
  LEAD_FOLLOWUPS,
  OUTREACH_STAGES,
  outreachFooter,
  outreachTemplateKey,
  PROSPECT_STAGES,
  renderOutreach,
  TEMPLATES,
} from './outbound-templates.mjs'
import { buildSegmentCopy, recoveryCampaign, type RecoveryStage, type SegmentCopyContext } from './revenue-recovery-copy.ts'
import { recoverySendOptions } from './recovery-sequences.ts'
import { RECOVERY_SEGMENT_PRIORITY, type RecoveryCandidate, type RevenueRecoverySegmentKey, SEGMENT_LABELS } from './revenue-recovery-segments.ts'

export type TemplateKind = 'recovery' | 'outreach'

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
  /** The text the content hash covers: subject and body with placeholders, every variant. */
  source(): unknown
  /** Subject, HTML and plain text exactly as sent, with realistic sample data. */
  render(): RenderedPreview
}

// --- sample data (previews only) --------------------------------------------------------

const SITE = 'https://job-hopper.io'
const SAMPLE_FOOTER = {
  siteUrl: SITE,
  unsubscribeUrl: `${SITE}/unsubscribe?token=sample`,
  preferencesUrl: `${SITE}/settings/notifications`,
}
const SAMPLE_POSTAL = '123 Sample St, Austin, TX 78701'
const SAMPLE_SENDER = 'Sam at Job-Hopper'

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
const PROSPECT = PROSPECT_STAGES as Record<number, Copy>

function outreachPreview(who: Record<string, unknown>, stage: number): RenderedPreview {
  const r = renderOutreach({ subject: who, stage, campaign: 'preview', senderName: SAMPLE_SENDER })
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
    source: () => (stage === 1 ? { lead: LEAD_STAGE_1[category], generic: LEAD_GENERIC[category] } : LEAD_LATER[category][stage]),
    render: () => outreachPreview({ kind: 'lead', lead }, stage),
  }
}

function prospectEntry(stage: number): RegisteredTemplate {
  return {
    key: outreachTemplateKey({ kind: 'prospect' }, stage),
    sequence: 'outreach_prospect',
    sequenceLabel: 'Outreach: Job seekers',
    stage,
    kind: 'outreach',
    source: () => PROSPECT[stage],
    render: () => outreachPreview({ kind: 'prospect', prospect: SAMPLE_PROSPECT, shortlist: stage === 1 ? SAMPLE_SHORTLIST : null }, stage),
  }
}

const STAGES = Array.from({ length: OUTREACH_STAGES }, (_, i) => i + 1)

export const TEMPLATE_REGISTRY: readonly RegisteredTemplate[] = [
  ...RECOVERY_SEGMENT_PRIORITY.flatMap((segment) => ([1, 2] as const).map((stage) => recoveryEntry(segment, stage))),
  ...Object.keys(CATEGORY_LABELS).flatMap((category) => STAGES.map((stage) => leadEntry(category, stage))),
  ...STAGES.map(prospectEntry),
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
