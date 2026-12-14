/**
 * Request handling for the admin-calls edge function (/admin/calls). Kept here so tests can
 * drive it with fakes. POST { action, ... }:
 *
 *   search      { query }                                   -> { subjects }
 *   log         { subject, notes, notesKind, direction?, occurredAt? }
 *                 manual fallback: creates a manual call, stores the notes (90-day
 *                 call_transcripts), runs the extraction -> { callId, extraction }
 *   extract     { callId, notes, notesKind }                -> { callId, extraction }
 *                 same extraction for an existing call, e.g. a synced RingCentral call
 *   list        { view: 'recent' | 'triage' }               -> { calls }
 *   assign      { callId, subject }                         -> { ok }   (triage)
 *   disposition { callId, disposition }                     -> { ok }
 *   followups   {}                                          -> { drafts } (awaiting approval or failed)
 *   approve_followup { draftId, subject, body }             -> { ok, emailEventId }
 *                 the rep's edited text; re-checked against the draft rules, then sent
 *   discard_followup { draftId }                            -> { ok }
 *   sync        {}                                          -> { result }
 *                 "Sync now": one ringcentral-sync run right away (the scheduled one is
 *                 every few days); it doesn't move the scheduled run
 *
 * log and extract also draft a follow-up email (call-followup.ts) and return it as
 * followUp: stored pending_approval, never sent until approve_followup.
 *
 * Admin-gated like the other admin functions. If the LLM fails after the call and notes are
 * saved, the response is 502 with the callId so the rep can retry with 'extract'.
 */
import {
  type CallAudience,
  type CallExtraction,
  type ChatFn,
  type Disposition,
  DISPOSITIONS,
  extractCall,
  MAX_NOTES_CHARS,
  type NotesKind,
} from './call-extraction.ts'
import type { SyncResult } from './ringcentral-sync.ts'
import { checkEditedFollowUp, draftFollowUp, type FollowUpDraft, type FollowUpRecipient, wantsFollowUp } from './call-followup.ts'

export type SubjectKind = 'prospect' | 'institutional_lead' | 'profile'
export interface SubjectRef { kind: SubjectKind; id: string }
export interface SubjectOption extends SubjectRef { label: string; detail: string | null }

const SUBJECT_KINDS: readonly SubjectKind[] = ['prospect', 'institutional_lead', 'profile']
const NOTES_KINDS: readonly NotesKind[] = ['manual_notes', 'ringcentral_ai_notes']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MIN_NOTES_CHARS = 20

export interface ManualCallRow {
  subject: SubjectRef
  direction: 'inbound' | 'outbound' | null
  occurredAt: string
  loggedBy: string | null
}

