import { supabase } from '@/lib/supabase'
import type { UserLifecycleReport } from '@/lib/user-lifecycle'
import type { EmployerAccount, InstitutionalLead, OrgAccount, OrgSeatInvite, ReplyEvent, TrialGrant } from '@/types/database'
import { parseFunctionsInvokeError } from '@/lib/parse-functions-invoke-error'

export interface SeoPerformanceRow {
  urlPath: string
  pageType: string
  h1: string | null
  views: number
  signups: number
  payingConversions: number
}

export interface SeoPerformanceReport {
  rows: SeoPerformanceRow[]
  totalRows: number
}

export interface AcquisitionChannelRow {
  /** "seo", "direct", a raw utm_source value (e.g. "linkedin"), or "<host> (organic)". */
  channel: string
  signups: number
  payingConversions: number
  conversionRate: number
}

export interface AcquisitionChannelReport {
  rows: AcquisitionChannelRow[]
  totalSignups: number
}

// Nominal categories (no inherent order/magnitude ranking) - one series, one hue;
// bar length alone carries the comparison, color never re-encodes it.
export function leadsBySourceChartRows(report: GrowthDashboardReport): { label: string; value: number; colorHex: string }[] {
  return report.acquisition.leadsBySource.map((row) => ({
    label: row.source,
    value: row.count,
    colorHex: '#2F6ECC',
  }))
}

// Ordinal ramp, light -> dark, single hue (brand.primary #2F6ECC) - validated with
// scripts/validate_palette.js --ordinal (dataviz skill): monotone lightness, all
// adjacent steps clear the CVD floor, light end clears the surface-contrast floor.
const B2C_FUNNEL_RAMP = ['#8FB8E8', '#5B8FDB', '#2F6ECC']

export function b2cFunnelChartRows(report: GrowthDashboardReport): { label: string; value: number; colorHex: string; subtext?: string }[] {
  const total = report.b2c.totalSignups
  const pctOfTotal = (n: number) => (total > 0 ? `(${((n / total) * 100).toFixed(0)}% of registrations)` : '')
  return [
    { label: 'Registrations', value: total, colorHex: B2C_FUNNEL_RAMP[0] },
    { label: 'Activated', value: report.b2c.activatedUsers, colorHex: B2C_FUNNEL_RAMP[1], subtext: pctOfTotal(report.b2c.activatedUsers) },
    { label: 'Paid (active)', value: report.b2c.paidSubscribers, colorHex: B2C_FUNNEL_RAMP[2], subtext: pctOfTotal(report.b2c.paidSubscribers) },
  ]
}

export interface CallFunnelRow {
  calls: number
  meetings: number
  paid: number
}

export interface SendSafety {
  sent: number
  bounced: number
  complained: number
  bounceRate: number
  complaintRate: number
  bounceWarning: boolean
  complaintWarning: boolean
}

