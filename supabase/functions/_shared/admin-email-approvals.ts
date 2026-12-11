/**
 * Admin backend for /admin/email-approvals (admin-email-approvals edge function).
 *   GET   every registered marketing/outreach template with its sample render, current
 *         content hash, status (approved / changed / never_approved) and approvals
 *   POST  { templateKey, contentHash, note? } approves the template's CURRENT wording.
 *         contentHash is the hash the admin reviewed; if the wording changed since the
 *         page loaded it's a 409, so nobody approves text they haven't seen.
 * Admin or super_admin only; approved_by is the caller's profile.
 */
import { type ApprovalRow, approvalStatus, contentHash, TEMPLATE_REGISTRY, templateByKey } from './email-template-registry.ts'

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status })

export const NOTE_MAX = 500

export interface AdminEmailApprovalsDeps {
  getCallerUserId(authHeader: string): Promise<string | null>
  /** admin or super_admin. Throws if the role check itself fails. */
  isAdmin(authHeader: string): Promise<boolean>
  getProfileId(userId: string): Promise<string | null>
  listApprovals(): Promise<ApprovalRow[]>
  /** Inserts one approval; an existing (key, hash) row is left as is. */
  insertApproval(row: { template_key: string; content_hash: string; approved_by: string; note: string | null }): Promise<void>
}

export async function listTemplates(rows: ApprovalRow[]) {
  return await Promise.all(TEMPLATE_REGISTRY.map(async (t) => {
    const hash = await contentHash(t)
    const approvals = rows.filter((r) => r.template_key === t.key)
    return {
      key: t.key,
      sequence: t.sequence,
      sequenceLabel: t.sequenceLabel,
      stage: t.stage,
      kind: t.kind,
      variant: t.variant,
      locked: t.locked,
      contentHash: hash,
      status: approvalStatus(t.key, hash, rows),
      preview: t.render(),
      approvals: approvals.map((r) => ({ ...r, current: r.content_hash === hash })),
    }
  }))
}

export function parseApproveBody(body: unknown): { ok: true; templateKey: string; contentHash: string; note: string | null } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid JSON body" }
  const b = body as Record<string, unknown>
  if (typeof b.templateKey !== "string" || !templateByKey(b.templateKey)) return { ok: false, error: "Unknown templateKey" }
  if (typeof b.contentHash !== "string" || !/^[0-9a-f]{64}$/.test(b.contentHash)) return { ok: false, error: "Invalid contentHash" }
  let note: string | null = null
  if (b.note !== undefined && b.note !== null) {
    if (typeof b.note !== "string") return { ok: false, error: "Invalid note" }
    note = b.note.trim() || null
    if (note && note.length > NOTE_MAX) return { ok: false, error: `note must be at most ${NOTE_MAX} characters` }
  }
  return { ok: true, templateKey: b.templateKey, contentHash: b.contentHash, note }
}

export function createAdminEmailApprovalsHandler(deps: AdminEmailApprovalsDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
    if (req.method !== "GET" && req.method !== "POST") return json({ error: "Method not allowed" }, 405)

    const authHeader = req.headers.get("Authorization")
    if (!authHeader) return json({ error: "Missing authorization header" }, 401)

    try {
      const userId = await deps.getCallerUserId(authHeader)
      if (!userId) return json({ error: "Unauthorized" }, 401)
      let admin: boolean
      try {
        admin = await deps.isAdmin(authHeader)
      } catch (err) {
        console.error("admin-email-approvals: role check failed", err)
        return json({ error: "Failed to verify admin status" }, 500)
      }
      if (!admin) return json({ error: "Only admins can approve email templates" }, 403)

      if (req.method === "GET") return json({ templates: await listTemplates(await deps.listApprovals()) }, 200)

      let body: unknown
      try {
        body = await req.json()
      } catch {
        return json({ error: "Invalid JSON body" }, 400)
      }
      const parsed = parseApproveBody(body)
      if (!parsed.ok) return json({ error: parsed.error }, 400)
      const current = await contentHash(templateByKey(parsed.templateKey)!)
      if (parsed.contentHash !== current) {
        return json({ error: "This template's wording changed since you loaded it. Reload and review it again." }, 409)
      }
      const approverProfileId = await deps.getProfileId(userId)
      if (!approverProfileId) return json({ error: "Approver has no profile" }, 403)
      await deps.insertApproval({ template_key: parsed.templateKey, content_hash: current, approved_by: approverProfileId, note: parsed.note })
      const templates = await listTemplates(await deps.listApprovals())
      return json({ template: templates.find((t) => t.key === parsed.templateKey) }, 200)
    } catch (err) {
      console.error("admin-email-approvals: unexpected error", err)
      return json({ error: "Internal server error" }, 500)
    }
  }
}
