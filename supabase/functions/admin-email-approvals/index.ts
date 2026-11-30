// Admin-only backend for /admin/email-approvals: list marketing/outreach templates with
// sample renders and approval status (GET), approve the current wording (POST). Logic,
// validation and tests: _shared/admin-email-approvals.ts.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "npm:@supabase/supabase-js@2.57.4"
import { createAdminEmailApprovalsHandler } from "../_shared/admin-email-approvals.ts"
import { loadApprovals } from "../_shared/email-template-registry.ts"

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? ""
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
const serviceClient = createClient(supabaseUrl, serviceRoleKey)

// Same as the other admin functions: the service-role apikey lets the role RPC run, while the
// caller's own JWT in Authorization makes auth.uid() inside it the caller.
const userClientFor = (authHeader: string) =>
  createClient(supabaseUrl, serviceRoleKey, { global: { headers: { Authorization: authHeader } } })

serve(createAdminEmailApprovalsHandler({
  getCallerUserId: async (authHeader) => {
    const { data, error } = await userClientFor(authHeader).auth.getUser()
    return error || !data.user ? null : data.user.id
  },
  isAdmin: async (authHeader) => {
    const client = userClientFor(authHeader)
    const [admin, superAdmin] = await Promise.all([
      client.rpc("current_user_has_role", { role_name: "admin" }),
      client.rpc("current_user_has_role", { role_name: "super_admin" }),
    ])
    if (admin.error) throw new Error(admin.error.message)
    if (superAdmin.error) throw new Error(superAdmin.error.message)
    return admin.data === true || superAdmin.data === true
  },
  getProfileId: async (userId) => {
    const { data, error } = await serviceClient.from("profiles").select("id").eq("auth_user_id", userId).maybeSingle()
    if (error) throw new Error(error.message)
    return data?.id ?? null
  },
  listApprovals: () => loadApprovals(serviceClient),
  insertApproval: async (row) => {
    const { error } = await serviceClient
      .from("template_approvals")
      .upsert(row, { onConflict: "template_key,content_hash", ignoreDuplicates: true })
    if (error) throw new Error(error.message)
  },
}))
