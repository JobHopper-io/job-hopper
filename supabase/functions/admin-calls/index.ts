// Admin-only backend for /admin/calls: the manual call-notes fallback (paste notes ->
// extraction), the RingCentral triage list (unmatched calls) and call dispositions.
// Logic, validation and tests: _shared/admin-calls.ts and _shared/call-extraction.ts.
// Phone numbers and emails leave the server masked.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { createAdminCallsHandler, type SubjectKind, type SubjectOption, type SubjectRef } from '../_shared/admin-calls.ts'
import { maskEmail } from '../_shared/admin-prospects.ts'
import type { CallAudience } from '../_shared/call-extraction.ts'
import { extractionRow } from '../_shared/call-extraction.ts'
import { callChatCompletion } from '../_shared/llm.ts'

const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const db = createClient(supabaseUrl, serviceRoleKey)
const userClientFor = (authHeader: string) =>
  createClient(supabaseUrl, serviceRoleKey, { global: { headers: { Authorization: authHeader } } })

const SUBJECT_COLUMN: Record<SubjectKind, 'prospect_id' | 'institutional_lead_id' | 'profile_id'> = {
  prospect: 'prospect_id',
  institutional_lead: 'institutional_lead_id',
  profile: 'profile_id',
}
const TRANSCRIPT_RETENTION_DAYS = 90

const fullName = (r: { first_name?: string | null; last_name?: string | null }) =>
  [r.first_name, r.last_name].filter(Boolean).join(' ').trim()

const maskPhone = (p: string | null) => (p ? `${p.slice(0, 2)}•••${p.slice(-4)}` : null)

function leadAudience(category: string | null): CallAudience {
  return category === 'employer' ? 'employer' : 'institution'
}

async function audienceOf(subject: SubjectRef): Promise<CallAudience | null> {
  if (subject.kind === 'profile') {
    const { data } = await db.from('profiles').select('id').eq('id', subject.id).maybeSingle()
    return data ? 'job_seeker' : null
  }
  if (subject.kind === 'prospect') {
    const { data } = await db.from('prospects').select('kind').eq('id', subject.id).maybeSingle()
    return data ? (data.kind === 'institution_contact' ? 'institution' : 'job_seeker') : null
  }
  const { data } = await db.from('institutional_leads').select('category').eq('id', subject.id).maybeSingle()
  return data ? leadAudience(data.category) : null
}

const LIST_COLUMNS = [
  'id, source, occurred_at, direction, duration_seconds, result, status, counterpart_phone, has_recording',
  'recording_consent, consent_reason, transcript_status, disposition, profile_id, prospect_id, institutional_lead_id',
  'prospects(first_name, last_name), institutional_leads(organization_name), profile:profiles!calls_profile_id_fkey(first_name, last_name)',
  'call_extractions(goals, needs, next_steps, suggested_disposition, confidence_score, input_kind)',
].join(', ')