export interface GrowthDashboardReport {
  b2c: {
    totalSignups: number
    activatedUsers: number
    /** Active subscriptions only (segments base population). */
    paidSubscribers: number
    /** Stripe trials, not yet paid. */
    trialSubscribers: number
    /** paidSubscribers / confirmed registrations. */
    conversionRate: number
    /** New registrations only (profiles.created_at). New paid/activated by date is not tracked. */
    newSignups: { last24h: number; last7d: number }
  }
  /** Day 1 baseline segments (growth_dashboard_counts; same definitions as docs/growth/day1-audit.md). They overlap. */
  segments: {
    registered: number
    confirmed: number
    unconfirmed: number
    confirmedNotOnboarded: number
    resumeUploaded: number
    onboardedNoResume: number
    inactive30d: number
    abandonedCheckoutProxy: number
    activePaid: number
    trialing: number
    pastDue: number
    cancelled: number
    sponsoredSeats: number
  }
  /** Outbound funnel. Each step is counted independently, not as a cohort. */
  funnel: {
    leadsDiscovered: number
    institutionalLeads: number
    prospects: number
    /** Prospects reviewed in /admin/prospects (approved or rejected). */
    prospectsReviewed: number
    prospectsApproved: number
    outboundSent: number
    outboundDelivered: number
    replies: number
    positiveReplies: number
    outboundSignups: number
    outboundPaid: number
  }
  /** Recovery sequences, people per segment counted from their first send. */
  recoveryFunnel: {
    segment: string
    label: string
    sent: number
    delivered: number
    /** last_active_at after their first send. */
    cameBack: number
    /** Completed checkout within 30 days of their first send. */
    paid30d: number
  }[]
  /** Prospect campaigns per A/B variant: sent/delivered are emails; the rest are people
   * counted from their first send in that campaign and variant. */
  campaignVariants: {
    campaign: string
    name: string
    locked: boolean
    variant: string | null
    sent: number
    delivered: number
    replies: number
    /** Replies classed interested, role_request, pricing or assistance. */
    positiveReplies: number
    signups: number
    paid: number
  }[]
  /** Reverse-recruiting shortlists (/s/:token). Each step is its own all-time count, not a cohort. */
  reverseRecruiting: {
    built: number
    ready: number
    tooFew: number
    /** Shortlists opened at least once. */
    viewed: number
    /** Shortlists with at least one Apply click. */
    clicked: number
    /** All Apply clicks. */
    clicks: number
    /** Profiles first-touched by the shortlist page (utm_campaign reverse_recruiting). */
    signups: number
  }
  /** Public job alerts (/job-alerts). All-time counts. */
  jobAlerts: {
    pending: number
    active: number
    unsubscribed: number
    /** Alert emails sent (one tracked snapshot each). */
    alertsSent: number
    jobsSent: number
    /** Apply clicks from alert emails. */
    clicks: number
    /** Profiles linked by address after subscribing, or first-touched by utm_source job_alerts. */
    signups: number
    /** Those signups with a completed checkout after subscribing. */
    paid: number
  }
  /** Free tools (/interview-check, /job-search-check, /jd-decoder). All-time counts per tool. */
  freeTools: {
    tool: 'interview_check' | 'health_check' | 'jd_decoder'
    started: number
    completed: number
    /** Distinct emails that unlocked a full result. */
    emails: number
    marketingOptIns: number
    /** utm_source = the tool, or the same email as an unlocked run. */
    signups: number
    /** Those signups with an active subscription now. */
    paid: number
  }[]
  /** Referral program by referrer kind (user links vs ambassadors). Rejected self-referrals are
   * only counted in rejectedSelf. */
  referrals: {
    kind: 'user' | 'ambassador'
    /** Visits to /r/CODE. Anyone can trigger one, so treat it as indicative. */
    clicks: number
    signups: number
    paid: number
    cancelled: number
    rejectedSelf: number
    /** Paid 30+ days, no refund, still subscribed, reward amount set; waiting for an admin. */
    eligible: number
    approved: number
    /** growth_settings.referral_reward_amounts has an amount for this kind. */
    rewardAmountSet: boolean
  }[]
  /** B2B sales pipeline (institutional_pipeline_counts). */
  b2bPipeline: {
    byStage: Partial<Record<InstitutionalLeadStage, number>>
    lostByReason: Partial<Record<InstitutionalLostReason, number>>
    /** Leads that have ever reached proposal_sent. */
    proposalsSent: number
    /** Seats on active org accounts of won leads. */
    wonSeats: number
    realSponsorWarnLeads: number
  }
  /** Organic channels (organic_growth_counts). SEO signups include landing_path-only ones. */
  organic: {
    seoViews30d: number
    seoViewsTotal: number
    seoTopPages30d: { urlPath: string; views: number }[]
    signupsBySource: { source: 'seo' | 'qr' | 'widget'; total: number; last30d: number }[]
    /** Anyone can trigger a scan, so treat scans as indicative. */
    qrCampaigns: { campaign: string; scans: number; scans30d: number; signups: number }[]
    /** Widget signups per embedding host (utm_campaign). */
    widgetHosts: { host: string; signups: number }[]
  }
  /**
   * Completed sales calls with a person -> meeting/demo within 14 days (institutional lead
   * reached meeting or later) -> paid within 30 days (completed checkout, or lead won).
   * byObjection: a call with two objections counts in both; 'none' = no objections.
   */
  callFunnel: {
    totals: CallFunnelRow
    byRep: (CallFunnelRow & { key: string })[]
    byAudience: (CallFunnelRow & { key: string })[]
    byObjection: (CallFunnelRow & { key: string })[]
  }
  /** Free Resume Reality Check funnel (resume_check_counts). */
  resumeCheck: {
    started: number
    started30d: number
    completed: number
    failed: number
    /** Distinct emails that unlocked full results. */
    emailsCaptured: number
    marketingOptIns: number
    /** Profiles with utm_source resume_check, or a captured email. */
    signups: number
    /** Of those signups, with an active subscription now. */
    paid: number
  }
  /** Background vacancy checks (check-job-vacancies), per job from its latest check. */
  closedJobs: {
    checked: number
    /** Latest check open or likely_open. */
    open: number
    /** One generic-page closed result, waiting for a second one 20+ hours later. */
    confirming: number
    unverified: number
    /** public.job_is_closed(); hidden from feeds while hidingOn. */
    closed: number
    closedByHost: { host: string; count: number }[]
    /** Distinct users / matches pointing at a closed job, counted even with hiding off. */
    wouldHideUsers: number
    wouldHideMatches: number
    /** growth_settings.hide_closed_jobs */
    hidingOn: boolean
  }
  /** B2C subscriptions only (university licenses excluded). */
  cancellations: {
    /** Canceled or scheduled-to-cancel subscriptions by Stripe portal feedback; 'none' = no feedback given. */
    byFeedback: { feedback: string; count: number }[]
    /** By canceled_at (when cancellation was requested). canceledNoDate: canceled before the field existed. */
    churn30d: { canceled: number; ended: number; pendingPeriodEnd: number; canceledNoDate: number }
  }
  institutional: {
    activeOpportunities: number
    trialOrganizations: number
    closedAccounts: number
    /** Recommended-seat-range buckets among leads not marked dead - no dollar pipeline
     * value is computed here since no per-seat price mapping exists yet. */
    seatPipelineByPackage: { recommendedPackage: string; leadCount: number }[]
  }
  acquisition: {
    totalLeads: number
    leadsBySource: { source: string; count: number }[]
    qualifiedOrganizations: number
    /** Outbound emails handed to the provider (email_events type outbound, status not failed). */
    emailsSent: number
    /** Each of these is a subset of emailsSent. */
    emailsDelivered: number
    emailsBounced: number
    emailsComplained: number
    /** Leads the outbound script skipped because of suppression (not send failures). */
    emailsBlocked: number
    emailsByCampaign: {
      campaign: string | null
      sent: number
      delivered: number
      bounced: number
      complained: number
      blocked: number
    }[]
  }
  /** Last 7 days of sends; warning flags use the 2% bounce / 0.1% complaint limits. */
  sendSafety7d: Record<'outreach' | 'recovery', SendSafety>
  revenue: {
    mrrCents: number
    annualizedRevenueCents: number
    churnedCount: number
    churnRate: number
  }
}

