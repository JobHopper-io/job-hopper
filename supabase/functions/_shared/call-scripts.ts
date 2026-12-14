/**
 * Call scripts shown next to each person in /admin/call-queue: one fixed template per
 * audience, registered in the template approval queue (email-template-registry.ts, kind
 * 'call_script'). A script is shown only while its current wording is approved.
 *
 * Slots are filled only from data we hold: [Name], [Organization], [Target role],
 * [Segment], [Last next step], and the past objection categories (which pick handler
 * lines). A line whose slot has no data is left out rather than guessed. A slot value
 * that breaks a reply-assist rule (a price, an invented job, a sponsorship promise) is
 * treated as missing, and if the finished script still breaks one it is withheld.
 */
import { draftProblems, type DraftProblem } from './reply-assist.ts'
import type { ScriptAudience } from './call-queue.ts'
import { OBJECTION_CATEGORIES, type ObjectionCategory } from './call-extraction.ts'

export const CALL_SCRIPT_AUDIENCES: readonly ScriptAudience[] = [
  'job_seeker', 'recent_grad', 'international', 'employer_layoff', 'university', 'career_partner',
]

export const AUDIENCE_LABELS: Record<ScriptAudience, string> = {
  job_seeker: 'Job seeker',
  recent_grad: 'Recent graduate',
  international: 'International / sponsorship',
  employer_layoff: 'Employer (HR, layoffs)',
  university: 'University',
  career_partner: 'Career partner',
}

export const callScriptKey = (audience: ScriptAudience) => `call_script_${audience}`

interface Section {
  title: string
  lines: string[]
}

const OPEN_SEEKER = [
  'Hi [Name], it\'s (your name) from Job-Hopper. Is now an OK time for a couple of minutes?',
  'I\'m calling about your search for [Target role] roles.',
]

const CONTEXT: Section = {
  title: 'Before you dial (not to read out)',
  lines: ['Segment: [Segment]', 'Last time we agreed: [Last next step]'],
}

const GUARDRAILS: Section = {
  title: 'Never on the call',
  lines: [
    'No prices or discounts: point them to the pricing page and offer to email the link.',
    'Don\'t name specific jobs or employers, and don\'t promise a number of matches.',
    'Don\'t promise visa sponsorship: employers decide that, not us.',
  ],
}

const CLOSE = (offer: string): Section => ({
  title: 'Close',
  lines: [offer, 'Agree one next step and a date. Log the call and its notes right after.'],
})

const SCRIPTS: Record<ScriptAudience, Section[]> = {
  job_seeker: [
    CONTEXT,
    { title: 'Opening', lines: OPEN_SEEKER },
    {
      title: 'Questions',
      lines: [
        'What would a good next role look like for you?',
        'What has been the hardest part of the search so far?',
        'Where and how do you want to work: on-site, hybrid or remote?',
        'Do you have a timeline in mind?',
      ],
    },
    CLOSE('Would it help if I emailed you a short summary of what we covered?'),
    GUARDRAILS,
  ],
  recent_grad: [
    CONTEXT,
    { title: 'Opening', lines: OPEN_SEEKER },
    {
      title: 'Questions',
      lines: [
        'What did you study, and what kind of first role are you aiming for?',
        'Which internships, projects or part-time work do you want employers to notice?',
        'Are you applying for entry-level roles, graduate programmes, or both?',
        'Do you have a timeline in mind, for example a start date you are working towards?',
      ],
    },
    CLOSE('Would a short email with tips for entry-level searches on Job-Hopper help?'),
    GUARDRAILS,
  ],
  international: [
    CONTEXT,
    { title: 'Opening', lines: OPEN_SEEKER },
    {
      title: 'Questions',
      lines: [
        'Do you need sponsorship now, or later (for example after OPT or STEM OPT)?',
        'Which roles and locations are you focusing on?',
        'What has been hardest about searching with a sponsorship need?',
      ],
    },
    {
      title: 'What we can say about sponsorship',
      lines: [
        'We show which employers have filed sponsorship for similar roles in the past. That is history, not a promise for any job.',
        'The employer decides on sponsorship. We can\'t promise it and don\'t arrange it.',
      ],
    },
    CLOSE('Would it help if I emailed you a summary and how to filter for sponsorship history?'),
    GUARDRAILS,
  ],
  employer_layoff: [
    CONTEXT,
    {
      title: 'Opening',
      lines: [
        'Hi [Name], it\'s (your name) from Job-Hopper. Is now an OK time for a couple of minutes?',
        'I\'m calling about support for people leaving [Organization].',
      ],
    },
    {
      title: 'Questions',
      lines: [
        'Roughly how many people are affected, and over what period?',
        'What support are you offering today, for example outplacement?',
        'Who else is involved in choosing that support, and when do you need it in place?',
      ],
    },
    CLOSE('Would a short walkthrough for your team be useful? I can send a couple of times.'),
    GUARDRAILS,
  ],
  university: [
    CONTEXT,
    {
      title: 'Opening',
      lines: [
        'Hi [Name], it\'s (your name) from Job-Hopper. Is now an OK time for a couple of minutes?',
        'I\'m following up about job-search support for students and graduates at [Organization].',
      ],
    },
    {
      title: 'Questions',
      lines: [
        'How do your students find roles today, and what gets in their way?',
        'Do international students make up a big part of the people you advise?',
        'Who decides on new tools for career services, and what does that process look like?',
      ],
    },
    CLOSE('Would a short demo for your team help? I can send a couple of times.'),
    GUARDRAILS,
  ],
  career_partner: [
    CONTEXT,
    {
      title: 'Opening',
      lines: [
        'Hi [Name], it\'s (your name) from Job-Hopper. Is now an OK time for a couple of minutes?',
        'I\'m following up about how [Organization] helps clients with their job search.',
      ],
    },
    {
      title: 'Questions',
      lines: [
        'Who are your clients, and where do they get stuck in the search?',
        'Which tools do you use with them today?',
        'Would a partnership be about your clients using Job-Hopper, referrals, or both?',
      ],
    },
    CLOSE('Would a short call with your team to look at it together help?'),
    GUARDRAILS,
  ],
}

