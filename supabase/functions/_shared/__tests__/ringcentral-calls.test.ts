import { assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import {
  CALL_LOG_PAGE_SIZE,
  callStatus,
  fetchCompanyCallLog,
  mapCallLogRecord,
  nextOutboundAnnouncementSince,
  type RcCallLogRecord,
  recordingConsent,
  ringCentralConfig,
  ringCentralToken,
  syncWindow,
} from '../ringcentral-calls.ts'

const ON = { automaticEnabled: true, outboundAnnouncement: true }
const OFF = { automaticEnabled: true, outboundAnnouncement: false }
const SINCE = new Date('2026-12-15T10:00:00Z')
const call = (over: Partial<RcCallLogRecord> = {}): RcCallLogRecord => ({
  id: 'rc1', startTime: '2026-12-15T12:00:00Z', duration: 57, direction: 'Outbound', type: 'Voice', result: 'Call connected',
  from: { phoneNumber: '+15125550100', extensionId: 'ext1' }, to: { phoneNumber: '+15125550142' },
  recording: { id: 'rec1', type: 'Automatic' }, ...over,
})

Deno.test('consent: only announced recordings count', () => {
  const cases: [Partial<RcCallLogRecord>, typeof ON, Date | null, boolean | null, string][] = [
    [{ recording: undefined }, ON, SINCE, null, 'not_recorded'],
    [{ recording: { id: 'r', type: 'OnDemand' } }, ON, SINCE, false, 'on_demand_unverified'],
    [{ direction: 'Inbound' }, OFF, null, true, 'inbound_auto_greeting'],
    [{}, OFF, null, false, 'outbound_announcement_off'],
    [{}, ON, null, false, 'outbound_announcement_off'],
    [{}, ON, SINCE, true, 'outbound_announcement_on'],
    [{ startTime: '2026-12-15T09:59:59Z' }, ON, SINCE, false, 'before_outbound_announcement'],
  ]
  for (const [over, settings, since, consent, reason] of cases) {
    assertEquals(recordingConsent(call(over), settings, since), { consent, reason }, reason)
  }
})

Deno.test('announcement-since: set on first sight, kept, cleared when turned off', () => {
  const now = new Date('2026-12-16T00:00:00Z')
  assertEquals(nextOutboundAnnouncementSince(ON, null, now), now)
  assertEquals(nextOutboundAnnouncementSince(ON, SINCE, now), SINCE)
  assertEquals(nextOutboundAnnouncementSince(OFF, SINCE, now), null)
})

Deno.test('map: outbound/inbound counterpart, status, transcript status; fax and internal skipped', () => {
  const out = mapCallLogRecord(call(), OFF, null)!
  assertEquals([out.direction, out.counterpart_phone, out.ringcentral_extension_id, out.status, out.recording_consent, out.transcript_status, out.recording_reference],
    ['outbound', '+15125550142', 'ext1', 'completed', false, 'no_consent', 'rec1'])
  const inbound = mapCallLogRecord(call({ direction: 'Inbound', from: { phoneNumber: '+15125550199' }, to: { extensionId: 'ext2' } }), OFF, null)!
  assertEquals([inbound.counterpart_phone, inbound.ringcentral_extension_id, inbound.transcript_status], ['+15125550199', 'ext2', 'transcription_unavailable'])
  assertEquals(mapCallLogRecord(call({ recording: undefined, result: 'Missed' }), ON, SINCE)!.transcript_status, 'not_recorded')
  assertEquals(mapCallLogRecord(call({ type: 'Fax' }), ON, SINCE), null)
  assertEquals(mapCallLogRecord(call({ to: { extensionId: 'ext9' } }), ON, SINCE), null)
  assertEquals([callStatus('Voicemail'), callStatus('No Answer'), callStatus('Missed'), callStatus('Accepted')], ['voicemail', 'no_answer', 'no_answer', 'completed'])
})

Deno.test('window: 7 days on the first run, then everything since the saved position plus a 1-day overlap', () => {
  const now = new Date('2026-12-16T00:00:00Z')
  assertEquals(syncWindow(null, now).from.toISOString(), '2026-12-09T00:00:00.000Z')
  // a regular 3-day gap: the window covers all 3 days and the day before
  const w = syncWindow(new Date('2026-12-13T00:00:00Z'), now)
  assertEquals([w.from.toISOString(), w.to.toISOString()], ['2026-12-12T00:00:00.000Z', '2026-12-16T00:00:00.000Z'])
  // a longer gap (chain re-seeded after an outage) still starts at the saved position
  assertEquals(syncWindow(new Date('2026-12-01T06:00:00Z'), now).from.toISOString(), '2026-11-30T06:00:00.000Z')
})

Deno.test('config: all four secrets required', () => {
  const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] })
  const full = { RINGCENTRAL_SERVER_URL: 'https://platform.ringcentral.com', RINGCENTRAL_CLIENT_ID: 'a', RINGCENTRAL_CLIENT_SECRET: 'b', RINGCENTRAL_JWT: 'c' }
  assertEquals(ringCentralConfig(env(full))?.clientId, 'a')
  assertEquals(ringCentralConfig(env({ ...full, RINGCENTRAL_JWT: ' ' })), null)
})

