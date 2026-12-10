// Admin-only backend for /admin/institutional-leads: list/filter/search the B2B
// pipeline, move a lead between sales stages, read per-stage counts, and download a
// bulk-license proposal (only while its template is approved on the Email Approvals page). One file dispatched by `action`,
// matching the admin-trial-grants convention, since both only ever serve their own page.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "npm:@supabase/supabase-js@2.57.4"
import { type SponsorEvidence, sponsorEvidenceSummary } from "../_shared/sponsor-evidence.ts"
import { loadApprovedTemplateKeys } from "../_shared/email-template-registry.ts"
import { proposalForLead } from "../_shared/proposal-template.ts"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}

// Stage and lost-reason values are checked again by set_institutional_lead_stage
// (20261211120000_b2b_pipeline.sql); these sets only give a clean 400.
const STAGES = new Set([
  "new", "researched", "contacted", "replied", "meeting", "proposal_sent", "negotiating", "won", "lost",
])

const LEAD_COLUMNS =
  "id, organization_name, category, source, status, stage, lost_reason, stage_changed_at, opportunity_score, sponsor_evidence, decision_maker_name, decision_maker_title, contact_email, campaign, last_send_error, created_at, updated_at"

const withSponsorSummary = <T extends { sponsor_evidence?: unknown }>(lead: T) => ({
  ...lead,
  sponsor_summary: sponsorEvidenceSummary(lead.sponsor_evidence as SponsorEvidence | null),
})

