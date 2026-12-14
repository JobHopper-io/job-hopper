/**
 * Priority call queue (/admin/call-queue): exclusions and ranking over the rows of
 * public.call_queue_facts(). Pure, so every rule is unit-tested.
 *
 * Exclusions, first match wins (the reason is kept for the "hidden" counts):
 *   suppressed       email on the marketing suppression list
 *   do_not_contact   prospect flagged do_not_contact
 *   stopped          any past call (theirs or their linked prospect/profile) ended
 *                    not_interested or do_not_call; permanent
 *   ineligible       prospect fails prospect_send_eligibility (no consent, non-US...)
 *   no_segment       profile no longer in a recovery segment
 *   max_attempts     3 outbound attempts in the last 14 days already
 *   too_soon         last outbound attempt under 2 days ago
 *
 * Score (higher first; ties: longest since last contact first):
 *   latest lead score x 0.5 (0-100 -> 0-50)
 *   + 40  a past call left a follow-up due (disposition follow_up/interested or a promise)
 *   + 30  positive reply in the last 14 days
 *   + 15/20/25  institutional lead in replied / meeting / negotiating
 *   + 20..6  recovery segment, by RECOVERY_SEGMENT_PRIORITY (abandoned checkout highest)
 */
import {
  RECOVERY_SEGMENT_PRIORITY,
  SEGMENT_LABELS,
  type RevenueRecoverySegmentKey,
} from './revenue-recovery-segments.ts'

export const MAX_ATTEMPTS_14D = 3
export const MIN_DAYS_BETWEEN_ATTEMPTS = 2

export type SubjectKind = 'prospect' | 'institutional_lead' | 'profile'
export type ScriptAudience = 'job_seeker' | 'recent_grad' | 'international' | 'employer_layoff' | 'university' | 'career_partner'

/** One row of public.call_queue_facts(). */
export interface CallQueueFacts {
  subject_kind: SubjectKind
  subject_id: string
  display_name: string | null
  organization: string | null
  email: string | null
  phone: string
  audience: ScriptAudience
  lead_stage: string | null
  segments: string[] | null
  target_job_title: string | null
  ineligible_reason: string | null
  lead_score: number | null
  positive_reply_at: string | null
  attempts_14d: number
  last_attempt_at: string | null
  last_contact_at: string | null
  permanent_stop: boolean
  follow_up_due: boolean
  suppressed: boolean
  do_not_contact: boolean
  last_next_step: string | null
  past_objections: string[]
}

export type ExclusionReason =
  | 'suppressed' | 'do_not_contact' | 'stopped' | 'ineligible' | 'no_segment' | 'max_attempts' | 'too_soon'

export interface QueueRow {
  facts: CallQueueFacts
  recoverySegment: RevenueRecoverySegmentKey | null
  score: number
  why: string[]
}

const DAY_MS = 86_400_000
const STAGE_POINTS: Record<string, number> = { replied: 15, meeting: 20, negotiating: 25 }

export function exclusionReason(
  f: CallQueueFacts,
  segment: RevenueRecoverySegmentKey | null,
  nowMs: number,
): ExclusionReason | null {
  if (f.suppressed) return 'suppressed'
  if (f.do_not_contact) return 'do_not_contact'
  if (f.permanent_stop) return 'stopped'
  if (f.subject_kind === 'prospect' && f.ineligible_reason) return 'ineligible'
  if (f.subject_kind === 'profile' && !segment) return 'no_segment'
  if (f.attempts_14d >= MAX_ATTEMPTS_14D) return 'max_attempts'
  if (f.last_attempt_at && nowMs - Date.parse(f.last_attempt_at) < MIN_DAYS_BETWEEN_ATTEMPTS * DAY_MS) return 'too_soon'
  return null
}

export function scoreRow(f: CallQueueFacts, segment: RevenueRecoverySegmentKey | null): { score: number; why: string[] } {
  let score = 0
  const why: string[] = []
  if (f.follow_up_due) {
    score += 40
    why.push(f.last_next_step ? `Follow-up due: ${f.last_next_step}` : 'Follow-up due from a past call')
  }
  if (f.positive_reply_at) {
    score += 30
    why.push('Positive reply in the last 14 days')
  }
  const stagePoints = f.lead_stage ? STAGE_POINTS[f.lead_stage] ?? 0 : 0
  if (stagePoints) {
    score += stagePoints
    why.push(`Lead stage: ${f.lead_stage}`)
  }
  if (segment) {
    score += 20 - 2 * RECOVERY_SEGMENT_PRIORITY.indexOf(segment)
    why.push(`Recovery: ${SEGMENT_LABELS[segment]}`)
  }
  if (f.lead_score !== null && f.lead_score > 0) {
    score += Math.min(100, f.lead_score) * 0.5
    why.push(`Lead score ${Math.round(f.lead_score)}`)
  }
  return { score: Math.round(score * 10) / 10, why }
}

export function buildCallQueue(
  facts: readonly CallQueueFacts[],
  segments: ReadonlyMap<string, RevenueRecoverySegmentKey | null>,
  nowMs: number,
): { rows: QueueRow[]; excluded: Partial<Record<ExclusionReason, number>> } {
  const rows: QueueRow[] = []
  const excluded: Partial<Record<ExclusionReason, number>> = {}
  for (const f of facts) {
    const segment = f.subject_kind === 'profile' ? segments.get(f.subject_id) ?? null : null
    const reason = exclusionReason(f, segment, nowMs)
    if (reason) {
      excluded[reason] = (excluded[reason] ?? 0) + 1
      continue
    }
    rows.push({ facts: f, recoverySegment: segment, ...scoreRow(f, segment) })
  }
  const contactMs = (r: QueueRow) => (r.facts.last_contact_at ? Date.parse(r.facts.last_contact_at) : 0)
  rows.sort((a, b) => b.score - a.score || contactMs(a) - contactMs(b))
  return { rows, excluded }
}
