// Public, unauthenticated: partner pages (and the /outplacement corporate inquiry form)
// become institutional_leads rows, the inbound twin of the outbound connectors
// (college-scorecard-connector.mjs, warn-connector.mjs, career-partner-connector.mjs).
// institutional_leads has RLS with no anon/authenticated policies, so writes happen here
// with the service role. Logic and tests: _shared/partner-lead.ts.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "npm:@supabase/supabase-js@2.57.4"
import { sendEmail } from "../_shared/email.ts"
import { createPartnerLeadHandler, type InquiryResult } from "../_shared/partner-lead.ts"

const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "")

serve(createPartnerLeadHandler({
  // A fresh form-fill is a re-engagement signal even for a stale row, so status resets
  // to 'new' and the lead surfaces again for follow-up.
  async upsertLead(i) {
    const { error } = await admin.from("institutional_leads").upsert(
      {
        organization_name: i.organizationName,
        category: i.category,
        contact_email: i.email,
        decision_maker_name: i.name || null,
        decision_maker_title: i.title || null,
        estimated_seats: i.estimatedSeats,
        student_size: i.studentSize,
        source: "landing_page_form",
        status: "new",
      },
      { onConflict: "organization_name,source" },
    )
    if (error) throw new Error(error.message)
  },
  async recordInquiry(i) {
    const { data, error } = await admin.rpc("record_corporate_inquiry", {
      p_company: i.organizationName,
      p_category: i.category,
      p_name: i.name || null,
      p_title: i.title || null,
      p_email: i.email,
      p_layoff_size: i.inquiry?.layoffSize ?? null,
      p_employee_count: i.inquiry?.employeeCount ?? null,
      p_timeline: i.inquiry?.timeline ?? null,
    })
    if (error) throw new Error(error.message)
    return (Array.isArray(data) ? data[0] : data) as InquiryResult
  },
  alertRecipients: () => (Deno.env.get("PARTNER_LEAD_ALERT_EMAIL") ?? "").split(",").map((a) => a.trim()).filter(Boolean),
  async sendAlert(to, subject, text) {
    await sendEmail({ kind: "transactional", to, subject, text, category: "partner_lead_alert" })
  },
  now: () => new Date(),
}))
