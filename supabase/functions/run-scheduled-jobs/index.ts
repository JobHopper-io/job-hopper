import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { sendEmail } from '../_shared/email.ts'
import { purgeExpiredResumeCheckFiles } from '../_shared/resume-check.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}

const PER_RUN_LIMIT = 25
const INVOCATION_TIMEOUT_MS = 60_000
const STALE_MINUTES = 20
const ERROR_MESSAGE_MAX_LENGTH = 1000

// Resume fulfillment runs inside EdgeRuntime.waitUntil, which is best-effort: the
// isolate can be dropped mid-flight (reason "EarlyDrop") while awaiting n8n, leaving
// the row 'pending' with no code alive to mark it otherwise. This is the safety net.
// Keep comfortably above a legitimate LLM round-trip so a live row is never swept.
const RESUME_STALE_MINUTES = 10

// Self-rescheduling chains that must always have a pending or running row. If one is
// missing the chain died silently (the 2026-07 six-day outage); re-seed it and alert.
const RECURRING_CHAINS = ['daily-job-matching', 'reconcile-subscriptions', 'recovery-sequences', 'outreach-sequences', 'check-job-vacancies', 'ringcentral-sync', 'job-alerts-send']

function isAuthorized(req: Request): boolean {
  const cronSecret = Deno.env.get('CRON_SECRET')
  const header = req.headers.get('x-cron-secret')
  if (cronSecret && header === cronSecret) return true
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const auth = req.headers.get('Authorization')
  if (serviceKey && auth === `Bearer ${serviceKey}`) return true
  return false
}

