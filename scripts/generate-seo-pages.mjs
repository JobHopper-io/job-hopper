// scripts/generate-seo-pages.mjs
//
// Static SEO page generator.
//
// Runs at Netlify build time, AFTER `vite build`. Reads the `seo_pages` table
// (page list + text, populated independently by n8n) and the currently open jobs
// (job_hopper_live: not closed, posted within MAX_JOB_AGE_DAYS), and writes one crawlable static HTML file
// per page into `dist/<url_path>/index.html`, then `dist/sitemap.xml` and
// `dist/robots.txt`. Listing pages are generated only with MIN_OPEN_JOBS+ open
// jobs, list only open jobs, and fall back to plain template text when the
// stored text is stale (its counts would be wrong). Missing pages redirect to
// the hub (netlify.toml).
//
// This file touches NOTHING in the data pipeline. It is display-only.
//

//
// Resilience invariant:
//   - This generator runs on EVERY Netlify build, including plain app deploys.
//     A single malformed/unsupported row must never fail the build. Such rows are
//     warned about and skipped; every other page is still generated.
//
// The render/helper functions are exported so they can be unit-tested and
// exercised against fixtures. `main()` only runs when the file is invoked
// directly (see the guard at the bottom).

import { createClient } from '@supabase/supabase-js';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const SITE_SUFFIX = 'Job-Hopper';
const DIST_DIR = 'dist';

// --------------------------------------------------------------------------
// Escaping helpers
// --------------------------------------------------------------------------

/** Escape text for use in HTML element/attribute contexts. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Serialize a value for embedding inside a <script type="application/ld+json">.
 * Escapes `<`, `>` and `&` so a value containing "</script>" (or an HTML comment
 * sequence) cannot break out of the script element.
 */
