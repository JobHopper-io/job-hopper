// Wording for institutional_leads.sponsor_evidence (refresh_warn_sponsor_evidence in
// 20261211120000_b2b_pipeline.sql). Everything said here is about the EMPLOYER's public LCA
// filing history; it must never say or imply that any laid-off employee holds a visa.
// Used by the admin pipeline view and the proposal generator so the wording lives in one place.

export interface SponsorEvidence {
  employer_name: string
  matched_on: 'employer' | 'alias'
  lca_filings_2y: number
  certified_2y: number
  positions_2y: number
  top_roles: { role: string; filings: number }[]
  latest_filing: string | null
  sponsorship_score: number | null
  real_sponsor: boolean
  as_of: string
}

/** One line, e.g. "Employer sponsorship history: 120 certified LCA filings in the last 2 years (top roles: Software Engineer, Data Scientist)". */
export function sponsorEvidenceSummary(e: SponsorEvidence | null | undefined): string | null {
  if (!e || !e.real_sponsor) return null
  const roles = (e.top_roles ?? []).map((r) => r.role).filter(Boolean)
  const filings = `${e.certified_2y} certified LCA filing${e.certified_2y === 1 ? '' : 's'} in the last 2 years`
  return `Employer sponsorship history: ${filings}${roles.length ? ` (top roles: ${roles.join(', ')})` : ''}`
}

// Phrases that would make a claim about people rather than the employer. Tested against
// every output of sponsorEvidenceSummary.
export const EMPLOYEE_CLAIM_PATTERNS: RegExp[] = [
  /\bemployees?\b/i,
  /\bworkers?\b/i,
  /\bstaff\b/i,
  /\bholders?\b/i,
  /\bon (an? )?(h-?1b|visa)/i,
  /\blaid[- ]off\b/i,
  /\bvisa (status|holder)/i,
]
