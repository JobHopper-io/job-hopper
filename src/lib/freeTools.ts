import { supabase } from '@/lib/supabase'
import { parseFunctionsInvokeError } from '@/lib/parse-functions-invoke-error'

/** Free public tools (free-tools edge function; mirrors _shared/free-tools.ts). */
export type FreeTool = 'interview_check' | 'health_check' | 'jd_decoder'

export type HealthAnswers = {
  applications_per_week: number
  response_rate: 'none' | 'under_5' | '5_to_15' | 'over_15'
  tailoring: 'never' | 'sometimes' | 'always'
  networking: 'none' | 'monthly' | 'weekly'
  hours_per_week: number
  needs_sponsorship: boolean
}
export type AreaStatus = 'good' | 'ok' | 'weak'
export interface HealthArea { key: string; label: string; status: AreaStatus; suggestions: string[] }
export interface HealthResult { score: number; max: number; summary: string; areas: HealthArea[] }
export interface InterviewResult { role: string; summary: string; questions: string[]; feedback: string[]; tips: string[] }
export interface JdResult {
  summary: string
  must_haves: string[]
  nice_to_haves: string[]
  hidden_requirements: string[]
  red_flags: string[]
  sponsorship_quotes: string[]
}

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string }

/** Each tool's signup CTA: first-touch utm_source is the tool's own name. */
export const TOOL_CTA: Record<FreeTool, { title: string; text: string; button: string }> = {
  interview_check: {
    title: 'Practise for a real job',
    text: 'A Job-Hopper account matches you to open roles and includes interview practice based on your own resume.',
    button: 'Create a free account',
  },
  health_check: {
    title: 'Put the plan into action',
    text: 'Job-Hopper finds recent, matching jobs for you each day, so your hours go into applying and networking, not searching.',
    button: 'Get matched jobs free',
  },
  jd_decoder: {
    title: 'Find roles that fit you',
    text: 'Job-Hopper matches you to open roles and checks each employer against its public H-1B and PERM filing history.',
    button: 'Create a free account',
  },
}

export const toolSignupQuery = (tool: FreeTool) => ({ utm_source: tool, utm_medium: 'tool' })

/** The signup is an in-app navigation, so App.vue's load-time UTM capture won't see the query:
 * record it here too. First touch wins, as everywhere else. */
export function tagToolSignup(tool: FreeTool): void {
  try {
    if (!sessionStorage.getItem('utm_source')) {
      sessionStorage.setItem('utm_source', tool)
      sessionStorage.setItem('utm_medium', 'tool')
    }
  } catch {
    // sessionStorage unavailable (privacy mode, etc.) - attribution is best-effort.
  }
}

function firstTouch() {
  try {
    return { utmSource: sessionStorage.getItem('utm_source'), utmCampaign: sessionStorage.getItem('utm_campaign') }
  } catch {
    return {}
  }
}

async function call<T>(body: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase.functions.invoke<T>('free-tools', { body })
  if (error || !data) return { ok: false, error: await parseFunctionsInvokeError(error) }
  return { ok: true, ...data }
}

export const freeToolsAPI = {
  start: (tool: FreeTool, role?: string) =>
    call<{ runId: string; questions: string[] | null }>({ action: 'start', tool, role, ...firstTouch() }),
  submit: <P>(runId: string, input: Record<string, unknown>) => call<{ runId: string; preview: P }>({ action: 'submit', runId, ...input }),
  unlock: <R>(runId: string, email: string, marketingConsent: boolean) =>
    call<{ result: R; sponsorshipNote?: string; scoreNote?: string }>({ action: 'unlock', runId, email, marketingConsent, ...firstTouch() }),
}
