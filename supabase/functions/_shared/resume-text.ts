import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.57.4'

/** Grep-friendly prefix for resume text extraction logs. */
const LOG = '[resume-text]'

/** Downloads a resume file's raw bytes from the private `resumes` storage bucket. Must be
 * called with a service-role client - storage RLS scopes uploads/reads to the owning user. */
export async function downloadResumeBytes(
  supabaseAdmin: SupabaseClient,
  bucketKey: string,
): Promise<Uint8Array | null> {
  const { data, error } = await supabaseAdmin.storage.from('resumes').download(bucketKey)
  if (error || !data) {
    console.error(`${LOG} storage download failed`, { bucketKey, message: error?.message })
    return null
  }
  return new Uint8Array(await data.arrayBuffer())
}

/** A .docx unpacks to at most this much document XML; bigger is refused (zip bomb guard). */
const DOCX_MAX_XML_BYTES = 20 * 1024 * 1024

/** Plain text from a .docx's word/document.xml: paragraphs and breaks become newlines. */
export function docxXmlToText(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:(br|cr)\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Extracts plain text from a resume file's bytes. Supports .txt/.md (decoded directly),
 * .pdf (via unpdf) and .docx (word/document.xml via fflate); .doc is not handled - returns
 * null for anything unsupported. */
export async function bytesToResumePlainText(
  bucketKey: string,
  bytes: Uint8Array,
): Promise<string | null> {
  const lower = bucketKey.toLowerCase()
  if (lower.endsWith('.txt') || lower.endsWith('.md')) {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim() || null
  }
  if (lower.endsWith('.pdf')) {
    try {
      const { extractText } = await import('https://esm.sh/unpdf@0.12.1')
      const { text } = await extractText(bytes, { mergePages: true })
      const s = (text ?? '').trim()
      return s || null
    } catch (e) {
      console.error(`${LOG} PDF text extraction failed`, e)
      return null
    }
  }
  if (lower.endsWith('.docx')) {
    try {
      const { unzipSync, strFromU8 } = await import('https://esm.sh/fflate@0.8.2')
      const files = unzipSync(bytes, {
        filter: (f: { name: string; originalSize: number }) =>
          f.name === 'word/document.xml' && f.originalSize <= DOCX_MAX_XML_BYTES,
      })
      const xml = files['word/document.xml']
      if (!xml) return null
      return docxXmlToText(strFromU8(xml)) || null
    } catch (e) {
      console.error(`${LOG} DOCX text extraction failed`, e)
      return null
    }
  }
  console.warn(`${LOG} unsupported resume file type (use PDF, DOCX or TXT)`, { bucketKey })
  return null
}

/** Convenience wrapper: download + extract in one call. Null if either step fails. */
export async function loadResumeText(
  supabaseAdmin: SupabaseClient,
  bucketKey: string,
): Promise<string | null> {
  const bytes = await downloadResumeBytes(supabaseAdmin, bucketKey)
  if (!bytes) return null
  return bytesToResumePlainText(bucketKey, bytes)
}
