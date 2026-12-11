// QR campaigns (Day 13). A printed QR code points at /go/<campaign>; the router records the
// scan and redirects to the campaign's landing page tagged utm_source=qr. Kept free of
// imports so scripts/generate-qr-codes.mjs and its test can load it with plain Node.

export const QR_CAMPAIGN_RE = /^[a-z0-9][a-z0-9-]{0,47}$/

/** Campaign slug -> landing page. Add a row here before printing a new code. */
export const QR_CAMPAIGNS: Record<string, { landing: string; label: string }> = {
  'campus-fair': { landing: '/international-students', label: 'Campus career fair' },
  'career-center-poster': { landing: '/international-students', label: 'Career center poster' },
  'university-partner-flyer': { landing: '/universities', label: 'University partner flyer' },
  'coach-card': { landing: '/career-coaches', label: 'Career coach business card' },
  'meetup-slide': { landing: '/', label: 'Meetup / talk slide' },
}

export interface QrRedirect {
  campaign: string
  path: string
  query: { utm_source: 'qr'; utm_medium: 'qr'; utm_campaign: string }
}

/**
 * Where /go/<raw> lands. Unknown but well-formed campaigns (a code printed before its row
 * was added) still count and land on the home page; malformed ones return null.
 */
export function qrRedirect(raw: string): QrRedirect | null {
  const campaign = raw.trim().toLowerCase()
  if (!QR_CAMPAIGN_RE.test(campaign)) return null
  return {
    campaign,
    path: QR_CAMPAIGNS[campaign]?.landing ?? '/',
    query: { utm_source: 'qr', utm_medium: 'qr', utm_campaign: campaign },
  }
}
