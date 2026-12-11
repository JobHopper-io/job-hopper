// Admin-only aggregate report for the COO Growth Command Center (/admin/growth-dashboard).
// Every number here is a real query against real tables - metrics with no backing data
// source (visitors, reply rate, calls booked, bulk-license/recovered revenue) are static
// "not tracked" markers, not fabricated. B2C reuses the exact lifecycle categorization
// used by admin-user-lifecycle-report (same shared categorizer) so this doesn't drift
// from that page's numbers.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { categorizeUserLifecycle, subscriptionFlagsFromStatuses } from '../_shared/user-lifecycle-category.ts'
import { callChatCompletion } from '../_shared/llm.ts'
import { type OutboundEventRow, sendSafety, summarizeOutboundEmails } from '../_shared/outbound-email-stats.ts'
import { GROWTH_SUMMARY_SYSTEM, growthSummaryUserMessage } from '../_shared/growth-summary-prompt.ts'
import { RECOVERY_SEGMENT_PRIORITY, SEGMENT_LABELS } from '../_shared/revenue-recovery-segments.ts'
import { campaignByKey, campaignKeyForSegment, PROSPECT_CAMPAIGNS, VARIANTS } from '../_shared/campaigns.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const PAGE_SIZE = 1000
const MAX_ROWS = 20000

// Same threshold judgment call the plan left open ("or whatever threshold is meaningful").
const QUALIFIED_OPPORTUNITY_SCORE = 50

/** public.growth_dashboard_counts() (migration 20261121140000). */
interface GrowthDashboardCounts {
  segments: {
    registered: number
    registered_confirmed: number
    incomplete_unconfirmed_email: number
    incomplete_not_onboarded: number
    resume_uploaded: number
    onboarded_no_resume: number
    inactive_30d: number
    abandoned_checkout_proxy: number
    active_paid: number
    trialing_unpaid: number
    past_due: number
    cancelled: number
    sponsored_seat_holders: number
  }
  funnel: {
    prospects: number
    replies: number
    positive_replies: number
    outbound_signups: number
    outbound_paid: number
  }
}

