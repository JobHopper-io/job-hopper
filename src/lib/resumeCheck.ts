import { supabase } from '@/lib/supabase'
import { parseFunctionsInvokeError } from '@/lib/parse-functions-invoke-error'

// Free public Resume Reality Check (/resume-check). Server side: the resume-check edge
// function (limits, storage, AI) and supabase/functions/_shared/resume-check.ts.

/** Same limit as the resume-checks bucket and the edge function. */
export const RESUME_CHECK_MAX_BYTES = 5 * 1024 * 1024
export const RESUME_CHECK_ACCEPT = '.pdf,.docx'

export type FeedbackSection = 'skills' | 'formatting' | 'achievements' | 'alignment'

export interface ResumeCheckFeedback {
  summary: string
  skills: string[]
  formatting: string[]
  achievements: string[]
  alignment: string[]
}

export interface ResumeCheckPreview {
  summary: string
  counts: Record<FeedbackSection, number>
}

/** The client-side check; the server checks size, name and file signature again. */
export function resumeFileProblem(file: File): string | null {
  const name = file.name.toLowerCase()
  if (!name.endsWith('.pdf') && !name.endsWith('.docx')) return 'Upload a PDF or Word (.docx) file.'
  if (file.size === 0) return 'The file is empty.'
  if (file.size > RESUME_CHECK_MAX_BYTES) return 'The file is larger than 5 MB.'
  return null
}

/** Signup link for the paid resume features, tagged as coming from this tool. */
export const RESUME_CHECK_SIGNUP_QUERY = { utm_source: 'resume_check', utm_medium: 'tool' } as const

/**
 * The signup is an in-app navigation, so App.vue's load-time UTM capture won't see the
 * query: record it here too. First touch wins, as everywhere else.
 */
export function tagResumeCheckSignup(): void {
  try {
    if (!sessionStorage.getItem('utm_source')) {
      sessionStorage.setItem('utm_source', RESUME_CHECK_SIGNUP_QUERY.utm_source)
      sessionStorage.setItem('utm_medium', RESUME_CHECK_SIGNUP_QUERY.utm_medium)
    }
  } catch {
    // sessionStorage unavailable (privacy mode, etc.) - attribution is best-effort.
  }
}

function storedUtmSource(): string | undefined {
  try {
    return sessionStorage.getItem('utm_source') ?? undefined
  } catch {
    return undefined
  }
}

export const resumeCheckAPI = {
  async start(
    file: File,
    jobDescription: string,
  ): Promise<{ data: { checkId: string; preview: ResumeCheckPreview; disclaimer: string } | null; error: string | null }> {
    const body = new FormData()
    body.append('file', file)
    if (jobDescription.trim()) body.append('job_description', jobDescription.trim())
    const { data, error } = await supabase.functions.invoke('resume-check', { body })
    if (error) return { data: null, error: await parseFunctionsInvokeError(error) }
    return { data, error: null }
  },

  async unlock(
    checkId: string,
    email: string,
    marketingConsent: boolean,
  ): Promise<{ data: { feedback: ResumeCheckFeedback; disclaimer: string } | null; error: string | null }> {
    const { data, error } = await supabase.functions.invoke('resume-check', {
      body: { action: 'unlock', checkId, email, marketingConsent, utmSource: storedUtmSource() },
    })
    if (error) return { data: null, error: await parseFunctionsInvokeError(error) }
    return { data, error: null }
  },
}
