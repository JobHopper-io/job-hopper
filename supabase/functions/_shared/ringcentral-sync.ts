/**
 * One ringcentral-sync run. Separate from the edge function so tests can drive it with a
 * fake DB and fetch. Counts only in the result; no phone numbers or names are logged.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'
import {
  fetchCompanyCallLog,
  fetchRecordingSettings,
  mapCallLogRecord,
  nextOutboundAnnouncementSince,
  ringCentralConfig,
  ringCentralToken,
  type SyncedCallRow,
  syncWindow,
} from './ringcentral-calls.ts'

export interface SyncResult {
  purgedTranscripts: number
  skipped?: 'not_configured'
  fetched?: number
  mapped?: number
  inserted?: number
  updated?: number
  unmatched?: number
  /** queue-started calls this run attached a RingCentral call to */
  claimed?: number
  outboundAnnouncement?: boolean
  error?: string
}

type Db = SupabaseClient

const BATCH = 200

export async function runRingCentralSync(
  db: Db,
  env: { get(name: string): string | undefined },
  now: Date,
  fetchFn: typeof fetch = fetch,
): Promise<SyncResult> {
  const { data: purged, error: purgeError } = await db.rpc('purge_expired_call_transcripts')
  if (purgeError) return { purgedTranscripts: 0, error: `purge: ${purgeError.message}` }
  const result: SyncResult = { purgedTranscripts: Number(purged ?? 0) }

  const cfg = ringCentralConfig(env)
  if (!cfg) return { ...result, skipped: 'not_configured' }

  const { data: state, error: stateError } = await db.from('ringcentral_sync_state')
    .select('synced_through, outbound_announcement_since').eq('id', 1).maybeSingle()
  if (stateError) return { ...result, error: `state: ${stateError.message}` }

  try {
    const token = await ringCentralToken(cfg, fetchFn)
    const settings = await fetchRecordingSettings(cfg, token, fetchFn)
    const since = nextOutboundAnnouncementSince(settings, state?.outbound_announcement_since ? new Date(state.outbound_announcement_since) : null, now)
    const window = syncWindow(state?.synced_through ? new Date(state.synced_through) : null, now)
    const records = await fetchCompanyCallLog(cfg, token, window, fetchFn)
    const rows = records.map((r) => mapCallLogRecord(r, settings, since)).filter((r): r is SyncedCallRow => r !== null)

    let inserted = 0, updated = 0, unmatched = 0, claimed = 0
    for (let i = 0; i < rows.length; i += BATCH) {
      const { data, error } = await db.rpc('upsert_ringcentral_calls', { p_calls: rows.slice(i, i + BATCH) })
      if (error) throw new Error(`upsert_ringcentral_calls: ${error.message}`)
      const counts = (data ?? {}) as { inserted?: number; updated?: number; unmatched?: number; claimed?: number }
      inserted += counts.inserted ?? 0
      updated += counts.updated ?? 0
      unmatched += counts.unmatched ?? 0
      claimed += counts.claimed ?? 0
    }

    const { error: saveError } = await db.from('ringcentral_sync_state').update({
      synced_through: window.to.toISOString(),
      outbound_announcement_since: since?.toISOString() ?? null,
      last_run_at: now.toISOString(),
      last_error: null,
    }).eq('id', 1)
    if (saveError) throw new Error(`state save: ${saveError.message}`)

    return { ...result, fetched: records.length, mapped: rows.length, inserted, updated, unmatched, claimed, outboundAnnouncement: settings.outboundAnnouncement }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await db.from('ringcentral_sync_state').update({ last_run_at: now.toISOString(), last_error: message.slice(0, 500) }).eq('id', 1)
    return { ...result, error: message }
  }
}
