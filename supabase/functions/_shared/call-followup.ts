/**
 * Post-call follow-up email drafts. After a call's extraction, admin-calls drafts one email
 * with the reply-assist prompt rules and guard (draftSystemPrompt, draftProblems) and stores
 * it in call_followup_drafts as pending_approval. Nothing sends it except a rep approving it
 * in /admin/calls (approve_followup), and that send goes through sendEmail as marketing, so
 * suppression, the unsubscribe link and the postal address all apply.
 */
import type { CallExtraction, ChatFn, Disposition } from './call-extraction.ts'
import type { ChatMessage } from './llm.ts'
import { type DraftProblem, draftProblems, draftSystemPrompt } from './reply-assist.ts'
import type { ReplyAudience } from './reply-classification-prompt.ts'

export const FOLLOWUP_SUBJECT = 'Following up on our call'
export const MAX_FOLLOWUP_SUBJECT = 200
export const MAX_FOLLOWUP_BODY = 5000

/** No follow-up after these outcomes: they asked us to stop, or it wasn't them. */
const NO_FOLLOWUP: ReadonlySet<Disposition> = new Set(['not_interested', 'do_not_call', 'wrong_number'])

export interface FollowUpRecipient {
  email: string
  firstName: string | null
  audience: ReplyAudience
}

export interface FollowUpDraft {
  subject: string
  body: string
  usedFallback: boolean
  problems: DraftProblem[]
}

export function wantsFollowUp(e: CallExtraction): boolean {
  return !(e.suggestedDisposition && NO_FOLLOWUP.has(e.suggestedDisposition))
}

export function followUpMessages(e: CallExtraction, r: FollowUpRecipient, siteUrl: string): ChatMessage[] {
  const facts = {
    first_name: r.firstName,
    goals: e.goals,
    needs: e.needs,
    preferences: e.preferences,
    agreed_next_steps: e.nextSteps,
    we_promised: e.promisedFollowUp,
  }
  const system = `${draftSystemPrompt(r.audience, siteUrl)}

This is not a reply to an email: it is a short follow-up email after a phone call with them. Thank them for the call, recap only what the facts below say they want, and confirm the agreed next steps and anything we promised. Mention nothing that isn't in the facts. No subject line.`
  return [
    { role: 'system', content: system },
    { role: 'user', content: `Facts from the call (JSON):\n${JSON.stringify(facts)}` },
  ]
}

export function fallbackFollowUp(firstName: string | null): string {
  return `${firstName ? `Hi ${firstName},` : 'Hi,'}\n\nThanks for taking the time to talk with us today. ` +
    'As promised, we\'ll follow up on what we discussed. If anything has changed in the meantime, just reply to this email.' +
    '\n\nThe Job-Hopper team'
}

/** LLM draft if it keeps every reply-assist rule; otherwise (or if the LLM fails) the fixed fallback. */
export async function draftFollowUp(
  e: CallExtraction,
  r: FollowUpRecipient,
  deps: { chat: ChatFn; model: string; siteUrl: string },
): Promise<FollowUpDraft> {
  const res = await deps.chat(followUpMessages(e, r, deps.siteUrl), { model: deps.model, temperature: 0.3, timeoutMs: 30_000 })
  const text = res.ok ? res.content.trim().slice(0, 1500) : ''
  const problems = draftProblems(text)
  if (problems.length) return { subject: FOLLOWUP_SUBJECT, body: fallbackFollowUp(r.firstName), usedFallback: true, problems }
  return { subject: FOLLOWUP_SUBJECT, body: text, usedFallback: false, problems }
}

/** The rep's edited text, checked again before it may be sent. */
export function checkEditedFollowUp(subject: unknown, body: unknown): { subject: string; body: string } | string {
  const s = typeof subject === 'string' ? subject.trim() : ''
  const b = typeof body === 'string' ? body.trim() : ''
  if (!s || s.length > MAX_FOLLOWUP_SUBJECT) return `Subject must be 1-${MAX_FOLLOWUP_SUBJECT} characters.`
  if (!b || b.length > MAX_FOLLOWUP_BODY) return `Body must be 1-${MAX_FOLLOWUP_BODY} characters.`
  const problems = draftProblems(`${s}\n${b}`)
  if (problems.length) {
    const what: Record<DraftProblem, string> = {
      price: 'a price or discount',
      invented_jobs: 'specific jobs or match counts',
      sponsorship: 'a sponsorship promise',
      empty: 'no text',
    }
    return `Not sent: the email contains ${problems.map((p) => what[p]).join(', ')}. Edit it and approve again.`
  }
  return { subject: s, body: b }
}
