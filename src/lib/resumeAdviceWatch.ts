// Watching a resume advice generation until it ends. No runtime imports, so
// scripts/resume-advice-watch.test.mjs can load it with plain Node (types are stripped).
import type { ResumeProduct } from '@/types/database'

const ADVICE_POLL_START_MS = 3000
const ADVICE_POLL_MAX_MS = 15000
/** After this long a pending row is reported as slow (still watched). */
export const ADVICE_SLOW_AFTER_MS = 2 * 60 * 1000

export function isTerminalAdviceStatus(status: ResumeProduct['status'] | undefined): boolean {
  return status === 'complete' || status === 'failed' || status === 'cancelled'
}

/** Text shown when a generation failed. Every failure refunds the credit it used. */
export function adviceFailureText(row: ResumeProduct | null | undefined): string {
  const reason = row?.error_message?.trim() || 'Resume advice could not be generated.'
  return /credit was returned/i.test(reason)
    ? reason
    : `${reason} No credit was used, so you can try again.`
}

/**
 * Watches a match's resume advice row until it is complete, failed or cancelled. No deadline:
 * the server always ends a row (a stuck one is failed and refunded by the run-scheduled-jobs
 * sweeper), so the page keeps watching while it's open, backing off from 3s to 15s. Opening
 * the page again resumes the watch. Returns the terminal row, or null if cancelled.
 */
export async function watchAdviceUntilTerminal(
  matchId: string,
  opts: {
    isCancelled: () => boolean
    onUpdate?: (row: ResumeProduct | null) => void
    onSlow?: () => void
    /** Reads the row; resumeProductsAPI.getTailoringPurchaseForMatch in the app. */
    load: (matchId: string) => Promise<{ data: ResumeProduct | null; error: Error | null }>
    sleep?: (ms: number) => Promise<void>
  },
): Promise<ResumeProduct | null> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let delay = ADVICE_POLL_START_MS
  let waited = 0
  let slowReported = false
  while (!opts.isCancelled()) {
    await sleep(delay)
    waited += delay
    if (opts.isCancelled()) return null
    // A failed read (network blip) is retried on the next tick, not treated as terminal.
    const { data: row, error } = await opts.load(matchId)
    if (opts.isCancelled()) return null
    if (!error) {
      opts.onUpdate?.(row)
      if (!row || isTerminalAdviceStatus(row.status)) return row
    }
    if (!slowReported && waited >= ADVICE_SLOW_AFTER_MS) {
      slowReported = true
      opts.onSlow?.()
    }
    delay = Math.min(delay * 1.5, ADVICE_POLL_MAX_MS)
  }
  return null
}
