// Bulk-license proposal per institutional lead (Day 12). The wording is registered in
// email-template-registry.ts as `proposal_<category>`, so it goes through the same approvals
// page: a proposal can't be generated for sending until its current wording is approved.
// Pricing is never filled in here; management sets it on the document before it goes out.
// Nothing here may say or imply anything about individual employees' visa status.

export const PROPOSAL_CATEGORIES = ['employer', 'university', 'career_partner'] as const
export type ProposalCategory = (typeof PROPOSAL_CATEGORIES)[number]

export const proposalTemplateKey = (category: ProposalCategory) => `proposal_${category}`

/** Left in the document for management to fill in. */
export const PRICING_PLACEHOLDERS = {
  perSeat: '[Price per seat: set by management]',
  total: '[Total price: set by management]',
  term: '[License term: set by management]',
  pilotSeats: '[Pilot seats: set by management]',
  pilotLength: '[Pilot length: set by management]',
  pilotPrice: '[Pilot price: set by management]',
} as const

const WHAT_YOU_GET = [
  'Daily job matches based on each person\'s target role, location and pay range.',
  'Employer sponsorship history on every listing, from public Department of Labor LCA filings, for anyone who needs that information.',
  'Resume feedback against the jobs they are applying to.',
  'Interview practice with feedback.',
  'Hiring-contact insights for the roles they shortlist.',
  'A partner dashboard showing seat activation and usage.',
]

interface CategoryCopy {
  title: string
  /** {org}, {place}, {workers}, {effective}, {students} filled from the lead; missing facts are dropped. */
  who: string[]
  problem: string
  audience: string
}

const COPY: Record<ProposalCategory, CategoryCopy> = {
  employer: {
    title: 'Job-search support for people leaving {org}',
    who: ['{org}{place}.', 'Public WARN notice: {workers} positions affected, effective {effective}.'],
    problem:
      'People affected by a layoff need to find their next role quickly, and the information that helps them (which employers are hiring for their skills, which have a history of sponsoring work visas, what a strong application looks like) is spread across job boards and public filings.',
    audience: 'each person leaving {org} who takes a seat',
  },
  university: {
    title: 'Job-search support for {org} students and graduates',
    who: ['{org}{place}.', '{students} students enrolled.'],
    problem:
      'Graduating students need jobs, and students who will need visa sponsorship also need to know which employers have sponsored before. Career services teams cannot research every employer for every student.',
    audience: 'each student or graduate who takes a seat',
  },
  career_partner: {
    title: 'Job-Hopper seats for {org} clients',
    who: ['{org}{place}.'],
    problem:
      'The people you coach or place need a steady flow of relevant openings and the facts to prioritise them, including which employers have a history of sponsoring work visas for those who need it.',
    audience: 'each client you give a seat to',
  },
}

const NEXT_STEPS = [
  'Reply with the number of seats and a preferred start date.',
  'We confirm pricing and send an order form.',
  'Seats are activated as soon as payment is complete.',
  'We run a short onboarding session for your team.',
]

/** The text the approval hash covers: every category's wording with placeholders. */
export function proposalSource(category: ProposalCategory) {
  return { copy: COPY[category], whatYouGet: WHAT_YOU_GET, pricing: PRICING_PLACEHOLDERS, nextSteps: NEXT_STEPS }
}

export interface ProposalLead {
  organization_name: string
  category: string
  city?: string | null
  state?: string | null
  student_size?: number | null
  recommended_package?: string | null
  decision_maker_name?: string | null
  signals?: Record<string, unknown> | null
}

export interface RenderedProposal {
  subject: string
  html: string
  text: string
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Fills {tokens}; a line with a token that has no value is dropped rather than guessed. */
function fill(line: string, values: Record<string, string | null>): string | null {
  let missing = false
  const out = line.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = values[k]
    if (v === null || v === undefined || v === '') {
      if (k === 'place') return ''
      missing = true
      return ''
    }
    return v
  })
  return missing ? null : out
}

export function renderProposal(lead: ProposalLead, category: ProposalCategory): RenderedProposal {
  const s = lead.signals ?? {}
  const place = [lead.city, lead.state].filter(Boolean).join(', ')
  const values: Record<string, string | null> = {
    org: lead.organization_name,
    place: place ? `, ${place}` : '',
    workers: typeof s.workers_affected === 'number' ? s.workers_affected.toLocaleString('en-US') : null,
    effective: typeof s.effective_date === 'string' ? s.effective_date : null,
    students: lead.student_size ? lead.student_size.toLocaleString('en-US') : null,
  }
  const c = COPY[category]
  const title = fill(c.title, values) ?? 'Job-Hopper bulk license proposal'
  const who = c.who.map((l) => fill(l, values)).filter((l): l is string => !!l)
  const audience = fill(c.audience, values) ?? 'each person who takes a seat'
  const seats = lead.recommended_package || '[Seat package: to confirm]'
  const P = PRICING_PLACEHOLDERS

  const sections: [string, string[]][] = [
    ['Who you are', who],
    ['The problem', [c.problem]],
    ['What Job-Hopper gives ' + audience, WHAT_YOU_GET],
    ['Seat package and pricing', [`Seats: ${seats}`, `Price per seat: ${P.perSeat}`, `Total: ${P.total}`, `Term: ${P.term}`]],
    ['Pilot option', [`A paid pilot before the full rollout: ${P.pilotSeats} for ${P.pilotLength}, at ${P.pilotPrice}. Pilot seats count toward the full license if you continue.`]],
    ['Next steps', NEXT_STEPS.map((n, i) => `${i + 1}. ${n}`)],
  ]

  const greeting = lead.decision_maker_name ? `Prepared for ${lead.decision_maker_name}, ${lead.organization_name}` : `Prepared for ${lead.organization_name}`
  const text = [title, greeting, '', ...sections.flatMap(([h, lines]) => [h.toUpperCase(), ...lines.map((l) => (h === 'What Job-Hopper gives ' + audience ? `- ${l}` : l)), ''])].join('\n')
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1f2937;line-height:1.5}
h1{font-size:1.6rem;margin-bottom:.25rem}h2{font-size:1.1rem;margin-top:1.75rem;border-bottom:1px solid #e5e7eb;padding-bottom:.25rem}
.muted{color:#6b7280}@media print{body{margin:0}}</style></head><body>
<h1>${esc(title)}</h1><p class="muted">${esc(greeting)}</p>
${sections.map(([h, lines]) => `<h2>${esc(h)}</h2>${h.startsWith('What Job-Hopper') ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : lines.map((l) => `<p>${esc(l)}</p>`).join('')}`).join('\n')}
</body></html>`
  return { subject: title, html, text }
}

export type ProposalResult =
  | { ok: true; filename: string; proposal: RenderedProposal }
  | { ok: false; status: 400 | 409; error: string; templateKey?: string }

/** The gate: only categories with a template, and only while that template's wording is approved. */
export function proposalForLead(lead: ProposalLead, approvedKeys: ReadonlySet<string>): ProposalResult {
  if (!(PROPOSAL_CATEGORIES as readonly string[]).includes(lead.category)) {
    return { ok: false, status: 400, error: `No proposal template for category ${lead.category}` }
  }
  const category = lead.category as ProposalCategory
  const key = proposalTemplateKey(category)
  if (!approvedKeys.has(key)) {
    return { ok: false, status: 409, error: 'This proposal template is not approved yet. Approve it on the Email Approvals page first.', templateKey: key }
  }
  const slug = lead.organization_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'lead'
  return { ok: true, filename: `job-hopper-proposal-${slug}.html`, proposal: renderProposal(lead, category) }
}