export function jsonLdScript(obj) {
  return JSON.stringify(obj, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/**
 * Fire-and-forget pageview beacon + first-touch landing_path capture, injected into
 * listing and content pages (not the hub, which isn't itself a measured landing page).
 * Reuses jsonLdScript's escaping so pageViewEndpoint/url_path can't break out of the
 * <script> tag. Both effects are wrapped in try/catch so a beacon failure (blocked
 * fetch, disabled storage) never breaks the page.
 */
export function pageViewBeaconScript(row, pageViewEndpoint) {
  return `  <script>
    (function () {
      try { sessionStorage.setItem('landing_path', location.pathname); } catch (e) {}
      try {
        fetch(${jsonLdScript(pageViewEndpoint)}, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url_path: ${jsonLdScript(row.url_path)} }),
          keepalive: true,
        }).catch(function () {});
      } catch (e) {}
    })();
  </script>`;
}

// --------------------------------------------------------------------------
// URL / path helpers
// --------------------------------------------------------------------------

/** Join SITE_URL and a leading-slash url_path into one absolute URL. */
export function absoluteUrl(siteUrl, urlPath) {
  const origin = siteUrl.replace(/\/+$/, '');
  const path = urlPath.startsWith('/') ? urlPath : `/${urlPath}`;
  return `${origin}${path}`;
}

/**
 * Resolve the on-disk output file for a row, keyed DIRECTLY off url_path.
 * Strips the leading slash and writes to <distRoot>/<url_path>/index.html.
 * Throws if the path would escape the dist root (defensive; data is ours).
 */
export function outputFileForUrlPath(distRoot, urlPath) {
  const relative = urlPath.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!relative) {
    throw new Error(`Refusing to write for empty url_path: ${JSON.stringify(urlPath)}`);
  }
  const root = resolve(distRoot);
  const target = resolve(root, relative, 'index.html');
  if (target !== join(root, relative, 'index.html') || !target.startsWith(root + sep)) {
    throw new Error(`url_path resolves outside dist root, refusing: ${JSON.stringify(urlPath)}`);
  }
  return target;
}

// --------------------------------------------------------------------------
// Breadcrumb / related-search derivation (from url_path, no slug rebuild)
// --------------------------------------------------------------------------

/** Human-readable label from a url path segment: "software-engineer" -> "Software Engineer". */
export function humanizeSegment(segment) {
  return decodeURIComponent(segment)
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Breadcrumb trail derived from url_path segments. Each crumb has {name, urlPath}. */
export function breadcrumbTrail(urlPath) {
  const segments = urlPath.replace(/^\/+/, '').replace(/\/+$/, '').split('/').filter(Boolean);
  const crumbs = [{ name: 'Home', urlPath: '/' }];
  let acc = '';
  for (const seg of segments) {
    acc += `/${seg}`;
    crumbs.push({ name: humanizeSegment(seg), urlPath: acc });
  }
  return crumbs;
}

/**
 * Pick 3–5 related pages for `row` from the already-queried set `allRows`.
 * Prefers rows that share a url_path segment (same role or same location),
 * then fills with any other row. No extra DB calls.
 */
export function relatedPages(row, allRows, max = 5) {
  const own = new Set(row.url_path.split('/').filter(Boolean));
  const others = allRows.filter((r) => r.url_path !== row.url_path);
  const scored = others
    .map((r) => {
      const segs = r.url_path.split('/').filter(Boolean);
      const shared = segs.filter((s) => own.has(s)).length;
      return { r, shared };
    })
    .sort((a, b) => b.shared - a.shared);
  return scored.slice(0, max).map((s) => s.r);
}

// --------------------------------------------------------------------------
// Live open-job data (job_hopper_live, closed_at is null)
// --------------------------------------------------------------------------

/** A listing page needs at least this many currently open jobs to be generated. */
export const MIN_OPEN_JOBS = 5;
/** Stored page text older than this is replaced by the plain template (its counts are stale). */
export const STALE_TEXT_DAYS = 30;
/** Most recent open jobs shown on a page. */
export const LISTINGS_PER_PAGE = 10;
/** Only jobs posted (or, without a posted_date, created) within this many days count. */
export const MAX_JOB_AGE_DAYS = 45;
/** Latest vacancy-check status order: confirmed open jobs are listed first. */
const VACANCY_RANK = { open: 0, likely_open: 1 };

/** posted_date, or created_at when the posting date is unknown. */
export function jobDate(job) {
  return job.posted_date ?? job.created_at ?? null;
}

/** Not closed, and posted/created within MAX_JOB_AGE_DAYS of `now`. */
export function isListableJob(job, now = new Date()) {
  if (job.closed_at) return false;
  const t = new Date(jobDate(job) ?? NaN).getTime();
  return t >= now.getTime() - MAX_JOB_AGE_DAYS * 86400000;
}

/** Vacancy-checked open first, then likely open, then the rest; newest first within each. */
export function compareListings(a, b) {
  const rank = (j) => VACANCY_RANK[j.vacancy_status] ?? 2;
  return rank(a) - rank(b) || String(jobDate(b) ?? '').localeCompare(String(jobDate(a) ?? ''));
}

/** "Fort Worth" -> "fort-worth". Same shape as the url_path segments in seo_pages. */
export function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** "Cleveland, OH 44104" -> "Cleveland, OH" (drops a trailing ZIP). */
export function displayLocation(location) {
  return String(location ?? '').replace(/\s+\d{5}(-\d{4})?$/, '').trim();
}

/** The listing pages a job belongs to: /jobs/{role} and /jobs/{role}/{city}. */
export function jobUrlPaths(job) {
  const role = slugify(job.role_category);
  if (!role) return [];
  const paths = [`/jobs/${role}`];
  const city = slugify(String(job.location ?? '').split(',')[0]);
  if (city) paths.push(`/jobs/${role}/${city}`);
  return paths;
}

/**
 * Group listable jobs (isListableJob) by url_path. Closed and old jobs are dropped here
 * too, whatever the query did.
 */
export function openJobsByPath(jobs, now = new Date()) {
  const byPath = new Map();
  for (const job of jobs) {
    if (!isListableJob(job, now)) continue;
    for (const path of jobUrlPaths(job)) {
      if (!byPath.has(path)) byPath.set(path, []);
      byPath.get(path).push(job);
    }
  }
  return byPath;
}

function formatPostedDate(value) {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : '';
}

function mostCommon(values) {
  const counts = new Map();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * Plain page text from the url_path and the live count. Used when the stored
 * (n8n-generated) text is missing or older than STALE_TEXT_DAYS.
 */
export function templateText(urlPath, jobs, now = new Date()) {
  const [, roleSlug, citySlug] = urlPath.split('/').filter(Boolean);
  const role = humanizeSegment(roleSlug ?? '');
  const place = citySlug
    ? mostCommon(jobs.map((j) => displayLocation(j.location))) ?? humanizeSegment(citySlug)
    : null;
  const where = place ? ` in ${place}` : '';
  const month = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const n = jobs.length;
  return {
    h1: `${role} Jobs${where}`,
    meta_description: `${n} open ${role.toLowerCase()} jobs${where}, updated ${month}. See current listings and get matched on Job-Hopper.`,
    intro_copy: `${n} ${role.toLowerCase()} roles${where} are open right now. Here are the most recent.`,
  };
}

/**
 * Turn stored seo_pages listing rows into renderable rows backed by live data.
 * Only rows with at least MIN_OPEN_JOBS open jobs are returned in `pages`; the
 * rest are in `dropped` (not generated, not in the sitemap, not linked).
 */
export function planListingPages(rows, jobsByPath, now = new Date()) {
  const pages = [];
  const dropped = [];
  const staleBefore = now.getTime() - STALE_TEXT_DAYS * 86400000;
  for (const row of rows) {
    const jobs = jobsByPath.get(row.url_path) ?? [];
    if (jobs.length < MIN_OPEN_JOBS) {
      dropped.push(row.url_path);
      continue;
    }
    const generatedAt = row.last_generated ? new Date(row.last_generated).getTime() : NaN;
    const fresh = generatedAt >= staleBefore && row.h1 && row.meta_description && row.intro_copy;
    const text = fresh ? row : templateText(row.url_path, jobs, now);
    const newest = [...jobs]
      .sort(compareListings)
      .slice(0, LISTINGS_PER_PAGE);
    pages.push({
      ...row,
      h1: text.h1,
      meta_description: text.meta_description,
      intro_copy: text.intro_copy,
      job_count: jobs.length,
      sample_listings: newest.map((j) => ({
        title: j.job_title,
        company: j.company_name,
        location: displayLocation(j.location),
        posted_date: j.posted_date,
      })),
      last_generated: now.toISOString(),
    });
  }
  return { pages, dropped };
}

/** Signup link tagged as SEO traffic (relative links stay relative). */
export function seoSignupUrl(signupUrl) {
  const base = 'https://relative.invalid';
  const url = new URL(signupUrl, base);
  url.searchParams.set('utm_source', 'seo');
  url.searchParams.set('utm_medium', 'organic');
  return url.origin === base ? `${url.pathname}${url.search}` : url.href;
}

// --------------------------------------------------------------------------
// Template selection
// --------------------------------------------------------------------------

/**
 * Choose the template for a row by page type. `page_type` may not exist yet;
 * read it defensively and default to the listing template.
 *
 * Returns `null` for any page type we cannot render yet. Callers must skip
 * null rows — never fail the build over one unsupported row.
 */
export function pickTemplate(row) {
  const type = row.page_type ?? 'listing';
  switch (type) {
    case 'listing':
      return renderListingPage;
    case 'content':
      return renderContentPage;
    default:
      return null;
  }
}

// --------------------------------------------------------------------------
// Listing template
// --------------------------------------------------------------------------

/** Render one sample-listing card. `sponsorship_signal` is omitted when absent. */
function listingCard(listing) {
  const title = escapeHtml(listing?.title ?? '');
  const company = escapeHtml(listing?.company ?? '');
  const location = escapeHtml(listing?.location ?? '');
  const posted = escapeHtml(formatPostedDate(listing?.posted_date));
  const signal = listing?.sponsorship_signal;
  const signalHtml = signal
    ? `<span class="card-signal">Sponsorship: ${escapeHtml(signal)}</span>`
    : '';
  return `        <li class="job-card">
          <h3 class="card-title">${title}</h3>
          <div class="card-meta">
            <span class="card-company">${company}</span>
            ${location ? `<span class="card-location">${location}</span>` : ''}
            ${posted ? `<span class="card-posted">Posted ${posted}</span>` : ''}
            ${signalHtml}
          </div>
        </li>`;
}

/**
 * Render a listing (aggregation) page.
 *
 * Structured data is ItemList + BreadcrumbList ONLY. JobPosting markup is
 * deliberately NOT emitted here: this is an aggregation page, and JobPosting on
 * an aggregation page risks a domain-wide Google manual action. Everything in
 * the JSON-LD is also rendered visibly on the page.
 */
export function renderListingPage(row, { siteUrl, related = [], signupUrl = '/register', pageViewEndpoint }) {
  const canonical = absoluteUrl(siteUrl, row.url_path);
  const h1 = row.h1 ?? '';
  const title = `${h1} | ${SITE_SUFFIX}`;
  const metaDescription = row.meta_description ?? '';
  const jobCount = Number.isFinite(row.job_count) ? row.job_count : 0;
  const listings = Array.isArray(row.sample_listings) ? row.sample_listings : [];
  const crumbs = breadcrumbTrail(row.url_path);

  const breadcrumbNav = crumbs
    .map((c, i) =>
      i === crumbs.length - 1
        ? `<span aria-current="page">${escapeHtml(c.name)}</span>`
        : `<a href="${escapeHtml(c.urlPath)}">${escapeHtml(c.name)}</a>`,
    )
    .join('<span class="crumb-sep"> / </span>');

  const cards = listings.map(listingCard).join('\n');

  const relatedHtml = related.length
    ? `      <section class="related">
        <h2>Related searches</h2>
        <ul class="related-list">
${related
  .map((r) => `          <li><a href="${escapeHtml(r.url_path)}">${escapeHtml(r.h1 ?? r.url_path)}</a></li>`)
  .join('\n')}
        </ul>
      </section>`
    : '';

  // JSON-LD: ItemList of the visible sample listings + BreadcrumbList.
  const itemListLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: h1,
    numberOfItems: listings.length,
    itemListElement: listings.map((l, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: [l?.title, l?.company].filter(Boolean).join(' — '),
    })),
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      item: absoluteUrl(siteUrl, c.urlPath),
    })),
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(metaDescription)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <link rel="stylesheet" href="/seo-pages.css" />
  <script type="application/ld+json">