export type AdminTestEmailKind =
  | 'job_match_digest'
  | 'subscription_started'
  | 'subscription_updated'
  | 'subscription_cancel_scheduled'
  | 'subscription_canceled'
  | 'system_announcement'

export interface AdminSendTestEmailPayload {
  profile_id?: string
  email?: string
  kind: AdminTestEmailKind
  job_ids?: string[]
  plan_name?: string
  next_billing_date?: string
  cancel_at_date?: string
  announcement_id?: string
}

export interface AdminSendTestEmailResult {
  success: boolean
  message_id: string | null
  error: string | null
  kind: AdminTestEmailKind
  profile_id: string
}

interface AdminUserRow {
  id: string
  email: string
  first_name: string
  last_name: string | null
  roles: string[]
}

interface ListUsersResult {
  profiles: AdminUserRow[]
  total: number
}

interface ListUsersResponse {
  data: ListUsersResult | null
  error: Error | null
}

interface SetUserRolesPayload {
  profile: {
    email: string
    first_name: string
    last_name: string | null
  }
  roles: string[]
}

type AdminEmployerRow = Pick<
  EmployerAccount,
  'id' | 'company_name' | 'work_email' | 'verification_status' | 'created_at' | 'reviewed_by' | 'reviewed_at' | 'review_reason'
>

interface ListEmployersResult {
  employers: AdminEmployerRow[]
  total: number
}

