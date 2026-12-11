// node --test scripts/generate-seo-pages.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  MAX_JOB_AGE_DAYS,
  MIN_OPEN_JOBS,
  isListableJob,
  buildRobots,
  buildSitemap,
  jobUrlPaths,
  openJobsByPath,
  planListingPages,
  renderListingPage,
  seoSignupUrl,
} from './generate-seo-pages.mjs';

const NOW = new Date('2026-12-11T12:00:00Z');
const job = (id, extra = {}) => ({
  id,
  job_title: `Ops Lead ${id}`,
  company_name: `Acme ${id}`,
  location: 'Cleveland, OH 44104',
  role_category: 'operations',
  posted_date: `2026-11-${String(id).padStart(2, '0')}T00:00:00Z`,
  created_at: '2026-11-01T00:00:00Z',
  closed_at: null,
  ...extra,
});
const row = (url_path, extra = {}) => ({
  url_path,
  page_type: 'listing',
  h1: 'Operations Jobs in Cleveland, OH 44104',
  meta_description: '507 Operations jobs in Cleveland, OH 44104.',
  intro_copy: '507 Operations roles are currently open.',
  job_count: 507,
  sample_listings: [{ title: 'Stale stored listing', company: 'Gone Inc' }],
  last_generated: '2026-07-13T00:00:00Z',
  ...extra,
});

test('a job maps to its role page and its role+city page', () => {
  assert.deepEqual(jobUrlPaths(job(1, { location: 'Fort Worth, TX' })), ['/jobs/operations', '/jobs/operations/fort-worth']);
  assert.deepEqual(jobUrlPaths(job(1, { role_category: null })), []);
});

test(`only jobs posted (or created, without a posted date) in the last ${MAX_JOB_AGE_DAYS} days count`, () => {
  const daysAgo = (d) => new Date(NOW.getTime() - d * 86400000).toISOString();
  assert.equal(MAX_JOB_AGE_DAYS, 45);
  assert.equal(isListableJob(job(1, { posted_date: daysAgo(44) }), NOW), true);
  assert.equal(isListableJob(job(1, { posted_date: daysAgo(46) }), NOW), false);
  assert.equal(isListableJob(job(1, { posted_date: daysAgo(46), created_at: daysAgo(1) }), NOW), false, 'posted_date wins');
  assert.equal(isListableJob(job(1, { posted_date: null, created_at: daysAgo(10) }), NOW), true);
  assert.equal(isListableJob(job(1, { posted_date: null, created_at: daysAgo(60) }), NOW), false);
  assert.equal(isListableJob(job(1, { posted_date: null, created_at: null }), NOW), false);
  assert.equal(isListableJob(job(1, { posted_date: daysAgo(1), closed_at: daysAgo(0) }), NOW), false);

  // 4 recent + 3 old jobs: below the threshold, so the page isn't generated.
  const old = [7, 8, 9].map((i) => job(i, { posted_date: daysAgo(90) }));
  const recent = [1, 2, 3, 4].map((i) => job(i));
  const plan = planListingPages([row('/jobs/operations/cleveland')], openJobsByPath([...recent, ...old], NOW), NOW);
  assert.deepEqual(plan.dropped, ['/jobs/operations/cleveland']);
});

test('jobs with an open vacancy check are listed first, then likely open, then newest', () => {
  const jobs = [
    job(1, { vacancy_status: 'open' }),
    job(9, { vacancy_status: 'unverified' }),
    job(8),
    job(2, { vacancy_status: 'likely_open' }),
    job(3, { vacancy_status: 'open' }),
  ];
  const [page] = planListingPages([row('/jobs/operations/cleveland')], openJobsByPath(jobs, NOW), NOW).pages;
  assert.deepEqual(
    page.sample_listings.map((l) => l.title),
    ['Ops Lead 3', 'Ops Lead 1', 'Ops Lead 2', 'Ops Lead 9', 'Ops Lead 8'],
  );
});

test(`pages need ${MIN_OPEN_JOBS}+ open jobs; closed jobs never count or show`, () => {
  const jobs = [1, 2, 3, 4].map((i) => job(i));
  const closed = job(9, { job_title: 'Closed role', closed_at: '2026-12-01T00:00:00Z', posted_date: '2026-11-20T00:00:00Z' });
  const rows = [row('/jobs/operations/cleveland')];

  let plan = planListingPages(rows, openJobsByPath([...jobs, closed], NOW), NOW);
  assert.deepEqual(plan.pages, []);
  assert.deepEqual(plan.dropped, ['/jobs/operations/cleveland']);

  plan = planListingPages(rows, openJobsByPath([...jobs, job(5), closed], NOW), NOW);
  assert.equal(plan.pages.length, 1);
  const page = plan.pages[0];
  assert.equal(page.job_count, 5);
  assert.ok(!page.sample_listings.some((l) => l.title === 'Closed role'));
  assert.ok(!page.sample_listings.some((l) => l.title === 'Stale stored listing'));
  assert.equal(page.sample_listings[0].title, 'Ops Lead 5', 'newest first');
  assert.equal(page.sample_listings[0].location, 'Cleveland, OH', 'ZIP dropped');
});

