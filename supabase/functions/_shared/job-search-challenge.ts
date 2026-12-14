/**
 * 7-day job search challenge: one tip and one action per day. Registered in the approval
 * queue (email-template-registry.ts, kind 'challenge'); nothing sends it yet. Marketing
 * email: needs the unsubscribe footer and a recipient with marketing consent.
 */
import { escapeHtml, outreachFooter } from './outbound-templates.mjs'

export const CHALLENGE_SEQUENCE = 'job_search_challenge_7day'
export const challengeTemplateKey = (day: number) => `challenge_7day_d${day}`

export interface ChallengeDay {
  subject: string
  tip: string
  action: string
}

export const CHALLENGE_DAYS: readonly ChallengeDay[] = [
  {
    subject: 'Day 1: pick 2 target roles',
    tip: 'A search aimed at everything reads as a fit for nothing. Two clear target titles make every resume, search and message sharper.',
    action: 'Write down 2 job titles you would accept tomorrow, and save a search for each.',
  },
  {
    subject: 'Day 2: one resume per target',
    tip: 'Recruiters skim the top third of a resume first. If your title and top skills match the role, the rest gets read.',
    action: 'Make one copy of your resume per target title and rewrite the summary and first 3 bullets for it.',
  },
  {
    subject: 'Day 3: turn duties into results',
    tip: 'Bullets that list duties tell them what the job was; bullets with results tell them what you did with it.',
    action: 'Rewrite 3 bullets as action + result, with a number where you honestly have one.',
  },
  {
    subject: 'Day 4: apply early, apply well',
    tip: 'Postings get most of their attention in the first days. Five careful, early applications beat twenty late ones.',
    action: 'Apply to 5 roles posted in the last 7 days, tailoring each one.',
  },
  {
    subject: 'Day 5: one message a day',
    tip: 'A short, specific message to someone in the role you want often gets a reply when an application does not.',
    action: 'Send 3 messages to people at companies you applied to, each asking one specific question.',
  },
  {
    subject: 'Day 6: practise out loud',
    tip: 'Answers you have said out loud come out clearer and shorter in the real interview.',
    action: 'Answer "Tell me about yourself" and one behavioral question out loud, using situation, action, result.',
  },
  {
    subject: 'Day 7: review and plan the week',
    tip: 'A weekly look at what got replies tells you where to spend next week’s time.',
    action: 'Count this week’s applications and replies, and block time in your calendar for next week’s search.',
  },
]

export interface ChallengeRenderInput {
  firstName: string | null
  ctaUrl: string
  unsubscribeUrl: string
  postalAddress: string
}

export function renderChallengeDay(day: number, input: ChallengeRenderInput) {
  const d = CHALLENGE_DAYS[day - 1]
  if (!d) throw new Error(`no challenge day ${day}`)
  const hello = input.firstName ? `Hi ${input.firstName},` : 'Hi,'
  const cta = 'See matching jobs on Job-Hopper'
  const footer = outreachFooter(input.unsubscribeUrl, input.postalAddress)
  return {
    subject: d.subject,
    text: `${hello}\n\n${d.tip}\n\nToday's action: ${d.action}\n\n${cta}: ${input.ctaUrl}` + footer.text,
    html: `<p>${escapeHtml(hello)}</p><p>${escapeHtml(d.tip)}</p>` +
      `<p><strong>Today's action:</strong> ${escapeHtml(d.action)}</p>` +
      `<p><a href="${escapeHtml(input.ctaUrl)}">${escapeHtml(cta)}</a></p>` + footer.html,
  }
}

/** Wording with placeholders: what the approval hash covers. */
export function challengeTemplateSource(day: number) {
  return renderChallengeDay(day, { firstName: '[Name]', ctaUrl: '[Link]', unsubscribeUrl: '[Unsubscribe link]', postalAddress: '[Postal address]' })
}