interface ReviewEmployerResult {
  employer: AdminEmployerRow
}

export interface AdminTrialGrantLeadRow {
  id: string
  organization_name: string
  category: string
  status: string
  created_at: string
}

export interface CreateTrialGrantPayload {
  organizationName: string
  institutionalLeadId?: string | null
  seatCount: number
  expiresAt: string
  featureTier: 'free' | 'core' | 'premium'
  inviteCode?: string
}

export type AdminInstitutionalLeadRow = Pick<
  InstitutionalLead,
  | 'id'
  | 'organization_name'
  | 'category'
  | 'source'
  | 'status'
  | 'opportunity_score'
  | 'decision_maker_name'
  | 'decision_maker_title'
  | 'contact_email'
  | 'campaign'
  | 'last_send_error'
  | 'created_at'
  | 'updated_at'
> & {
  // ponytail: columns from 20261211120000_b2b_pipeline.sql, not in src/types/supabase.ts until
  // `npm run db:types` runs after the push; then move them into the Pick above.
  stage: InstitutionalLeadStage
  lost_reason: InstitutionalLostReason | null
  stage_changed_at: string | null
  /** Employer-level LCA filing line from _shared/sponsor-evidence.ts; null when not a sponsor. */
  sponsor_summary: string | null
}

/** Sales pipeline order (institutional_leads.stage). */
export const INSTITUTIONAL_STAGES = [
  'new', 'researched', 'contacted', 'replied', 'meeting', 'proposal_sent', 'negotiating', 'won', 'lost',
] as const
export type InstitutionalLeadStage = (typeof INSTITUTIONAL_STAGES)[number]

export const INSTITUTIONAL_LOST_REASONS = [
  'no_budget', 'no_need', 'bad_timing', 'chose_competitor', 'no_response', 'unreachable', 'not_a_fit', 'other',
] as const
export type InstitutionalLostReason = (typeof INSTITUTIONAL_LOST_REASONS)[number]

export interface InstitutionalPipelineCounts {
  by_stage: Partial<Record<InstitutionalLeadStage, number>>
  lost_by_reason: Partial<Record<InstitutionalLostReason, number>>
  proposals_sent: number
  won_seats: number
  real_sponsor_warn_leads: number
}

export function institutionalLeadStageBadgeClass(stage: string): string {
  switch (stage) {
    case 'won':
      return 'bg-green-100 text-green-800'
    case 'lost':
      return 'bg-neutral-800 text-white'
    case 'new':
      return 'bg-yellow-100 text-yellow-800'
    default:
      return 'bg-blue-100 text-blue-800'
  }
}

interface ListInstitutionalLeadsResult {
  leads: AdminInstitutionalLeadRow[]
  total: number
}

/** _shared/reply-assist.ts ReplyExtraction. */
export interface ReplyExtraction {
  need: string | null
  roles: string[]
  locations: string[]
  timeline: string | null
  question: string | null
  sentiment: 'positive' | 'neutral' | 'negative'
}

// prospect_id (20261121130000) and the reply-handling columns (20261124130000) are typed by hand until
// src/types/supabase.ts is regenerated against a DB that has them.
export type AdminReplyEventRow = Pick<
  ReplyEvent,
  'id' | 'from_email' | 'raw_subject' | 'raw_body' | 'received_at' | 'reply_class' | 'processed' | 'institutional_lead_id'
> & {
  prospect_id: string | null
  profile_id: string | null
  audience: 'b2b' | 'b2c' | null
  extracted: ReplyExtraction | null
  /** Suggested reply for a person to review and send by hand; never sent automatically. */
  draft_response: string | null
  draft_generated_at: string | null
  next_action: string | null
  next_action_due: string | null
  handled_at: string | null
  classify_attempts: number
  last_classify_error: string | null
  needs_manual_review: boolean
  assigned_to: string | null
  owner: { first_name: string | null; last_name: string | null; email: string } | null
  institutional_leads: Pick<InstitutionalLead, 'organization_name' | 'category' | 'campaign'> | null
}

export type ReplyEventsView = 'all' | 'open' | 'overdue' | 'manual_review'

interface ListReplyEventsResult {
  replies: AdminReplyEventRow[]
  total: number
}

