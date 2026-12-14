import { supabase } from '@/lib/supabase'
import { parseFunctionsInvokeError } from '@/lib/parse-functions-invoke-error'

// Backed by the admin-calls edge function (calls and call_extractions are service-role
// writes). Phone numbers and emails arrive masked.

export type CallSubjectKind = 'prospect' | 'institutional_lead' | 'profile'
export type CallNotesKind = 'manual_notes' | 'ringcentral_ai_notes'
export const CALL_DISPOSITIONS = ['interested', 'follow_up', 'not_interested', 'do_not_call', 'wrong_number'] as const
export type CallDisposition = (typeof CALL_DISPOSITIONS)[number]

export interface CallSubjectOption {
  kind: CallSubjectKind
  id: string
  label: string
  detail: string | null
}

export interface CallExtractionResult {
  goals: string[]
  needs: string[]
  objections: { category: string; quote: string }[]
  nextSteps: string[]
  painPoint: string | null
  targetRole: string | null
  sponsorshipContext: string | null
  buyingIntent: string | null
  timing: string | null
  promisedFollowUp: string | null
  recommendedNextAction: string | null
  suggestedDisposition: CallDisposition | null
  confidence: number | null
  droppedObjections: number
}

export interface AdminCallRow {
  id: string
  source: 'manual' | 'ringcentral'
  occurred_at: string
  direction: 'inbound' | 'outbound' | null
  duration_seconds: number | null
  result: string | null
  status: string
  has_recording: boolean
  recording_consent: boolean | null
  consent_reason: string | null
  transcript_status: string
  disposition: CallDisposition | null
  counterpart_phone_masked: string | null
  subject_label: string | null
  extraction: { goals: string[]; needs: string[]; next_steps: string[]; suggested_disposition: string | null } | null
}

/** callId: set when the call and notes were saved but the extraction failed (retry with extract). */
async function invoke<T>(body: Record<string, unknown>): Promise<{ data: T | null; error: Error | null; callId?: string }> {
  const { data, error } = await supabase.functions.invoke('admin-calls', { body })
  if (!error) return { data: data as T, error: null }
  let callId: string | undefined
  const ctx = (error as { context?: unknown }).context
  if (ctx instanceof Response) {
    try {
      const parsed = (await ctx.clone().json()) as { callId?: unknown }
      if (typeof parsed.callId === 'string') callId = parsed.callId
    } catch {
      // no JSON body: no callId
    }
  }
  return { data: null, error: new Error(await parseFunctionsInvokeError(error)), callId }
}

export const adminCallsAPI = {
  search: (query: string) => invoke<{ subjects: CallSubjectOption[] }>({ action: 'search', query }),
  logCall: (input: {
    subject: { kind: CallSubjectKind; id: string }
    notes: string
    notesKind: CallNotesKind
    direction: 'inbound' | 'outbound' | null
    occurredAt: string | null
  }) => invoke<{ callId: string; extraction: CallExtractionResult }>({ action: 'log', ...input }),
  extract: (callId: string, notes: string, notesKind: CallNotesKind) =>
    invoke<{ callId: string; extraction: CallExtractionResult }>({ action: 'extract', callId, notes, notesKind }),
  list: (view: 'recent' | 'triage') => invoke<{ calls: AdminCallRow[] }>({ action: 'list', view }),
  assign: (callId: string, subject: { kind: CallSubjectKind; id: string }) => invoke<{ ok: true }>({ action: 'assign', callId, subject }),
  setDisposition: (callId: string, disposition: CallDisposition) => invoke<{ ok: true }>({ action: 'disposition', callId, disposition }),
}
