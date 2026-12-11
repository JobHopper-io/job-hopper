import { supabase } from '@/lib/supabase'
import type { QrRedirect } from '@/lib/qrCampaigns'

// ponytail: record_qr_scan isn't in src/types/supabase.ts until `npm run db:types` runs
// against the hosted DB after 20261213120000_qr_scans.sql is pushed; then drop this cast.
const recordQrScan = supabase.rpc.bind(supabase) as unknown as (
  fn: 'record_qr_scan',
  args: { p_campaign: string },
) => PromiseLike<{ error: Error | null }>

/**
 * /go/<campaign> scan: keep the campaign as first-touch attribution and count the scan.
 * Set directly because App.vue's query capture may run before the redirect lands.
 */
export function captureQrScan(target: QrRedirect): void {
  try {
    if (!sessionStorage.getItem('utm_source')) {
      for (const [key, value] of Object.entries(target.query)) sessionStorage.setItem(key, value)
    }
  } catch {
    // sessionStorage unavailable (privacy mode, etc.) - attribution is best-effort.
  }
  void recordQrScan('record_qr_scan', { p_campaign: target.campaign }).then(({ error }) => {
    if (error) console.warn('record_qr_scan failed', error.message)
  })
}
