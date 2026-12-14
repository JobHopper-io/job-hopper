import { supabase } from '@/lib/supabase'
import { parseFunctionsInvokeError } from '@/lib/parse-functions-invoke-error'
import type { FreemiumBasePlanTierKey } from '@/lib/freemium'

/** Public job alerts (job-alerts edge function; mirrors _shared/job-alerts-handler.ts). */
export interface JobAlertPreferences {
  role: string
  locations: string[]
  remote: boolean
  experience_level: FreemiumBasePlanTierKey
  frequency: 'daily' | 'weekly'
}

export interface JobAlertSubscription extends JobAlertPreferences {
  status: 'pending' | 'active' | 'unsubscribed'
}

export type JobAlertResult<T = object> = ({ ok: true } & T) | { ok: false; error: string }

function attribution() {
  try {
    return {
      utm_source: sessionStorage.getItem('utm_source'),
      utm_medium: sessionStorage.getItem('utm_medium'),
      utm_campaign: sessionStorage.getItem('utm_campaign'),
      landing_path: window.location.pathname,
    }
  } catch {
    return { landing_path: window.location.pathname }
  }
}

async function call<T>(body: Record<string, unknown>): Promise<JobAlertResult<T>> {
  const { data, error } = await supabase.functions.invoke<T>('job-alerts', { body })
  if (error || !data) return { ok: false, error: await parseFunctionsInvokeError(error) }
  return { ok: true, ...data }
}

export const jobAlertsAPI = {
  subscribe: (email: string, prefs: JobAlertPreferences) => call({ action: 'subscribe', email, ...prefs, ...attribution() }),
  confirm: (token: string) => call({ action: 'confirm', token }),
  get: (token: string) => call<{ subscription: JobAlertSubscription }>({ action: 'get', token }),
  update: (token: string, prefs: JobAlertPreferences) => call({ action: 'update', token, ...prefs }),
  unsubscribe: (token: string) => call({ action: 'unsubscribe', token }),
}