/** public.cancellation_dashboard_counts() (migration 20261123120000). */
interface CancellationDashboardCounts {
  by_feedback: Record<string, number>
  churn_30d: { canceled: number; ended: number; pending_period_end: number; canceled_no_date: number }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 405,
    })
  }

  // Summary mode: the client sends back the report it already fetched and we only run
  // the LLM over it - no point re-querying six tables just to narrate numbers the
  // caller already has. Admin-only page, numbers shown right next to the summary, so
  // trusting the echoed payload here is fine.
  // ponytail: client-echoed report; move the aggregation into _shared and recompute
  // server-side if this summary ever needs to stand alone from the dashboard.
  let summaryRequest: { summary?: boolean; report?: unknown } = {}
  try {
    summaryRequest = await req.json()
  } catch {
    summaryRequest = {}
  }
  const wantSummary = summaryRequest.summary === true && summaryRequest.report != null

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Server misconfiguration' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return new Response(JSON.stringify({ error: 'No authorization header' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 401,
    })
  }

  // apikey uses the service-role key (not anon) so the PostgREST `current_user_has_role`
  // RPC calls succeed; Authorization still forwards the caller's own JWT, so auth.uid()
  // inside that function resolves to the caller, not an elevated identity.
  const supabaseUserClient = createClient(supabaseUrl, serviceRoleKey, {
    global: { headers: { Authorization: authHeader } },
  })

  const {
    data: { user },
  } = await supabaseUserClient.auth.getUser()

  if (!user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 401,
    })
  }

  const [{ data: isAdmin, error: adminCheckError }, { data: isSuperAdmin, error: superAdminError }] =
    await Promise.all([
      supabaseUserClient.rpc('current_user_has_role', { role_name: 'admin' }),
      supabaseUserClient.rpc('current_user_has_role', { role_name: 'super_admin' }),
    ])

  if (adminCheckError || superAdminError) {
    console.error('admin-growth-dashboard: role check failed', adminCheckError ?? superAdminError)
    return new Response(JSON.stringify({ error: 'Failed to verify admin status' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    })
  }

  if (!isAdmin && !isSuperAdmin) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 403,
    })
  }

  if (wantSummary) {
    const chatResult = await callChatCompletion(
      [
        { role: 'system', content: GROWTH_SUMMARY_SYSTEM },
        { role: 'user', content: growthSummaryUserMessage(summaryRequest.report) },
      ],
      // Falls back to LLM_MODEL_WHY_FIT (not a hardcoded default) like every other
      // LLM function here - production's configured provider doesn't necessarily serve
      // a model literally named 'gpt-4o-mini'. Set LLM_MODEL_GROWTH_SUMMARY explicitly
      // only to point this at a different model than why-fit.
      {
        model:
          Deno.env.get('LLM_MODEL_GROWTH_SUMMARY') || Deno.env.get('LLM_MODEL_WHY_FIT') || 'gpt-4o-mini',
        timeoutMs: 30_000,
      },
    )
    return new Response(
      JSON.stringify(
        chatResult.ok
          ? { summary: chatResult.content }
          : { summary: null, summaryError: chatResult.error },
      ),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 },
    )
  }

  const supabaseAdminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  type FetchFilter = { column: string; op: 'eq'; value: string } | { column: string; op: 'in'; values: string[] }

  /** Paginate through a table with `.select(columns)`, up to MAX_ROWS, collecting all pages. */
  async function fetchAll<T>(table: string, columns: string, filter?: FetchFilter): Promise<T[]> {
    const all: T[] = []
    let offset = 0
    while (all.length < MAX_ROWS) {
      const remaining = MAX_ROWS - all.length
      const take = Math.min(PAGE_SIZE, remaining)
      let query = supabaseAdminClient.from(table).select(columns)
      if (filter?.op === 'eq') query = query.eq(filter.column, filter.value)
      else if (filter?.op === 'in') query = query.in(filter.column, filter.values)
      const { data: page, error: pageError } = await query.range(offset, offset + take - 1)
      if (pageError) {
        throw new Error(`Failed to load ${table}: ${pageError.message}`)
      }
      if (!page || page.length === 0) break
      all.push(...(page as T[]))
      offset += page.length
      if (page.length < take) break
    }
    return all
  }

  try {
    // --- B2C (from profiles + subscriptions, same tables/logic as admin-user-lifecycle-report) ---
    const profiles = await fetchAll<{
      id: string
      onboarding_completed: boolean | null
      referred_by_institutional_lead_id: string | null
      created_at: string | null
    }>('profiles', 'id, onboarding_completed, referred_by_institutional_lead_id, created_at')

    const subscriptions = await fetchAll<{ profile_id: string; status: string }>(
      'subscriptions',
      'profile_id, status',
    )

    const statusesByProfile = new Map<string, string[]>()
    for (const sub of subscriptions) {
      const list = statusesByProfile.get(sub.profile_id)
      if (list) list.push(sub.status)
      else statusesByProfile.set(sub.profile_id, [sub.status])
    }

    let activatedUsers = 0
    let churnedCount = 0
    let closedInstitutionalAccounts = 0

    // New-registration deltas. profiles.created_at is the only per-user timestamp we
    // have - there is no activation timestamp and subscriptions has no created_at, so
    // "new activations" / "new paid users" per day are NOT derivable here (see the
    // KNOWN DATA GAPS list in growth-summary-prompt.ts).
    const nowMs = Date.now()
    const DAY_MS = 86_400_000
    let newSignups24h = 0
    let newSignups7d = 0

    for (const profile of profiles) {
      const flags = subscriptionFlagsFromStatuses(
        statusesByProfile.get(profile.id) ?? [],
        profile.onboarding_completed,
      )
      const category = categorizeUserLifecycle(flags)

      if (category !== 'incomplete_onboarding') activatedUsers += 1
      if (category === 'active_subscription' && profile.referred_by_institutional_lead_id) {
        closedInstitutionalAccounts += 1
      }
      if (category === 'churned') churnedCount += 1

      if (profile.created_at) {
        const ageMs = nowMs - new Date(profile.created_at).getTime()
        if (ageMs >= 0 && ageMs <= DAY_MS) newSignups24h += 1
        if (ageMs >= 0 && ageMs <= 7 * DAY_MS) newSignups7d += 1
      }
    }

    const totalSignups = profiles.length

    // --- Institutional (institutional_leads + trial_grants) ---
    const leads = await fetchAll<{
      status: string
      source: string
      opportunity_score: number | null
      recommended_package: string | null
    }>('institutional_leads', 'status, source, opportunity_score, recommended_package')

    const leadsBySourceMap = new Map<string, number>()
    let activeOpportunities = 0
    let qualifiedOrganizations = 0
    const seatPackageMap = new Map<string, number>()

    // "Active" excludes both a manually-closed-out lead (dead) and one whose contact
    // email hard-bounced (bounced) - outbound-live-send.mjs only ever queries
    // status = 'new', so a bounced lead is never recontacted and isn't a live opportunity.
    for (const lead of leads) {
      leadsBySourceMap.set(lead.source, (leadsBySourceMap.get(lead.source) ?? 0) + 1)
      if (lead.status !== 'dead' && lead.status !== 'bounced') {
        activeOpportunities += 1
        if (lead.recommended_package) {
          seatPackageMap.set(lead.recommended_package, (seatPackageMap.get(lead.recommended_package) ?? 0) + 1)
        }
      }
      if ((lead.opportunity_score ?? 0) >= QUALIFIED_OPPORTUNITY_SCORE) qualifiedOrganizations += 1
    }

    // Outbound sends come from the email_events send log (growth step 3), not from
    // institutional_leads.status = 'contacted', which only remembers the latest attempt.
    const outbound = summarizeOutboundEmails(
      await fetchAll<OutboundEventRow>('email_events', 'campaign, status, delivered_at, bounced_at, complained_at, blocked_reason:payload->>blocked_reason', {
        column: 'type',
        op: 'eq',
        value: 'outbound',
      }),
    )

    // Sender safety: 7-day bounce / complaint rates for outreach (type 'outbound') and
    // recovery. Exact counts (head queries), so no row cap; sent = not 'failed', as above.
    const since7d = new Date(nowMs - 7 * DAY_MS).toISOString()
    const countSends = async (type: string, column?: 'bounced_at' | 'complained_at') => {
      let q = supabaseAdminClient.from('email_events').select('id', { count: 'exact', head: true })
        .eq('type', type).neq('status', 'failed').gte('sent_at', since7d)
      if (column) q = q.not(column, 'is', null)
      const { count, error } = await q
      if (error) throw new Error(`Failed to count ${type} email_events: ${error.message}`)
      return count ?? 0
    }
    const safetyFor = async (type: string) => {
      const [sent, bounced, complained] = await Promise.all([countSends(type), countSends(type, 'bounced_at'), countSends(type, 'complained_at')])
      return sendSafety(sent, bounced, complained)
    }
    const [outreachSafety, recoverySafety] = await Promise.all([safetyFor('outbound'), safetyFor('recovery')])

    // Segments + funnel counts: one SQL function on the docs/growth/day1-audit.md base
    // population (excludes partner staff, license billing contacts, admins and
    // university-license subscriptions). It reads auth.users, hence an RPC.
    const { data: countsData, error: countsError } = await supabaseAdminClient.rpc('growth_dashboard_counts')
    if (countsError) throw new Error(`Failed to load growth_dashboard_counts: ${countsError.message}`)
    const counts = countsData as GrowthDashboardCounts

    const { data: cancellationData, error: cancellationError } = await supabaseAdminClient.rpc('cancellation_dashboard_counts')
    if (cancellationError) throw new Error(`Failed to load cancellation_dashboard_counts: ${cancellationError.message}`)
    const cancellation = cancellationData as CancellationDashboardCounts

    // Recovery sequences, people per segment from their first send (migration 20261124120100).
    const { data: recoveryData, error: recoveryError } = await supabaseAdminClient.rpc('recovery_funnel_counts')
    if (recoveryError) throw new Error(`Failed to load recovery_funnel_counts: ${recoveryError.message}`)
    const recoveryCounts = (recoveryData ?? {}) as Record<string, { sent: number; delivered: number; came_back: number; paid_30d: number }>
    const recoveryFunnel = RECOVERY_SEGMENT_PRIORITY.map((segment) => {
      const c = recoveryCounts[segment]
      // User campaigns are labels on existing segments (campaigns.ts), e.g. Welcome Back.
      const campaign = campaignByKey(campaignKeyForSegment(segment))
      return {
        segment,
        label: campaign ? `${SEGMENT_LABELS[segment]} (${campaign.name})` : SEGMENT_LABELS[segment],
        sent: c?.sent ?? 0,
        delivered: c?.delivered ?? 0,
        cameBack: c?.came_back ?? 0,
        paid30d: c?.paid_30d ?? 0,
      }
    })

    // Prospect campaigns per A/B variant (migration 20261201120000). Every prospect
    // campaign gets both variant rows (zeros until it sends); tags not in campaigns.ts
    // (older outreach) are listed as they are. No winner is picked here.
    const { data: cvData, error: cvError } = await supabaseAdminClient.rpc('campaign_variant_funnel')
    if (cvError) throw new Error(`Failed to load campaign_variant_funnel: ${cvError.message}`)
    type VariantCounts = { campaign: string; variant: string | null; sent: number; delivered: number; replies: number; positive_replies: number; signups: number; paid: number }
    const cvRows = (cvData ?? []) as VariantCounts[]
    const cvKey = (campaign: string, variant: string | null) => `${campaign}|${variant ?? ''}`
    const cvByKey = new Map(cvRows.map((r) => [cvKey(r.campaign, r.variant), r]))
    const campaignVariants = [
      ...PROSPECT_CAMPAIGNS.flatMap((c) => VARIANTS.map((v) => ({ campaign: c.key, name: c.name, locked: c.locked, variant: v as string | null }))),
      ...cvRows.filter((r) => !PROSPECT_CAMPAIGNS.some((c) => c.key === r.campaign)).map((r) => ({ campaign: r.campaign, name: r.campaign, locked: false, variant: r.variant })),
    ].map((row) => {
      const c = cvByKey.get(cvKey(row.campaign, row.variant))
      return {
        ...row,
        sent: c?.sent ?? 0,
        delivered: c?.delivered ?? 0,
        replies: c?.replies ?? 0,
        positiveReplies: c?.positive_replies ?? 0,
        signups: c?.signups ?? 0,
        paid: c?.paid ?? 0,
      }
    })

    // Reverse recruiting shortlists (migration 20261125120000): all-time counts per step.
    const { data: rrData, error: rrError } = await supabaseAdminClient.rpc('reverse_recruiting_funnel')
    if (rrError) throw new Error(`Failed to load reverse_recruiting_funnel: ${rrError.message}`)
    const rr = (rrData ?? {}) as Partial<Record<'built' | 'ready' | 'too_few' | 'viewed' | 'clicked' | 'clicks' | 'signups', number>>

    // Job alerts (migration 20261215120100): subscribers by status, sends, clicks, signups, paid.
    const { data: jaData, error: jaError } = await supabaseAdminClient.rpc('job_alert_dashboard_counts')
    if (jaError) throw new Error(`Failed to load job_alert_dashboard_counts: ${jaError.message}`)
    const ja = (jaData ?? {}) as Partial<Record<'pending' | 'active' | 'unsubscribed' | 'alerts_sent' | 'jobs_sent' | 'clicks' | 'signups' | 'paid', number>>

    // Free tools (migration 20261216120000): per-tool funnel.
    const { data: ftData, error: ftError } = await supabaseAdminClient.rpc('free_tool_counts')
    if (ftError) throw new Error(`Failed to load free_tool_counts: ${ftError.message}`)
    type FreeToolCounts = { started: number; completed: number; emails: number; marketing_opt_ins: number; signups: number; paid: number }
    const ftCounts = (ftData ?? {}) as Partial<Record<string, FreeToolCounts>>
    const freeTools = (['interview_check', 'health_check', 'jd_decoder'] as const).map((tool) => {
      const c = ftCounts[tool]
      return {
        tool,
        started: c?.started ?? 0,
        completed: c?.completed ?? 0,
        emails: c?.emails ?? 0,
        marketingOptIns: c?.marketing_opt_ins ?? 0,
        signups: c?.signups ?? 0,
        paid: c?.paid ?? 0,
      }
    })

    // Referrals (migration 20261210120000), by referrer kind; refreshes the 30-day rule first.
    const { data: refData, error: refError } = await supabaseAdminClient.rpc('referral_dashboard_counts')
    if (refError) throw new Error(`Failed to load referral_dashboard_counts: ${refError.message}`)
    type ReferralCounts = {
      clicks: number; signups: number; paid: number; cancelled: number; rejected_self: number
      eligible: number; approved: number; reward_amount_set: boolean
    }
    const referralCounts = (refData ?? {}) as Partial<Record<'user' | 'ambassador', ReferralCounts>>
    const referrals = (['user', 'ambassador'] as const).map((kind) => {
      const r = referralCounts[kind]
      return {
        kind,
        clicks: r?.clicks ?? 0,
        signups: r?.signups ?? 0,
        paid: r?.paid ?? 0,
        cancelled: r?.cancelled ?? 0,
        rejectedSelf: r?.rejected_self ?? 0,
        eligible: r?.eligible ?? 0,
        approved: r?.approved ?? 0,
        rewardAmountSet: r?.reward_amount_set ?? false,
      }
    })

    // B2B sales pipeline (migration 20261211120000): leads per stage, proposals sent, won seats.
    const { data: b2bData, error: b2bError } = await supabaseAdminClient.rpc('institutional_pipeline_counts')
    if (b2bError) throw new Error(`Failed to load institutional_pipeline_counts: ${b2bError.message}`)
    const b2b = (b2bData ?? {}) as Partial<{
      by_stage: Record<string, number>; lost_by_reason: Record<string, number>
      proposals_sent: number; won_seats: number; real_sponsor_warn_leads: number
    }>

    // Organic channels (migration 20261213120000): SEO page views, signups by utm_source, QR scans.
    const { data: orgData, error: orgError } = await supabaseAdminClient.rpc('organic_growth_counts')
    if (orgError) throw new Error(`Failed to load organic_growth_counts: ${orgError.message}`)
    const org = (orgData ?? {}) as Partial<{
      seo_views_30d: number; seo_views_total: number
      seo_top_pages_30d: { url_path: string; views: number }[]
      signups_by_source: Record<string, { total: number; last_30d: number }>
      qr_campaigns: { campaign: string; scans: number; scans_30d: number; signups: number }[]
      widget_hosts: { host: string; signups: number }[]
    }>

    // Closed-job checks (migration 20261130120000); counted whether hide_closed_jobs is on or not.
    // Free Resume Reality Check funnel (migration 20261214140000).
    const { data: rcData, error: rcError } = await supabaseAdminClient.rpc('resume_check_counts')
    if (rcError) throw new Error(`Failed to load resume_check_counts: ${rcError.message}`)
    const rc = (rcData ?? {}) as Partial<{
      started: number; completed: number; failed: number; emails_captured: number
      marketing_opt_ins: number; signups: number; paid: number; started_30d: number
    }>

    const { data: cjData, error: cjError } = await supabaseAdminClient.rpc('closed_jobs_report')
    if (cjError) throw new Error(`Failed to load closed_jobs_report: ${cjError.message}`)
    const cj = (cjData ?? {}) as Partial<{
      checked: number; open: number; confirming: number; unverified: number; closed: number
      closed_by_host: Record<string, number>; would_hide_users: number; would_hide_matches: number; hide_closed_jobs: boolean
    }>

    // Sales calls (migration 20261218130000): completed calls -> meeting in 14 days -> paid in 30 days.
    const { data: callData, error: callError } = await supabaseAdminClient.rpc('call_funnel_counts')
    if (callError) throw new Error(`Failed to load call_funnel_counts: ${callError.message}`)
    type CallFunnelRow = { key: string; calls: number; meetings: number; paid: number }
    const callFunnel = (callData ?? {}) as Partial<{
      totals: { calls: number; meetings: number; paid: number }
      by_rep: CallFunnelRow[]; by_audience: CallFunnelRow[]; by_objection: CallFunnelRow[]
    }>

    // Prospect review queue (/admin/prospects): reviewed = approved or rejected.
    const [{ count: prospectsReviewed, error: reviewedError }, { count: prospectsApproved, error: approvedError }] = await Promise.all([
      supabaseAdminClient.from('prospects').select('id', { count: 'exact', head: true }).neq('review_status', 'pending'),
      supabaseAdminClient.from('prospects').select('id', { count: 'exact', head: true }).eq('review_status', 'approved'),
    ])
    if (reviewedError || approvedError) {
      throw new Error(`Failed to count reviewed prospects: ${(reviewedError ?? approvedError)!.message}`)
    }

    const nowIso = new Date().toISOString()
    const trialGrants = await fetchAll<{ status: string; expires_at: string }>(
      'trial_grants',
      'status, expires_at',
    )
    const trialOrganizations = trialGrants.filter((g) => g.status === 'active' && g.expires_at > nowIso).length

    // --- Revenue (subscriptions + subscription_product + products; Stripe is the source of truth) ---
    const activeSubRows = await fetchAll<{ id: string }>('subscriptions', 'id', {
      column: 'status',
      op: 'eq',
      value: 'active',
    })

    let mrrCents = 0
    if (activeSubRows.length > 0) {
      const subProductRows = await fetchAll<{ product_id: string }>('subscription_product', 'product_id', {
        column: 'subscription_id',
        op: 'in',
        values: activeSubRows.map((s) => s.id),
      })
      if (subProductRows.length > 0) {
        const productIds = Array.from(new Set(subProductRows.map((r) => r.product_id)))
        const products = await fetchAll<{ id: string; price_cents: number }>('products', 'id, price_cents', {
          column: 'id',
          op: 'in',
          values: productIds,
        })
        const priceById = new Map(products.map((p) => [p.id, p.price_cents]))
        for (const row of subProductRows) {
          mrrCents += priceById.get(row.product_id) ?? 0
        }
      }
    }

    return new Response(
      JSON.stringify({
        b2c: {
          totalSignups,
          activatedUsers,
          // Active subscriptions only; trials are separate (no payment yet).
          paidSubscribers: counts.segments.active_paid,
          trialSubscribers: counts.segments.trialing_unpaid,
          conversionRate: counts.segments.registered_confirmed > 0
            ? counts.segments.active_paid / counts.segments.registered_confirmed
            : 0,
          newSignups: { last24h: newSignups24h, last7d: newSignups7d },
        },
        segments: {
          registered: counts.segments.registered,
          confirmed: counts.segments.registered_confirmed,
          unconfirmed: counts.segments.incomplete_unconfirmed_email,
          confirmedNotOnboarded: counts.segments.incomplete_not_onboarded,
          resumeUploaded: counts.segments.resume_uploaded,
          onboardedNoResume: counts.segments.onboarded_no_resume,
          inactive30d: counts.segments.inactive_30d,
          abandonedCheckoutProxy: counts.segments.abandoned_checkout_proxy,
          activePaid: counts.segments.active_paid,
          trialing: counts.segments.trialing_unpaid,
          pastDue: counts.segments.past_due,
          cancelled: counts.segments.cancelled,
          sponsoredSeats: counts.segments.sponsored_seat_holders,
        },
        funnel: {
          leadsDiscovered: leads.length + counts.funnel.prospects,
          institutionalLeads: leads.length,
          prospects: counts.funnel.prospects,
          prospectsReviewed: prospectsReviewed ?? 0,
          prospectsApproved: prospectsApproved ?? 0,
          outboundSent: outbound.totals.sent,
          outboundDelivered: outbound.totals.delivered,
          replies: counts.funnel.replies,
          positiveReplies: counts.funnel.positive_replies,
          outboundSignups: counts.funnel.outbound_signups,
          outboundPaid: counts.funnel.outbound_paid,
        },
        recoveryFunnel,
        campaignVariants,
        reverseRecruiting: {
          built: rr.built ?? 0,
          ready: rr.ready ?? 0,
          tooFew: rr.too_few ?? 0,
          viewed: rr.viewed ?? 0,
          clicked: rr.clicked ?? 0,
          clicks: rr.clicks ?? 0,
          signups: rr.signups ?? 0,
        },
        jobAlerts: {
          pending: ja.pending ?? 0,
          active: ja.active ?? 0,
          unsubscribed: ja.unsubscribed ?? 0,
          alertsSent: ja.alerts_sent ?? 0,
          jobsSent: ja.jobs_sent ?? 0,
          clicks: ja.clicks ?? 0,
          signups: ja.signups ?? 0,
          paid: ja.paid ?? 0,
        },
        freeTools,
        referrals,
        b2bPipeline: {
          byStage: b2b.by_stage ?? {},
          lostByReason: b2b.lost_by_reason ?? {},
          proposalsSent: b2b.proposals_sent ?? 0,
          wonSeats: b2b.won_seats ?? 0,
          realSponsorWarnLeads: b2b.real_sponsor_warn_leads ?? 0,
        },
        organic: {
          seoViews30d: org.seo_views_30d ?? 0,
          seoViewsTotal: org.seo_views_total ?? 0,
          seoTopPages30d: (org.seo_top_pages_30d ?? []).map((p) => ({ urlPath: p.url_path, views: p.views })),
          signupsBySource: (['seo', 'qr', 'widget'] as const).map((source) => ({
            source,
            total: org.signups_by_source?.[source]?.total ?? 0,
            last30d: org.signups_by_source?.[source]?.last_30d ?? 0,
          })),
          qrCampaigns: (org.qr_campaigns ?? []).map((c) => ({
            campaign: c.campaign, scans: c.scans, scans30d: c.scans_30d, signups: c.signups,
          })),
          widgetHosts: org.widget_hosts ?? [],
        },
        callFunnel: {
          totals: callFunnel.totals ?? { calls: 0, meetings: 0, paid: 0 },
          byRep: callFunnel.by_rep ?? [],
          byAudience: callFunnel.by_audience ?? [],
          byObjection: callFunnel.by_objection ?? [],
        },
        resumeCheck: {
          started: rc.started ?? 0,
          started30d: rc.started_30d ?? 0,
          completed: rc.completed ?? 0,
          failed: rc.failed ?? 0,
          emailsCaptured: rc.emails_captured ?? 0,
          marketingOptIns: rc.marketing_opt_ins ?? 0,
          signups: rc.signups ?? 0,
          paid: rc.paid ?? 0,
        },
        closedJobs: {
          checked: cj.checked ?? 0,
          open: cj.open ?? 0,
          confirming: cj.confirming ?? 0,
          unverified: cj.unverified ?? 0,
          closed: cj.closed ?? 0,
          closedByHost: Object.entries(cj.closed_by_host ?? {})
            .map(([host, count]) => ({ host, count }))
            .sort((a, b) => b.count - a.count),
          wouldHideUsers: cj.would_hide_users ?? 0,
          wouldHideMatches: cj.would_hide_matches ?? 0,
          hidingOn: cj.hide_closed_jobs ?? false,
        },
        cancellations: {
          // Portal feedback per canceled / scheduled-to-cancel B2C subscription; 'none' = no feedback.
          byFeedback: Object.entries(cancellation.by_feedback)
            .map(([feedback, count]) => ({ feedback, count }))
            .sort((a, b) => b.count - a.count),
          churn30d: {
            canceled: cancellation.churn_30d.canceled,
            ended: cancellation.churn_30d.ended,
            pendingPeriodEnd: cancellation.churn_30d.pending_period_end,
            canceledNoDate: cancellation.churn_30d.canceled_no_date,
          },
        },
        institutional: {
          activeOpportunities,
          trialOrganizations,
          closedAccounts: closedInstitutionalAccounts,
          seatPipelineByPackage: Array.from(seatPackageMap.entries())
            .map(([recommendedPackage, leadCount]) => ({ recommendedPackage, leadCount }))
            .sort((a, b) => b.leadCount - a.leadCount),
        },
        acquisition: {
          totalLeads: leads.length,
          leadsBySource: Array.from(leadsBySourceMap.entries())
            .map(([source, count]) => ({ source, count }))
            .sort((a, b) => b.count - a.count),
          qualifiedOrganizations,
          emailsSent: outbound.totals.sent,
          emailsDelivered: outbound.totals.delivered,
          emailsBounced: outbound.totals.bounced,
          emailsComplained: outbound.totals.complained,
          emailsBlocked: outbound.totals.blocked,
          emailsByCampaign: outbound.byCampaign,
        },
        sendSafety7d: { outreach: outreachSafety, recovery: recoverySafety },
        revenue: {
          mrrCents,
          annualizedRevenueCents: mrrCents * 12,
          churnedCount,
          churnRate: totalSignups > 0 ? churnedCount / totalSignups : 0,
        },
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      },
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    console.error('admin-growth-dashboard', error)
    return new Response(JSON.stringify({ error: message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    })
  }
})
