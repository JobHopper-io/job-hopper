#!/usr/bin/env node
// Day 12: pick 30-50 institutional leads, find one decision maker each with the existing
// Apollo enrichment (outbound-dry-run.mjs enrichLead, budgeted by try_consume_apollo_credits
// under 'institutional_lead_enrichment'), attach a research note built only from data
// already on the lead, move them to 'researched', and write docs/growth/day12-researched-orgs.md.
//
//   node scripts/day12-research-orgs.mjs            # dry run: selection + credit estimate, no writes, no Apollo
//   node scripts/day12-research-orgs.mjs --live     # spends credits, writes leads + the doc
//   node scripts/day12-research-orgs.mjs --self-test
//
// Nothing on exclusion_lists (trimmed, case-insensitive; for WARN leads the matched LCA
// employer's name too) is selected, and --live re-reads the list before each lead.
// Apollo is used only for WARN employers and universities; career partners get the
// research note and stage only.
// Selection (status 'new' only, so nothing moves backwards):
//   1. WARN employers matched to an LCA filer with >= 3 certified filings in the last 2 years
//      (same match rules as refresh_warn_sponsor_evidence), one lead per employer.
//   2. Top college_scorecard universities by opportunity_score, then student_size.
//   3. Career partners: by career words in the name (partnerNameRank), outplacement firms before coaches.
// Needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY; --live also needs APOLLO_API_KEY.

import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { enrichLead } from './outbound-dry-run.mjs';
import { splitExcluded } from './warn-connector.mjs';
import { sponsorEvidenceSummary } from '../supabase/functions/_shared/sponsor-evidence.ts';

const UNIVERSITIES = 15;
const PARTNERS = 13;
const MIN_CERTIFIED_2Y = 3;
const CREDITS_PER_LEAD = 2; // org search + people match; misses are refunded
const DOC = 'docs/growth/day12-researched-orgs.md';

// Port of job_processor.sponsorship_scope.normalize_employer_name and the SQL
// normalize_employer_name (20261211120000_b2b_pipeline.sql); self-test uses the same vectors.
const LEGAL_SUFFIXES = new Set(['inc', 'llc', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'lp', 'plc', 'pc', 'pllc']);
export function normalizeEmployerName(name) {
  const tokens = (name ?? '').toLowerCase().replace(/[^\p{L}\p{N}_\s]/gu, '').replace(/\s+/g, ' ').trim().split(' ');
  if (tokens.length && LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(' ');
}

/** True when any of the names is on exclusion_lists (warn-connector's trimmed, case-insensitive match). */
export const onExclusionList = (exclusionNames, ...names) =>
  splitExcluded(names.filter(Boolean).map((organization_name) => ({ organization_name })), exclusionNames).skipped.length > 0;

const usesApollo = (lead) => lead.category !== 'career_partner' && !lead.contact_email;

async function loadExclusions(db) {
  return (await all(() => db.from('exclusion_lists').select('company_name'))).map((r) => r.company_name);
}

async function all(query) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

/** employer.normalized_name first (never umbrella filers), else an alias naming exactly one employer. */
export function buildEmployerMatcher(employers, aliases) {
  const usable = new Map(employers.filter((e) => !e.excluded_from_scoring).map((e) => [e.id, e]));
  const byName = new Map([...usable.values()].map((e) => [e.normalized_name, e]));
  const byAlias = new Map();
  for (const a of aliases) {
    if (!usable.has(a.employer_id)) continue;
    const ids = byAlias.get(a.normalized_name) ?? new Set();
    ids.add(a.employer_id);
    byAlias.set(a.normalized_name, ids);
  }
  return (orgName) => {
    const key = normalizeEmployerName(orgName);
    if (!key) return null;
    if (byName.has(key)) return { employer: byName.get(key), matched_on: 'employer' };
    const ids = byAlias.get(key);
    return ids?.size === 1 ? { employer: usable.get([...ids][0]), matched_on: 'alias' } : null;
  };
}

// ponytail: mirrors refresh_warn_sponsor_evidence so the dry run works before the migration is
// pushed; once it is, the SQL function is the source of truth for the stored evidence.
export function evidenceFrom(employer, matched_on, filings, now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setFullYear(cutoff.getFullYear() - 2);
  const recent = filings.filter((f) => new Date(f.decision_date ?? f.received_date) >= cutoff);
  const certified = recent.filter((f) => f.case_status === 'Certified');
  const roles = new Map();
  for (const f of certified) {
    const role = (f.soc_title ?? '').trim() || (f.job_title ?? '').trim();
    if (role) roles.set(role, (roles.get(role) ?? 0) + 1);
  }
  return {
    employer_name: employer.canonical_name,
    matched_on,
    lca_filings_2y: recent.length,
    certified_2y: certified.length,
    positions_2y: certified.reduce((n, f) => n + (f.total_worker_positions ?? 0), 0),
    top_roles: [...roles].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([role, n]) => ({ role, filings: n })),
    real_sponsor: certified.length >= MIN_CERTIFIED_2Y,
  };
}

