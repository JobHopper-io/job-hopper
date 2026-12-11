/**
 * The plan's 8 campaigns: who each one targets, which engine sends it, its copy and its
 * A/B variants. Imported by the outreach runner (Deno), the template registry and
 * scripts/outbound-live-send.mjs (Node imports .ts directly), so it uses only erasable
 * TypeScript and no npm: imports.
 *
 * Engines:
 *   outreach_prospects  4-stage prospect sequences, sequence_key 'outreach_<campaign key>'.
 *                       Each approved prospect gets exactly one campaign, by priority
 *                       (PROSPECT_CAMPAIGN_PRIORITY), assigned at enrollment.
 *   recovery_users      labels only: the existing recovery segments, no new segments and
 *                       no new sends. welcome_back = no_login_30d,
 *                       international_career_search = visa_focused_no_conversion.
 *
 * Locked campaigns need a tool that isn't built yet. Their copy is written and registered
 * (so it can be reviewed and approved) but nobody is ever enrolled in them, and the
 * runner holds any send for one.
 *
 * A/B: every prospect stage has two subject lines, variant 'a' and 'b'. Each
 * (campaign, stage, variant) is its own template, approved separately. A person's variant
 * is assignVariant(id, campaign), stored on their stage-1 followup_sequences row and used
 * for every stage. A campaign may name an offerVariant: that variant also carries the
 * campaign's line from growth_settings.recovery_offers (keyed by campaign key; empty by
 * default, so no offer goes out unless one is configured).
 *
 * Copy rules (same as all outreach): no invented jobs (only the prospect's own shortlist),
 * no prices, no sponsorship promises. International copy only states what the product
 * has: each employer's sponsorship filing history from public DOL and USCIS records.
 * Placeholders: [Name] [Role] [Link] [Your Name]; stage 1 also [Intro] [Jobs] [Shortlist].
 * [Role] is the target job title, or dropped (with its trailing space) when unknown.
 */
import type { RevenueRecoverySegmentKey } from './revenue-recovery-segments.ts'

export type Variant = 'a' | 'b'
export const VARIANTS: readonly Variant[] = ['a', 'b']
export type Engine = 'outreach_prospects' | 'recovery_users'

export interface ProspectAudienceFields {
  segments?: string[] | null
  needs_sponsorship?: boolean | null
}

/** Stage 1 is the shortlist email; its campaign part is the intro line above the jobs. */
export interface ShortlistStageCopy { subjects: [string, string]; intro: string }
export interface StageCopy { subjects: [string, string]; body: string }
export interface ProspectCopy {
  1: ShortlistStageCopy
  2: StageCopy
  3: StageCopy
  4: StageCopy
}

export interface Campaign {
  key: string
  name: string
  engines: Engine[]
  /** The audience rule in words (shown on the dashboard and approvals page). */
  audience: string
  /** Prospect audience test; null for campaigns nobody is assigned to (locked or users-only). */
  matches: ((p: ProspectAudienceFields) => boolean) | null
  /** recovery_users: the existing segment this campaign labels. */
  recoverySegment?: RevenueRecoverySegmentKey
  locked: boolean
  /** Why it's locked (the missing tool). */
  lockedReason?: string
  /** outreach_prospects copy, 4 stages, 2 subject variants each. */
  copy?: ProspectCopy
  offerVariant?: Variant
}

const has = (p: ProspectAudienceFields, ...segments: string[]) => (p.segments ?? []).some((s) => segments.includes(s))

/** The shortlist email body; [Intro] is the campaign's line. */
export const SHORTLIST_BODY = `Hi [Name],

[Intro]

[Jobs]

We checked that each one still looked open when we made the list, but jobs can close at
any time. See why each one fits, and apply, here: [Shortlist]

The list stays up for 14 days.

[Your Name]
Job-Hopper`

const sign = (body: string) => `Hi [Name],\n\n${body}\n\n[Your Name]\nJob-Hopper`