export interface AdminCallsDeps {
  getCallerUserId: (authHeader: string) => Promise<string | null>
  isAdmin: (authHeader: string) => Promise<boolean>
  getProfileId: (userId: string) => Promise<string | null>
  searchSubjects: (query: string) => Promise<SubjectOption[]>
  /** The subject's audience, or null if it doesn't exist. */
  subjectAudience: (subject: SubjectRef) => Promise<CallAudience | null>
  /** An existing call's audience: from its subject, or job_seeker when it has none yet. */
  callAudience: (callId: string) => Promise<CallAudience | null>
  createManualCall: (row: ManualCallRow) => Promise<string>
  saveNotes: (callId: string, kind: NotesKind, body: string) => Promise<void>
  saveExtraction: (callId: string, extraction: CallExtraction, kind: NotesKind, model: string) => Promise<void>
  listCalls: (view: 'recent' | 'triage') => Promise<unknown[]>
  assignSubject: (callId: string, subject: SubjectRef) => Promise<boolean>
  setDisposition: (callId: string, disposition: Disposition) => Promise<boolean>
  /** Who a follow-up would go to; null when the call has no subject or the subject no email. */
  followUpRecipient: (callId: string) => Promise<FollowUpRecipient | null>
  /** Stores the draft as pending_approval (replacing an unsent one); null if one was already sent. */
  saveFollowUpDraft: (callId: string, draft: FollowUpDraft) => Promise<{ id: string } | null>
  listFollowUpDrafts: () => Promise<unknown[]>
  /** Atomically pending_approval|send_failed -> sending with the rep's text; null if not claimable. */
  claimFollowUpDraft: (draftId: string, approvedBy: string | null, subject: string, body: string) => Promise<{ callId: string } | null>
  /** Sends through sendEmail (marketing: suppression, unsubscribe, postal address). */
  sendFollowUp: (callId: string, subject: string, body: string) => Promise<{ success: boolean; emailEventId: string | null; error?: string }>
  finishFollowUpDraft: (draftId: string, result: { sent: boolean; emailEventId: string | null; error: string | null }) => Promise<void>
  discardFollowUpDraft: (draftId: string) => Promise<boolean>
  /** One RingCentral sync run (runRingCentralSync) with the service-role client. */
  syncNow: () => Promise<SyncResult>
  chat: ChatFn
  model: string
  siteUrl: string
  now?: () => Date
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

function parseSubject(v: unknown): SubjectRef | null {
  if (!v || typeof v !== 'object') return null
  const { kind, id } = v as Record<string, unknown>
  if (typeof kind !== 'string' || !(SUBJECT_KINDS as readonly string[]).includes(kind)) return null
  if (typeof id !== 'string' || !UUID_RE.test(id)) return null
  return { kind: kind as SubjectKind, id }
}

function parseNotes(body: Record<string, unknown>): { notes: string; kind: NotesKind } | string {
  const notes = typeof body.notes === 'string' ? body.notes.trim() : ''
  if (notes.length < MIN_NOTES_CHARS) return `Paste at least ${MIN_NOTES_CHARS} characters of notes.`
  if (notes.length > MAX_NOTES_CHARS) return `Notes are limited to ${MAX_NOTES_CHARS.toLocaleString('en-US')} characters.`
  const kind = body.notesKind ?? 'manual_notes'
  if (typeof kind !== 'string' || !(NOTES_KINDS as readonly string[]).includes(kind)) return 'Invalid notesKind.'
  return { notes, kind: kind as NotesKind }
}

export function createAdminCallsHandler(deps: AdminCallsDeps) {
  const now = deps.now ?? (() => new Date())

  async function runExtraction(callId: string, audience: CallAudience, notes: string, kind: NotesKind): Promise<Response> {
    await deps.saveNotes(callId, kind, notes)
    const result = await extractCall({ notes, audience, kind }, { chat: deps.chat, model: deps.model })
    if (!result.ok) return json({ error: `Extraction failed: ${result.error}. The notes are saved; try again.`, callId }, 502)
    await deps.saveExtraction(callId, result.extraction, kind, deps.model)
    return json({ callId, extraction: result.extraction, followUp: await maybeDraftFollowUp(callId, result.extraction) }, 200)
  }

  /** Drafting never fails the extraction: on any error there's just no draft. */
  async function maybeDraftFollowUp(callId: string, extraction: CallExtraction) {
    try {
      if (!wantsFollowUp(extraction)) return null
      const recipient = await deps.followUpRecipient(callId)
      if (!recipient) return null
      const draft = await draftFollowUp(extraction, recipient, { chat: deps.chat, model: deps.model, siteUrl: deps.siteUrl })
      const saved = await deps.saveFollowUpDraft(callId, draft)
      return saved ? { id: saved.id, subject: draft.subject, body: draft.body, usedFallback: draft.usedFallback, status: 'pending_approval' } : null
    } catch (err) {
      console.error('admin-calls: follow-up draft failed', err)
      return null
    }
  }

  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401)