serve(createAdminCallsHandler({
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

  async searchSubjects(query) {
    // Letters, digits and a few separators only, so the text is safe inside .or().
    const q = query.replace(/[^\p{L}\p{N} @._-]/gu, ' ').trim()
    if (!q) return []
    const like = `%${q}%`
    const [prospects, leads, profiles] = await Promise.all([
      db.from('prospects').select('id, first_name, last_name, email_normalized, target_job_title')
        .or(`first_name.ilike.${like},last_name.ilike.${like},email_normalized.ilike.${like}`).limit(8),
      db.from('institutional_leads').select('id, organization_name, decision_maker_name, contact_email, category')
        .or(`organization_name.ilike.${like},decision_maker_name.ilike.${like},contact_email.ilike.${like}`).limit(8),
      db.from('profiles').select('id, first_name, last_name, email')
        .or(`first_name.ilike.${like},last_name.ilike.${like},email.ilike.${like}`).limit(8),
    ])
    for (const r of [prospects, leads, profiles]) if (r.error) throw new Error(`search: ${r.error.message}`)
    const out: SubjectOption[] = [
      ...(prospects.data ?? []).map((p) => ({
        kind: 'prospect' as const, id: p.id, label: fullName(p) || 'Prospect',
        detail: [p.target_job_title, maskEmail(p.email_normalized)].filter(Boolean).join(' · ') || null,
      })),
      ...(leads.data ?? []).map((l) => ({
        kind: 'institutional_lead' as const, id: l.id, label: l.organization_name,
        detail: [l.decision_maker_name, l.category, maskEmail(l.contact_email)].filter(Boolean).join(' · ') || null,
      })),
      ...(profiles.data ?? []).map((p) => ({
        kind: 'profile' as const, id: p.id, label: fullName(p) || 'User', detail: maskEmail(p.email),
      })),
    ]
    return out
  },

  subjectAudience: audienceOf,

  async callAudience(callId) {
    const { data, error } = await db.from('calls').select('profile_id, prospect_id, institutional_lead_id').eq('id', callId).maybeSingle()
    if (error) throw new Error(`calls: ${error.message}`)
    if (!data) return null
    if (data.prospect_id) return (await audienceOf({ kind: 'prospect', id: data.prospect_id })) ?? 'job_seeker'
    if (data.institutional_lead_id) return (await audienceOf({ kind: 'institutional_lead', id: data.institutional_lead_id })) ?? 'institution'
    return 'job_seeker'
  },

  async createManualCall(row) {
    const { data, error } = await db.from('calls').insert({
      source: 'manual',
      [SUBJECT_COLUMN[row.subject.kind]]: row.subject.id,
      direction: row.direction,
      occurred_at: row.occurredAt,
      status: 'completed',
      transcript_status: 'manual_notes',
      logged_by: row.loggedBy,
    }).select('id').single()
    if (error) throw new Error(`calls insert: ${error.message}`)
    return data.id as string
  },

  async saveNotes(callId, kind, body) {
    const created = new Date()
    const { error } = await db.from('call_transcripts').upsert({
      call_id: callId,
      kind,
      body,
      created_at: created.toISOString(),
      expires_at: new Date(created.getTime() + TRANSCRIPT_RETENTION_DAYS * 86_400_000).toISOString(),
    }, { onConflict: 'call_id' })
    if (error) throw new Error(`call_transcripts: ${error.message}`)
    const { error: callError } = await db.from('calls').update({ transcript_status: 'manual_notes' }).eq('id', callId)
    if (callError) throw new Error(`calls update: ${callError.message}`)
  },

  async saveExtraction(callId, extraction, kind, model) {
    const { error } = await db.from('call_extractions').upsert(extractionRow(callId, extraction, kind, model), { onConflict: 'call_id' })
    if (error) throw new Error(`call_extractions: ${error.message}`)
    // Objections are replaced with the latest extraction's.
    const { error: delError } = await db.from('objections').delete().eq('call_id', callId)
    if (delError) throw new Error(`objections delete: ${delError.message}`)
    if (extraction.objections.length) {
      const { error: insError } = await db.from('objections').insert(
        extraction.objections.map((o) => ({ call_id: callId, category: o.category, source: 'call', notes: o.quote })),
      )
      if (insError) throw new Error(`objections insert: ${insError.message}`)
    }
  },

  async listCalls(view) {
    let q = db.from('calls').select(LIST_COLUMNS).order('occurred_at', { ascending: false }).limit(50)
    if (view === 'triage') q = q.eq('source', 'ringcentral').is('profile_id', null).is('prospect_id', null).is('institutional_lead_id', null)
    const { data, error } = await q
    if (error) throw new Error(`calls list: ${error.message}`)
    return ((data ?? []) as unknown as Record<string, unknown>[]).map((row) => {
      const { counterpart_phone, prospects, institutional_leads, profile, call_extractions, ...rest } = row as Record<string, unknown> & {
        counterpart_phone: string | null
        prospects: { first_name: string | null; last_name: string | null } | null
        institutional_leads: { organization_name: string } | null
        profile: { first_name: string | null; last_name: string | null } | null
        call_extractions: unknown
      }
      return {
        ...rest,
        counterpart_phone_masked: maskPhone(counterpart_phone),
        subject_label: prospects ? fullName(prospects) || 'Prospect' : institutional_leads?.organization_name ?? (profile ? fullName(profile) || 'User' : null),
        extraction: (Array.isArray(call_extractions) ? call_extractions[0] ?? null : call_extractions ?? null) as unknown,
      }
    })
  },

  async assignSubject(callId, subject) {
    const { data, error } = await db.from('calls').update({ [SUBJECT_COLUMN[subject.kind]]: subject.id })
      .eq('id', callId).is('profile_id', null).is('prospect_id', null).is('institutional_lead_id', null).select('id')
    if (error) throw new Error(`calls assign: ${error.message}`)
    return (data ?? []).length > 0
  },

  async setDisposition(callId, disposition) {
    const { data, error } = await db.from('calls').update({ disposition }).eq('id', callId).select('id')
    if (error) throw new Error(`calls disposition: ${error.message}`)
    return (data ?? []).length > 0
  },

  chat: callChatCompletion,
  // midium's cloud tier name; hosted sets LLM_MODEL_WHY_FIT to the same.
  model: Deno.env.get('LLM_MODEL_CALL_EXTRACTION') || Deno.env.get('LLM_MODEL_WHY_FIT') || 'lite',
}))
