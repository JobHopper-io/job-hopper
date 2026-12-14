/**
 * Request handling for the admin-call-queue edge function (/admin/call-queue). POST { action }:
 *
 *   list        {}            -> { rows, excluded }
 *                 ranked queue (call-queue.ts) with each person's call script next to them
 *                 (call-scripts.ts; only scripts approved for their current wording)
 *   start_call  { subject }   -> { callId, phone }
 *                 re-checks the person is still in the queue, then creates the calls row
 *                 (source 'queue', status 'scheduled', outbound) BEFORE the rep dials, so
 *                 ringcentral-sync attaches the RingCentral call to it. phone is the full
 *                 number for the tel: link; the list itself only carries masked numbers.
 */
import { buildCallQueue, type CallQueueFacts, type QueueRow, type SubjectKind } from './call-queue.ts'
import { scriptForQueue } from './call-scripts.ts'
import { type RevenueRecoverySegmentKey, SEGMENT_LABELS } from './revenue-recovery-segments.ts'
import { maskEmail } from './admin-prospects.ts'

const SUBJECT_KINDS: readonly SubjectKind[] = ['prospect', 'institutional_lead', 'profile']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface AdminCallQueueDeps {
  getCallerUserId: (authHeader: string) => Promise<string | null>
  isAdmin: (authHeader: string) => Promise<boolean>
  getProfileId: (userId: string) => Promise<string | null>
  loadFacts: () => Promise<CallQueueFacts[]>
  /** Recovery segment per recovery-candidate profile id. */
  loadSegments: (nowMs: number) => Promise<Map<string, RevenueRecoverySegmentKey | null>>
  loadApprovedKeys: () => Promise<Set<string>>
  createQueueCall: (row: { subject: { kind: SubjectKind; id: string }; phone: string; loggedBy: string | null; occurredAt: string }) => Promise<string>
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

const maskPhone = (p: string) => `${p.slice(0, 2)}•••${p.slice(-4)}`

function segmentLabel(r: QueueRow): string | null {
  if (r.recoverySegment) return SEGMENT_LABELS[r.recoverySegment]
  if (r.facts.lead_stage) return `Lead stage: ${r.facts.lead_stage}`
  const segs = (r.facts.segments ?? []).map((s) => s.replace(/_/g, ' '))
  return segs.length ? segs.join(', ') : null
}

function toListRow(r: QueueRow, approved: ReadonlySet<string>) {
  const f = r.facts
  return {
    subject: { kind: f.subject_kind, id: f.subject_id },
    name: f.display_name,
    organization: f.organization,
    emailMasked: maskEmail(f.email),
    phoneMasked: maskPhone(f.phone),
    audience: f.audience,
    score: r.score,
    why: r.why,
    lastContactAt: f.last_contact_at,
    attempts14d: f.attempts_14d,
    script: scriptForQueue(f.audience, {
      name: f.display_name?.split(/\s+/)[0] ?? null,
      organization: f.organization,
      targetRole: f.target_job_title,
      segment: segmentLabel(r),
      lastNextStep: f.last_next_step,
      pastObjections: f.past_objections,
    }, approved),
  }
}

export function createAdminCallQueueHandler(deps: AdminCallQueueDeps) {
  const now = deps.now ?? (() => new Date())

  async function queue() {
    const nowMs = now().getTime()
    const [facts, segments] = await Promise.all([deps.loadFacts(), deps.loadSegments(nowMs)])
    return buildCallQueue(facts, segments, nowMs)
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
        console.error('admin-call-queue: role check failed', err)
        return json({ error: 'Failed to verify admin status' }, 500)
      }
      if (!admin) return json({ error: 'Only admins can access the call queue' }, 403)

      switch (body.action) {
        case 'list': {
          const [{ rows, excluded }, approved] = await Promise.all([queue(), deps.loadApprovedKeys()])
          return json({ rows: rows.slice(0, 200).map((r) => toListRow(r, approved)), excluded }, 200)
        }
        case 'start_call': {
          const s = body.subject as Record<string, unknown> | undefined
          const kind = typeof s?.kind === 'string' && (SUBJECT_KINDS as readonly string[]).includes(s.kind) ? (s.kind as SubjectKind) : null
          const id = typeof s?.id === 'string' && UUID_RE.test(s.id) ? s.id : null
          if (!kind || !id) return json({ error: 'Invalid subject' }, 400)
          // Same rules as the list, at the moment of dialling: no stale-tab calls.
          const row = (await queue()).rows.find((r) => r.facts.subject_kind === kind && r.facts.subject_id === id)
          if (!row) return json({ error: 'Not in the queue any more (stopped, suppressed, or called too recently).' }, 409)
          const callId = await deps.createQueueCall({
            subject: { kind, id }, phone: row.facts.phone, loggedBy: await deps.getProfileId(userId), occurredAt: now().toISOString(),
          })
          return json({ callId, phone: row.facts.phone }, 200)
        }
        default:
          return json({ error: 'Unrecognized action' }, 400)
      }
    } catch (err) {
      console.error('admin-call-queue: unexpected error', err)
      return json({ error: err instanceof Error ? err.message : 'Internal server error' }, 500)
    }
  }
}
