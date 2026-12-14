// Admin-only backend for /admin/calls: the manual call-notes fallback (paste notes ->
// extraction), the RingCentral triage list (unmatched calls), call dispositions and the
// post-call follow-up drafts (sent only when a rep approves one), and "Sync now" for RingCentral.
// Logic, validation and tests: _shared/admin-calls.ts and _shared/call-extraction.ts.
// Phone numbers and emails leave the server masked.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { createAdminCallsHandler, type SubjectKind, type SubjectOption, type SubjectRef } from '../_shared/admin-calls.ts'
import { maskEmail } from '../_shared/admin-prospects.ts'
import type { CallAudience } from '../_shared/call-extraction.ts'
import { extractionRow } from '../_shared/call-extraction.ts'
import { callChatCompletion } from '../_shared/llm.ts'
import { sendEmail } from '../_shared/email.ts'
import { outreachFooter, renderHtmlBody, REPLY_TO_DEFAULT } from '../_shared/outbound-templates.mjs'
import { getFooterLinksForProfile } from '../_shared/unsubscribe-token.ts'
import { runRingCentralSync } from '../_shared/ringcentral-sync.ts'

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

const firstWord = (s: string | null | undefined) => s?.trim().split(/\s+/)[0] || null

/** Whoever the call is with, if we have an email for them. */
async function recipientFor(callId: string) {
  const { data: call, error } = await db.from('calls').select('profile_id, prospect_id, institutional_lead_id').eq('id', callId).maybeSingle()
  if (error) throw new Error(`calls: ${error.message}`)
  if (!call) return null
  const ids = { profileId: call.profile_id as string | null, prospectId: call.prospect_id as string | null, leadId: call.institutional_lead_id as string | null }
  if (ids.prospectId) {
    const { data } = await db.from('prospects').select('email_normalized, first_name, kind').eq('id', ids.prospectId).maybeSingle()
    return data?.email_normalized
      ? { ...ids, email: data.email_normalized as string, firstName: firstWord(data.first_name), audience: data.kind === 'institution_contact' ? 'b2b' as const : 'b2c' as const }
      : null
  }
  if (ids.leadId) {
    const { data } = await db.from('institutional_leads').select('contact_email, decision_maker_name').eq('id', ids.leadId).maybeSingle()
    return data?.contact_email ? { ...ids, email: data.contact_email as string, firstName: firstWord(data.decision_maker_name), audience: 'b2b' as const } : null
  }
  if (ids.profileId) {
    const { data } = await db.from('profiles').select('email, first_name').eq('id', ids.profileId).maybeSingle()
    return data?.email ? { ...ids, email: data.email as string, firstName: firstWord(data.first_name), audience: 'b2c' as const } : null
  }
  return null
}