test('stale or missing stored text falls back to the plain template with the live count', () => {
  const jobs = openJobsByPath([1, 2, 3, 4, 5, 6].map((i) => job(i)), NOW);
  const [stale] = planListingPages([row('/jobs/operations/cleveland')], jobs, NOW).pages;
  assert.equal(stale.h1, 'Operations Jobs in Cleveland, OH');
  assert.match(stale.meta_description, /^6 open operations jobs in Cleveland, OH, updated December 2026\./);
  assert.doesNotMatch(stale.intro_copy, /507/);

  const fresh = row('/jobs/operations/cleveland', { last_generated: '2026-12-01T00:00:00Z', h1: 'Custom H1' });
  assert.equal(planListingPages([fresh], jobs, NOW).pages[0].h1, 'Custom H1');

  const missing = row('/jobs/operations/cleveland', { last_generated: '2026-12-01T00:00:00Z', intro_copy: null });
  assert.equal(planListingPages([missing], jobs, NOW).pages[0].h1, 'Operations Jobs in Cleveland, OH');

  const [roleOnly] = planListingPages([row('/jobs/operations')], jobs, NOW).pages;
  assert.equal(roleOnly.h1, 'Operations Jobs');
});

test('rendered page: canonical, unique meta, UTM signup CTA, beacon, no JobPosting', () => {
  const jobs = openJobsByPath([1, 2, 3, 4, 5].map((i) => job(i)), NOW);
  const [page] = planListingPages([row('/jobs/operations/cleveland')], jobs, NOW).pages;
  const html = renderListingPage(page, {
    siteUrl: 'https://job-hopper.io',
    signupUrl: seoSignupUrl('/register'),
    pageViewEndpoint: 'https://x.supabase.co/functions/v1/log-seo-page-view',
  });
  assert.match(html, /<link rel="canonical" href="https:\/\/job-hopper.io\/jobs\/operations\/cleveland" \/>/);
  assert.match(html, /<meta name="description" content="5 open operations jobs in Cleveland, OH/);
  assert.match(html, /href="\/register\?utm_source=seo&amp;utm_medium=organic"/);
  assert.match(html, /log-seo-page-view/);
  assert.doesNotMatch(html, /JobPosting/);
  assert.doesNotMatch(html, /noindex/);
});

test('seoSignupUrl keeps relative links relative and tags absolute ones', () => {
  assert.equal(seoSignupUrl('/register'), '/register?utm_source=seo&utm_medium=organic');
  assert.equal(
    seoSignupUrl('https://app.example.com/register?x=1'),
    'https://app.example.com/register?x=1&utm_source=seo&utm_medium=organic',
  );
});

test('sitemap lists only what it is given; robots points at it', () => {
  const xml = buildSitemap([{ url_path: '/' }, { url_path: '/jobs/operations/cleveland' }], 'https://job-hopper.io');
  assert.match(xml, /<loc>https:\/\/job-hopper.io\/jobs\/operations\/cleveland<\/loc>/);
  assert.equal((xml.match(/<url>/g) ?? []).length, 2);
  const robots = buildRobots('https://job-hopper.io/');
  assert.match(robots, /^Sitemap: https:\/\/job-hopper.io\/sitemap.xml$/m);
  assert.match(robots, /^Disallow: \/admin$/m);
  assert.doesNotMatch(robots, /^Disallow: \/jobs/m);
});

test('below-threshold pages keep their URL and come back once they have enough jobs', () => {
  const rows = [row('/jobs/operations/cleveland'), row('/jobs/operations/fort-worth')];
  const fiveInCleveland = [1, 2, 3, 4, 5].map((i) => job(i));

  let plan = planListingPages(rows, openJobsByPath(fiveInCleveland.slice(0, 4), NOW), NOW);
  assert.deepEqual(plan.dropped, ['/jobs/operations/cleveland', '/jobs/operations/fort-worth']);

  plan = planListingPages(rows, openJobsByPath(fiveInCleveland, NOW), NOW);
  assert.deepEqual(plan.pages.map((p) => p.url_path), ['/jobs/operations/cleveland']);
  assert.deepEqual(plan.dropped, ['/jobs/operations/fort-worth']);
});

test('netlify.toml: missing /jobs/* pages get a temporary, unforced redirect to the hub', async () => {
  const toml = await readFile(new URL('../netlify.toml', import.meta.url), 'utf8');
  const rules = toml.split('[[redirects]]').slice(1);
  const rule = rules.find((r) => /from = "\/jobs\/\*"\s/.test(r));
  assert.ok(rule, 'rule for /jobs/* exists');
  assert.match(rule, /to = "\/jobs\/browse"/);
  assert.match(rule, /status = 302/);
  assert.doesNotMatch(rule, /force\s*=\s*true/);
  const catchAll = rules.findIndex((r) => /from = "\/\*"/.test(r));
  assert.ok(rules.indexOf(rule) < catchAll, 'precedes the SPA catch-all');
});
