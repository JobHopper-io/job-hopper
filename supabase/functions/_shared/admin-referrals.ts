/**
 * Admin backend for /admin/referrals (admin-referrals edge function).
 *   GET   admin_referral_queue(): eligible referrals, pending ambassador applications,
 *         reward amounts
 *   POST  { kind: 'reward' | 'application', id, decision: 'approved' | 'rejected', note? }
 * Admin or super_admin only; the SQL functions re-check the role of the profile they record
 * as the decider, so this check isn't the only one.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status })

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const NOTE_MAX = 500

export type DecisionKind = 'reward' | 'application'

/** A database error with its SQLSTATE, as supabase-js returns it. */
export interface DbError { message: string; code?: string }

export interface AdminReferralsDeps {
  getCallerUserId(authHeader: string): Promise<string | null>
  /** admin or super_admin. Throws if the role check itself fails. */
  isAdmin(authHeader: string): Promise<boolean>
  getProfileId(userId: string): Promise<string | null>
  loadQueue(): Promise<{ data: unknown; error: DbError | null }>
  decide(kind: DecisionKind, args: { id: string; adminProfileId: string; decision: 'approved' | 'rejected'; note: string | null }):
    Promise<{ data: unknown; error: DbError | null }>
}

export function parseDecisionBody(body: unknown):
  | { ok: true; kind: DecisionKind; id: string; decision: 'approved' | 'rejected'; note: string | null }
  | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid JSON body' }
  const b = body as Record<string, unknown>
  if (b.kind !== 'reward' && b.kind !== 'application') return { ok: false, error: 'kind must be reward or application' }
  if (typeof b.id !== 'string' || !UUID_RE.test(b.id)) return { ok: false, error: 'Invalid id' }
  if (b.decision !== 'approved' && b.decision !== 'rejected') return { ok: false, error: 'decision must be approved or rejected' }
  let note: string | null = null
  if (b.note !== undefined && b.note !== null) {
    if (typeof b.note !== 'string') return { ok: false, error: 'Invalid note' }
    note = b.note.trim() || null
    if (note && note.length > NOTE_MAX) return { ok: false, error: `note must be at most ${NOTE_MAX} characters` }
  }
  return { ok: true, kind: b.kind, id: b.id, decision: b.decision, note }
}

/** SQLSTATE from the decide functions → HTTP status. */
function statusFor(err: DbError): number {
  if (err.code === '42501') return 403 // not an admin
  if (err.code === 'P0002') return 409 // not eligible / not pending / no reward amount
  if (err.code === '22023' || err.code === '23505') return 400
  return 500
}

export function createAdminReferralsHandler(deps: AdminReferralsDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    if (req.method !== 'GET' && req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Missing authorization header' }, 401)

    try {
      const userId = await deps.getCallerUserId(authHeader)
      if (!userId) return json({ error: 'Unauthorized' }, 401)
      let admin: boolean
      try {
        admin = await deps.isAdmin(authHeader)
      } catch (err) {
        console.error('admin-referrals: role check failed', err)
        return json({ error: 'Failed to verify admin status' }, 500)
      }
      if (!admin) return json({ error: 'Only admins can review referrals' }, 403)

      if (req.method === 'POST') {
        let body: unknown
        try {
          body = await req.json()
        } catch {
          return json({ error: 'Invalid JSON body' }, 400)
        }
        const parsed = parseDecisionBody(body)
        if (!parsed.ok) return json({ error: parsed.error }, 400)
        const adminProfileId = await deps.getProfileId(userId)
        if (!adminProfileId) return json({ error: 'Admin has no profile' }, 403)
        const { error } = await deps.decide(parsed.kind, {
          id: parsed.id, adminProfileId, decision: parsed.decision, note: parsed.note,
        })
        if (error) {
          const status = statusFor(error)
          if (status === 500) console.error('admin-referrals: decide failed', error)
          return json({ error: status === 500 ? 'Internal server error' : error.message }, status)
        }
      }

      const { data, error } = await deps.loadQueue()
      if (error) throw new Error(error.message)
      return json(data, 200)
    } catch (err) {
      console.error('admin-referrals: unexpected error', err)
      return json({ error: 'Internal server error' }, 500)
    }
  }
}