export const CAMPAIGNS: readonly Campaign[] = [
  {
    key: 'international_career_search',
    name: 'International Career Search',
    engines: ['outreach_prospects', 'recovery_users'],
    audience: 'Prospects: needs_sponsorship is true. Users: recovery segment visa_focused_no_conversion.',
    matches: (p) => p.needs_sponsorship === true,
    recoverySegment: 'visa_focused_no_conversion',
    locked: false,
    copy: {
      1: {
        subjects: ['A shortlist of [Role] jobs for you', '[Role] jobs to look at, with employer filing history'],
        intro: `I put together a short list of [Role] jobs that match what you're looking for. On
Job-Hopper you can also check each employer's sponsorship filing history from public DOL
and USCIS records:`,
      },
      2: {
        subjects: ["Know an employer's sponsorship history before you apply", 'Which employers have filed for sponsorship before?'],
        body: sign(`When you need sponsorship, applying to employers that have never filed for it costs
time you may not have, and most job listings don't say either way.

Job-Hopper shows each employer's sponsorship filing history from public DOL and USCIS
records, so you can focus on the ones with a track record. A filing history is no
guarantee for any one application, but it beats guessing.

Take a look: [Link]`),
      },
      3: {
        subjects: ['Can we help with your search?', 'A question about your visa job search?'],
        body: sign(`If you tell us the role and location you're after and the visa situation you're
working with, someone on our team will reply personally and point you in the right
direction. Just reply to this email.`),
      },
      4: {
        subjects: ['Last note from Job-Hopper', 'Closing the loop'],
        body: sign(`This is my last email. If you want to check employers' sponsorship filing history
later, your link is here: [Link]

Good luck with your search.`),
      },
    },
  },
  {
    key: 'graduate_launchpad',
    name: 'Graduate Launchpad',
    engines: ['outreach_prospects'],
    audience: 'Prospects in the recent_graduate segment.',
    matches: (p) => has(p, 'recent_graduate'),
    locked: false,
    copy: {
      1: {
        subjects: ['A shortlist of [Role] jobs for you', 'Starting out? A few [Role] jobs to look at'],
        intro: `Congratulations on finishing your studies. I put together a short list of [Role] jobs
that match what you're looking for:`,
      },
      2: {
        subjects: ['Your first job search, with less guesswork', 'Fewer applications into the void'],
        body: sign(`A first job search often means sending a lot of applications and hearing little back.
Job-Hopper matches roles to your profile and explains why each one fits, so you can put
your effort into the applications that suit you best.

Take a look: [Link]`),
      },
      3: {
        subjects: ['Can we help with your first search?', 'Not sure where to start?'],
        body: sign(`If you tell us what you studied and the kind of role you're after, someone on our team
will reply personally and suggest where to start. Just reply to this email.`),
      },
      4: {
        subjects: ['Last note from Job-Hopper', 'Good luck with the search'],
        body: sign(`This is my last email. If you want to try Job-Hopper later, your link is here: [Link]

Good luck as you get started.`),
      },
    },
  },
  {
    key: 'career_restart',
    name: 'Career Restart',
    engines: ['outreach_prospects'],
    audience: 'Prospects in the career_changer or laid_off segment.',
    matches: (p) => has(p, 'career_changer', 'laid_off'),
    locked: false,
    copy: {
      1: {
        subjects: ['A shortlist of [Role] jobs for your next move', 'Starting again? A few [Role] jobs to look at'],
        intro: `Changing direction, or looking again after a layoff, is a lot to take on. To make the
first step easier, I put together a short list of [Role] jobs that match what you're
looking for:`,
      },
      2: {
        subjects: ['Restarting a job search without starting from zero', 'Where your experience counts next'],
        body: sign(`Restarting a search, whether after a layoff or a change of field, often means working
out which of your skills carry over. Job-Hopper matches roles to your whole profile and
explains why each one fits, so you can see where your experience counts.

Take a look: [Link]`),
      },
      3: {
        subjects: ['Can we help with your next move?', 'Want a second pair of eyes on your search?'],
        body: sign(`If you tell us what you did before and where you want to go next, someone on our team
will reply personally and point you in the right direction. Just reply to this email.`),
      },
      4: {
        subjects: ['Last note from Job-Hopper', 'Closing the loop'],
        body: sign(`This is my last email. If you want to try Job-Hopper later, your link is here: [Link]

Good luck with what comes next.`),
      },
    },
  },
  {
    key: 'remote_career_access',
    name: 'Remote Career Access',
    engines: ['outreach_prospects'],
    audience: 'Prospects in the remote_seeker segment.',
    matches: (p) => has(p, 'remote_seeker'),
    locked: false,
    copy: {
      1: {
        subjects: ['A shortlist of [Role] jobs for you', 'Looking for remote work? A few [Role] jobs to look at'],
        intro: `Since you're looking for remote work, I put together a short list of [Role] jobs that
match what you're looking for (check each listing for its remote policy):`,
      },
      2: {
        subjects: ['Remote jobs without the endless filtering', 'Finding remote roles that fit'],
        body: sign(`Remote job searches mean a lot of filtering: listings marked remote that turn out to be
hybrid, or open only in certain locations. Job-Hopper matches roles to your preferences,
remote included, so you see fewer listings that don't fit.

Take a look: [Link]`),
      },
      3: {
        subjects: ['Can we help with your remote search?', 'What does remote mean for you?'],
        body: sign(`If you tell us the role you want and what remote means for you (fully remote, a time
zone, occasional office days), someone on our team will reply personally and point you
in the right direction. Just reply to this email.`),
      },
      4: {
        subjects: ['Last note from Job-Hopper', 'Closing the loop'],
        body: sign(`This is my last email. If you want to try Job-Hopper later, your link is here: [Link]

Good luck with your search.`),
      },
    },
  },
  {
    key: 'find_your_next_job',
    name: 'Find Your Next Job',
    engines: ['outreach_prospects'],
    audience: 'Every other approved prospect.',
    matches: () => true,
    locked: false,
    copy: {
      1: {
        subjects: ['A shortlist of [Role] jobs for you', 'Some [Role] jobs that match what you want'],
        intro: `I put together a short list of [Role] jobs that match what you're looking for:`,
      },
      2: {
        subjects: ['Less time searching job boards', 'Your [Role] search, without the job-board scrolling'],
        body: sign(`Searching job boards one at a time takes hours, and the same listings show up
everywhere. Job-Hopper brings roles that match your profile to you, so you can spend that
time applying instead.

Take a look: [Link]`),
      },
      3: {
        subjects: ['Can we help with your search?', "Tell us what you're looking for"],
        body: sign(`If you tell us what you're looking for (the role, the location, whether you want remote
work), someone on our team will reply personally and point you in the right direction.
Just reply to this email.`),
      },
      4: {
        subjects: ['Last note from Job-Hopper', 'Closing the loop on your job search'],
        body: sign(`This is my last email. If you want to try Job-Hopper later, your link is here: [Link]

Good luck with your search.`),
      },
    },
  },
  {
    key: 'resume_reality_check',
    name: 'Resume Reality Check',
    engines: ['outreach_prospects'],
    audience: 'Prospects and users who would benefit from a resume check (rule set when unlocked).',
    matches: null,
    locked: true,
    lockedReason: 'Needs the resume check tool, which is not built yet.',
    copy: {
      1: {
        subjects: ['A shortlist of [Role] jobs, and a resume check', 'How does your resume read for [Role] roles?'],
        intro: `I put together a short list of [Role] jobs that match what you're looking for. Before
you apply, our resume check can show how your resume reads against roles like these:`,
      },
      2: {
        subjects: ['Is your resume getting past the first screen?', 'What a recruiter sees in your resume'],
        body: sign(`Many applications are screened in seconds. Job-Hopper's resume check compares your
resume with the roles you're targeting and points out what to tighten before you apply.

Try it: [Link]`),
      },
      3: {
        subjects: ['Want a second look at your resume?', 'Can we help with your resume?'],
        body: sign(`If you reply with the role you're targeting, someone on our team will tell you how to
run your resume through the check and what to look at first. Just reply to this email.`),
      },
      4: {
        subjects: ['Last note from Job-Hopper', 'Closing the loop'],
        body: sign(`This is my last email. If you want to check your resume later, your link is here: [Link]

Good luck with your applications.`),
      },
    },
  },
  {
    key: 'interview_accelerator',
    name: 'Interview Accelerator',
    engines: ['outreach_prospects'],
    audience: 'Prospects preparing for interviews (rule set when unlocked).',
    matches: null,
    locked: true,
    lockedReason: 'Needs the standalone interview test, which is not built yet.',
    copy: {
      1: {
        subjects: ['A shortlist of [Role] jobs, and interview practice', 'Ready for your next [Role] interview?'],
        intro: `I put together a short list of [Role] jobs that match what you're looking for. When you
land an interview, our interview test can help you prepare for roles like these:`,
      },
      2: {
        subjects: ['Practice before the interview that counts', 'How ready are you for your next interview?'],
        body: sign(`Most people prepare for an interview by rereading their resume. Job-Hopper's interview
test asks the kind of questions a role like yours tends to bring up and gives feedback on
your answers.

Try it: [Link]`),
      },
      3: {
        subjects: ['Can we help you prepare?', 'Got an interview coming up?'],
        body: sign(`If you have an interview coming up, reply with the role and someone on our team will
point you to the practice that fits it. Just reply to this email.`),
      },
      4: {
        subjects: ['Last note from Job-Hopper', 'Closing the loop'],
        body: sign(`This is my last email. If you want to practice later, your link is here: [Link]

Good luck with your interviews.`),
      },
    },
  },
  {
    key: 'welcome_back',
    name: 'Welcome Back',
    engines: ['recovery_users'],
    audience: 'Users: recovery segment no_login_30d.',
    matches: null,
    recoverySegment: 'no_login_30d',
    locked: false,
  },
]

