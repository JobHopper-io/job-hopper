// Admin-only backend for /admin/call-queue: the ranked call queue with call scripts, and
// "start call" (creates the calls row before dialling so ringcentral-sync can attach the
// RingCentral call to it). Logic and tests: _shared/admin-call-queue.ts, call-queue.ts and
// call-scripts.ts. Phone numbers leave the server masked except for the one being dialled.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { createAdminCallQueueHandler } from '../_shared/admin-call-queue.ts'
import type { CallQueueFacts } from '../_shared/call-queue.ts'
import { loadApprovedTemplateKeys } from '../_shared/email-template-registry.ts'
import { assignSegment, type RecoveryCandidate } from '../_shared/revenue-recovery-segments.ts'

const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const db = createClient(supabaseUrl, serviceRoleKey)
const userClientFor = (authHeader: string) =>
  createClient(supabaseUrl, serviceRoleKey, { global: { headers: { Authorization: authHeader } } })

const SUBJECT_COLUMN = { prospect: 'prospect_id', institutional_lead: 'institutional_lead_id', profile: 'profile_id' } as const

async function allRows<T>(rpc: string): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.rpc(rpc).range(from, from + 999)
    if (error) throw new Error(`${rpc}: ${error.message}`)
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) return out
  }
}

serve(createAdminCallQueueHandler({
  getCallerUserId: async (authHeader) => {
    const { data, error } = await userClientFor(authHeader).auth.getUser()
    return error || !data.user ? null : data.user.id
  },
  isAdmin: async (authHeader) => {
    const { data, error } = await userClientFor(authHeader).rpc('current_user_has_role', { role_name: 'admin' })
    if (error) throw error
    return data === true
  },
  getProfileId: async (userId) => {
    const { data } = await db.from('profiles').select('id').eq('auth_user_id', userId).maybeSingle()
    return data?.id ?? null
  },
  loadFacts: () => allRows<CallQueueFacts>('call_queue_facts'),
  async loadSegments(nowMs) {
    const candidates = await allRows<RecoveryCandidate>('recovery_candidates')
    return new Map(candidates.map((c) => [c.profile_id, assignSegment(c, nowMs)]))
  },
  loadApprovedKeys: () => loadApprovedTemplateKeys(db),
  async createQueueCall({ subject, phone, loggedBy, occurredAt }) {
    const { data, error } = await db.from('calls').insert({
      source: 'queue',
      [SUBJECT_COLUMN[subject.kind]]: subject.id,
      status: 'scheduled',
      direction: 'outbound',
      counterpart_phone: phone,
      occurred_at: occurredAt,
      logged_by: loggedBy,
      transcript_status: 'not_recorded',
    }).select('id').single()
    if (error) throw new Error(`calls insert: ${error.message}`)
    return data.id as string
  },
}))
