import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'
import { DEFAULT_SYNC_INTERVAL_HOURS, nextSyncRunAt, runRingCentralSync, syncIntervalHours } from '../ringcentral-sync.ts'
import { chainsToReseed, RECURRING_CHAINS } from '../recurring-chains.ts'

/** growth_settings read: .from().select().eq().maybeSingle() */
function settingsDb(result: { data: unknown; error: unknown }) {
  const chain = { select: () => chain, eq: () => chain, maybeSingle: () => Promise.resolve(result) }
  return { from: () => chain } as unknown as SupabaseClient
}

Deno.test('interval: growth_settings.ringcentral_sync_interval_hours, 72 by default', async () => {
  assertEquals(DEFAULT_SYNC_INTERVAL_HOURS, 72)
  assertEquals(await syncIntervalHours(settingsDb({ data: { ringcentral_sync_interval_hours: 72 }, error: null })), 72)
  assertEquals(await syncIntervalHours(settingsDb({ data: { ringcentral_sync_interval_hours: 6 }, error: null })), 6)
  // unreadable or out of range -> the default, never a tight loop
  for (const bad of [{ data: null, error: null }, { data: null, error: { message: 'boom' } }, { data: { ringcentral_sync_interval_hours: 0 }, error: null }, { data: { ringcentral_sync_interval_hours: 5000 }, error: null }, { data: { ringcentral_sync_interval_hours: 1.5 }, error: null }]) {
    assertEquals(await syncIntervalHours(settingsDb(bad)), 72, JSON.stringify(bad))
  }
})

Deno.test('interval: next run is that many hours after this one', () => {
  assertEquals(nextSyncRunAt(72, new Date('2026-12-15T12:00:00Z')).toISOString(), '2026-12-18T12:00:00.000Z')
})

Deno.test('watchdog: a pending ringcentral-sync run 3 days ahead is a live chain, not a dead one', () => {
  const allLive = RECURRING_CHAINS.map((function_name) => ({ function_name }))
  assertEquals(chainsToReseed(allLive), [])
  // rows carry no run_at on purpose: any pending/running row keeps a chain alive
  assertEquals(chainsToReseed(allLive.filter((r) => r.function_name !== 'ringcentral-sync')), ['ringcentral-sync'])
  assertEquals(chainsToReseed([]), [...RECURRING_CHAINS])
})

Deno.test('run: not configured -> purge only, skipped, no error (the chain stays quiet)', async () => {
  const db = { rpc: () => Promise.resolve({ data: 2, error: null }) } as unknown as SupabaseClient
  assertEquals(await runRingCentralSync(db, { get: () => undefined }, new Date()), { purgedTranscripts: 2, skipped: 'not_configured' })
})
