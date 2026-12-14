import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { createFreeToolsHandler, type StoredRun } from '../_shared/free-tools-handler.ts'
import { callChatCompletion } from '../_shared/llm.ts'

// Public /interview-check, /job-search-check and /jd-decoder. Logic and tests in
// _shared/free-tools.ts and _shared/free-tools-handler.ts.
const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false },
})
const dayAgo = () => new Date(Date.now() - 24 * 3_600_000).toISOString()
/** Must match src/lib/consent.ts MARKETING_EMAIL_WORDING_VERSION. */
const MARKETING_EMAIL_WORDING_VERSION = 'marketing_email_v1'
const LANDING: Record<string, string> = { interview_check: '/interview-check', health_check: '/job-search-check', jd_decoder: '/jd-decoder' }
// Same fallback as interview-practice: LLM_MODEL_WHY_FIT is already set against LLM_BASE_URL.
const MODEL = Deno.env.get('LLM_MODEL_FREE_TOOLS') || Deno.env.get('LLM_MODEL_WHY_FIT') || 'gpt-4o-mini'

const must = <T>({ data, error }: { data: T; error: { message: string } | null }, what: string): T => {
  if (error) throw new Error(`${what}: ${error.message}`)
  return data
}

serve(createFreeToolsHandler({
  async recentStarts(tool, ipHash) {
    const { count, error } = await db.from('free_tool_runs').select('id', { count: 'exact', head: true })
      .eq('tool', tool).eq('ip_hash', ipHash).gte('created_at', dayAgo())
    if (error) throw new Error(`free_tool_runs: ${error.message}`)
    return count ?? 0
  },
  async createRun(row) {
    return (must(await db.from('free_tool_runs').insert(row).select('id').single(), 'free_tool_runs') as { id: string }).id
  },
  async getRun(id) {
    return must(
      await db.from('free_tool_runs').select('id, tool, status, created_at, context, result, email_normalized').eq('id', id).maybeSingle(),
      'free_tool_runs',
    ) as StoredRun | null
  },
  async updateRun(id, patch) {
    must(await db.from('free_tool_runs').update(patch).eq('id', id), 'free_tool_runs')
  },
  async recentUnlocks(email) {
    const { count, error } = await db.from('free_tool_runs').select('id', { count: 'exact', head: true })
      .eq('email_normalized', email).gte('email_captured_at', dayAgo())
    if (error) throw new Error(`free_tool_runs: ${error.message}`)
    return count ?? 0
  },
  async recordMarketingConsent(email, tool, utmSource) {
    const { error } = await db.from('consent_records').insert({
      email_normalized: email,
      channel: 'email',
      purpose: 'marketing',
      granted: true,
      wording_version: MARKETING_EMAIL_WORDING_VERSION,
      source: tool,
      landing_path: LANDING[tool],
      utm_source: utmSource,
    })
    if (error) console.error('[free-tools] consent insert failed', { message: error.message })
  },
  llm: (messages) => callChatCompletion(messages, { model: MODEL, timeoutMs: 60_000, temperature: 0.3 }),
}))
