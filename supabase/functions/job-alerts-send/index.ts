import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { isServiceCall } from '../_shared/cron-auth.ts'
import { sendEmail } from '../_shared/email.ts'
import { loadApprovedTemplateKeys } from '../_shared/email-template-registry.ts'
import { fetchJobRecordsForMatching } from '../_shared/fetch-jobs-for-matching.ts'
import { fetchMatchSynonymsForMatching } from '../_shared/fetch-match-synonyms.ts'
import type { JobRecord } from '../_shared/job-matching-algorithm.ts'
import {
  ALERT_LINK_TTL_DAYS,
  ALERT_WINDOW_DAYS,
  JOB_ALERT_TEMPLATE_KEY,
  renderAlertEmail,
  type SubscriptionRow,
  subscriptionToMatchingFields,
  withAlertUtm,
} from '../_shared/job-alerts.ts'
import { runJobAlerts } from '../_shared/job-alerts-send.ts'
import { configRowToOverride } from '../_shared/matching-algorithm-config-row.ts'
import { mergeConfigOverrides } from '../_shared/merge-match-config.ts'
import { configForWindow, matchingContext, matchJobsForProspect, prospectToPreferences } from '../_shared/prospect-matching.ts'
import { newShortlistToken } from '../_shared/prospect-shortlist.ts'
import { createUnsubscribeToken, getUnsubscribeUrl } from '../_shared/unsubscribe-token.ts'

// Job alerts for /job-alerts subscribers (rules in _shared/job-alerts.ts and
// job-alerts-send.ts). Invoked by run-scheduled-jobs; enqueues its own next run first (and
// is in RECURRING_CHAINS). growth_settings.job_alerts_auto_send false (default): preview only.

const LOG = '[job-alerts-send]'
const INTERVAL_HOURS = 6
const CANDIDATE_LIMIT = 60
const SUB_COLUMNS = 'id, email_normalized, role, locations, remote, experience_level, frequency, status, last_sent_at, profile_id'

const must = <T>({ data, error }: { data: T; error: { message: string } | null }, what: string): T => {
  if (error) throw new Error(`${what}: ${error.message}`)
  return data
}

