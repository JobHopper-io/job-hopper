import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts"
import { approvedKeys, contentHash, templateByKey } from "../email-template-registry.ts"
import { PRICING_PLACEHOLDERS, PROPOSAL_CATEGORIES, proposalForLead, renderProposal } from "../proposal-template.ts"
import { EMPLOYEE_CLAIM_PATTERNS } from "../sponsor-evidence.ts"

const warnLead = {
  organization_name: "Acme <Widgets> & Co",
  category: "employer",
  city: "San Jose",
  state: "CA",
  recommended_package: "100-500 seats",
  decision_maker_name: "Jo Kim",
  signals: { workers_affected: 1250, effective_date: "2026-12-01" },
}

async function approvalRowFor(key: string) {
  return { template_key: key, content_hash: await contentHash(templateByKey(key)!), approved_by: null, approved_at: "2026-12-10", note: null }
}

Deno.test("gate: an unapproved proposal template is refused with 409, nothing rendered", () => {
  const r = proposalForLead(warnLead, new Set())
  assertEquals(r.ok, false)
  if (!r.ok) {
    assertEquals(r.status, 409)
    assertEquals(r.templateKey, "proposal_employer")
  }
})

Deno.test("gate: approval of another category's proposal doesn't unlock this one", () => {
  const r = proposalForLead(warnLead, new Set(["proposal_university", "outreach_employer_s1"]))
  assertEquals(r.ok, false)
})

Deno.test("gate: approved for the current wording -> proposal; an approval of older wording does not count", async () => {
  const keys = await approvedKeys([await approvalRowFor("proposal_employer")])
  const r = proposalForLead(warnLead, keys)
  assert(r.ok)
  if (r.ok) assertEquals(r.filename, "job-hopper-proposal-acme-widgets-co.html")

  const stale = await approvedKeys([{ ...(await approvalRowFor("proposal_employer")), content_hash: "0".repeat(64) }])
  assertEquals(stale.has("proposal_employer"), false)
})

Deno.test("gate: categories without a template are a 400", () => {
  const r = proposalForLead({ ...warnLead, category: "workforce_org" }, new Set(["proposal_employer"]))
  assertEquals(r.ok ? 0 : r.status, 400)
})

Deno.test("pricing stays as placeholders; no real price is ever written", () => {
  for (const category of PROPOSAL_CATEGORIES) {
    const { text, html } = renderProposal({ ...warnLead, category }, category)
    for (const p of Object.values(PRICING_PLACEHOLDERS)) assert(text.includes(p), `${category} missing ${p}`)
    assertEquals(/\$\s?\d/.test(text), false, `${category} has a price`)
    assert(html.startsWith("<!DOCTYPE html>"))
  }
})

Deno.test("employer proposal: facts from the lead, escaped HTML, no claims about employees' visa status", () => {
  const { text, html, subject } = renderProposal(warnLead, "employer")
  assertEquals(subject, "Job-search support for people leaving Acme <Widgets> & Co")
  assert(text.includes("Public WARN notice: 1,250 positions affected, effective 2026-12-01."))
  assert(text.includes("Seats: 100-500 seats"))
  assert(html.includes("Acme &lt;Widgets&gt; &amp; Co"))
  assertEquals(html.includes("<Widgets>"), false)
  for (const p of [/\b(employees?|workers?|staff)\b[^.]*\b(visa|h-?1b|sponsor)/i, /\bvisa holders?\b/i, /\bon (an? )?(h-?1b|visa)\b/i]) {
    assertEquals(p.test(text), false, `${p}`)
  }
  for (const p of EMPLOYEE_CLAIM_PATTERNS.filter((p) => /holder|on \(an/.test(p.source))) assertEquals(p.test(text), false, `${p}`)
})

Deno.test("missing facts are dropped, not guessed", () => {
  const { text } = renderProposal({ organization_name: "Bright Careers", category: "career_partner" }, "career_partner")
  assert(text.includes("Bright Careers."))
  assert(text.includes("Seats: [Seat package: to confirm]"))
  const uni = renderProposal({ organization_name: "State U", category: "university" }, "university").text
  assertEquals(uni.includes("students enrolled"), false)
})