// Career-partner rows have no headcount and their keyword_tags only echo the Apollo search,
// so the organization's own name is the one firm-specific signal to rank on.
export function partnerNameRank(name) {
  if (/outplacement/i.test(name)) return 3;
  if (/career|transition/i.test(name)) return 2;
  if (/coach|r[ée]sum[ée]/i.test(name)) return 1;
  return 0;
}

const place = (l) => [l.city, l.state].filter(Boolean).join(', ');

/** Research note from lead data only; null fields stay unsaid rather than guessed. */
export function researchNote(lead, evidence) {
  const s = lead.signals ?? {};
  if (lead.category === 'employer') {
    const facts = [
      s.workers_affected ? `WARN notice: ${s.workers_affected} workers affected` : 'WARN notice',
      s.layoff_type && s.temporary_permanent ? `(${s.layoff_type}, ${s.temporary_permanent})` : null,
      s.effective_date ? `effective ${s.effective_date}` : null,
      place(lead) ? `in ${place(lead)}` : null,
    ].filter(Boolean).join(' ');
    return {
      why: [facts, sponsorEvidenceSummary(evidence)].filter(Boolean).join('. '),
      package: lead.recommended_package ?? 'not sized (no headcount in data)',
      angle: 'Job-search seats as part of transition support for the affected roles; Job-Hopper shows which employers have a sponsorship history.',
    };
  }
  if (lead.category === 'university') {
    return {
      why: [
        lead.student_size ? `${lead.student_size.toLocaleString('en-US')} students` : null,
        place(lead) ? `in ${place(lead)}` : null,
      ].filter(Boolean).join(' ') || 'University in the College Scorecard list',
      package: lead.recommended_package ?? 'not sized (no enrollment in data)',
      angle: 'Career-services seats for graduating students, including sponsorship information for students who need it.',
    };
  }
  const tags = Array.isArray(s.keyword_tags) ? s.keyword_tags : [];
  return {
    why: [
      s.search_category === 'outplacement_firm' ? 'Outplacement firm' : 'Career coaching practice',
      s.search_metro ? `in ${s.search_metro}` : null,
      tags.length ? `(Apollo tags: ${tags.join(', ')})` : null,
    ].filter(Boolean).join(' '),
    package: lead.recommended_package ?? 'not sized (no headcount in data)',
    angle: 'Partner seats to hand to the people they coach or place, as part of their own service.',
  };
}

