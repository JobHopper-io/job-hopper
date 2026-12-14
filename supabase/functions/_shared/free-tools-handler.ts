/**
 * Request handling for the public free-tools edge function (verify_jwt = false). POST JSON:
 *
 *   { action: 'start', tool, role? }        per-IP limit per tool; creates the run.
 *       interview_check: needs role, returns 3 AI questions.
 *   { action: 'submit', runId, ... }        answers / questionnaire / job description;
 *       returns the summary preview only. The pasted text is not stored.
 *   { action: 'unlock', runId, email, marketingConsent, utmSource }
 *       email gate: per-email limit; records a marketing grant only when ticked; returns
 *       the full result.
 */
import type { ChatCompletionResult, ChatMessage } from './llm.ts'
import {
  type HealthResult,
  interviewFeedbackMessages,
  interviewQuestionMessages,
  isOverLimit,
  isTool,
  jdMessages,
  normalizeAnswers,
  normalizeEmail,
  normalizeJobDescription,
  normalizeRole,
  parseHealthAnswers,
  parseInterviewFeedback,
  parseJdDecode,
  parseQuestions,
  preview,
  RUN_TTL_HOURS,
  scoreHealth,
  sha256Hex,
  SPONSORSHIP_NOTE,
  STARTS_PER_IP_PER_DAY,
  type Tool,
  type ToolResult,
  UNLOCKS_PER_EMAIL_PER_DAY,
} from './free-tools.ts'

export interface StoredRun {
  id: string
  tool: Tool
  status: 'started' | 'complete' | 'failed'
  created_at: string
  context: { role: string; questions: string[] } | null
  result: ToolResult | null
  email_normalized: string | null
}

