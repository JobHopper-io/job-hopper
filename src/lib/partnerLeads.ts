import { supabase } from '@/lib/supabase'
import { parseFunctionsInvokeError, errorMessageFromInvokeData } from '@/lib/parse-functions-invoke-error'

/** Matches institutional_leads.category — see docs/db-schema-summary.md. */
export type PartnerLeadCategory = 'university' | 'employer' | 'career_partner' | 'workforce_org'

export interface PartnerLeadSubmission {
  organizationName: string
  category: PartnerLeadCategory
  email: string
  name: string
  title: string
  /** Students the org wants covered (institutional_leads.estimated_seats). */
  estimatedSeats?: number | null
  /** Total enrollment (institutional_leads.student_size). */
  studentSize?: number | null
  /** Corporate inquiry (employer / career_partner only): lands the lead at stage 'replied'. */
  inquiry?: CorporateInquiry
}

/** Mirrors TIMELINES in supabase/functions/_shared/partner-lead.ts. */
export const INQUIRY_TIMELINES = [
  { value: 'now', label: 'Now' },
  { value: '1_3_months', label: 'In 1-3 months' },
  { value: '3_6_months', label: 'In 3-6 months' },
  { value: 'exploring', label: 'Just exploring' },
] as const
export type InquiryTimeline = (typeof INQUIRY_TIMELINES)[number]['value']

export interface CorporateInquiry {
  layoffSize: number | null
  employeeCount: number | null
  timeline: InquiryTimeline | null
}

export const partnerLeadsAPI = {
  async submit(submission: PartnerLeadSubmission): Promise<{ error: Error | null }> {
    const { data, error } = await supabase.functions.invoke<{ success?: boolean; error?: string }>(
      'submit-partner-lead',
      { body: submission },
    )
    if (error) {
      return { error: new Error(await parseFunctionsInvokeError(error)) }
    }
    const dataError = errorMessageFromInvokeData(data)
    if (dataError) {
      return { error: new Error(dataError) }
    }
    return { error: null }
  },
}