    let body: Record<string, unknown>
    try {
      const parsed = await req.json()
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'Invalid JSON body' }, 400)
      body = parsed as Record<string, unknown>
    } catch {
      return json({ error: 'Invalid JSON body' }, 400)
    }

    try {
      const userId = await deps.getCallerUserId(authHeader)
      if (!userId) return json({ error: 'Unauthorized' }, 401)
      let admin: boolean
      try {
        admin = await deps.isAdmin(authHeader)
      } catch (err) {
        console.error('admin-calls: role check failed', err)
        return json({ error: 'Failed to verify admin status' }, 500)
      }
      if (!admin) return json({ error: 'Only admins can access calls' }, 403)

      switch (body.action) {
        case 'search': {
          const query = typeof body.query === 'string' ? body.query.trim() : ''
          if (query.length < 2) return json({ subjects: [] }, 200)
          return json({ subjects: await deps.searchSubjects(query.slice(0, 100)) }, 200)
        }
        case 'log': {
          const subject = parseSubject(body.subject)
          if (!subject) return json({ error: 'Pick who the call was with.' }, 400)
          const notes = parseNotes(body)
          if (typeof notes === 'string') return json({ error: notes }, 400)
          const direction = body.direction === 'inbound' || body.direction === 'outbound' ? body.direction : null
          let occurredAt = now().toISOString()
          if (body.occurredAt !== undefined && body.occurredAt !== null && body.occurredAt !== '') {
            const t = new Date(String(body.occurredAt))
            if (Number.isNaN(t.getTime()) || t.getTime() > now().getTime() + 60_000) return json({ error: 'Invalid call time.' }, 400)
            occurredAt = t.toISOString()
          }
          const audience = await deps.subjectAudience(subject)
          if (!audience) return json({ error: 'That person or organization no longer exists.' }, 404)
          const callId = await deps.createManualCall({ subject, direction, occurredAt, loggedBy: await deps.getProfileId(userId) })
          return await runExtraction(callId, audience, notes.notes, notes.kind)
        }
        case 'extract': {
          const callId = typeof body.callId === 'string' && UUID_RE.test(body.callId) ? body.callId : null
          if (!callId) return json({ error: 'Invalid callId' }, 400)
          const notes = parseNotes(body)
          if (typeof notes === 'string') return json({ error: notes }, 400)
          const audience = await deps.callAudience(callId)
          if (!audience) return json({ error: 'Call not found' }, 404)
          return await runExtraction(callId, audience, notes.notes, notes.kind)
        }
        case 'list': {
          const view = body.view === 'triage' ? 'triage' : 'recent'
          return json({ calls: await deps.listCalls(view) }, 200)
        }
        case 'assign': {
          const callId = typeof body.callId === 'string' && UUID_RE.test(body.callId) ? body.callId : null
          const subject = parseSubject(body.subject)
          if (!callId || !subject) return json({ error: 'Invalid callId or subject' }, 400)
          if (!(await deps.subjectAudience(subject))) return json({ error: 'That person or organization no longer exists.' }, 404)
          return (await deps.assignSubject(callId, subject)) ? json({ ok: true }, 200) : json({ error: 'Call not found or already assigned' }, 404)
        }
        case 'disposition': {
          const callId = typeof body.callId === 'string' && UUID_RE.test(body.callId) ? body.callId : null
          const disposition = typeof body.disposition === 'string' && (DISPOSITIONS as readonly string[]).includes(body.disposition)
            ? (body.disposition as Disposition)
            : null
          if (!callId || !disposition) return json({ error: 'Invalid callId or disposition' }, 400)
          return (await deps.setDisposition(callId, disposition)) ? json({ ok: true }, 200) : json({ error: 'Call not found' }, 404)
        }
        case 'followups':
          return json({ drafts: await deps.listFollowUpDrafts() }, 200)
        case 'approve_followup': {
          const draftId = typeof body.draftId === 'string' && UUID_RE.test(body.draftId) ? body.draftId : null
          if (!draftId) return json({ error: 'Invalid draftId' }, 400)
          const edited = checkEditedFollowUp(body.subject, body.body)
          if (typeof edited === 'string') return json({ error: edited }, 422)
          const claimed = await deps.claimFollowUpDraft(draftId, await deps.getProfileId(userId), edited.subject, edited.body)
          if (!claimed) return json({ error: 'Draft not found, already sent, or being sent.' }, 409)
          let sent: { success: boolean; emailEventId: string | null; error?: string }
          try {
            sent = await deps.sendFollowUp(claimed.callId, edited.subject, edited.body)
          } catch (err) {
            sent = { success: false, emailEventId: null, error: err instanceof Error ? err.message : String(err) }
          }
          await deps.finishFollowUpDraft(draftId, { sent: sent.success, emailEventId: sent.emailEventId, error: sent.success ? null : sent.error ?? 'send failed' })
          return sent.success
            ? json({ ok: true, emailEventId: sent.emailEventId }, 200)
            : json({ error: `Not sent: ${sent.error ?? 'send failed'}. The draft is kept; you can approve it again.` }, 502)
        }
        case 'discard_followup': {
          const draftId = typeof body.draftId === 'string' && UUID_RE.test(body.draftId) ? body.draftId : null
          if (!draftId) return json({ error: 'Invalid draftId' }, 400)
          return (await deps.discardFollowUpDraft(draftId)) ? json({ ok: true }, 200) : json({ error: 'Draft not found or already sent' }, 404)
        }
        case 'sync': {
          const result = await deps.syncNow()
          if (result.error) return json({ error: `RingCentral sync failed: ${result.error}`, result }, 502)
          return json({ result }, 200)
        }
        default:
          return json({ error: 'Unrecognized action' }, 400)
      }
    } catch (err) {
      console.error('admin-calls: unexpected error', err)
      return json({ error: err instanceof Error ? err.message : 'Internal server error' }, 500)
    }
  }
}