async function select(db, now, exclusions) {
  const excluded = [];
  const keep = (lead, ...extra) => {
    if (!onExclusionList(exclusions, lead.organization_name, ...extra)) return true;
    excluded.push(lead.organization_name);
    return false;
  };

  const cols = 'id, organization_name, category, source, status, city, state, student_size, recommended_package, opportunity_score, signals, contact_email, decision_maker_name, decision_maker_title, website';

  const [employers, aliases, warn] = await Promise.all([
    all(() => db.from('employers').select('id, canonical_name, normalized_name, excluded_from_scoring')),
    all(() => db.from('employer_name_aliases').select('employer_id, normalized_name')),
    all(() => db.from('institutional_leads').select(cols).eq('source', 'warn').eq('status', 'new')),
  ]);
  const match = buildEmployerMatcher(employers, aliases);

  const byEmployer = new Map();
  for (const lead of warn) {
    const m = match(lead.organization_name);
    if (!m) continue;
    const prev = byEmployer.get(m.employer.id);
    if (!prev || (lead.opportunity_score ?? 0) > (prev.lead.opportunity_score ?? 0)) byEmployer.set(m.employer.id, { lead, ...m });
  }
  const sponsors = [];
  for (const { lead, employer, matched_on } of byEmployer.values()) {
    const filings = await all(() =>
      db.from('lca_filings').select('case_status, decision_date, received_date, soc_title, job_title, total_worker_positions').eq('employer_id', employer.id),
    );
    const evidence = evidenceFrom(employer, matched_on, filings, now);
    if (evidence.real_sponsor && keep(lead, employer.canonical_name)) sponsors.push({ lead, evidence });
  }
  sponsors.sort((a, b) => b.evidence.certified_2y - a.evidence.certified_2y);

  const { data: universities, error: uErr } = await db.from('institutional_leads').select(cols)
    .eq('source', 'college_scorecard').eq('status', 'new')
    .order('opportunity_score', { ascending: false, nullsFirst: false })
    .order('student_size', { ascending: false, nullsFirst: false })
    .limit(UNIVERSITIES + 100);
  if (uErr) throw new Error(uErr.message);

  const partners = (await all(() => db.from('institutional_leads').select(cols).eq('category', 'career_partner').eq('status', 'new')))
    .filter((l) => ['outplacement_firm', 'career_coach'].includes(l.signals?.search_category) && keep(l))
    .sort((a, b) =>
      partnerNameRank(b.organization_name) - partnerNameRank(a.organization_name) ||
      (a.signals.search_category === 'outplacement_firm' ? 0 : 1) - (b.signals.search_category === 'outplacement_firm' ? 0 : 1) ||
      a.organization_name.localeCompare(b.organization_name))
    .slice(0, PARTNERS);

  const picked = [
    ...sponsors.map(({ lead, evidence }) => ({ lead, evidence })),
    ...universities.filter((l) => keep(l)).slice(0, UNIVERSITIES).map((lead) => ({ lead, evidence: null })),
    ...partners.map((lead) => ({ lead, evidence: null })),
  ];
  return { picked, excluded };
}

const yes = (b) => (b ? 'yes' : 'no');
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ');

function renderDoc(rows, ranAt) {
  const lines = [
    '# Day 12: researched organizations',
    '',
    `Generated by \`scripts/day12-research-orgs.mjs --live\` on ${ranAt.slice(0, 10)}. Every "why" and "package" below comes from data already on the lead (WARN notice, College Scorecard, Apollo search tags, DOL LCA filings). Sponsorship lines describe the employer's filing history only, not any individual. Contacts are stored on the lead; no emails are listed here.`,
    '',
    `${rows.length} organizations, ${rows.filter((r) => r.contactFound).length} with a decision maker found.`,
    '',
    '| Organization | Category | Why | Package | Contact found |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${cell(r.lead.organization_name)} | ${r.lead.category} | ${cell(r.note.why)} | ${cell(r.note.package)} | ${yes(r.contactFound)} |`),
    '',
    'Angle by category:',
    '',
    ...[...new Map(rows.map((r) => [r.lead.category, r.note.angle])).entries()].map(([c, a]) => `- **${c}**: ${a}`),
    '',
  ];
  return lines.join('\n');
}