${jsonLdScript(itemListLd)}
  </script>
  <script type="application/ld+json">
${jsonLdScript(breadcrumbLd)}
  </script>
</head>
<body>
  <main class="seo-page seo-listing">
    <nav class="breadcrumb" aria-label="Breadcrumb">${breadcrumbNav}</nav>
    <header class="seo-header">
      <h1>${escapeHtml(h1)}</h1>
      <p class="job-count-badge">${escapeHtml(String(jobCount))} open ${jobCount === 1 ? 'role' : 'roles'}</p>
      <p class="intro">${escapeHtml(row.intro_copy ?? '')}</p>
    </header>
    <section class="listings">
      <ul class="job-cards">
${cards}
      </ul>
    </section>
    <section class="cta">
      <a class="cta-button" href="${escapeHtml(signupUrl)}">See all ${escapeHtml(String(jobCount))} roles</a>
    </section>
${relatedHtml}
  </main>
${pageViewEndpoint ? pageViewBeaconScript(row, pageViewEndpoint) : ''}
</body>
</html>
`;
}

// --------------------------------------------------------------------------
// Content template (Type 3 stat/editorial pages)
// --------------------------------------------------------------------------

/** 16000 -> "16,000". Falls back to "0" for non-finite input. */
function formatNumber(n) {
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '0';
}

/** ISO string for a date-ish value, or undefined if absent/unparseable. */
function toIso(value) {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/**
 * Breadcrumb for content pages: Home / Career Advice / {section}. Deliberately
 * NOT the listing template's url-segment breadcrumb — "Jobs" and "Jobs / Ghost
 * Jobs" have no real page behind them (bare /jobs redirects to /dashboard, and
 * there's no hub page for /jobs/ghost-jobs), so linking those crumbs 404s.
 */
function contentBreadcrumb(row) {
  const pd = row.page_data ?? {};
  let section;
  if (row.url_path.startsWith('/jobs/ghost-jobs/')) {
    section = `Ghost Jobs · ${pd.city_name ?? humanizeSegment(row.url_path.split('/').filter(Boolean).pop())}`;
  } else {
    section = humanizeSegment(row.url_path.split('/').filter(Boolean).pop());
  }
  return [
    { name: 'Home', urlPath: '/' },
    { name: 'Career Advice', urlPath: null },
    { name: section, urlPath: row.url_path },
  ];
}

/**
 * Up to `max` OTHER content pages for "Related reading", highest ghost rate
 * first (rows without a numeric ghost_rate_pct, e.g. the resume-advice hook
 * page, sort last but are still eligible). Pulled from the already-queried
 * set; no extra DB calls.
 */
export function relatedContentPages(row, allRows, max = 5) {
  return allRows
    .filter((r) => r.url_path !== row.url_path && (r.page_type ?? 'listing') === 'content')
    .sort(
      (a, b) =>
        Number(b.page_data?.ghost_rate_pct ?? -1) - Number(a.page_data?.ghost_rate_pct ?? -1),
    )
    .slice(0, max);
}

/**
 * CTA target/label for a content row. City ghost-jobs pages try to link the
 * matching Type 1 listing page (same city slug, among already-queried rows);
 * everything else falls back to signupUrl. Deliberately never includes a
 * number in the label (a 0%-fresh city would otherwise read "0 listings").
 */
function contentCta(row, allRows, signupUrl) {
  const pd = row.page_data ?? {};
  if (typeof pd.ghost_rate_pct !== 'number') {
    return { href: signupUrl, label: 'Get your free resume check' };
  }
  if (pd.city_name && pd.scope !== 'national') {
    const citySlug = row.url_path.split('/').filter(Boolean).pop();
    const match = allRows.find(
      (r) =>
        (r.page_type ?? 'listing') === 'listing' &&
        r.url_path.split('/').filter(Boolean).pop() === citySlug,
    );
    if (match) {
      return { href: match.url_path, label: `See verified fresh ${pd.city_name} listings` };
    }
  }
  return { href: signupUrl, label: 'Browse verified job listings' };
}

/**
 * Render a content (stat/editorial) page. No job grid, no ItemList/JobPosting
 * JSON-LD — this is an Article. Branches on `page_data.ghost_rate_pct`: only
 * render the stat callout when it's actually a number (some content rows,
 * e.g. the resume-advice hook page, have no stat at all).
 */
export function renderContentPage(row, { siteUrl, signupUrl = '/register', allRows = [], pageViewEndpoint } = {}) {
  const pd = row.page_data;
  if (!pd || typeof pd !== 'object') {
    throw new Error(`content row has missing/invalid page_data: ${row.url_path}`);
  }

  const canonical = absoluteUrl(siteUrl, row.url_path);
  const h1 = row.h1 ?? '';
  const title = `${h1} | ${SITE_SUFFIX}`;
  const metaDescription = row.meta_description ?? '';
  const crumbs = contentBreadcrumb(row);
  const hasStat = typeof pd.ghost_rate_pct === 'number';

  const breadcrumbNav = crumbs
    .map((c, i) =>
      i === crumbs.length - 1
        ? `<span aria-current="page">${escapeHtml(c.name)}</span>`
        : c.urlPath
          ? `<a href="${escapeHtml(c.urlPath)}">${escapeHtml(c.name)}</a>`
          : `<span>${escapeHtml(c.name)}</span>`,
    )
    .join('<span class="crumb-sep"> / </span>');

  const statHtml = hasStat
    ? `    <section class="stat-callout">
      <p class="stat-percent">${escapeHtml(String(pd.ghost_rate_pct))}%</p>
      <p class="stat-label">of postings tracked may no longer be active</p>
      <p class="stat-note">Based on how long each posting has been live — a staleness proxy, not a confirmed count of filled or fake roles.</p>
      <dl class="stat-details">
        <div><dt>Total postings tracked</dt><dd>${formatNumber(pd.total_postings)}</dd></div>
        <div><dt>Stale (${formatNumber(pd.stale_threshold_days)}+ days old)</dt><dd>${formatNumber(pd.stale_postings)}</dd></div>
        <div><dt>Fresh (posted in last ${formatNumber(pd.fresh_threshold_days)} days)</dt><dd>${formatNumber(pd.fresh_count)}</dd></div>
      </dl>
    </section>`
    : '';

  const cta = contentCta(row, allRows, signupUrl);

  const contentRelated = relatedContentPages(row, allRows);
  const relatedHtml = contentRelated.length
    ? `      <section class="related">
        <h2>Related reading</h2>
        <ul class="related-list">