const CFG = { serverUrl: 'https://rc.example/', clientId: 'id', clientSecret: 'secret', jwt: 'jwt' }

Deno.test('auth: JWT grant with basic auth; error carries the code, not the credentials', async () => {
  let seen: { url: string; auth: string | null; body: string } | null = null
  const ok = (url: string | URL | Request, init?: RequestInit) => {
    seen = { url: String(url), auth: new Headers(init?.headers).get('Authorization'), body: String(init?.body) }
    return Promise.resolve(new Response(JSON.stringify({ access_token: 'tok' })))
  }
  assertEquals(await ringCentralToken(CFG, ok as typeof fetch), 'tok')
  assertEquals(seen!.url, 'https://rc.example/restapi/oauth/token')
  assertEquals(seen!.auth, `Basic ${btoa('id:secret')}`)
  assertEquals(new URLSearchParams(seen!.body).get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer')
  const bad = () => Promise.resolve(new Response(JSON.stringify({ errorCode: 'OAU-251' }), { status: 400 }))
  const err = await assertRejects(() => ringCentralToken(CFG, bad as typeof fetch))
  assertEquals((err as Error).message, 'RingCentral auth failed (400 OAU-251)')
})

Deno.test('call log: follows pages, company scope, voice only, date window', async () => {
  const urls: URL[] = []
  const pages = [
    { records: [call({ id: 'a' })], navigation: { nextPage: { uri: 'x' } } },
    { records: [call({ id: 'b' })], navigation: {} },
  ]
  const fake = (url: string | URL | Request) => {
    urls.push(new URL(String(url)))
    return Promise.resolve(new Response(JSON.stringify(pages[urls.length - 1])))
  }
  const window = { from: new Date('2026-12-15T00:00:00Z'), to: new Date('2026-12-16T00:00:00Z') }
  const records = await fetchCompanyCallLog(CFG, 'tok', window, fake as typeof fetch)
  assertEquals(records.map((r) => r.id), ['a', 'b'])
  assertEquals(urls[0].pathname, '/restapi/v1.0/account/~/call-log')
  assertEquals([urls[0].searchParams.get('type'), urls[1].searchParams.get('page'), urls[0].searchParams.get('dateFrom')], ['Voice', '2', '2026-12-15T00:00:00.000Z'])
  assertEquals(urls[0].searchParams.get('perPage'), String(CALL_LOG_PAGE_SIZE))
})

Deno.test('call log: pages through a large 3-day window until there is no next page', async () => {
  let n = 0
  const fake = () => {
    n++
    const records = Array.from({ length: n < 4 ? CALL_LOG_PAGE_SIZE : 17 }, (_, i) => call({ id: `p${n}-${i}` }))
    return Promise.resolve(new Response(JSON.stringify({ records, navigation: n < 4 ? { nextPage: { uri: 'x' } } : {} })))
  }
  const window = { from: new Date('2026-12-12T00:00:00Z'), to: new Date('2026-12-16T00:00:00Z') }
  const records = await fetchCompanyCallLog(CFG, 'tok', window, fake as typeof fetch)
  assertEquals([n, records.length], [4, 3 * CALL_LOG_PAGE_SIZE + 17])
})

Deno.test('call log: past the page ceiling the run fails instead of skipping calls', async () => {
  const fake = () => Promise.resolve(new Response(JSON.stringify({ records: [call()], navigation: { nextPage: { uri: 'x' } } })))
  const window = { from: new Date('2026-12-12T00:00:00Z'), to: new Date('2026-12-16T00:00:00Z') }
  await assertRejects(() => fetchCompanyCallLog(CFG, 'tok', window, fake as typeof fetch), Error, 'more than')
})
