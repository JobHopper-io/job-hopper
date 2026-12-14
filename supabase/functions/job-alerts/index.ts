import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { sendEmail } from '../_shared/email.ts'
import { createJobAlertsHandler, type StoredSubscription } from '../_shared/job-alerts-handler.ts'
import { renderConfirmEmail } from '../_shared/job-alerts.ts'

// Public /job-alerts: opt-in, confirm, preferences, unsubscribe. Logic and tests in
// _shared/job-alerts-handler.ts.
const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false },
})
const dayAgo = () => new Date(Date.now() - 24 * 3_600_000).toISOString()
const PREFS = 'role, locations, remote, experience_level, frequency, status'

async function count(column: 'ip_hash' | 'email_normalized', value: string): Promise<number> {
  const { count, error } = await db
    .from('job_alert_signup_attempts')
    .select('id', { count: 'exact', head: true })
    .eq(column, value)
    .gte('created_at', dayAgo())
  if (error) throw new Error(`job_alert_signup_attempts: ${error.message}`)
  return count ?? 0
}

serve(createJobAlertsHandler({
  secret: Deno.env.get('UNSUBSCRIBE_EMAIL_SECRET'),
  siteUrl: (Deno.env.get('SITE_URL') ?? 'http://localhost:5173').replace(/\/+$/, ''),
  async recentAttempts(ipHash, email) {
    const [ip, byEmail] = await Promise.all([count('ip_hash', ipHash), count('email_normalized', email)])
    return { ip, email: byEmail }
  },
  async recordAttempt(ipHash, email) {
    const { error } = await db.from('job_alert_signup_attempts').insert({ ip_hash: ipHash, email_normalized: email })
    if (error) throw new Error(`job_alert_signup_attempts: ${error.message}`)
  },
  async findStatus(email) {
    const { data, error } = await db.from('job_alert_subscriptions').select('status').eq('email_normalized', email).maybeSingle()
    if (error) throw new Error(`job_alert_subscriptions: ${error.message}`)
    return (data?.status as StoredSubscription['status'] | undefined) ?? null
  },
  async savePending(o, confirmTokenHash) {
    const { error } = await db.from('job_alert_subscriptions').upsert({
      email_normalized: o.email_normalized,
      role: o.role,
      locations: o.locations,
      remote: o.remote,
      experience_level: o.experience_level,
      frequency: o.frequency,
      status: 'pending',
      confirm_token_hash: confirmTokenHash,
      confirm_sent_at: new Date().toISOString(),
      confirmed_at: null,
      landing_path: o.landing_path,
      utm_source: o.utm_source,
      utm_medium: o.utm_medium,
      utm_campaign: o.utm_campaign,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'email_normalized' })
    if (error) throw new Error(`job_alert_subscriptions: ${error.message}`)
  },
  async sendConfirmEmail(to, confirmUrl, role) {
    const email = renderConfirmEmail({ confirmUrl, role })
    // Transactional: the person just asked for it, and it carries no marketing.
    const result = await sendEmail({ kind: 'transactional', to, ...email, category: 'job_alert_confirm' })
    if (!result.success) console.error('[job-alerts] confirm email not sent', { error: result.error })
  },
  async confirm(hash, notBefore) {
    const { data, error } = await db.rpc('confirm_job_alert', { p_token_hash: hash, p_not_before: notBefore.toISOString() })
    if (error) throw new Error(`confirm_job_alert: ${error.message}`)
    return (data as string | null) ?? null
  },
  async get(email) {
    const { data, error } = await db.from('job_alert_subscriptions').select(PREFS).eq('email_normalized', email).maybeSingle()
    if (error) throw new Error(`job_alert_subscriptions: ${error.message}`)
    return (data as StoredSubscription | null) ?? null
  },
  async update(email, prefs) {
    const { data, error } = await db
      .from('job_alert_subscriptions')
      .update({ ...prefs, updated_at: new Date().toISOString() })
      .eq('email_normalized', email)
      .eq('status', 'active')
      .select('id')
    if (error) throw new Error(`job_alert_subscriptions: ${error.message}`)
    return (data ?? []).length > 0
  },
  async unsubscribe(email) {
    // Suppression list + marketing revoke; the suppressed_emails trigger ends the alerts.
    const { error } = await db.rpc('apply_unsubscribe', { p_email: email, p_scope: 'marketing', p_profile_id: null, p_source: 'job_alerts' })
    if (error) throw new Error(`apply_unsubscribe: ${error.message}`)
  },
}))
