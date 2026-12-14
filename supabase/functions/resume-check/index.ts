// Free public Resume Reality Check (/resume-check). No account needed (verify_jwt = false).
//
//   POST multipart/form-data  file (PDF/DOCX, <= 5 MB), job_description (optional)
//     -> rate limit per IP, store the file in the private resume-checks bucket, run the
//        resume AI, and return { checkId, preview, disclaimer }. Full results need an email.
//   POST application/json     { action: 'unlock', checkId, email, marketingConsent }
//     -> rate limit per email, record marketing consent if given, return the full feedback.
//
// Files are deleted 24h after upload by run-scheduled-jobs (purgeExpiredResumeCheckFiles).
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'
import { callChatCompletion } from '../_shared/llm.ts'
import { bytesToResumePlainText } from '../_shared/resume-text.ts'
import {
  CHECKS_PER_IP_PER_DAY,
  CONTENT_TYPES,
  RESUME_CHECK_BUCKET,
  RESUME_CHECK_DISCLAIMER,
  RESUME_CHECK_MAX_BYTES,
  UNLOCKS_PER_EMAIL_PER_DAY,
  feedbackPreview,
  isOverLimit,
  normalizeEmail,
  normalizeJobDescription,
  parseResumeCheckFeedback,
  resumeCheckMessages,
  sha256Hex,
  validateResumeUpload,
} from '../_shared/resume-check.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const LOG = '[resume-check]'
const LLM_TIMEOUT_MS = 90_000
/** Must match src/lib/consent.ts MARKETING_EMAIL_WORDING_VERSION. */
const MARKETING_EMAIL_WORDING_VERSION = 'marketing_email_v1'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const dayAgo = () => new Date(Date.now() - 24 * 3600_000).toISOString()

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false },
  })

  try {
    const contentType = req.headers.get('content-type') ?? ''
    if (contentType.startsWith('multipart/form-data')) return await startCheck(req, admin)
    if (contentType.startsWith('application/json')) return await unlockCheck(req, admin)
    return json({ error: 'Unsupported request' }, 415)
  } catch (e) {
    console.error(`${LOG} unhandled error`, e)
    return json({ error: 'Something went wrong. Please try again.' }, 500)
  }
})

type Admin = SupabaseClient

async function startCheck(req: Request, admin: Admin): Promise<Response> {
  // Refuse oversized bodies before reading them (the multipart overhead is small).
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > RESUME_CHECK_MAX_BYTES + 64 * 1024 + 15_000 * 4) {
    return json({ error: 'The file is larger than 5 MB.' }, 413)
  }

  // First hop of x-forwarded-for is the client as seen by the Supabase edge.
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
  const ipHash = await sha256Hex(ip)
  const { count, error: countError } = await admin
    .from('resume_checks')
    .select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHash)
    .gte('created_at', dayAgo())
  if (countError) throw new Error(`rate-limit count: ${countError.message}`)
  if (isOverLimit(count ?? 0, CHECKS_PER_IP_PER_DAY)) {
    return json({ error: `You can run ${CHECKS_PER_IP_PER_DAY} free checks a day. Please try again tomorrow.` }, 429)
  }

  const form = await req.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return json({ error: 'Attach your resume as a PDF or Word (.docx) file.' }, 400)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const upload = validateResumeUpload(file.name, bytes)
  if (!upload.ok) return json({ error: upload.error }, upload.status)
  const jobDescription = normalizeJobDescription(form.get('job_description'))

  const { data: row, error: insertError } = await admin
    .from('resume_checks')
    .insert({ ip_hash: ipHash, file_type: upload.type, has_job_description: Boolean(jobDescription) })
    .select('id')
    .single()
  if (insertError || !row) throw new Error(`insert resume_checks: ${insertError?.message}`)
  const checkId = row.id as string
  const filePath = `${checkId}.${upload.type}`

  const fail = async (message: string, status = 422) => {
    await admin
      .from('resume_checks')
      .update({ status: 'failed', error_message: message, completed_at: new Date().toISOString() })
      .eq('id', checkId)
    return json({ error: message, checkId }, status)
  }

  const { error: uploadError } = await admin.storage
    .from(RESUME_CHECK_BUCKET)
    .upload(filePath, bytes, { contentType: CONTENT_TYPES[upload.type], upsert: false })
  if (uploadError) {
    console.error(`${LOG} upload failed`, { checkId, message: uploadError.message })
    return fail('We could not store your file. Please try again.', 500)
  }
  await admin.from('resume_checks').update({ file_path: filePath }).eq('id', checkId)

  const resumeText = await bytesToResumePlainText(filePath, bytes)
  if (!resumeText || resumeText.length < 200) {
    return fail('We could not read enough text from this file. Upload a text-based PDF or a .docx (not a scan).')
  }

  const model = Deno.env.get('LLM_MODEL_RESUME_ADVICE') || Deno.env.get('LLM_MODEL_WHY_FIT') || 'gpt-4o-mini'
  const chat = await callChatCompletion(resumeCheckMessages(resumeText, jobDescription), {
    model,
    timeoutMs: LLM_TIMEOUT_MS,
  })
  if (!chat.ok) {
    console.warn(`${LOG} LLM failed`, { checkId, error: chat.error })
    return fail('The resume check is temporarily unavailable. Please try again in a few minutes.', 503)
  }
  const feedback = parseResumeCheckFeedback(chat.content, Boolean(jobDescription))
  if (!feedback) {
    console.warn(`${LOG} unusable LLM output`, { checkId, chars: chat.content.length })
    return fail('The resume check is temporarily unavailable. Please try again in a few minutes.', 503)
  }

  const { error: saveError } = await admin
    .from('resume_checks')
    .update({ status: 'complete', feedback, completed_at: new Date().toISOString() })
    .eq('id', checkId)
  if (saveError) throw new Error(`save feedback: ${saveError.message}`)

  return json({ checkId, preview: feedbackPreview(feedback), disclaimer: RESUME_CHECK_DISCLAIMER })
}

