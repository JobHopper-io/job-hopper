/**
 * One job-alerts-send run: every due active subscription (job-alerts.ts isDue) gets 3-8 new
 * jobs, or nothing when fewer qualify. growth_settings.job_alerts_auto_send off (default) =
 * preview: the plan is counted and logged, nothing is sent or written. The template must
 * be approved (approval queue) or nothing is sent. At most maxSends emails per run.
 */
import type { RankedJob } from './job-matching-algorithm.ts'
import { isDue, selectAlertJobs, type SubscriptionRow } from './job-alerts.ts'
import type { ShortlistJobSnapshot } from './prospect-shortlist.ts'

export interface JobAlertsRunDeps {
  activeSubscriptions(): Promise<SubscriptionRow[]>
  templateApproved(): Promise<boolean>
  /** Ranked candidates from the live matcher (ALERT_WINDOW_DAYS window). */
  candidates(sub: SubscriptionRow): Promise<RankedJob[]>
  latestVacancy(jobIds: string[]): Promise<Map<string, string>>
  sentJobIds(subscriptionId: string): Promise<Set<string>>
  /** Snapshot for click tracking, send, record sent jobs + last_sent_at. */
  deliver(sub: SubscriptionRow, jobs: ShortlistJobSnapshot[]): Promise<{ success: boolean; error?: string }>
}

export interface JobAlertsRunResult {
  mode: 'send' | 'preview'
  due: number
  ready: number
  tooFew: number
  sent: number
  failed: number
  /** Due and ready but over the per-run cap; they go next run. */
  deferred: number
  blockedReason: string | null
}

export async function runJobAlerts(
  opts: { autoSend: boolean; maxSends: number; now: Date },
  deps: JobAlertsRunDeps,
): Promise<JobAlertsRunResult> {
  const mode = opts.autoSend ? 'send' : 'preview'
  const due = (await deps.activeSubscriptions()).filter((s) => isDue(s, opts.now))
  const result: JobAlertsRunResult = { mode, due: due.length, ready: 0, tooFew: 0, sent: 0, failed: 0, deferred: 0, blockedReason: null }
  if (mode === 'send' && !(await deps.templateApproved())) {
    result.blockedReason = 'job alert template not approved'
    return result
  }

  for (const sub of due) {
    const candidates = await deps.candidates(sub)
    const [latest, sent] = await Promise.all([deps.latestVacancy(candidates.map((c) => c.id)), deps.sentJobIds(sub.id)])
    const jobs = selectAlertJobs(sub, candidates, latest, sent, opts.now)
    if (!jobs.length) {
      result.tooFew++
      continue
    }
    result.ready++
    if (mode === 'preview') continue
    if (result.sent + result.failed >= opts.maxSends) {
      result.deferred++
      continue
    }
    const r = await deps.deliver(sub, jobs)
    if (r.success) result.sent++
    else {
      result.failed++
      console.error('[job-alerts-send] send failed', { subscription: sub.id, error: r.error })
    }
  }
  return result
}
