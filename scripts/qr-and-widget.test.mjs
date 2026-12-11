// node --test scripts/qr-and-widget.test.mjs
// Loads src/lib/qrCampaigns.ts directly (Node 22.18+ strips the types).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { QR_CAMPAIGNS, qrRedirect } from '../src/lib/qrCampaigns.ts';
import { pickCampaigns, renderQr, scanUrl } from './generate-qr-codes.mjs';

test('/go/<known campaign> lands on its page tagged utm_source=qr', () => {
  assert.deepEqual(qrRedirect(' Campus-Fair '), {
    campaign: 'campus-fair',
    path: QR_CAMPAIGNS['campus-fair'].landing,
    query: { utm_source: 'qr', utm_medium: 'qr', utm_campaign: 'campus-fair' },
  });
});

test('/go/<unknown campaign> still counts and lands home; malformed ones are refused', () => {
  assert.equal(qrRedirect('new-poster-2027').path, '/');
  for (const bad of ['', '-x', '../admin', 'a b', 'x'.repeat(49), 'campus_fair']) {
    assert.equal(qrRedirect(bad), null, bad);
  }
});

test('QR script: campaign selection and a real PNG + SVG for the scan URL', async () => {
  assert.deepEqual(pickCampaigns([]), Object.keys(QR_CAMPAIGNS));
  assert.throws(() => pickCampaigns(['ok', 'Not OK']), /Not OK/);
  assert.equal(scanUrl('https://job-hopper.io/', 'coach-card'), 'https://job-hopper.io/go/coach-card');
  const { png, svg } = await renderQr('https://job-hopper.io/go/coach-card');
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.match(svg, /^<svg[^>]*viewBox/);
});

test('widget: search URL carries role, location and the embedding host as UTMs', async () => {
  const code = await readFile(new URL('../public/widget/job-hopper-widget.js', import.meta.url), 'utf8');
  const context = { URL };
  vm.runInNewContext(code, context); // no document: only the URL builder is exposed
  const { buildSearchUrl } = context.JobHopperWidget;

  const url = new URL(buildSearchUrl('https://job-hopper.io', ' Data analyst ', 'Austin, TX', 'Blog.Example.edu'));
  assert.equal(url.origin + url.pathname, 'https://job-hopper.io/register');
  assert.equal(url.searchParams.get('role'), 'Data analyst');
  assert.equal(url.searchParams.get('location'), 'Austin, TX');
  assert.equal(url.searchParams.get('utm_source'), 'widget');
  assert.equal(url.searchParams.get('utm_medium'), 'embed');
  assert.equal(url.searchParams.get('utm_campaign'), 'blog.example.edu');

  const empty = new URL(buildSearchUrl('https://job-hopper.io', '', '  ', ''));
  assert.equal(empty.searchParams.has('role'), false);
  assert.equal(empty.searchParams.has('location'), false);
  assert.equal(empty.searchParams.get('utm_campaign'), 'unknown');
});
