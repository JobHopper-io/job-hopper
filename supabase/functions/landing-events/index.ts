// Public beacon for the TrafficJunky landing pages (go.job-hopper.io, see /landing).
// navigator.sendBeacon posts JSON as text/plain (no preflight, no auth headers possible).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "npm:@supabase/supabase-js@2.57.4"
import { isBot, parseLandingEvent, userAgentShort } from "../_shared/landing-events.ts"
import { sha256Hex } from "../_shared/free-tools.ts"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
}

const admin = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false } },
)

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })

  // Always 204: nothing reads a beacon's response, and it shouldn't tell an anonymous
  // caller whether it was rate limited or filtered as a bot.
  try {
    const ua = req.headers.get("user-agent") ?? ""
    const ev = req.method === "POST" && !isBot(ua) ? parseLandingEvent(await req.text()) : null
    if (ev) {
      // First hop of x-forwarded-for: the client as the Supabase edge saw it.
      const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown"
      const { error } = await admin.rpc("record_landing_event", {
        p_ip_hash: await sha256Hex(ip),
        p_page: ev.page,
        p_event: ev.event,
        p_tj_click_id: ev.tj_click_id,
        p_utm_campaign: ev.utm_campaign,
        p_utm_content: ev.utm_content,
        p_user_agent_short: userAgentShort(ua),
      })
      if (error) console.error("landing-events: rpc failed", error)
    }
  } catch (err) {
    console.error("landing-events:", err)
  }

  return new Response(null, { status: 204, headers: corsHeaders })
})
