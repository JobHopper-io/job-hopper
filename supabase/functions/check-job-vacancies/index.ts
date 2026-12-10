import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { isServiceCall } from '../_shared/cron-auth.ts'
import { createVacancyVerifier, type VacancyStatus } from '../_shared/job-vacancy.ts'

// Background vacancy checks, every 30 minutes. Invoked by run-scheduled-jobs; self-enqueues
// its next run (and is in run-scheduled-jobs' RECURRING_CHAINS watchdog). Which jobs, in
// what order and when to recheck: public.vacancy_check_candidates(). What counts as
// closed: public.job_is_closed() (migration 20261130120000). This run only records checks;
// hiding is growth_settings.hide_closed_jobs.

const LOG = '[check-job-vacancies]'
const INTERVAL_MINUTES = 30
const MAX_JOBS = 60
// Different hosts are checked in parallel; the verifier's shared throttle still keeps each
// host to one request per second.
const CONCURRENCY = 6
// Stop starting new checks after this: run-scheduled-jobs aborts (and alerts on) any
// invocation still running at 60s, and an in-flight check can take ~10s more. Unchecked
// jobs are simply first in line next run.
// ponytail: up to 60 per run only when the queue spans hosts; 60 jobs on one host (1 req/s)
// need two runs. Move the loop into EdgeRuntime.waitUntil if that backlog matters.
const START_DEADLINE_MS = 40_000

serve(async (req) => {
  if (!isServiceCall(req)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { headers: { 'Content-Type': 'application/json' }, status: 401 })
  }
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false },
  })
  const startedAt = Date.now()

  // Enqueue the next run first, so the chain survives a failing run.
  const { error: scheduleError } = await db
    .from('scheduled_jobs')
    .insert({ function_name: 'check-job-vacancies', payload: {}, run_at: new Date(startedAt + INTERVAL_MINUTES * 60_000).toISOString() })
  if (scheduleError && scheduleError.code !== '23505') { // 23505: next run already pending
    console.error(`${LOG} failed to enqueue next run`, { error: scheduleError.message })
  }

  try {
    const { data, error } = await db.rpc('vacancy_check_candidates', { p_limit: MAX_JOBS })
    if (error) throw new Error(`vacancy_check_candidates: ${error.message}`)
    const queue = (data ?? []) as { job_id: string; apply_link: string | null; tier: number }[]

    const verifier = createVacancyVerifier()
    const counts: Record<VacancyStatus, number> = { open: 0, likely_open: 0, closed: 0, unverified: 0 }
    let checked = 0
    let saveFailed = 0
    let next = 0

    const worker = async () => {
      while (next < queue.length && Date.now() - startedAt < START_DEADLINE_MS) {
        const job = queue[next++]
        const result = await verifier.verify(job.apply_link)
        const { error: insertError } = await db.from('job_vacancy_checks').insert({
          job_id: job.job_id,
          status: result.status,
          method: result.method,
          http_status: result.httpStatus,
          checked_at: result.checkedAt,
          host: result.host,
        })
        if (insertError) {
          saveFailed += 1
          console.error(`${LOG} failed to save check`, { jobId: job.job_id, error: insertError.message })
          continue
        }
        checked += 1
        counts[result.status] += 1
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))

    const summary = { due: queue.length, checked, saveFailed, skippedForTime: queue.length - next, ...counts }
    console.log(`${LOG} done`, summary)
    return new Response(JSON.stringify(summary), { headers: { 'Content-Type': 'application/json' }, status: 200 })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`${LOG} run failed`, { error: message })
    return new Response(JSON.stringify({ error: message }), { headers: { 'Content-Type': 'application/json' }, status: 500 })
  }
})