export type PartnerDashboardGrant = Pick<
  TrialGrant,
  'id' | 'seat_count' | 'seats_used' | 'feature_tier' | 'expires_at' | 'status' | 'invite_code'
>

export type PartnerDashboardOrgAccount = Pick<
  OrgAccount,
  'id' | 'organization_name' | 'feature_tier' | 'seat_count' | 'seats_used' | 'status' | 'subscription_id' | 'created_at'
>

export type PartnerDashboardSeatInvite = Pick<OrgSeatInvite, 'email' | 'invited_at' | 'claimed' | 'revoked_at'>

export interface PartnerDashboardResult {
  lead: Pick<
    InstitutionalLead,
    | 'id'
    | 'organization_name'
    | 'category'
    | 'status'
    | 'estimated_seats'
    | 'student_size'
    | 'contact_email'
    | 'decision_maker_name'
  >
  grants: PartnerDashboardGrant[]
  orgAccount: PartnerDashboardOrgAccount | null
  seatInvites: PartnerDashboardSeatInvite[]
}

export type RevenueRecoverySegmentKey =
  | 'abandoned_checkout'
  | 'cancelled'
  | 'heavy_free_usage'
  | 'visa_focused_no_conversion'
  | 'activated_never_paid'
  | 'onboarded_no_resume'
  | 'never_activated'
  | 'no_login_30d'

/** Mirrors _shared/recovery-sequences.ts RecoveryRunResult. */
export interface RecoveryRunResult {
  mode: 'preview' | 'send'
  candidates: number
  bySegment: Partial<Record<RevenueRecoverySegmentKey, { members: number; due: number }>>
  /** preview: everyone due now who'd pass the pre-send check (before the per-run cap); send: everyone attempted. */
  planned: { profileId: string; emailMasked: string | null; segment: RevenueRecoverySegmentKey; stage: 1 | 2; campaign: string }[]
  sent: number
  failed: number
  skipped: Record<string, number>
  stopped: Record<string, number>
}

export interface RecoveryAdminResult {
  settings: { autoSend: boolean; maxSendsPerRun: number; offerSegments: string[] }
  /** In priority order: a user in several segments gets only the first. */
  segments: { key: RevenueRecoverySegmentKey; label: string }[]
  result: RecoveryRunResult
}

/** Mirrors _shared/outreach-sequences.ts OutreachSequenceSummary. */
export interface OutreachSequenceRow {
  sequenceKey: string
  campaign: string
  kind: 'lead' | 'prospect'
  name: string
  emailMasked: string | null
  stagesSent: number
  status: 'active' | 'stopped' | 'complete'
  stopReason: string | null
  nextStage: number | null
  nextDue: string | null
  lastSentAt: string | null
}

export interface OutreachAdminResult {
  settings: { autoSend: boolean; maxPerRun: number }
  sequences: OutreachSequenceRow[]
}

export interface RecoveryTestSendResult {
  mode: 'test'
  success: boolean
  error?: string | null
  messageId?: string | null
}

