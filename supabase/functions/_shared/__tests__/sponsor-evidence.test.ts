import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts"
import { EMPLOYEE_CLAIM_PATTERNS, type SponsorEvidence, sponsorEvidenceSummary } from "../sponsor-evidence.ts"

const base: SponsorEvidence = {
  employer_name: "Acme Widgets",
  matched_on: "employer",
  lca_filings_2y: 14,
  certified_2y: 12,
  positions_2y: 12,
  top_roles: [{ role: "Software Developers", filings: 9 }, { role: "Data Scientists", filings: 3 }],
  latest_filing: "2026-03-01",
  sponsorship_score: 70,
  real_sponsor: true,
  as_of: "2026-12-11T00:00:00Z",
}

Deno.test("summary states the employer's filing history", () => {
  assertEquals(
    sponsorEvidenceSummary(base),
    "Employer sponsorship history: 12 certified LCA filings in the last 2 years (top roles: Software Developers; Data Scientists)",
  )
  assertEquals(
    sponsorEvidenceSummary({ ...base, certified_2y: 1, top_roles: [] }),
    "Employer sponsorship history: 1 certified LCA filing in the last 2 years",
  )
})

Deno.test("no line for non-sponsors or missing evidence", () => {
  assertEquals(sponsorEvidenceSummary(null), null)
  assertEquals(sponsorEvidenceSummary(undefined), null)
  assertEquals(sponsorEvidenceSummary({ ...base, real_sponsor: false }), null)
})

Deno.test("never claims anything about employees, even when role titles are odd", () => {
  const cases: SponsorEvidence[] = [
    base,
    { ...base, certified_2y: 1 },
    { ...base, top_roles: [] },
    { ...base, matched_on: "alias", certified_2y: 5000 },
  ]
  for (const e of cases) {
    const line = sponsorEvidenceSummary(e)!
    for (const p of EMPLOYEE_CLAIM_PATTERNS) {
      assertEquals(p.test(line.replace(/\(top roles:.*\)$/, "")), false, `${p} matched: ${line}`)
    }
  }
})