async function unlockCheck(req: Request, admin: Admin): Promise<Response> {
  const body = (await req.json().catch(() => null)) as {
    action?: string
    checkId?: string
    email?: string
    marketingConsent?: boolean
    utmSource?: string
  } | null
  if (body?.action !== 'unlock' || typeof body.checkId !== 'string') return json({ error: 'Bad request' }, 400)
  const email = normalizeEmail(body.email)
  if (!email) return json({ error: 'Enter a valid email address.' }, 400)

  const { data: check, error } = await admin
    .from('resume_checks')
    .select('id, status, feedback, email_normalized')
    .eq('id', body.checkId)
    .maybeSingle()
  if (error) throw new Error(`load check: ${error.message}`)
  if (!check || check.status !== 'complete') return json({ error: 'This check is not available.' }, 404)

  // Re-opening a check with the email it was unlocked with doesn't count again.
  if (check.email_normalized !== email) {
    const { count, error: countError } = await admin
      .from('resume_checks')
      .select('id', { count: 'exact', head: true })
      .eq('email_normalized', email)
      .gte('email_captured_at', dayAgo())
    if (countError) throw new Error(`email rate-limit count: ${countError.message}`)
    if (isOverLimit(count ?? 0, UNLOCKS_PER_EMAIL_PER_DAY)) {
      return json({ error: `This email has already used ${UNLOCKS_PER_EMAIL_PER_DAY} free checks today. Please try again tomorrow.` }, 429)
    }
  }

  const consent = body.marketingConsent === true
  const { error: updateError } = await admin
    .from('resume_checks')
    .update({ email_normalized: email, email_captured_at: new Date().toISOString(), marketing_consent: consent })
    .eq('id', check.id)
  if (updateError) throw new Error(`save email: ${updateError.message}`)

  // Only an opt-in is recorded: consent_records is "latest row wins", so writing a "no"
  // here would revoke a consent this person gave somewhere else.
  if (consent) {
    const { error: consentError } = await admin.from('consent_records').insert({
      email_normalized: email,
      channel: 'email',
      purpose: 'marketing',
      granted: true,
      wording_version: MARKETING_EMAIL_WORDING_VERSION,
      source: 'resume_check',
      landing_path: '/resume-check',
      utm_source: typeof body.utmSource === 'string' ? body.utmSource.slice(0, 100) : null,
    })
    if (consentError) console.error(`${LOG} consent insert failed`, { message: consentError.message })
  }

  return json({ feedback: check.feedback, disclaimer: RESUME_CHECK_DISCLAIMER })
}
