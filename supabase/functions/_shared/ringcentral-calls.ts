/**
 * RingCentral call-log sync (metadata only): JWT auth, paged company call-log reads, and
 * the mapping of each call to a public.calls row, including the per-call recording-consent
 * decision. Recordings are never downloaded here; only the recording id is kept.
 *
 * Consent (decided 2026-12-14: only calls where the other party heard a recording
 * announcement may be processed):
 *   not recorded                     -> recording_consent null, 'not_recorded'
 *   automatic, inbound               -> true: RingCentral plays its automatic-recording
 *                                       greeting to inbound callers
 *   automatic, outbound              -> true only if the account's outboundCallAnnouncement
 *                                       is on AND was already on when the call started.
 *                                       The API only shows the current setting, so the sync
 *                                       stores when it first saw it on
 *                                       (ringcentral_sync_state.outbound_announcement_since);
 *                                       earlier calls stay false.
 *   on-demand                        -> false: we can't verify an announcement was played
 * Consented recordings get transcript_status 'transcription_unavailable' (no speech-to-text
 * provider: midium's cloud API has none); the rest 'no_consent'.
 */

export interface RingCentralConfig { serverUrl: string; clientId: string; clientSecret: string; jwt: string }

export interface RecordingSettings {
  automaticEnabled: boolean
  outboundAnnouncement: boolean
}

/** One record of GET /account/~/call-log?view=Simple (only the fields we read). */
export interface RcCallLogRecord {
  id: string
  startTime: string
  duration?: number
  direction?: 'Inbound' | 'Outbound'
  type?: string
  result?: string
  from?: { phoneNumber?: string; extensionId?: string }
  to?: { phoneNumber?: string; extensionId?: string }
  recording?: { id?: string; type?: 'Automatic' | 'OnDemand' | string }
}

export type TranscriptStatus = 'not_recorded' | 'no_consent' | 'transcription_unavailable'

export interface SyncedCallRow {
  ringcentral_call_id: string
  occurred_at: string
  direction: 'inbound' | 'outbound' | null
  duration_seconds: number | null
  result: string | null
  status: 'completed' | 'no_answer' | 'voicemail'
  counterpart_phone: string | null
  ringcentral_extension_id: string | null
  has_recording: boolean
  recording_reference: string | null
  recording_consent: boolean | null
  consent_reason: string
  transcript_status: TranscriptStatus
}

const CONNECTED = new Set(['call connected', 'accepted', 'answered'])

export function callStatus(result: string | undefined): SyncedCallRow['status'] {
  const r = (result ?? '').toLowerCase()
  if (CONNECTED.has(r)) return 'completed'
  if (r === 'voicemail') return 'voicemail'
  return 'no_answer'
}

export function recordingConsent(
  call: Pick<RcCallLogRecord, 'direction' | 'recording' | 'startTime'>,
  settings: RecordingSettings,
  outboundAnnouncementSince: Date | null,
): { consent: boolean | null; reason: string } {
  if (!call.recording?.id) return { consent: null, reason: 'not_recorded' }
  if (call.recording.type !== 'Automatic') return { consent: false, reason: 'on_demand_unverified' }
  if (call.direction === 'Inbound') return { consent: true, reason: 'inbound_auto_greeting' }
  if (call.direction !== 'Outbound') return { consent: false, reason: 'unknown_direction' }
  if (!settings.outboundAnnouncement || !outboundAnnouncementSince) return { consent: false, reason: 'outbound_announcement_off' }
  return new Date(call.startTime).getTime() >= outboundAnnouncementSince.getTime()
    ? { consent: true, reason: 'outbound_announcement_on' }
    : { consent: false, reason: 'before_outbound_announcement' }
}

/** A voice call with an outside party -> a calls row; anything else (fax, internal) -> null. */
export function mapCallLogRecord(
  r: RcCallLogRecord,
  settings: RecordingSettings,
  outboundAnnouncementSince: Date | null,
): SyncedCallRow | null {
  if (r.type && r.type !== 'Voice') return null
  const outbound = r.direction === 'Outbound'
  const counterpart = (outbound ? r.to?.phoneNumber : r.from?.phoneNumber) ?? null
  if (!counterpart) return null // internal extension-to-extension call
  const { consent, reason } = recordingConsent(r, settings, outboundAnnouncementSince)
  return {
    ringcentral_call_id: r.id,
    occurred_at: r.startTime,
    direction: r.direction === 'Inbound' ? 'inbound' : outbound ? 'outbound' : null,
    duration_seconds: typeof r.duration === 'number' ? r.duration : null,
    result: r.result ?? null,
    status: callStatus(r.result),
    counterpart_phone: counterpart,
    ringcentral_extension_id: (outbound ? r.from?.extensionId : r.to?.extensionId) ?? null,
    has_recording: Boolean(r.recording?.id),
    recording_reference: r.recording?.id ?? null,
    recording_consent: consent,
    consent_reason: reason,
    transcript_status: consent === null ? 'not_recorded' : consent ? 'transcription_unavailable' : 'no_consent',
  }
}