export interface FreeToolsDeps {
  /** Runs of this tool started from this IP hash in the last 24h. */
  recentStarts(tool: Tool, ipHash: string): Promise<number>
  createRun(row: { tool: Tool; ip_hash: string; context: StoredRun['context']; utm_source: string | null; utm_campaign: string | null }): Promise<string>
  getRun(id: string): Promise<StoredRun | null>
  updateRun(id: string, patch: Record<string, unknown>): Promise<void>
  /** Runs (any tool) unlocked with this email in the last 24h. */
  recentUnlocks(email: string): Promise<number>
  recordMarketingConsent(email: string, tool: Tool, utmSource: string | null): Promise<void>
  llm(messages: ChatMessage[]): Promise<ChatCompletionResult>
  now?: () => Date
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const UNAVAILABLE = 'This tool is temporarily unavailable. Please try again in a few minutes.'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const short = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

export function createFreeToolsHandler(deps: FreeToolsDeps): (req: Request) => Promise<Response> {
  const now = deps.now ?? (() => new Date())

  async function start(req: Request, body: Record<string, unknown>): Promise<Response> {
    if (!isTool(body.tool)) return json({ error: 'Unknown tool' }, 400)
    const tool = body.tool
    const role = tool === 'interview_check' ? normalizeRole(body.role) : null
    if (tool === 'interview_check' && !role) return json({ error: 'Enter the role you are interviewing for.' }, 400)

    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
    const ipHash = await sha256Hex(ip)
    const limit = STARTS_PER_IP_PER_DAY[tool]
    if (isOverLimit(await deps.recentStarts(tool, ipHash), limit)) {
      return json({ error: `You can use this free tool ${limit} times a day. Please try again tomorrow.` }, 429)
    }

    let questions: string[] | null = null
    if (role) {
      const chat = await deps.llm(interviewQuestionMessages(role))
      questions = chat.ok ? parseQuestions(chat.content) : null
      if (!questions) return json({ error: UNAVAILABLE }, 503)
    }
    const runId = await deps.createRun({
      tool,
      ip_hash: ipHash,
      context: role && questions ? { role, questions } : null,
      utm_source: short(body.utmSource, 100),
      utm_campaign: short(body.utmCampaign, 100),
    })
    return json({ runId, questions })
  }

  async function openRun(body: Record<string, unknown>): Promise<StoredRun | null> {
    if (typeof body.runId !== 'string' || !UUID_RE.test(body.runId)) return null
    return await deps.getRun(body.runId)
  }

  async function submit(body: Record<string, unknown>): Promise<Response> {
    const run = await openRun(body)
    const expired = run && now().getTime() - Date.parse(run.created_at) > RUN_TTL_HOURS * 3_600_000
    if (!run || run.status !== 'started' || expired) return json({ error: 'This run is not available. Please start again.' }, 404)

    const fail = async (error: string, status: number) => {
      if (status >= 500) await deps.updateRun(run.id, { status: 'failed', completed_at: now().toISOString() })
      return json({ error }, status)
    }

    let result: ToolResult | null = null
    if (run.tool === 'health_check') {
      const answers = parseHealthAnswers(body)
      if (!answers) return json({ error: 'Please answer every question.' }, 400)
      result = scoreHealth(answers)
    } else if (run.tool === 'interview_check') {
      const answers = normalizeAnswers(body.answers)
      if (!answers || !run.context) return json({ error: 'Type an answer (a few sentences) to at least one question.' }, 400)
      const chat = await deps.llm(interviewFeedbackMessages(run.context.role, run.context.questions, answers))
      result = chat.ok ? parseInterviewFeedback(chat.content, run.context.role, run.context.questions) : null
      if (!result) return await fail(UNAVAILABLE, 503)
    } else {
      const jd = normalizeJobDescription(body.jobDescription)
      if (!jd) return json({ error: 'Paste the full job description (at least a few sentences).' }, 400)
      const chat = await deps.llm(jdMessages(jd))
      result = chat.ok ? parseJdDecode(chat.content, jd) : null
      if (!result) return await fail(UNAVAILABLE, 503)
    }

    await deps.updateRun(run.id, { status: 'complete', result, completed_at: now().toISOString() })
    return json({ runId: run.id, preview: preview(run.tool, result) })
  }

  async function unlock(body: Record<string, unknown>): Promise<Response> {
    const email = normalizeEmail(body.email)
    if (!email) return json({ error: 'Enter a valid email address.' }, 400)
    const run = await openRun(body)
    if (!run || run.status !== 'complete' || !run.result) return json({ error: 'This result is not available.' }, 404)

    // Re-opening a run with the email it was unlocked with doesn't count again.
    if (run.email_normalized !== email && isOverLimit(await deps.recentUnlocks(email), UNLOCKS_PER_EMAIL_PER_DAY)) {
      return json({ error: `This email has already unlocked ${UNLOCKS_PER_EMAIL_PER_DAY} free results today. Please try again tomorrow.` }, 429)
    }
    const consent = body.marketingConsent === true
    await deps.updateRun(run.id, { email_normalized: email, email_captured_at: now().toISOString(), marketing_consent: consent })
    // Only an opt-in is recorded: consent_records is "latest row wins", so a "no" here would
    // revoke a consent given somewhere else.
    if (consent) await deps.recordMarketingConsent(email, run.tool, short(body.utmSource, 100))

    const health = run.tool === 'health_check' ? (run.result as HealthResult) : null
    return json({
      tool: run.tool,
      result: run.result,
      ...(run.tool === 'jd_decoder' ? { sponsorshipNote: SPONSORSHIP_NOTE } : {}),
      ...(health ? { scoreNote: 'A score of your search habits, not a prediction of hiring outcomes.' } : {}),
    })
  }

  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
    let body: Record<string, unknown>
    try {
      body = await req.json()
      if (!body || typeof body !== 'object') throw new Error('not an object')
    } catch {
      return json({ error: 'Invalid request' }, 400)
    }
    try {
      if (body.action === 'start') return await start(req, body)
      if (body.action === 'submit') return await submit(body)
      if (body.action === 'unlock') return await unlock(body)
      return json({ error: 'Invalid request' }, 400)
    } catch (err) {
      console.error('[free-tools] request failed', { action: body.action, error: err instanceof Error ? err.message : String(err) })
      return json({ error: 'Something went wrong. Please try again.' }, 500)
    }
  }
}