/** Safe handler line per objection category raised on past calls. */
export const OBJECTION_HANDLERS: Record<ObjectionCategory, string> = {
  price: 'Price: plans and what each includes are on the pricing page; offer to email the link. Don\'t quote numbers.',
  unclear_value: 'Unclear value: ask what they would need to see, and offer a short walkthrough of their own account.',
  sponsorship_concerns: 'Sponsorship: we show employers\' past sponsorship filings; we can\'t promise sponsorship for any role.',
  job_quality_freshness: 'Job quality: ask which listings looked stale or off, note the examples, and pass them on.',
  missing_capability: 'Missing feature: note exactly what they need. Don\'t promise it is coming.',
  not_ready: 'Not ready: ask when would be better and agree a date to check back.',
  already_employed: 'Already employed: congratulate them and ask whether they want us to stop contacting them.',
  competitor: 'Using something else: ask what they like about it. Don\'t criticise it.',
  no_response: 'Hard to reach: keep it short and offer to follow up by email instead.',
  other: 'Other concerns: listen, note them in their words, and log them after the call.',
}

/** The text the approval hash covers: every section and every handler line. */
export function callScriptSource(audience: ScriptAudience): unknown {
  return { sections: SCRIPTS[audience], objectionHandlers: OBJECTION_HANDLERS }
}

export interface ScriptContext {
  name: string | null
  organization: string | null
  targetRole: string | null
  /** Human label: recovery segment, prospect segments or lead stage. */
  segment: string | null
  lastNextStep: string | null
  pastObjections: readonly string[]
}

const SLOT = /\[(Name|Organization|Target role|Segment|Last next step)\]/g

function slotValues(ctx: ScriptContext): Record<string, string | null> {
  const clean = (v: string | null) => {
    const t = v?.replace(/\s+/g, ' ').trim().slice(0, 200) ?? ''
    return t && draftProblems(t).length === 0 ? t : null
  }
  return {
    'Name': clean(ctx.name),
    'Organization': clean(ctx.organization),
    'Target role': clean(ctx.targetRole),
    'Segment': clean(ctx.segment),
    'Last next step': clean(ctx.lastNextStep),
  }
}

export function renderCallScript(audience: ScriptAudience, ctx: ScriptContext): { text: string | null; problems: DraftProblem[] } {
  const values = slotValues(ctx)
  const sections = SCRIPTS[audience].map((s) => ({
    title: s.title,
    lines: s.lines.flatMap((line) => {
      const slots = [...line.matchAll(SLOT)].map((m) => m[1])
      if (slots.some((k) => !values[k])) return []
      return [line.replace(SLOT, (_, k: string) => values[k] as string)]
    }),
  }))
  const raised = OBJECTION_CATEGORIES.filter((c) => ctx.pastObjections.includes(c))
  if (raised.length) {
    sections.splice(sections.length - 1, 0, { title: 'Raised on past calls', lines: raised.map((c) => OBJECTION_HANDLERS[c]) })
  }
  const text = sections
    .filter((s) => s.lines.length)
    .map((s) => `${s.title}\n${s.lines.map((l) => `- ${l}`).join('\n')}`)
    .join('\n\n')
  const problems = draftProblems(text)
  return { text: problems.length ? null : text, problems }
}

export type ScriptState = 'approved' | 'not_approved' | 'withheld'

/** The script for one queue row: shown only when its wording is approved and it passes the guard. */
export function scriptForQueue(
  audience: ScriptAudience,
  ctx: ScriptContext,
  approved: ReadonlySet<string>,
): { key: string; label: string; state: ScriptState; text: string | null } {
  const key = callScriptKey(audience)
  const label = AUDIENCE_LABELS[audience]
  if (!approved.has(key)) return { key, label, state: 'not_approved', text: null }
  const { text } = renderCallScript(audience, ctx)
  return text ? { key, label, state: 'approved', text } : { key, label, state: 'withheld', text: null }
}

export const SAMPLE_SCRIPT_CONTEXT: ScriptContext = {
  name: 'Priya',
  organization: 'Lakeview College',
  targetRole: 'Data Analyst',
  segment: 'Recent graduate',
  lastNextStep: 'Send the resume checklist by Friday',
  pastObjections: ['price', 'not_ready'],
}