/** One campaign per prospect, first match wins. Locked campaigns are never in this list. */
export const PROSPECT_CAMPAIGN_PRIORITY = [
  'international_career_search',
  'graduate_launchpad',
  'career_restart',
  'remote_career_access',
  'find_your_next_job',
] as const

export const campaignByKey = (key: string): Campaign | null => CAMPAIGNS.find((c) => c.key === key) ?? null

/** Campaigns with prospect copy (registered templates), locked ones included. */
export const PROSPECT_CAMPAIGNS = CAMPAIGNS.filter((c) => c.engines.includes('outreach_prospects') && c.copy)

/** The campaign an approved prospect is enrolled in. Never a locked campaign. */
export function prospectCampaign(p: ProspectAudienceFields): Campaign {
  for (const key of PROSPECT_CAMPAIGN_PRIORITY) {
    const c = campaignByKey(key)!
    if (!c.locked && c.matches?.(p)) return c
  }
  throw new Error('find_your_next_job must match every prospect')
}

/** Campaign label for a recovery segment: the labelled campaign, or the segment's own name. */
export function campaignKeyForSegment(segment: string): string {
  return CAMPAIGNS.find((c) => c.recoverySegment === segment)?.key ?? segment
}

/** Deterministic A/B: FNV-1a over "<subject id>:<campaign>", low bit. Same in Node and Deno. */
export function assignVariant(subjectId: string, campaign: string): Variant {
  let h = 0x811c9dc5
  for (const ch of `${subjectId}:${campaign}`) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0) % 2 === 0 ? 'a' : 'b'
}

export const isVariant = (v: unknown): v is Variant => v === 'a' || v === 'b'

/** Stage copy for one variant: subject, body with placeholders, and whether it carries the offer. */
export function variantCopy(c: Campaign, stage: number, variant: Variant): { subject: string; body: string; offer: boolean } {
  const copy = c.copy?.[stage as 1 | 2 | 3 | 4]
  if (!copy) throw new Error(`No copy for ${c.key} stage ${stage}`)
  const subject = copy.subjects[VARIANTS.indexOf(variant)]
  const body = 'intro' in copy ? SHORTLIST_BODY.replace('[Intro]', copy.intro) : copy.body
  return { subject, body, offer: c.offerVariant === variant }
}
