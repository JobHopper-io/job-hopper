import { supabase } from '@/lib/supabase'
import { parseFunctionsInvokeError } from '@/lib/parse-functions-invoke-error'

// Backed by the admin-email-approvals edge function (template_approvals is service-role
// only). A template may be sent only while it's approved for its current content hash.

export type EmailTemplateStatus = 'approved' | 'changed' | 'never_approved'

export interface EmailTemplateApproval {
  template_key: string
  content_hash: string
  approved_by: string | null
  approved_at: string
  note: string | null
  /** True when this approval is for the template's current wording. */
  current: boolean
}

export interface EmailTemplateRow {
  key: string
  sequence: string
  sequenceLabel: string
  stage: number
  kind: 'recovery' | 'outreach' | 'proposal' | 'call_script' | 'job_alert' | 'challenge'
  /** A/B variant ('a' | 'b') of a campaign template; null when the template has none. */
  variant: string | null
  /** Part of a locked campaign: approvable, but nobody is enrolled in it yet. */
  locked: boolean
  contentHash: string
  status: EmailTemplateStatus
  preview: { subject: string; html: string; text: string }
  approvals: EmailTemplateApproval[]
}

export const adminEmailApprovalsAPI = {
  async list(): Promise<{ data: EmailTemplateRow[] | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-email-approvals', { method: 'GET' })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: (data as { templates: EmailTemplateRow[] }).templates, error: null }
  },

  /** contentHash is the hash the admin reviewed; the server refuses it (409) if the wording changed since. */
  async approve(templateKey: string, contentHash: string, note: string): Promise<{ data: EmailTemplateRow | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-email-approvals', {
      method: 'POST',
      body: { templateKey, contentHash, note: note.trim() || null },
    })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: (data as { template: EmailTemplateRow }).template, error: null }
  },
}
