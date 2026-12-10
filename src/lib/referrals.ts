import { supabase } from '@/lib/supabase'
import { parseFunctionsInvokeError } from '@/lib/parse-functions-invoke-error'

// Referral program (migration 20261210120000_referrals.sql). Links are /r/CODE; the code is
// kept in sessionStorage with the other first-touch attribution and sent with signup.

export const REFERRAL_CODE_RE = /^[A-HJKMNP-Z2-9]{8}$/
const STORAGE_KEY = 'referral_code'

// ponytail: these RPCs aren't in src/types/supabase.ts until `npm run db:types` runs against
// the hosted DB after the migration is pushed; then drop this cast.
interface PendingRpcs {
  get_my_referral: { args: Record<string, never>; returns: { code: string; signups: number } | null }
  get_my_ambassador_summary: { args: Record<string, never>; returns: AmbassadorSummary | null }
  record_referral_click: { args: { p_code: string }; returns: null }
  submit_ambassador_application: {
    args: { p_name: string; p_email: string; p_type: AmbassadorType; p_audience_size: number | null; p_links: string[]; p_why: string | null }
    returns: string
  }
}
const pendingRpc = supabase.rpc.bind(supabase) as unknown as <K extends keyof PendingRpcs>(
  fn: K,
  args: PendingRpcs[K]['args'],
) => PromiseLike<{ data: PendingRpcs[K]['returns'] | null; error: Error | null }>

export type AmbassadorType = 'career_coach' | 'creator' | 'alumni' | 'university_ambassador'

export const AMBASSADOR_TYPE_OPTIONS: { value: AmbassadorType; label: string }[] = [
  { value: 'career_coach', label: 'Career coach' },
  { value: 'creator', label: 'Creator' },
  { value: 'alumni', label: 'Alumni' },
  { value: 'university_ambassador', label: 'University ambassador' },
]

export interface AmbassadorSummary {
  name: string
  code: string
  signups: number
  paid: number
  /** Paid, inside the 30-day window. */
  waiting: number
  eligible: number
  approved: number
  /** Rejected by an admin, or void (refunded / cancelled within 30 days). */
  rejected: number
  approved_cents: number
}

export const referralLink = (code: string) => `${window.location.origin}/r/${code}`

/** /r/CODE visit: remember the code (first touch wins) and count the click. */
export function captureReferral(rawCode: string): void {
  const code = rawCode.trim().toUpperCase()
  if (!REFERRAL_CODE_RE.test(code)) return
  try {
    if (!sessionStorage.getItem(STORAGE_KEY)) sessionStorage.setItem(STORAGE_KEY, code)
    if (!sessionStorage.getItem('utm_source')) sessionStorage.setItem('utm_source', 'referral')
  } catch {
    // sessionStorage unavailable (privacy mode, etc.) - attribution is best-effort.
  }
  void pendingRpc('record_referral_click', { p_code: code }).then(({ error }) => {
    if (error) console.warn('record_referral_click failed', error.message)
  })
}

export function storedReferralCode(): string | undefined {
  try {
    return sessionStorage.getItem(STORAGE_KEY) ?? undefined
  } catch {
    return undefined
  }
}

export const referralsAPI = {
  /** The caller's code (created on first call) and signups through it. */
  async getMine(): Promise<{ data: { code: string; signups: number } | null; error: Error | null }> {
    const { data, error } = await pendingRpc('get_my_referral', {})
    return { data: data ?? null, error }
  },

  /** Null data: the caller isn't an approved ambassador (or hasn't confirmed that email). */
  async getAmbassadorSummary(): Promise<{ data: AmbassadorSummary | null; error: Error | null }> {
    const { data, error } = await pendingRpc('get_my_ambassador_summary', {})
    return { data: data ?? null, error }
  },

  async applyAsAmbassador(form: {
    name: string
    email: string
    type: AmbassadorType
    audienceSize: number | null
    links: string[]
    why: string
  }): Promise<{ error: Error | null }> {
    const { error } = await pendingRpc('submit_ambassador_application', {
      p_name: form.name.trim(),
      p_email: form.email.trim(),
      p_type: form.type,
      p_audience_size: form.audienceSize,
      p_links: form.links.map((l) => l.trim()).filter(Boolean),
      p_why: form.why.trim() || null,
    })
    return { error }
  },
}

// Admin (/admin/referrals), via the admin-referrals edge function.

export interface EligibleReferral {
  id: string
  code: string
  referrer_kind: 'user' | 'ambassador'
  referrer_name: string | null
  referrer_email: string | null
  referred_email: string | null
  signed_up_at: string
  first_paid_at: string
  eligible_at: string
  amount_cents: number
}

export interface AmbassadorApplication {
  id: string
  name: string
  email: string
  ambassador_type: AmbassadorType
  audience_size: number | null
  links: string[]
  why: string | null
  created_at: string
}

export interface AdminReferralQueue {
  reward_amounts: Partial<Record<'user' | 'ambassador', number>>
  /** Met the 30-day rule but no reward amount is set for their kind. */
  waiting_for_amount: number
  eligible: EligibleReferral[]
  applications: AmbassadorApplication[]
}

export const adminReferralsAPI = {
  async list(): Promise<{ data: AdminReferralQueue | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-referrals', { method: 'GET' })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: data as AdminReferralQueue, error: null }
  },

  async decide(
    kind: 'reward' | 'application',
    id: string,
    decision: 'approved' | 'rejected',
    note: string,
  ): Promise<{ data: AdminReferralQueue | null; error: Error | null }> {
    const { data, error } = await supabase.functions.invoke('admin-referrals', {
      method: 'POST',
      body: { kind, id, decision, note: note.trim() || null },
    })
    if (error) return { data: null, error: new Error(await parseFunctionsInvokeError(error)) }
    return { data: data as AdminReferralQueue, error: null }
  },
}
