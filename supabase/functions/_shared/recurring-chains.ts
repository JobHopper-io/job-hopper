/**
 * Self-rescheduling chains that must always have a pending or running scheduled_jobs row.
 * If one has neither, the chain died silently (the 2026-07 six-day outage) and
 * run-scheduled-jobs re-seeds it and alerts.
 *
 * Only the existence of a row matters, never how far away its run_at is: chains run at
 * very different intervals (ringcentral-sync every growth_settings.ringcentral_sync_interval_hours,
 * 72 by default), so a pending run days ahead is healthy.
 */
export const RECURRING_CHAINS = [
  'daily-job-matching', 'reconcile-subscriptions', 'recovery-sequences', 'outreach-sequences',
  'check-job-vacancies', 'ringcentral-sync', 'job-alerts-send',
] as const

/** Chains with no pending or running row, given the rows of those statuses. */
export function chainsToReseed(liveRows: readonly { function_name: string }[]): string[] {
  const live = new Set(liveRows.map((r) => r.function_name))
  return RECURRING_CHAINS.filter((f) => !live.has(f))
}
