import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { isServiceCall } from '../_shared/cron-auth.ts'
import { nextSyncRunAt, runRingCentralSync, syncIntervalHours } from '../_shared/ringcentral-sync.ts'

// Every growth_settings.ringcentral_sync_interval_hours (default 72; run-scheduled-jobs,
// self-enqueues and is in its RECURRING_CHAINS watchdog): deletes call transcripts past
// their 90 days, then, if the RINGCENTRAL_* secrets are set, copies company call-log
// entries since the last saved position (minus a 1-day overlap) into public.calls
// (metadata and per-call recording consent only; recordings are never downloaded).
// Without the secrets it skips the sync and still returns 200, so the chain doesn't raise
// alerts. Reps can also sync on demand from /admin/calls ("Sync now", admin-calls).

const LOG = '[ringcentral-sync]'

serve(async (req) => {
  if (!isServiceCall(req)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { headers: { 'Content-Type': 'application/json' }, status: 401 })
  }
  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false },
  })

  // Enqueue the next run first, so the chain survives a failing run.
  const now = new Date()
  const intervalHours = await syncIntervalHours(db)
  const { error: scheduleError } = await db
    .from('scheduled_jobs')
    .insert({ function_name: 'ringcentral-sync', payload: {}, run_at: nextSyncRunAt(intervalHours, now).toISOString() })
  if (scheduleError && scheduleError.code !== '23505') { // 23505: next run already pending
    console.error(`${LOG} failed to enqueue next run`, { error: scheduleError.message })
  }

  const result = await runRingCentralSync(db, Deno.env, now)
  console.log(LOG, { ...result, intervalHours })
  return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' }, status: result.error ? 500 : 200 })
})