${contentRelated
  .map((r) => `          <li><a href="${escapeHtml(r.url_path)}">${escapeHtml(r.h1 ?? r.url_path)}</a></li>`)
  .join('\n')}
        </ul>
      </section>`
    : '';

  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: h1,
    description: metaDescription,
    datePublished: toIso(pd.computed_at) ?? toIso(row.last_generated),
    dateModified: toIso(row.last_generated) ?? toIso(pd.computed_at),
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: c.name,
      ...(c.urlPath ? { item: absoluteUrl(siteUrl, c.urlPath) } : {}),
    })),
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(metaDescription)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <link rel="stylesheet" href="/seo-pages.css" />
  <script type="application/ld+json">
${jsonLdScript(articleLd)}
  </script>
  <script type="application/ld+json">
${jsonLdScript(breadcrumbLd)}
  </script>
</head>
<body>
  <main class="seo-page seo-content">
    <nav class="breadcrumb" aria-label="Breadcrumb">${breadcrumbNav}</nav>
    <header class="seo-header">
      <h1>${escapeHtml(h1)}</h1>
    </header>
${statHtml}
    <section class="content-body">
      <p class="intro">${escapeHtml(row.intro_copy ?? '')}</p>
    </section>
    <section class="cta">
      <a class="cta-button" href="${escapeHtml(cta.href)}">${escapeHtml(cta.label)}</a>
    </section>
${relatedHtml}
  </main>
${pageViewEndpoint ? pageViewBeaconScript(row, pageViewEndpoint) : ''}
</body>
</html>
`;
}