/** When the outbound announcement counts as on from: kept while on, set on first sight, cleared when off. */
export function nextOutboundAnnouncementSince(settings: RecordingSettings, previous: Date | null, now: Date): Date | null {
  if (!settings.outboundAnnouncement) return null
  return previous ?? now
}

/** Each run re-reads the last day before its saved position, so calls that RingCentral
 * finalizes late are picked up; upserts are idempotent on ringcentral_call_id. */
export const SYNC_OVERLAP_MS = 86_400_000
export const FIRST_SYNC_LOOKBACK_MS = 7 * 86_400_000
/** The call log is in RingCentral's Heavy rate-limit group (10 requests a minute), so
 * read big pages: a 3-day window is normally one request. */
export const CALL_LOG_PAGE_SIZE = 1000
// ponytail: hard ceiling of 100k calls per window; above it the run fails without saving
// its position, so nothing is skipped. Split the window if the company ever gets near it.
const MAX_PAGES = 100

export function syncWindow(syncedThrough: Date | null, now: Date): { from: Date; to: Date } {
  const start = syncedThrough ? syncedThrough.getTime() - SYNC_OVERLAP_MS : now.getTime() - FIRST_SYNC_LOOKBACK_MS
  return { from: new Date(start), to: now }
}

type FetchFn = typeof fetch

/** A token from the JWT grant. Throws with RingCentral's error code, never the credentials. */
export async function ringCentralToken(cfg: RingCentralConfig, fetchFn: FetchFn = fetch): Promise<string> {
  const res = await fetchFn(`${cfg.serverUrl.replace(/\/+$/, '')}/restapi/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${cfg.clientId}:${cfg.clientSecret}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: cfg.jwt }),
    signal: AbortSignal.timeout(20_000),
  })
  const body = await res.json().catch(() => ({})) as { access_token?: string; errorCode?: string; error?: string }
  if (!res.ok || !body.access_token) throw new Error(`RingCentral auth failed (${res.status} ${body.errorCode ?? body.error ?? ''})`.trim())
  return body.access_token
}

async function rcGet<T>(cfg: RingCentralConfig, token: string, path: string, fetchFn: FetchFn): Promise<T> {
  const res = await fetchFn(`${cfg.serverUrl.replace(/\/+$/, '')}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(30_000),
  })
  const body = await res.json().catch(() => ({})) as T & { errorCode?: string }
  if (!res.ok) throw new Error(`RingCentral GET ${path.split('?')[0]} failed (${res.status} ${body.errorCode ?? ''})`.trim())
  return body
}

export async function fetchRecordingSettings(cfg: RingCentralConfig, token: string, fetchFn: FetchFn = fetch): Promise<RecordingSettings> {
  const s = await rcGet<{ automatic?: { enabled?: boolean; outboundCallAnnouncement?: boolean } }>(cfg, token, '/restapi/v1.0/account/~/call-recording', fetchFn)
  return { automaticEnabled: s.automatic?.enabled === true, outboundAnnouncement: s.automatic?.outboundCallAnnouncement === true }
}

/** Every company voice call that started in [from, to), all pages. */
export async function fetchCompanyCallLog(
  cfg: RingCentralConfig,
  token: string,
  window: { from: Date; to: Date },
  fetchFn: FetchFn = fetch,
): Promise<RcCallLogRecord[]> {
  const out: RcCallLogRecord[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const qs = new URLSearchParams({
      view: 'Simple', type: 'Voice', perPage: String(CALL_LOG_PAGE_SIZE), page: String(page),
      dateFrom: window.from.toISOString(), dateTo: window.to.toISOString(),
    })
    const body = await rcGet<{ records?: RcCallLogRecord[]; navigation?: { nextPage?: unknown } }>(
      cfg, token, `/restapi/v1.0/account/~/call-log?${qs}`, fetchFn,
    )
    out.push(...(body.records ?? []))
    if (!body.navigation?.nextPage) return out
  }
  throw new Error(`call log has more than ${MAX_PAGES} pages in one window`)
}

export function ringCentralConfig(env: { get(name: string): string | undefined }): RingCentralConfig | null {
  const serverUrl = env.get('RINGCENTRAL_SERVER_URL')?.trim()
  const clientId = env.get('RINGCENTRAL_CLIENT_ID')?.trim()
  const clientSecret = env.get('RINGCENTRAL_CLIENT_SECRET')?.trim()
  const jwt = env.get('RINGCENTRAL_JWT')?.trim()
  return serverUrl && clientId && clientSecret && jwt ? { serverUrl, clientId, clientSecret, jwt } : null
}