async function main() {
  const live = process.argv.includes('--live');
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const now = new Date();
  const { picked, excluded } = await select(db, now, await loadExclusions(db));
  const apolloLeads = picked.filter((p) => usesApollo(p.lead)).length;
  const needCredits = apolloLeads * CREDITS_PER_LEAD;

  const { data: limit } = await db.from('apollo_limits').select('usage, credit_limit').eq('name', 'institutional_lead_enrichment').single();
  const left = limit ? limit.credit_limit - limit.usage : 0;

  console.table(picked.map(({ lead, evidence }) => ({
    org: lead.organization_name.slice(0, 40),
    category: lead.category,
    score: lead.opportunity_score,
    package: lead.recommended_package,
    has_contact: !!lead.contact_email,
    max_credits: usesApollo(lead) ? CREDITS_PER_LEAD : 0,
    sponsor_2y: evidence ? evidence.certified_2y : '',
  })));
  const by = picked.reduce((m, p) => ({ ...m, [p.lead.category]: (m[p.lead.category] ?? 0) + 1 }), {});
  console.log(`\nSelected ${picked.length}: ${JSON.stringify(by)}`);
  console.log(`Skipped as on exclusion_lists: ${excluded.length ? excluded.join(', ') : 'none'}`);
  console.log(`Apollo credits: at most ${needCredits} (${apolloLeads} WARN/university leads without a contact x ${CREDITS_PER_LEAD}; misses refunded; career partners use none). Budget left: ${left} of ${limit?.credit_limit}.`);

  if (!live) return console.log('\nDRY RUN: no Apollo calls, nothing written. Re-run with --live to spend credits and write.');
  if (needCredits > left) throw new Error('Not enough Apollo budget for the selection; nothing done.');
  const apolloKey = process.env.APOLLO_API_KEY;
  if (!apolloKey) throw new Error('APOLLO_API_KEY is required for --live');

  const orgCache = new Map();
  const rows = [];
  for (const { lead, evidence } of picked) {
    if (onExclusionList(await loadExclusions(db), lead.organization_name, evidence?.employer_name)) {
      console.log(`${lead.organization_name}: skipped, now on exclusion_lists`);
      continue;
    }
    const note = researchNote(lead, evidence);
    const patch = { status: 'researched', signals: { ...lead.signals, research: { ...note, researched_at: now.toISOString() } } };
    let contactFound = !!lead.contact_email;
    if (usesApollo(lead)) {
      const r = await enrichLead(db, apolloKey, lead, orgCache);
      if (r.outcome === 'credit_exhausted' || r.outcome === 'apollo_credit_error') {
        console.log(`Stopping: ${r.outcome} at ${lead.organization_name}`);
        break;
      }
      if (r.name) Object.assign(patch, { decision_maker_name: r.name, decision_maker_title: r.title });
      if (r.email) patch.contact_email = r.email;
      contactFound = !!r.email;
      console.log(`${lead.organization_name}: ${r.outcome}`);
    }
    const { error } = await db.from('institutional_leads').update(patch).eq('id', lead.id).eq('status', 'new');
    if (error) throw new Error(`Update failed for ${lead.organization_name}: ${error.message}`);
    rows.push({ lead, note, contactFound });
  }

  writeFileSync(DOC, renderDoc(rows, now.toISOString()));
  console.log(`\nResearched ${rows.length}; contacts found ${rows.filter((r) => r.contactFound).length}. Wrote ${DOC}.`);
}