serve(async (req) => {
  if (!isServiceCall(req)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { headers: { 'Content-Type': 'application/json' }, status: 401 })
  }
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')
  const db = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })

  const { error: scheduleError } = await db
    .from('scheduled_jobs')
    .insert({ function_name: 'job-alerts-send', payload: {}, run_at: new Date(Date.now() + INTERVAL_HOURS * 3_600_000).toISOString() })
  if (scheduleError && scheduleError.code !== '23505') { // 23505: next run already pending
    console.error(`${LOG} failed to enqueue next run`, { error: scheduleError.message })
  }

  try {
    const settings = must(
      await db.from('growth_settings').select('job_alerts_auto_send, job_alerts_max_per_run').eq('id', 1).maybeSingle(),
      'growth_settings',
    ) as { job_alerts_auto_send: boolean; job_alerts_max_per_run: number } | null
    const cfgRow = must(await db.from('matching_algorithm_config').select('*').eq('active', true).eq('archived', false).maybeSingle(), 'matching_algorithm_config')
    const ctx = matchingContext(cfgRow ? mergeConfigOverrides(configRowToOverride(cfgRow), null) : null, await fetchMatchSynonymsForMatching(db))
    const jobsByLevel = new Map<string, JobRecord[]>()
    const secret = Deno.env.get('UNSUBSCRIBE_EMAIL_SECRET')
    const postalAddress = Deno.env.get('OUTBOUND_POSTAL_ADDRESS')?.trim()
    const siteUrl = (Deno.env.get('SITE_URL') ?? 'http://localhost:5173').replace(/\/+$/, '')
    const now = new Date()

    const result = await runJobAlerts(
      { autoSend: settings?.job_alerts_auto_send ?? false, maxSends: settings?.job_alerts_max_per_run ?? 100, now },
      {
        async activeSubscriptions() {
          return must(await db.from('job_alert_subscriptions').select(SUB_COLUMNS).eq('status', 'active'), 'job_alert_subscriptions') as SubscriptionRow[]
        },
        async templateApproved() {
          return (await loadApprovedTemplateKeys(db)).has(JOB_ALERT_TEMPLATE_KEY)
        },
        async candidates(sub) {
          const fields = subscriptionToMatchingFields(sub)
          const adapted = prospectToPreferences(fields)
          if (!adapted.ok) return []
          if (!jobsByLevel.has(sub.experience_level)) {
            jobsByLevel.set(sub.experience_level, await fetchJobRecordsForMatching(db, adapted.prefs, configForWindow(ctx, ALERT_WINDOW_DAYS)))
          }
          const m = matchJobsForProspect(fields, jobsByLevel.get(sub.experience_level) ?? [], ctx, { windowDays: ALERT_WINDOW_DAYS, limit: CANDIDATE_LIMIT })
          return m.status === 'matched' ? m.candidates : []
        },
        async latestVacancy(jobIds) {
          const latest = new Map<string, string>()
          for (let i = 0; i < jobIds.length; i += 200) {
            const rows = must(
              await db.from('job_vacancy_checks').select('job_id, status, checked_at').in('job_id', jobIds.slice(i, i + 200)).order('checked_at', { ascending: false }),
              'job_vacancy_checks',
            ) as { job_id: string; status: string }[]
            for (const r of rows) if (!latest.has(r.job_id)) latest.set(r.job_id, r.status)
          }
          return latest
        },
        async sentJobIds(subscriptionId) {
          const rows = must(await db.from('job_alert_sent_jobs').select('job_id').eq('subscription_id', subscriptionId), 'job_alert_sent_jobs') as { job_id: string }[]
          return new Set(rows.map((r) => r.job_id))
        },
        async deliver(sub, jobs) {
          if (!secret || !supabaseUrl || !postalAddress) {
            return { success: false, error: 'UNSUBSCRIBE_EMAIL_SECRET, SUPABASE_URL and OUTBOUND_POSTAL_ADDRESS must be set' }
          }
          const token = newShortlistToken()
          const shortlist = must(
            await db.from('prospect_shortlists').insert({
              job_alert_subscription_id: sub.id,
              token,
              jobs,
              status: 'ready',
              expires_at: new Date(now.getTime() + ALERT_LINK_TTL_DAYS * 86_400_000).toISOString(),
            }).select('id').single(),
            'prospect_shortlists',
          ) as { id: string }
          const unsubToken = await createUnsubscribeToken({ email: sub.email_normalized, profileId: sub.profile_id, scope: 'marketing' }, secret)
          const campaign = `job_alert_${sub.frequency}`
          const clickBase = `${supabaseUrl}/functions/v1/shortlist/click`
          const email = renderAlertEmail({
            role: sub.role,
            frequency: sub.frequency,
            jobs: jobs.map((j) => ({ title: j.title, company: j.company, location: j.location, clickUrl: `${clickBase}?${new URLSearchParams({ token, job: j.job_id })}` })),
            manageUrl: withAlertUtm(`${siteUrl}/job-alerts/manage?token=${encodeURIComponent(unsubToken)}`, campaign),
            ctaUrl: withAlertUtm(`${siteUrl}/resume-check`, campaign),
            unsubscribeUrl: getUnsubscribeUrl(`${supabaseUrl}/functions/v1`, unsubToken),
            postalAddress,
          })
          const sent = await sendEmail({
            kind: 'marketing',
            unsubscribeUrl: getUnsubscribeUrl(`${supabaseUrl}/functions/v1`, unsubToken),
            to: sub.email_normalized,
            ...email,
            category: 'job_alert',
            eventType: 'job_alert',
            templateKey: JOB_ALERT_TEMPLATE_KEY,
            campaign,
            profileId: sub.profile_id,
            supabase: db,
          })
          if (!sent.success) {
            await db.from('prospect_shortlists').delete().eq('id', shortlist.id)
            return { success: false, error: sent.error ?? 'send failed' }
          }
          const sentAt = new Date().toISOString()
          const { error: jobsError } = await db.from('job_alert_sent_jobs').insert(
            jobs.map((j) => ({ subscription_id: sub.id, job_id: j.job_id, shortlist_id: shortlist.id, sent_at: sentAt })),
          )
          const { error: subError } = await db.from('job_alert_subscriptions').update({ last_sent_at: sentAt, updated_at: sentAt }).eq('id', sub.id)
          if (jobsError || subError) console.error(`${LOG} sent, but not recorded`, { subscription: sub.id, error: (jobsError ?? subError)?.message })
          return { success: true }
        },
      },
    )
    console.log(`${LOG} ${result.mode}`, result)
    return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' }, status: 200 })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`${LOG} run failed`, { error: message })
    return new Response(JSON.stringify({ error: message }), { headers: { 'Content-Type': 'application/json' }, status: 500 })
  }
})
