import { supabase } from '@/lib/supabase'
import { parseFunctionsInvokeError } from '@/lib/parse-functions-invoke-error'
import type { CallSubjectKind } from '@/lib/adminCalls'

// Backed by the admin-call-queue edge function. Numbers and emails arrive masked; startCall
// returns the one full number being dialled.

export type CallQueueExclusion = 'suppressed' | 'do_not_contact' | 'stopped' | 'ineligible' | 'no_segment' | 'max_attempts' | 'too_soon'

export interface CallQueueRow {
  subject: { kind: CallSubjectKind; id: string }
  name: string | null
  organization: string | null
  emailMasked: string | null
  phoneMasked: string
  audience: string
  score: number
  why: string[]
  lastContactAt: string | null
  attempts14d: number
  script: { key: string; label: string; state: 'approved' | 'not_approved' | 'withheld'; text: string | null }
}

async function invoke<T>(body: Record<string, unknown>): Promise<{ data: T | null; error: Error | null }> {
  const { data, error } = await supabase.functions.invoke('admin-call-queue', { body })
  return error ? { data: null, error: new Error(await parseFunctionsInvokeError(error)) } : { data: data as T, error: null }
}

export const adminCallQueueAPI = {
  list: () => invoke<{ rows: CallQueueRow[]; excluded: Partial<Record<CallQueueExclusion, number>> }>({ action: 'list' }),
  /** Creates the call row before dialling so the RingCentral sync can attach the real call. */
  startCall: (subject: { kind: CallSubjectKind; id: string }) => invoke<{ callId: string; phone: string }>({ action: 'start_call', subject }),
}