function selfTest() {
  const vectors = {
    'Workday, Inc.': 'workday', 'Qualcomm Incorporated': 'qualcomm incorporated', 'JPMorgan Chase & Co.': 'jpmorgan chase',
    'ServiceNow, Inc.': 'servicenow', '  Acme   Widgets LLC ': 'acme widgets', Inc: '', 'Co-op Foods Co': 'coop foods',
    'Café Ltd': 'café', 'A_B Corp': 'a_b', 'Citibank, N.A': 'citibank na', 'Inc. Holdings Inc': 'inc holdings', 'AT&T': 'att',
  };
  for (const [input, want] of Object.entries(vectors)) assert.equal(normalizeEmployerName(input), want, input);

  const emps = [
    { id: 1, canonical_name: 'Acme Widgets', normalized_name: 'acme widgets', excluded_from_scoring: false },
    { id: 2, canonical_name: 'State Umbrella', normalized_name: 'state umbrella', excluded_from_scoring: true },
    { id: 3, canonical_name: 'Twin One', normalized_name: 'twin one', excluded_from_scoring: false },
    { id: 4, canonical_name: 'Twin Two', normalized_name: 'twin two', excluded_from_scoring: false },
  ];
  const aliases = [
    { employer_id: 1, normalized_name: 'acme widgets holdings' },
    { employer_id: 3, normalized_name: 'twins group' },
    { employer_id: 4, normalized_name: 'twins group' },
  ];
  const match = buildEmployerMatcher(emps, aliases);
  assert.equal(match('Acme Widgets LLC').employer.id, 1);
  assert.equal(match('ACME WIDGETS HOLDINGS LLC').matched_on, 'alias');
  assert.equal(match('State Umbrella'), null, 'umbrella filers never match');
  assert.equal(match('Twins Group'), null, 'ambiguous alias never matches');

  const now = new Date('2026-12-11T00:00:00Z');
  const f = (case_status, date, soc_title = 'Software Developers') => ({ case_status, decision_date: date, received_date: date, soc_title, total_worker_positions: 1 });
  const ev = evidenceFrom(emps[0], 'employer', [f('Certified', '2026-01-01'), f('Certified', '2025-06-01'), f('Certified', '2025-06-01', 'Data Scientists'), f('Withdrawn', '2026-01-01'), f('Certified', '2023-01-01')], now);
  assert.deepEqual([ev.lca_filings_2y, ev.certified_2y, ev.positions_2y, ev.real_sponsor], [4, 3, 3, true]);
  assert.deepEqual(ev.top_roles.map((r) => r.role), ['Software Developers', 'Data Scientists']);

  const warnNote = researchNote({ category: 'employer', city: 'San Jose', state: 'CA', recommended_package: '100-500 seats',
    signals: { workers_affected: 250, layoff_type: 'Layoff', temporary_permanent: 'Permanent', effective_date: '2026-12-01' } }, ev);
  assert.equal(warnNote.why, 'WARN notice: 250 workers affected (Layoff, Permanent) effective 2026-12-01 in San Jose, CA. Employer sponsorship history: 3 certified LCA filings in the last 2 years (top roles: Software Developers; Data Scientists)');
  assert.equal(onExclusionList(['  amazon '], 'Amazon.com Services LLC', 'AMAZON'), true, 'employer name counts, case-insensitive, trimmed');
  assert.equal(onExclusionList(['Amazon'], 'Amazon Web Services', null), false, 'exact name, not substring');
  assert.equal(usesApollo({ category: 'career_partner', contact_email: null }), false, 'career partners never use Apollo');
  assert.equal(usesApollo({ category: 'university', contact_email: null }), true);
  assert.equal(usesApollo({ category: 'employer', contact_email: 'x@y.com' }), false);
  assert.deepEqual(['Houston Outplacement', 'Beacon Career Services', 'Sea Rock Coaching', "ADM CPA's"].map(partnerNameRank), [3, 2, 1, 0]);
  assert.equal(researchNote({ category: 'career_partner', signals: {} }, null).package, 'not sized (no headcount in data)', 'no invented package');
  assert.doesNotMatch(renderDoc([{ lead: { organization_name: 'X', category: 'university', contact_email: 'a@b.edu' }, note: { why: 'w', package: 'p', angle: 'a' }, contactFound: true }], now.toISOString()), /@/, 'no emails in the doc');
  console.log('selfTest: all assertions passed');
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  if (process.argv.includes('--self-test')) selfTest();
  else main().catch((e) => { console.error(e.message); process.exit(1); });
}
