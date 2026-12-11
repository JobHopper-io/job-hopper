// Admin-only backend for /admin/referrals: eligible referral rewards and ambassador
// applications (GET), approve / reject either (POST). Logic and tests:
// _shared/admin-referrals.ts; rules: migration 20261210120000_referrals.sql.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "npm:@supabase/supabase-js@2.57.4"
import { createAdminReferralsHandler } from "../_shared/admin-referrals.ts"

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? ""
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
const serviceClient = createClient(supabaseUrl, serviceRoleKey)

// Same as the other admin functions: the service-role apikey lets the role RPC run, while the
// caller's own JWT in Authorization makes auth.uid() inside it the caller.
const userClientFor = (authHeader: string) =>
  createClient(supabaseUrl, serviceRoleKey, { global: { headers: { Authorization: authHeader } } })

serve(createAdminReferralsHandler({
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
  loadQueue: () => serviceClient.rpc("admin_referral_queue"),
  decide: (kind, a) =>
    serviceClient.rpc(kind === "reward" ? "decide_referral_reward" : "decide_ambassador_application", {
      [kind === "reward" ? "p_referral_id" : "p_application_id"]: a.id,
      p_admin_profile_id: a.adminProfileId,
      p_decision: a.decision,
      p_note: a.note,
    }),
}))