const OPEN_DRAFT = ['pending_approval', 'send_failed']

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
    // Notes on a call started from the queue mean it happened, even if RingCentral never reports it.
    const { error: doneError } = await db.from('calls').update({ status: 'completed' }).eq('id', callId).eq('status', 'scheduled')
    if (doneError) throw new Error(`calls complete: ${doneError.message}`)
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

  async followUpRecipient(callId) {
    const r = await recipientFor(callId)
    return r ? { email: r.email, firstName: r.firstName, audience: r.audience } : null
  },

  async saveFollowUpDraft(callId, draft) {
    const { error: delError } = await db.from('call_followup_drafts').delete().eq('call_id', callId)
      .in('status', [...OPEN_DRAFT, 'discarded'])
    if (delError) throw new Error(`call_followup_drafts delete: ${delError.message}`)
    // A sent (or sending) draft for this call stays; the unique call_id makes this a no-op then.
    const { data, error } = await db.from('call_followup_drafts')
      .upsert({ call_id: callId, subject: draft.subject, body: draft.body, used_fallback: draft.usedFallback }, { onConflict: 'call_id', ignoreDuplicates: true })
      .select('id')
    if (error) throw new Error(`call_followup_drafts insert: ${error.message}`)
    return data?.[0] ? { id: data[0].id as string } : null
  },

  async listFollowUpDrafts() {
    const { data, error } = await db.from('call_followup_drafts')
      .select('id, call_id, subject, body, status, used_fallback, created_at, last_error, call:calls(occurred_at, profile_id, prospect_id, institutional_lead_id)')
      .in('status', OPEN_DRAFT).order('created_at', { ascending: false }).limit(50)
    if (error) throw new Error(`call_followup_drafts list: ${error.message}`)
    return Promise.all((data ?? []).map(async (d) => {
      const r = await recipientFor(d.call_id as string)
      return { ...d, to_masked: r ? maskEmail(r.email) : null }
    }))
  },

  async claimFollowUpDraft(draftId, approvedBy, subject, body) {
    const { data, error } = await db.from('call_followup_drafts')
      .update({ status: 'sending', subject, body, approved_by: approvedBy, approved_at: new Date().toISOString(), last_error: null })
      .eq('id', draftId).in('status', OPEN_DRAFT).select('call_id')
    if (error) throw new Error(`call_followup_drafts claim: ${error.message}`)
    return data?.[0] ? { callId: data[0].call_id as string } : null
  },

  async sendFollowUp(callId, subject, body) {
    const to = await recipientFor(callId)
    if (!to) return { success: false, emailEventId: null, error: 'no email address for this call' }
    // Marketing like outreach: the postal address and a signed unsubscribe link, or nothing is sent.
    const postalAddress = Deno.env.get('OUTBOUND_POSTAL_ADDRESS')?.trim()
    if (!postalAddress) return { success: false, emailEventId: null, error: 'OUTBOUND_POSTAL_ADDRESS is not set' }
    const { unsubscribeUrl } = await getFooterLinksForProfile(null, to.email, 'marketing')
    const footer = outreachFooter(unsubscribeUrl, postalAddress)
    const result = await sendEmail({
      kind: 'marketing',
      unsubscribeUrl,
      to: to.email,
      subject,
      text: body + footer.text,
      html: renderHtmlBody(body, null) + footer.html,
      category: 'call_followup',
      fromName: 'Job-Hopper Team',
      replyTo: REPLY_TO_DEFAULT,
      eventType: 'outbound',
      campaign: 'call_followup',
      templateKey: 'call_followup',
      profileId: to.profileId,
      prospectId: to.prospectId,
      institutionalLeadId: to.leadId,
      payload: { call_id: callId },
      supabase: db,
    })
    return { success: result.success, emailEventId: result.emailEventId ?? null, error: result.error }
  },

  async finishFollowUpDraft(draftId, r) {
    const { error } = await db.from('call_followup_drafts')
      .update({ status: r.sent ? 'sent' : 'send_failed', email_event_id: r.emailEventId, last_error: r.error?.slice(0, 500) ?? null })
      .eq('id', draftId).eq('status', 'sending')
    if (error) throw new Error(`call_followup_drafts finish: ${error.message}`)
  },

  async discardFollowUpDraft(draftId) {
    const { data, error } = await db.from('call_followup_drafts').update({ status: 'discarded' }).eq('id', draftId).in('status', OPEN_DRAFT).select('id')
    if (error) throw new Error(`call_followup_drafts discard: ${error.message}`)
    return (data ?? []).length > 0
  },

  // Upserts are idempotent and the window overlaps, so a manual run alongside the
  // scheduled one is harmless; neither moves the other's schedule.
  syncNow: () => runRingCentralSync(db, Deno.env, new Date()),

  siteUrl: Deno.env.get('SITE_URL') || 'https://job-hopper.io',
  chat: callChatCompletion,
  // midium's cloud tier name; hosted sets LLM_MODEL_WHY_FIT to the same.
  model: Deno.env.get('LLM_MODEL_CALL_EXTRACTION') || Deno.env.get('LLM_MODEL_WHY_FIT') || 'lite',
}))