type ScheduledJobRow = {
  id: string
  function_name: string
  payload: Record<string, unknown>
  run_at: string
  status: string
  error_message: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  console.log('run-scheduled-jobs invoked', {
    requestedAt: new Date().toISOString(),
  })

  if (!isAuthorized(req)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 401,
    })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for run-scheduled-jobs', {
      hasSupabaseUrl: !!supabaseUrl,
      hasServiceRoleKey: !!serviceRoleKey,
    })

    return new Response(
      JSON.stringify({ error: 'Server misconfiguration' }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      },
    )
  }

  // scheduled_jobs has RLS on with no policies and grants only to service_role, so an
  // anon client silently reads and writes zero rows. Target functions are likewise
  // invoked with the service role bearer, since pg_cron sends no Authorization header.
  const invocationAuthHeader = `Bearer ${serviceRoleKey}`
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const now = new Date().toISOString()
  const staleThreshold = new Date(Date.now() - STALE_MINUTES * 60 * 1000).toISOString()

  // 1. Recover stale "running" jobs
  const { data: staleRows, error: staleError } = await supabase
    .from('scheduled_jobs')
    .update({
      status: 'failed',
      error_message: `Scheduler timeout or process crash; marked failed after ${STALE_MINUTES} minutes`,
      finished_at: now,
    })
    .eq('status', 'running')
    .lt('started_at', staleThreshold)
    .select('function_name')

  if (staleError) {
    console.error('Failed to recover stale scheduled jobs', {
      error: staleError.message,
    })
  }

  if (staleError) {
    return new Response(
      JSON.stringify({ error: 'Failed to recover stale jobs', details: staleError.message }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      },
    )
  }

  // 1b. Recover stale "pending" resume_products. Aged off requested_at, which restarts on
  // every attempt (a retry reuses the failed row, so created_at can be days old).
  const resumeStaleThreshold = new Date(
    Date.now() - RESUME_STALE_MINUTES * 60 * 1000,
  ).toISOString()

  const { data: sweptResumeRows, error: resumeStaleError } = await supabase
    .from('resume_products')
    .update({
      status: 'failed',
      // Shown to the user as-is. The worker was most likely terminated mid-request.
      error_message: 'Resume advice took too long and was stopped. Your credit was returned; please try again.',
      completed_at: now,
    })
    .eq('status', 'pending')
    .lt('requested_at', resumeStaleThreshold)
    .select('id')

  if (resumeStaleError) {
    // Auxiliary to the scheduler's own work; log and keep going rather than abort the run.
    console.error('Failed to recover stale resume_products', {
      error: resumeStaleError.message,
    })
  } else if ((sweptResumeRows?.length ?? 0) > 0) {
    console.log('recovered stale resume_products', {
      count: sweptResumeRows?.length ?? 0,
      staleMinutes: RESUME_STALE_MINUTES,
    })
    // Give back the credit each swept row held (daily or Free lifetime). These rows'
    // workers died mid-fulfillment, so markResumeProductFailed never ran.
    for (const swept of sweptResumeRows ?? []) {
      const { error: refundError } = await supabase.rpc('refund_resume_advice', {
        p_resume_product_id: swept.id,
      })
      if (refundError) {
        console.error('Failed to refund resume credit for swept row', {
          resumeProductId: swept.id,
          error: refundError.message,
        })
      }
    }
  }

  // 1c. Delete Resume Check uploads older than 24 hours (free public /resume-check tool).
  try {
    const purged = await purgeExpiredResumeCheckFiles(supabase)
    if (purged > 0) console.log('purged expired resume check files', { count: purged })
  } catch (purgeError) {
    // Auxiliary to the scheduler's own work; log and keep going, the next run retries.
    console.error('Failed to purge expired resume check files', {
      error: purgeError instanceof Error ? purgeError.message : String(purgeError),
    })
  }

  // 2. Select pending jobs
  const { data: pending, error: selectError } = await supabase
    .from('scheduled_jobs')
    .select('id, function_name, payload, run_at, status, error_message, started_at, finished_at, created_at')
    .eq('status', 'pending')
    .lte('run_at', now)
    .order('run_at', { ascending: true })
    .limit(PER_RUN_LIMIT)

  if (selectError) {
    console.error('Failed to select pending scheduled jobs', {
      error: selectError.message,
    })

    return new Response(
      JSON.stringify({ error: 'Failed to select pending jobs', details: selectError.message }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      },
    )
  }

  const jobs = (pending ?? []) as ScheduledJobRow[]
  let completed = 0
  let failed = 0

  console.log('pending scheduled jobs selected', {
    count: jobs.length,
  })

  const jobResults: {
    id: string
    function_name: string
    run_at: string
    status: 'completed' | 'failed'
    error_message: string | null
  }[] = []

  for (const job of jobs) {
    console.log('processing scheduled job', {
      id: job.id,
      function_name: job.function_name,
      run_at: job.run_at,
    })

    // Mark as running
    await supabase
      .from('scheduled_jobs')
      .update({ status: 'running', started_at: now })
      .eq('id', job.id)

    let errorMessage: string | null = null
    let success = false

    try {
      const url = `${supabaseUrl}/functions/v1/${job.function_name}`
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), INVOCATION_TIMEOUT_MS)

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: invocationAuthHeader,
        },
        body: JSON.stringify(job.payload ?? {}),
        signal: controller.signal,
      })

      clearTimeout(timeoutId)

      if (response.ok) {
        console.log('scheduled job invocation succeeded', {
          id: job.id,
          function_name: job.function_name,
          status: response.status,
        })
        success = true
      } else {
        const body = await response.text()
        errorMessage = truncate(
          `HTTP ${response.status}: ${body || response.statusText}`,
          ERROR_MESSAGE_MAX_LENGTH,
        )
        console.error('scheduled job invocation failed with non-2xx response', {
          id: job.id,
          function_name: job.function_name,
          status: response.status,
        })
      }
    } catch (err) {
      if (err instanceof Error) {
        if (err.name === 'AbortError') {
          errorMessage = 'Invocation timeout after 60s'
          console.error('scheduled job invocation timed out', {
            id: job.id,
            function_name: job.function_name,
          })
        } else {
          errorMessage = truncate(err.message, ERROR_MESSAGE_MAX_LENGTH)
          console.error('scheduled job invocation threw error', {
            id: job.id,
            function_name: job.function_name,
            message: err.message,
          })
        }
      } else {
        errorMessage = 'Unknown invocation error'
        console.error('scheduled job invocation threw non-Error value', {
          id: job.id,
          function_name: job.function_name,
        })
      }
    }

    const finishedAt = new Date().toISOString()
    if (success) {
      completed += 1
      await supabase
        .from('scheduled_jobs')
        .update({
          status: 'completed',
          finished_at: finishedAt,
          error_message: null,
        })
        .eq('id', job.id)
    } else {
      failed += 1
      await supabase
        .from('scheduled_jobs')
        .update({
          status: 'failed',
          finished_at: finishedAt,
          error_message: errorMessage,
        })
        .eq('id', job.id)
    }

    jobResults.push({
      id: job.id,
      function_name: job.function_name,
      run_at: job.run_at,
      status: success ? 'completed' : 'failed',
      error_message: errorMessage,
    })
  }

  // Watchdog: re-seed any dead recurring chain, then email a summary of anything wrong.
  const healedChains: string[] = []
  const { data: liveChainRows, error: chainError } = await supabase
    .from('scheduled_jobs')
    .select('function_name')
    .in('function_name', RECURRING_CHAINS)
    .in('status', ['pending', 'running'])

  if (chainError) {
    console.error('watchdog: failed to read recurring chains', { error: chainError.message })
  } else {
    const live = new Set((liveChainRows ?? []).map((r) => r.function_name))
    for (const fn of RECURRING_CHAINS.filter((f) => !live.has(f))) {
      const { error } = await supabase
        .from('scheduled_jobs')
        .insert({ function_name: fn, payload: {}, run_at: new Date().toISOString() })
      if (!error || error.code === '23505') healedChains.push(fn)
      else console.error('watchdog: failed to re-seed chain', { fn, error: error.message })
    }
  }

  const problems = [
    ...healedChains.map((fn) => `Recurring chain "${fn}" had no pending run; re-seeded to run now.`),
    ...(staleRows ?? []).map((r) => `"${r.function_name}" was stuck running > ${STALE_MINUTES} min; marked failed.`),
    ...jobResults
      .filter((r) => r.status === 'failed')
      .map((r) => `"${r.function_name}" (${r.id}) failed: ${r.error_message ?? 'unknown error'}`),
  ]

  if (problems.length > 0) {
    await sendOpsAlert(`Scheduled jobs: ${problems.length} problem(s)`, problems.join('\n'))
  }

  console.log('run-scheduled-jobs completed', {
    processed: jobs.length,
    completed,
    failed,
  })

  return new Response(
    JSON.stringify({
      processed: jobs.length,
      completed,
      failed,
      jobs: jobResults,
      timestamp: now,
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    },
  )
})

// Comma-separated OPS_ALERT_EMAIL; unset means log-only (local dev). Never throws.
async function sendOpsAlert(subject: string, text: string): Promise<void> {
  console.error('ops alert', { subject, text })
  const recipients = (Deno.env.get('OPS_ALERT_EMAIL') ?? '').split(',').map((a) => a.trim()).filter(Boolean)
  try {
    await Promise.all(recipients.map((to) => sendEmail({ kind: 'transactional', to, subject, text, category: 'ops_alert' })))
  } catch (err) {
    console.error('ops alert email failed', err)
  }
}

function truncate(s: string, maxLength: number): string {
  if (s.length <= maxLength) return s
  return s.slice(0, maxLength - 3) + '...'
}