export const adminAPI = {
  async setUserRoles(email: string, roles: string[]): Promise<{ data: SetUserRolesPayload | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('assign-role', {
      body: {
        email,
        roles,
      },
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as SetUserRolesPayload, error: null }
  },

  async listUsers(params: {
    search?: string
    limit?: number
    offset?: number
  }): Promise<ListUsersResponse> {
    const { data, error } = await supabase.functions.invoke('list-admin-users', {
      body: params,
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as ListUsersResult, error: null }
  },

  async listEmployers(params: {
    search?: string
    status?: string
    limit?: number
    offset?: number
  }): Promise<{ data: ListEmployersResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-list-employers', {
      body: params,
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as ListEmployersResult, error: null }
  },

  async reviewEmployer(
    employerAccountId: string,
    status: 'verified' | 'rejected' | 'suspended',
    reason?: string,
  ): Promise<{ data: ReviewEmployerResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-review-employer', {
      body: { employer_account_id: employerAccountId, status, reason },
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as ReviewEmployerResult, error: null }
  },

  async sendTestEmail(
    payload: AdminSendTestEmailPayload,
  ): Promise<{ data: AdminSendTestEmailResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-send-test-email', {
      body: payload,
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as AdminSendTestEmailResult, error: null }
  },

  async getUserLifecycleReport(): Promise<{ data: UserLifecycleReport | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-user-lifecycle-report', {
      body: {},
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as UserLifecycleReport, error: null }
  },

  async getSeoPerformanceReport(): Promise<{ data: SeoPerformanceReport | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-seo-performance-report', {
      body: {},
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as SeoPerformanceReport, error: null }
  },

  async getAcquisitionChannelReport(): Promise<{
    data: AcquisitionChannelReport | null
    error: Error | null
  }> {
    const { data, error } = await supabase.functions.invoke('admin-acquisition-channel-report', {
      body: {},
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as AcquisitionChannelReport, error: null }
  },

  async getGrowthDashboardReport(): Promise<{
    data: GrowthDashboardReport | null
    error: Error | null
  }> {
    const { data, error } = await supabase.functions.invoke('admin-growth-dashboard', {
      body: {},
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as GrowthDashboardReport, error: null }
  },

  /** LLM narration of an already-fetched growth report. Slow (one chat completion), so
   * the view loads the tiles first and fills this in separately. */
  async getGrowthSummary(report: GrowthDashboardReport): Promise<{
    summary: string | null
    error: Error | null
  }> {
    const { data, error } = await supabase.functions.invoke('admin-growth-dashboard', {
      body: { summary: true, report },
    })
    if (error) {
      return { summary: null, error }
    }
    const payload = data as { summary?: string | null; summaryError?: string }
    if (!payload?.summary) {
      return { summary: null, error: new Error(payload?.summaryError || 'No summary returned') }
    }
    return { summary: payload.summary, error: null }
  },

  async listInstitutionalLeadsForTrialGrants(): Promise<{
    data: AdminTrialGrantLeadRow[] | null
    error: Error | null
  }> {
    const { data, error } = await supabase.functions.invoke('admin-trial-grants', {
      body: { action: 'list_leads' },
    })

    if (error) {
      return { data: null, error }
    }

    return { data: (data as { leads: AdminTrialGrantLeadRow[] }).leads, error: null }
  },

  async listTrialGrants(): Promise<{ data: TrialGrant[] | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-trial-grants', {
      body: { action: 'list_grants' },
    })

    if (error) {
      return { data: null, error }
    }

    return { data: (data as { grants: TrialGrant[] }).grants, error: null }
  },

  async createTrialGrant(
    payload: CreateTrialGrantPayload,
  ): Promise<{ data: TrialGrant | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-trial-grants', {
      body: { action: 'create_grant', ...payload },
    })

    if (error) {
      return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    }

    return { data: (data as { grant: TrialGrant }).grant, error: null }
  },

  async listInstitutionalLeads(params: {
    search?: string
    source?: string
    category?: string
    stage?: InstitutionalLeadStage
    hasContact?: boolean
    sortBy?: 'created_at' | 'opportunity_score'
    sortAscending?: boolean
    limit?: number
    offset?: number
  }): Promise<{ data: ListInstitutionalLeadsResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-institutional-leads', {
      body: { action: 'list', ...params },
    })

    if (error) {
      return { data: null, error }
    }

    return { data: data as ListInstitutionalLeadsResult, error: null }
  },

  /** Records who moved the lead and when (institutional_lead_stage_events). */
  async setInstitutionalLeadStage(
    leadId: string,
    stage: InstitutionalLeadStage,
    lostReason: InstitutionalLostReason | null,
    note: string | null,
  ): Promise<{ data: AdminInstitutionalLeadRow | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-institutional-leads', {
      body: { action: 'set_stage', leadId, stage, lostReason, note },
    })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: (data as { lead: AdminInstitutionalLeadRow }).lead, error: null }
  },

  /** Bulk-license proposal HTML; refused (409) until the template's current wording is approved. */
  async getInstitutionalProposal(leadId: string): Promise<{ data: { filename: string; html: string } | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-institutional-leads', {
      body: { action: 'proposal', leadId },
    })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: data as { filename: string; html: string }, error: null }
  },

  async getInstitutionalPipelineCounts(): Promise<{ data: InstitutionalPipelineCounts | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-institutional-leads', {
      body: { action: 'pipeline_counts' },
    })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: (data as { counts: InstitutionalPipelineCounts }).counts, error: null }
  },

  /** Sets handled_at on a reply (no-op if it's already handled). */
  async markReplyHandled(replyId: string): Promise<{ data: { id: string; handled_at: string } | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-reply-events', { body: { action: 'mark_handled', replyId } })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: (data as { handled: { id: string; handled_at: string } | null }).handled, error: null }
  },

  async listReplyEvents(params: {
    view?: ReplyEventsView
    replyClass?: string
    search?: string
    limit?: number
    offset?: number
  }): Promise<{ data: ListReplyEventsResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-reply-events', {
      body: params,
    })

    if (error) {
      return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    }

    return { data: data as ListReplyEventsResult, error: null }
  },

  async getPartnerDashboard(
    leadId: string,
  ): Promise<{ data: PartnerDashboardResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-partner-dashboard', {
      body: { leadId },
    })

    if (error) {
      return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    }

    return { data: data as PartnerDashboardResult, error: null }
  },

  /** Grow an existing license; Stripe invoices the prorated difference immediately. */
  async addOrgSeats(orgAccountId: string, seats: number): Promise<{ data: { seatCount: number } | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-org-accounts', {
      body: { action: 'add_seats', orgAccountId, seats },
    })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: data as { seatCount: number }, error: null }
  },

  async createOrgAccount(payload: {
    leadId: string
    organizationName: string
    billingEmail: string
    billingName?: string
    featureTier: 'core' | 'premium'
    seatCount: number
    billingInterval: 'month' | 'year'
    discountPercent: 0 | 20 | 30
  }): Promise<{
    data: { orgAccount: PartnerDashboardOrgAccount; stripeSubscriptionId: string } | null
    error: Error | null
  }> {
    const { data, error } = await supabase.functions.invoke('admin-org-accounts', {
      body: { action: 'create_org_account', ...payload },
    })

    if (error) {
      return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    }

    return { data: data as { orgAccount: PartnerDashboardOrgAccount; stripeSubscriptionId: string }, error: null }
  },

  async importOrgSeats(
    orgAccountId: string,
    emails: string[],
  ): Promise<{
    data: { invited: number; alreadyInvited: number; emailsSent: number; seatsUsed: number; seatCount: number } | null
    error: Error | null
  }> {
    const { data, error } = await supabase.functions.invoke('admin-org-accounts', {
      body: { action: 'import_seats', orgAccountId, emails },
    })

    if (error) {
      return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    }

    return {
      data: data as { invited: number; alreadyInvited: number; emailsSent: number; seatsUsed: number; seatCount: number },
      error: null,
    }
  },

  async revokeOrgSeat(
    orgAccountId: string,
    email: string,
  ): Promise<{ data: { revoked: string; seatCount: number; seatsUsed: number } | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-org-accounts', {
      body: { action: 'revoke_seat', orgAccountId, email },
    })

    if (error) {
      return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    }

    return { data: data as { revoked: string; seatCount: number; seatsUsed: number }, error: null }
  },

  /** Who would get which recovery email next (masked emails). Reads only. */
  async previewRecovery(): Promise<{ data: RecoveryAdminResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-revenue-recovery-segments', { body: { action: 'preview' } })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: data as RecoveryAdminResult, error: null }
  },

  /** One real run, same rules and per-run cap as the daily job. */
  async sendRecoveryBatch(): Promise<{ data: RecoveryAdminResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-revenue-recovery-segments', {
      body: { action: 'send', confirmRealSend: true },
    })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: data as RecoveryAdminResult, error: null }
  },

  /** Outreach sequences: who's in which stage, next due, stopped and why. Reads only. */
  async listOutreachSequences(): Promise<{ data: OutreachAdminResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-revenue-recovery-segments', { body: { action: 'outreach' } })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: data as OutreachAdminResult, error: null }
  },

  /** One segment/stage's copy to a single test address; no member is touched. */
  async sendRecoveryTest(
    segment: RevenueRecoverySegmentKey,
    stage: 1 | 2,
    testEmailOverride: string,
  ): Promise<{ data: RecoveryTestSendResult | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-revenue-recovery-segments', {
      body: { action: 'test_send', segment, stage, testEmailOverride },
    })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: data as RecoveryTestSendResult, error: null }
  },
}

