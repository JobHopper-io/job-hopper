// submit-partner-lead (public, unauthenticated): partner pages create or update an
// institutional_leads row, then alert the team (PARTNER_LEAD_ALERT_EMAIL).
//   - Plain partner form: upsert on (organization_name, 'landing_page_form'), status 'new'.
//   - Corporate inquiry (employers and outplacement firms, `inquiry` present): handled by
//     record_corporate_inquiry, which matches the lead we already have for the company and
//     moves it to stage 'replied' (20261212120000_corporate_inquiry.sql).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status })

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// The live category vocabulary for institutional_leads (see docs/db-schema-summary.md);
// category is plain text, so this Set is the only place it's validated.
const VALID_CATEGORIES = new Set(["university", "employer", "career_partner", "workforce_org"])
const INQUIRY_CATEGORIES = new Set(["employer", "career_partner"])
export const TIMELINES = { now: "Now", "1_3_months": "1-3 months", "3_6_months": "3-6 months", exploring: "Just exploring" } as const
export type Timeline = keyof typeof TIMELINES

const clean = (value: unknown, maxLength: number) => (typeof value === "string" ? value.trim().slice(0, maxLength) : "")

/** Positive whole number up to 1M, else null (optional sizing fields). */
const count = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null
  const n = typeof value === "number" ? value : Number(value)
  return Number.isInteger(n) && n > 0 && n <= 1_000_000 ? n : null
}

export interface PartnerLeadInput {
  organizationName: string
  category: string
  email: string
  name: string
  title: string
  estimatedSeats: number | null
  studentSize: number | null
  inquiry: { layoffSize: number | null; employeeCount: number | null; timeline: Timeline | null } | null
}

export interface InquiryResult {
  lead_id: string
  created: boolean
  from_stage: string | null
  to_stage: string
}

export interface PartnerLeadDeps {
  upsertLead(input: PartnerLeadInput): Promise<void>
  recordInquiry(input: PartnerLeadInput): Promise<InquiryResult>
  alertRecipients(): string[]
  sendAlert(to: string, subject: string, text: string): Promise<void>
  now(): Date
}

export function parsePartnerLead(body: unknown): { ok: true; input: PartnerLeadInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>
  const organizationName = clean(b.organizationName, 200)
  const category = clean(b.category, 50)
  const email = clean(b.email, 320).toLowerCase()
  if (!organizationName) return { ok: false, error: "An organization name is required." }
  if (!email || !EMAIL_RE.test(email)) return { ok: false, error: "A valid email address is required." }
  if (!VALID_CATEGORIES.has(category)) return { ok: false, error: "Unrecognized partner category." }

  let inquiry: PartnerLeadInput["inquiry"] = null
  if (b.inquiry && typeof b.inquiry === "object") {
    if (!INQUIRY_CATEGORIES.has(category)) return { ok: false, error: "Inquiries are for employers and outplacement firms." }
    const q = b.inquiry as Record<string, unknown>
    const timeline = q.timeline === undefined || q.timeline === null || q.timeline === "" ? null : String(q.timeline)
    if (timeline !== null && !(timeline in TIMELINES)) return { ok: false, error: "Unrecognized timeline." }
    for (const k of ["layoffSize", "employeeCount"]) {
      if (q[k] !== undefined && q[k] !== null && q[k] !== "" && count(q[k]) === null) {
        return { ok: false, error: "Sizes must be whole numbers between 1 and 1,000,000." }
      }
    }
    inquiry = { layoffSize: count(q.layoffSize), employeeCount: count(q.employeeCount), timeline: timeline as Timeline | null }
  }

  return {
    ok: true,
    input: {
      organizationName,
      category,
      email,
      name: clean(b.name, 200),
      title: clean(b.title, 200),
      estimatedSeats: count(b.estimatedSeats),
      studentSize: count(b.studentSize),
      inquiry,
    },
  }
}

export function alertText(input: PartnerLeadInput, result: InquiryResult | null, now: Date): { subject: string; text: string } {
  const contact = `Contact: ${input.name || "(not provided)"} <${input.email}>${input.title ? ` — ${input.title}` : ""}`
  if (input.inquiry && result) {
    const q = input.inquiry
    return {
      subject: `New corporate inquiry: ${input.organizationName}`,
      text: [
        `Company: ${input.organizationName}`,
        `Type: ${input.category === "employer" ? "Employer" : "Outplacement / transition firm"}`,
        contact,
        `People affected by the layoff: ${q.layoffSize ?? "(not provided)"}`,
        `Employee count: ${q.employeeCount ?? "(not provided)"}`,
        `Timeline: ${q.timeline ? TIMELINES[q.timeline] : "(not provided)"}`,
        `Submitted: ${now.toISOString()}`,
        result.created
          ? `New lead ${result.lead_id}, stage replied.`
          : `Existing lead ${result.lead_id}: stage ${result.from_stage} -> ${result.to_stage}.`,
      ].join("\n"),
    }
  }
  return {
    subject: `New partner lead: ${input.organizationName}`,
    text: [
      `Organization: ${input.organizationName}`,
      `Category: ${input.category}`,
      contact,
      `Students to cover: ${input.estimatedSeats ?? "(not provided)"}`,
      `Total enrollment: ${input.studentSize ?? "(not provided)"}`,
      `Submitted: ${now.toISOString()}`,
      `Row: institutional_leads, source = landing_page_form, organization_name = ${input.organizationName}`,
    ].join("\n"),
  }
}

export function createPartnerLeadHandler(deps: PartnerLeadDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405)

    const parsed = parsePartnerLead(await req.json().catch(() => null))
    if (!parsed.ok) return json({ error: parsed.error }, 400)
    const input = parsed.input

    let result: InquiryResult | null = null
    try {
      if (input.inquiry) result = await deps.recordInquiry(input)
      else await deps.upsertLead(input)
    } catch (err) {
      console.error("submit-partner-lead: write failed", err)
      return json({ error: "Could not submit your request. Please try again." }, 500)
    }

    // A form-fill is the highest-intent signal in the pipeline; alert immediately, but never
    // let a notification failure block the success response.
    const recipients = deps.alertRecipients()
    if (recipients.length) {
      const { subject, text } = alertText(input, result, deps.now())
      try {
        await Promise.all(recipients.map((to) => deps.sendAlert(to, subject, text)))
      } catch (err) {
        console.error("submit-partner-lead: alert notification failed", err)
      }
    } else {
      console.warn("submit-partner-lead: PARTNER_LEAD_ALERT_EMAIL not set, skipping alert")
    }

    return json({ success: true }, 200)
  }
}
