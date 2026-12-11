// scripts/generate-qr-codes.mjs
//
// Writes a PNG and an SVG QR code per campaign, each pointing at <site>/go/<campaign>.
// Rendered locally with the `qrcode` package; no external service.
//
//   node scripts/generate-qr-codes.mjs                       # every campaign in src/lib/qrCampaigns.ts
//   node scripts/generate-qr-codes.mjs campus-fair coach-card # just these
//   SITE_URL=https://job-hopper.io OUT_DIR=qr-codes node scripts/generate-qr-codes.mjs
//
// Add a campaign to QR_CAMPAIGNS before printing it, so the scan lands on its own page
// (an unknown campaign still counts, but lands on the home page).

import QRCode from 'qrcode';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { QR_CAMPAIGNS, QR_CAMPAIGN_RE } from '../src/lib/qrCampaigns.ts';

export function scanUrl(siteUrl, campaign) {
  return `${siteUrl.replace(/\/+$/, '')}/go/${campaign}`;
}

/** Campaigns to render: the named ones (validated), or every known campaign. */
export function pickCampaigns(args) {
  const names = args.length ? args : Object.keys(QR_CAMPAIGNS);
  const bad = names.filter((n) => !QR_CAMPAIGN_RE.test(n));
  if (bad.length) throw new Error(`Invalid campaign slug(s): ${bad.join(', ')} (use a-z, 0-9 and -)`);
  return names;
}

export async function renderQr(url) {
  // Error correction M survives print wear; margin 4 is the spec's quiet zone.
  const options = { errorCorrectionLevel: 'M', margin: 4 };
  return {
    png: await QRCode.toBuffer(url, { ...options, type: 'png', width: 1024 }),
    svg: await QRCode.toString(url, { ...options, type: 'svg' }),
  };
}

async function main() {
  const siteUrl = process.env.SITE_URL || 'https://job-hopper.io';
  const outDir = process.env.OUT_DIR || 'qr-codes';
  await mkdir(outDir, { recursive: true });
  for (const campaign of pickCampaigns(process.argv.slice(2))) {
    const url = scanUrl(siteUrl, campaign);
    const { png, svg } = await renderQr(url);
    await writeFile(join(outDir, `${campaign}.png`), png);
    await writeFile(join(outDir, `${campaign}.svg`), svg);
    const known = QR_CAMPAIGNS[campaign] ? '' : '  (not in QR_CAMPAIGNS: lands on /)';
    console.log(`${campaign}: ${url}${known}`);
  }
  console.log(`Wrote PNG + SVG to ${outDir}/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