// --------------------------------------------------------------------------
// Hub page (/jobs/browse) — links to every generated listing + content page
// --------------------------------------------------------------------------

export const HUB_URL_PATH = '/jobs/browse';

/**
 * Role-only /jobs/{role}/ aggregate rows (no location segment) — there are
 * only a handful of these, so they get one small "all locations" list rather
 * than a per-row heading.
 */
export function roleOnlyPages(rows) {
  return rows
    .map((row) => ({ urlPath: row.url_path, segs: row.url_path.split('/').filter(Boolean) }))
    .filter(({ segs }) => segs.length === 2 && segs[0] === 'jobs')
    .map(({ urlPath, segs }) => ({ urlPath, label: humanizeSegment(segs[1]) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Group /jobs/{role}/{location} rows alphabetically by the FIRST LETTER of
 * the location, not by individual location: with 607 listing rows spread
 * across ~370 distinct locations, most locations have only 1-2 roles, so a
 * heading per location is mostly single-item sections — heading spam, not a
 * skimmable index. ~23 letter buckets of real size (see each entry labeled
 * "{role} in {location}") reads like an actual index.
 */
export function groupListingsByLocationLetter(rows) {
  const byLetter = new Map();
  for (const row of rows) {
    const segs = row.url_path.split('/').filter(Boolean);
    if (segs[0] !== 'jobs' || segs.length !== 3) continue;
    const [, role, location] = segs;
    const locationLabel = humanizeSegment(location);
    const letter = locationLabel.charAt(0).toUpperCase() || '#';
    if (!byLetter.has(letter)) byLetter.set(letter, []);
    byLetter.get(letter).push({ urlPath: row.url_path, locationLabel, roleLabel: humanizeSegment(role) });
  }
  return [...byLetter.entries()]
    .map(([letter, entries]) => ({
      letter,
      entries: entries.sort((a, b) =>
        a.locationLabel === b.locationLabel
          ? a.roleLabel.localeCompare(b.roleLabel)
          : a.locationLabel.localeCompare(b.locationLabel),
      ),
    }))
    .sort((a, b) => a.letter.localeCompare(b.letter));
}

/**
 * Render the /jobs/browse hub page: every listing page grouped by location,
 * plus a short section linking the content (stat/editorial) pages. This page
 * is generated unconditionally (not gated by any row's `indexed` flag) — it's
 * link infrastructure, not an SEO landing page itself — but it only links to
 * rows already generated, so it never links a skipped/unindexed page.
 */
export function renderHubPage(rows, { siteUrl, signupUrl = '/register' } = {}) {
  const canonical = absoluteUrl(siteUrl, HUB_URL_PATH);
  const title = `Browse All Jobs & Career Guides | ${SITE_SUFFIX}`;
  const metaDescription = 'Browse every city and role we track, plus our career advice guides.';

  const listingRows = rows.filter((r) => (r.page_type ?? 'listing') === 'listing');
  const contentRows = rows.filter((r) => (r.page_type ?? 'listing') === 'content');
  const roleOnly = roleOnlyPages(listingRows);
  const letterGroups = groupListingsByLocationLetter(listingRows);

  const roleOnlyHtml = roleOnly.length
    ? `      <section class="browse-group">
        <h2>Browse by Role (All Locations)</h2>
        <ul class="browse-list">
${roleOnly.map((r) => `          <li><a href="${escapeHtml(r.urlPath)}">${escapeHtml(r.label)}</a></li>`).join('\n')}
        </ul>
      </section>`
    : '';

  const groupsHtml = letterGroups
    .map(
      (g) => `      <section class="browse-group">
        <h2>${escapeHtml(g.letter)}</h2>
        <ul class="browse-list">
${g.entries
  .map(
    (e) =>
      `          <li><a href="${escapeHtml(e.urlPath)}">${escapeHtml(e.roleLabel)} in ${escapeHtml(e.locationLabel)}</a></li>`,
  )
  .join('\n')}
        </ul>
      </section>`,
    )
    .join('\n');

  // Split content rows: the ~70 per-city "Ghost Jobs in X" stat pages are all
  // near-identical, and burying the 2 general advice pages at the end of that
  // list makes them invisible. Advice comes first, in its own small section.
  const adviceRows = contentRows.filter((r) => !r.url_path.startsWith('/jobs/ghost-jobs/'));
  const ghostJobsRows = contentRows.filter((r) => r.url_path.startsWith('/jobs/ghost-jobs/'));

  const renderLinkSection = (heading, sectionRows) =>
    sectionRows.length
      ? `      <section class="browse-group">
        <h2>${escapeHtml(heading)}</h2>
        <ul class="browse-list">
${sectionRows
  .map((r) => `          <li><a href="${escapeHtml(r.url_path)}">${escapeHtml(r.h1 ?? r.url_path)}</a></li>`)
  .join('\n')}
        </ul>
      </section>`
      : '';

  const contentHtml = [
    renderLinkSection('Why Am I Not Getting Hired?', adviceRows),
    renderLinkSection('Ghost Jobs by City', ghostJobsRows),
  ]
    .filter(Boolean)
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(metaDescription)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <link rel="stylesheet" href="/seo-pages.css" />
</head>
<body>
  <main class="seo-page seo-hub">
    <header class="seo-header">
      <h1>Browse All Jobs &amp; Career Guides</h1>
      <p class="intro">Every city and role we track, plus our career advice guides.</p>
    </header>
${roleOnlyHtml}
${groupsHtml}
${contentHtml}
    <section class="cta">
      <a class="cta-button" href="${escapeHtml(signupUrl)}">Get matched with jobs</a>
    </section>
  </main>
</body>
</html>
`;
}

// --------------------------------------------------------------------------
// Sitemap
// --------------------------------------------------------------------------

/** Build sitemap.xml for the given rows (already indexed-only). Absolute URLs. */
export function buildSitemap(rows, siteUrl) {
  const urls = rows
    .map((row) => {
      const loc = escapeHtml(absoluteUrl(siteUrl, row.url_path));
      const lastmod = row.last_generated
        ? `\n    <lastmod>${escapeHtml(new Date(row.last_generated).toISOString())}</lastmod>`
        : '';
      return `  <url>\n    <loc>${loc}</loc>${lastmod}\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

/** Public SPA pages listed in the sitemap next to the generated pages. */
export const MARKETING_PATHS = [
  '/',
  '/how-it-works',
  '/pricing',
  '/faq',
  '/international-students',
  '/universities',
  '/career-coaches',
  '/about',
];

/** robots.txt: crawl everything public, keep app-only and redirect paths out. */
export function buildRobots(siteUrl) {
  const disallow = ['/admin', '/dashboard', '/onboarding', '/profile', '/billing', '/job/', '/s/', '/r/', '/go/', '/unsubscribe'];
  return `User-agent: *
${disallow.map((p) => `Disallow: ${p}`).join('\n')}

Sitemap: ${absoluteUrl(siteUrl, '/sitemap.xml')}
`;
}

// --------------------------------------------------------------------------
// Main
// --------------------------------------------------------------------------

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function main() {
  const supabaseUrl = requireEnv('SUPABASE_URL');
  const serviceRoleKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
  // SITE_URL is required: canonical tags and the sitemap need the real origin.
  const siteUrl = requireEnv('SITE_URL');

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data: rows, error } = await supabase
    .from('seo_pages')
    .select('*')
    .eq('indexed', true);

  if (error) {
    throw new Error(`Failed to query seo_pages: ${error.message}`);
  }

  // Listing pages are rebuilt from currently open, recent jobs: the stored job_count and
  // sample_listings are a snapshot from whenever n8n last ran, and may list closed jobs.
  const now = new Date();
  const cutoff = new Date(now.getTime() - MAX_JOB_AGE_DAYS * 86400000).toISOString();
  const openJobs = [];
  for (let from = 0; ; from += 1000) {
    const { data, error: jobsError } = await supabase
      .from('job_hopper_live')
      .select('id, job_title, company_name, location, role_category, posted_date, created_at, closed_at')
      .is('closed_at', null)
      .or(`posted_date.gte.${cutoff},and(posted_date.is.null,created_at.gte.${cutoff})`)
      .order('id')
      .range(from, from + 999);
    if (jobsError) throw new Error(`Failed to query job_hopper_live: ${jobsError.message}`);
    openJobs.push(...data);
    if (data.length < 1000) break;
  }
  // Latest vacancy check per job, used only to list confirmed-open jobs first.
  const ids = openJobs.map((j) => j.id);
  const latestCheck = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: checksError } = await supabase
      .from('job_vacancy_checks')
      .select('job_id, status, checked_at')
      .in('job_id', ids.slice(i, i + 200));
    if (checksError) throw new Error(`Failed to query job_vacancy_checks: ${checksError.message}`);
    for (const c of data) {
      const prev = latestCheck.get(c.job_id);
      if (!prev || c.checked_at > prev.checked_at) latestCheck.set(c.job_id, c);
    }
  }
  for (const job of openJobs) job.vacancy_status = latestCheck.get(job.id)?.status ?? null;
  const allRows = rows ?? [];
  const { pages: listingPages, dropped } = planListingPages(
    allRows.filter((r) => (r.page_type ?? 'listing') === 'listing'),
    openJobsByPath(openJobs, now),
    now,
  );
  console.log(
    `${openJobs.length} open jobs from the last ${MAX_JOB_AGE_DAYS} days; ${listingPages.length} listing page(s) with ${MIN_OPEN_JOBS}+ of them, ${dropped.length} below the threshold (not generated).`,
  );

  // SIGNUP_URL decouples the CTA from this origin (the app may live elsewhere).
  // Optional: fall back to a relative /register, but warn so the fallback is visible.
  const signupUrl = process.env.SIGNUP_URL;
  if (!signupUrl) {
    console.warn('WARNING: SIGNUP_URL is unset; CTA falling back to relative "/register".');
  }
  const ctaHref = seoSignupUrl(signupUrl || '/register');
  const pageViewEndpoint = `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/log-seo-page-view`;

  const pages = [...listingPages, ...allRows.filter((r) => r.page_type === 'content')];
  console.log(`Generating ${pages.length} indexed SEO page(s)...`);

  const generated = [];
  const skipped = [];
  for (const row of pages) {
    const template = pickTemplate(row);
    if (!template) {
      // Unknown/unsupported page_type: skip this row, never fail the build.
      console.warn(
        `WARNING: skipping ${row.url_path} — unsupported page_type "${row.page_type ?? 'listing'}".`,
      );
      skipped.push(row.url_path);
      continue;
    }
    try {
      const html = template(row, {
        siteUrl,
        signupUrl: ctaHref,
        related: relatedPages(row, pages),
        allRows: pages,
        pageViewEndpoint,
      });
      if (html == null) {
        // Template declined to render (e.g. content row with missing page_data).
        console.warn(`WARNING: skipping ${row.url_path} — missing/invalid page_data.`);
        skipped.push(row.url_path);
        continue;
      }
      const outFile = outputFileForUrlPath(DIST_DIR, row.url_path);
      await mkdir(dirname(outFile), { recursive: true });
      await writeFile(outFile, html, 'utf8');
      generated.push(row);
    } catch (rowErr) {
      // A malformed row must not take the whole build (and the site) down.
      console.warn(`WARNING: skipping ${row.url_path} — render failed: ${rowErr.message}`);
      skipped.push(row.url_path);
    }
  }

  // Hub page: links to every successfully generated row above, grouped by
  // location + a content-pages section. Reuses `generated` — no extra query.
  const hubHtml = renderHubPage(generated, { siteUrl, signupUrl: ctaHref });
  const hubOutFile = outputFileForUrlPath(DIST_DIR, HUB_URL_PATH);
  await mkdir(dirname(hubOutFile), { recursive: true });
  await writeFile(hubOutFile, hubHtml, 'utf8');
  console.log(`Generated hub page at ${HUB_URL_PATH} (${generated.length} links).`);

  // Sitemap is written last, after every page exists. Only successfully
  // generated pages are listed (skipped rows have no file to serve), plus
  // the hub page itself.
  const hubRow = { url_path: HUB_URL_PATH, last_generated: new Date().toISOString() };
  const marketingRows = MARKETING_PATHS.map((url_path) => ({ url_path }));
  const sitemap = buildSitemap([...marketingRows, ...generated, hubRow], siteUrl);
  await writeFile(join(DIST_DIR, 'sitemap.xml'), sitemap, 'utf8');
  await writeFile(join(DIST_DIR, 'robots.txt'), buildRobots(siteUrl), 'utf8');

  console.log(
    `SEO generation complete: ${generated.length} generated, ${skipped.length} skipped.` +
      (skipped.length ? ` Skipped: ${skipped.join(', ')}` : ''),
  );
}

// Only run main() when invoked directly (not when imported for tests/fixtures).
const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((err) => {
    // Never log env values; only the error message.
    console.error(err.message);
    process.exit(1);
  });
}
