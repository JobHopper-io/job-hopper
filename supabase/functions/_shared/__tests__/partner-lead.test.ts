import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts"
import { createPartnerLeadHandler, type InquiryResult, type PartnerLeadDeps, type PartnerLeadInput } from "../partner-lead.ts"

function harness(opts: { result?: InquiryResult; failWrite?: boolean; failAlert?: boolean; recipients?: string[] } = {}) {
  const upserts: PartnerLeadInput[] = []
  const inquiries: PartnerLeadInput[] = []
  const alerts: { to: string; subject: string; text: string }[] = []
  const deps: PartnerLeadDeps = {
    upsertLead: (i) => (opts.failWrite ? Promise.reject(new Error("db down")) : (upserts.push(i), Promise.resolve())),
    recordInquiry: (i) =>
      opts.failWrite
        ? Promise.reject(new Error("db down"))
        : (inquiries.push(i), Promise.resolve(opts.result ?? { lead_id: "lead-1", created: true, from_stage: null, to_stage: "replied" })),
    alertRecipients: () => opts.recipients ?? ["team@example.com", "sales@example.com"],
    sendAlert: (to, subject, text) => (opts.failAlert ? Promise.reject(new Error("smtp")) : (alerts.push({ to, subject, text }), Promise.resolve())),
    now: () => new Date("2026-12-10T12:00:00Z"),
  }
  const post = (body: unknown) => createPartnerLeadHandler(deps)(new Request("http://x", { method: "POST", body: JSON.stringify(body) }))
  return { post, upserts, inquiries, alerts }
}

const inquiry = {
  organizationName: "  Acme Logistics ",
  category: "employer",
  email: "Dana@Acme.example",
  name: "Dana Park",
  title: "VP People",
  inquiry: { layoffSize: "450", employeeCount: 3000, timeline: "1_3_months" },
}

Deno.test("corporate inquiry: records the lead through record_corporate_inquiry and alerts the team", async () => {
  const h = harness()
  const res = await h.post(inquiry)
  assertEquals(res.status, 200)
  assertEquals(h.upserts.length, 0, "not the plain upsert")
  assertEquals(h.inquiries, [{
    organizationName: "Acme Logistics", category: "employer", email: "dana@acme.example", name: "Dana Park", title: "VP People",
    estimatedSeats: null, studentSize: null, inquiry: { layoffSize: 450, employeeCount: 3000, timeline: "1_3_months" },
  }])
  assertEquals(h.alerts.map((a) => a.to), ["team@example.com", "sales@example.com"])
  assertEquals(h.alerts[0].subject, "New corporate inquiry: Acme Logistics")
  for (const line of ["People affected by the layoff: 450", "Employee count: 3000", "Timeline: 1-3 months", "New lead lead-1, stage replied."]) {
    assert(h.alerts[0].text.includes(line), line)
  }
})

Deno.test("corporate inquiry for an existing lead: the alert says which stage it moved from", async () => {
  const h = harness({ result: { lead_id: "warn-9", created: false, from_stage: "researched", to_stage: "replied" } })
  await h.post({ ...inquiry, category: "career_partner", inquiry: { timeline: "now" } })
  assert(h.alerts[0].text.includes("Type: Outplacement / transition firm"))
  assert(h.alerts[0].text.includes("Existing lead warn-9: stage researched -> replied."))
})

Deno.test("plain partner form is unchanged: upsert, partner-lead alert", async () => {
  const h = harness()
  const res = await h.post({ organizationName: "State U", category: "university", email: "a@stateu.example", name: "", title: "", estimatedSeats: 200 })
  assertEquals(res.status, 200)
  assertEquals(h.inquiries.length, 0)
  assertEquals(h.upserts[0].estimatedSeats, 200)
  assertEquals(h.alerts[0].subject, "New partner lead: State U")
})

Deno.test("validation: company, email, category, inquiry only for employers/outplacement, timeline, sizes", async () => {
  const h = harness()
  const cases: [unknown, string][] = [
    [{ ...inquiry, organizationName: " " }, "An organization name is required."],
    [{ ...inquiry, email: "nope" }, "A valid email address is required."],
    [{ ...inquiry, category: "school" }, "Unrecognized partner category."],
    [{ ...inquiry, category: "university" }, "Inquiries are for employers and outplacement firms."],
    [{ ...inquiry, inquiry: { timeline: "someday" } }, "Unrecognized timeline."],
    [{ ...inquiry, inquiry: { layoffSize: -5 } }, "Sizes must be whole numbers between 1 and 1,000,000."],
    [{ ...inquiry, inquiry: { employeeCount: "lots" } }, "Sizes must be whole numbers between 1 and 1,000,000."],
  ]
  for (const [body, error] of cases) {
    const res = await h.post(body)
    assertEquals(res.status, 400)
    assertEquals((await res.json()).error, error)
  }
  assertEquals(h.inquiries.length + h.upserts.length + h.alerts.length, 0, "nothing written or sent")
})

Deno.test("a failed write is a 500 with no alert; a failed alert still returns success", async () => {
  const broken = harness({ failWrite: true })
  assertEquals((await broken.post(inquiry)).status, 500)
  assertEquals(broken.alerts.length, 0)

  const noMail = harness({ failAlert: true })
  assertEquals((await noMail.post(inquiry)).status, 200)
  assertEquals(noMail.inquiries.length, 1)
})