interface RequestBody {
  action?: "list" | "set_stage" | "pipeline_counts" | "proposal"
  search?: string
  source?: string
  category?: string
  stage?: string
  lostReason?: string | null
  note?: string | null
  hasContact?: boolean
  sortBy?: string
  sortAscending?: boolean
  limit?: number
  offset?: number
  leadId?: string
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders })
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 405,
    })
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Server misconfiguration" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    })
  }

  const authHeader = req.headers.get("Authorization")
  if (!authHeader) {
    return new Response(JSON.stringify({ error: "Missing authorization header" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 401,
    })
  }

  // apikey uses the service-role key (not anon) so the PostgREST `current_user_has_role`
  // RPC call succeeds; Authorization still forwards the caller's own JWT, so auth.uid()
  // inside that function resolves to the caller, not an elevated identity.
  const userClient = createClient(supabaseUrl, serviceRoleKey, {
    global: { headers: { Authorization: authHeader } },
  })
  const serviceClient = createClient(supabaseUrl, serviceRoleKey)

  let body: RequestBody
  try {
    body = (await req.json()) as RequestBody
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    })
  }

  try {
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser()

    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 401,
      })
    }

    const { data: isAdmin, error: adminError } = await userClient.rpc("current_user_has_role", {
      role_name: "admin",
    })

    if (adminError) {
      console.error("admin-institutional-leads: role check failed", adminError)
      return new Response(JSON.stringify({ error: "Failed to verify admin status" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 500,
      })
    }

    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Only admins can access institutional leads" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 403,
      })
    }

    const json = (payload: unknown, status = 200) =>
      new Response(JSON.stringify(payload), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status,
      })

    if (body.action === "pipeline_counts") {
      const { data, error } = await serviceClient.rpc("institutional_pipeline_counts")
      if (error) {
        console.error("admin-institutional-leads: pipeline counts failed", error)
        return json({ error: "Failed to load pipeline counts" }, 500)
      }
      return json({ counts: data })
    }

    if (body.action === "proposal") {
      if (!body.leadId) return json({ error: "Missing leadId" }, 400)
      const { data: lead, error: leadError } = await serviceClient
        .from("institutional_leads")
        .select("organization_name, category, city, state, student_size, recommended_package, decision_maker_name, signals")
        .eq("id", body.leadId)
        .maybeSingle()
      if (leadError) return json({ error: "Failed to load lead" }, 500)
      if (!lead) return json({ error: "Lead not found" }, 404)

      let approved: Set<string>
      try {
        approved = await loadApprovedTemplateKeys(serviceClient)
      } catch (err) {
        console.error("admin-institutional-leads: approvals load failed", err)
        return json({ error: "Could not check the proposal template's approval" }, 500)
      }
      const result = proposalForLead(lead, approved)
      if (!result.ok) return json({ error: result.error, templateKey: result.templateKey }, result.status)
      return json({ filename: result.filename, html: result.proposal.html })
    }

    if (body.action === "set_stage") {
      const { leadId, stage } = body
      if (!leadId || !stage || !STAGES.has(stage)) return json({ error: "Missing leadId or invalid stage" }, 400)
      if ((stage === "lost") !== Boolean(body.lostReason)) {
        return json({ error: "A lost reason is required for lost, and only for lost" }, 400)
      }

      const { data: profile } = await serviceClient.from("profiles").select("id").eq("auth_user_id", user.id).maybeSingle()
      if (!profile) return json({ error: "Admin has no profile" }, 403)

      const { error: stageError } = await serviceClient.rpc("set_institutional_lead_stage", {
        p_lead_id: leadId,
        p_stage: stage,
        p_admin_profile_id: profile.id,
        p_lost_reason: body.lostReason ?? null,
        p_note: body.note?.trim() || null,
      })
      if (stageError) {
        // P0002 not found, 22023 bad stage/reason (message is safe to show).
        if (stageError.code === "P0002") return json({ error: "Lead not found" }, 404)
        if (stageError.code === "22023") return json({ error: stageError.message }, 400)
        console.error("admin-institutional-leads: set stage failed", stageError)
        return json({ error: "Failed to update stage" }, 500)
      }

      const { data: updated, error: readError } = await serviceClient
        .from("institutional_leads")
        .select(LEAD_COLUMNS)
        .eq("id", leadId)
        .single()
      if (readError) return json({ error: "Stage saved; reload to see it" }, 500)
      return json({ lead: withSponsorSummary(updated) })
    }

    // Default / "list" action
    const search = (body.search ?? "").trim()
    const source = (body.source ?? "").trim()
    const category = (body.category ?? "").trim()
    const stage = (body.stage ?? "").trim()
    const hasContact = body.hasContact
    const sortBy = body.sortBy === "opportunity_score" ? "opportunity_score" : "created_at"
    const sortAscending = body.sortAscending ?? false
    const limit = Math.min(Math.max(body.limit ?? 50, 1), 200)
    const offset = Math.max(body.offset ?? 0, 0)

    let leadsQuery = serviceClient
      .from("institutional_leads")
      .select(LEAD_COLUMNS, { count: "exact" })
      .order(sortBy, { ascending: sortAscending, nullsFirst: false })
      .range(offset, offset + limit - 1)

    if (search) {
      leadsQuery = leadsQuery.ilike("organization_name", `%${search}%`)
    }
    if (source) {
      leadsQuery = leadsQuery.eq("source", source)
    }
    if (category) {
      leadsQuery = leadsQuery.eq("category", category)
    }
    if (stage) {
      leadsQuery = leadsQuery.eq("stage", stage)
    }
    if (hasContact === true) {
      leadsQuery = leadsQuery.not("contact_email", "is", null)
    } else if (hasContact === false) {
      leadsQuery = leadsQuery.is("contact_email", null)
    }

    const { data: leads, error: leadsError, count } = await leadsQuery

    if (leadsError) {
      console.error("admin-institutional-leads: error loading leads", leadsError)
      return new Response(JSON.stringify({ error: "Failed to load institutional leads" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 500,
      })
    }

    return new Response(
      JSON.stringify({
        leads: (leads ?? []).map(withSponsorSummary),
        total: count ?? (leads ?? []).length,
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      },
    )
  } catch (error) {
    console.error("admin-institutional-leads: unexpected error", error)
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    })
  }
})
