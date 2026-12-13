import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { read } from './helpers.js';
import { TOOLS } from '../../src/tools/index.js';
import { scanForbiddenFields } from '../../src/tools/generate-submission-timeline.js';
import * as shift from '../../src/tools/generate-shift-cycle.js';
import * as timeline from '../../src/tools/generate-submission-timeline.js';
import * as oa from '../../src/tools/search-open-access.js';
import * as lookup from '../../src/tools/lookup-doi-pmid.js';
import { CROSSREF_FIXTURE, EPMC_FIXTURE, OA_FIXTURES, makeFetchMock } from './helpers.js';

const SKIP_DIRS = new Set(['node_modules', '.git']);
function walk(dir, prefix = '') {
  return readdirSync(dir).flatMap(name => {
    if (SKIP_DIRS.has(name)) return [];
    const rel = prefix ? `${prefix}/${name}` : name;
    const abs = new URL(rel, new URL('../../', import.meta.url)).pathname;
    return statSync(abs).isDirectory() ? walk(abs, rel) : [rel];
  });
}
const FILES = walk(new URL('../../', import.meta.url).pathname)
  .filter(f => /\.(js|json|jsonl|csv|md|yaml)$/.test(f) || f === 'LICENSE' || f === '.gitignore');

const SENSITIVE_TERMS = /\bJCR\b|Clarivate|Zotero|impact factor|影响因子|分区|算薪|工资单|payroll|endorsement|hospital.?endors|diagnostic tool/i;
const NEGATION = /no\b|not\b|never|without|nor\b|不|无|严禁|非|排除|避免/i;

test('no credentials, tokens or private keys anywhere in the repository', () => {
  const secret = /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|npm_[A-Za-z0-9]{30,}|Bearer [A-Za-z0-9._-]{20,}/;
  for (const file of FILES) {
    assert.doesNotMatch(read(file), secret, `credential-like string in ${file}`);
  }
});

test('no git push / npm publish instructions are shipped', () => {
  for (const file of FILES.filter(f => !f.startsWith('test/'))) {
    assert.doesNotMatch(read(file), /git\s+push|npm\s+publish|yarn\s+publish/, file);
  }
});

test('sensitive product terms only appear inside explicit disclaimer context', () => {
  const offenders = [];
  for (const file of FILES.filter(f => !f.startsWith('test/'))) {
    read(file).split('\n').forEach((line, i) => {
      if (SENSITIVE_TERMS.test(line) && !NEGATION.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim().slice(0, 140)}`);
    });
  }
  assert.deepEqual(offenders, [], `undisclaimed compliance terms:\n${offenders.join('\n')}`);
});

test('tool descriptions and annotations carry the required compliance boundaries', () => {
  const byName = Object.fromEntries(TOOLS.map(t => [t.name, t]));
  assert.match(byName.generate_shift_cycle.description, /NOT payroll|no .*wage/i);
  assert.match(byName.lookup_doi_pmid.description, /no paywall|paywall or publisher access-control circumvention/i);
  assert.match(byName.search_open_access.description, /licen[cs]e|CC-BY/i);
  assert.match(byName.generate_submission_timeline.description, /PHI|patient, case-level/i);
  for (const tool of TOOLS) assert.match(tool.description, /[.!?]$/);
});

test('shift-cycle output explicitly disclaims payroll and hospital endorsement', () => {
  const { data, markdown } = shift.run({ days: 7, start_date: '2026-01-05', template: 'two_shift_12h_2on2off' });
  assert.match(data.compliance, /NOT payroll, wage, overtime or salary calculations/);
  assert.match(data.compliance, /No hospital, health system, employer or government endorsement/);
  assert.match(markdown, /NOT payroll/);
  assert.match(data.statistics.hours_definition, /scheduling estimate only/);
  const keys = [...JSON.stringify(data).matchAll(/"([^"]+)":/g)].map(m => m[1]);
  assert.ok(keys.every(k => !/payroll|wage|salary|工资|算薪/i.test(k)));
});

test('timeline output contains no patient / case / PHI fields', () => {
  const { data } = timeline.run({
    project_name: 'Cohort A', study_type: 'observational_cohort', target_submission_date: '2026-10-15',
    milestones: [{ name: 'Database lock', days_before_submission: 75, owner_role: 'statistician' }]
  });
  assert.equal(data.compliance.status, 'pass');
  assert.deepEqual(data.compliance.forbidden_fields_found, []);
  assert.deepEqual(scanForbiddenFields(data), []);
  const keys = [...JSON.stringify(data).matchAll(/"([^"]+)":/g)].map(m => m[1]);
  assert.ok(keys.every(k => !/patient|case|phi|mrn|subject|participant/i.test(k)));
  assert.equal(JSON.stringify(data).includes('PHI'), true); // only in the compliance note
});

test('DOI/OA tools use legal public APIs only and disclose their limits', async () => {
  const doiFetch = makeFetchMock([
    { match: u => u.includes('crossref'), payload: CROSSREF_FIXTURE },
    { match: u => u.includes('europepmc'), payload: EPMC_FIXTURE }
  ]);
  const { data: doi } = await lookup.run({ identifier: '10.1136/bmj.n71' }, { fetchImpl: doiFetch });
  assert.match(doi.compliance, /no paywall or publisher access-control circumvention/i);
  assert.match(doi.compliance, /no JCR\/impact factor\/quartile claims/);
  assert.deepEqual(doi.public_apis.map(u => new URL(u).protocol), ['https:', 'https:', 'https:']);
  assert.ok(doi.sources_queried.every(s => new URL(s.url).protocol === 'https:'));

  const oaFetch = makeFetchMock([
    { match: u => u.includes('europepmc'), payload: OA_FIXTURES.europe_pmc },
    { match: u => u.includes('openalex'), payload: OA_FIXTURES.openalex },
    { match: u => u.includes('doaj.org/api'), payload: OA_FIXTURES.doaj }
  ]);
  const { data: openAccess } = await oa.run({ query: 'sepsis' }, { fetchImpl: oaFetch });
  assert.match(openAccess.compliance, /No paywall or publisher access-control circumvention/);
  assert.ok(openAccess.results.every(r => r.source_url && r.source));
  assert.ok(openAccess.results.every(r => r.license || /not supplied/.test(r.license_note)));
});

test('generated deep links use only the documented protocol allowlist', () => {
  const outputs = [
    timeline.run({ project_name: 'Study', study_type: 'randomized_trial', target_submission_date: '2026-10-15' }).data,
    shift.run({ days: 3, start_date: '2026-01-05' }).data
  ];
  const protocols = new Set();
  for (const data of outputs) {
    for (const match of JSON.stringify(data).matchAll(/([a-z][a-z0-9+.-]*):\/\//g)) protocols.add(`${match[1]}:`);
  }
  for (const p of protocols) {
    assert.ok(['https:', 'jikeyan:', 'jipaiban:'].includes(p), `unexpected protocol ${p}`);
  }
  assert.ok(protocols.has('https:') && protocols.has('jikeyan:') && protocols.has('jipaiban:'));
});

test('website links point only to documented first-party / standards domains', () => {
  const allowed = new Set(['jikeyan.cn', 'global.jikeyan.cn', 'jipaiban.junshian.cn', 'www.equator-network.org',
    'api.crossref.org', 'eutils.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov', 'www.ebi.ac.uk', 'api.openalex.org', 'openalex.org', 'doaj.org',
    'doi.org', 'europepmc.org', 'pubmed.ncbi.nlm.nih.gov', 'github.com', 'creativecommons.org',
    'api.semanticscholar.org', 'www.semanticscholar.org', 'api.unpaywall.org', 'unpaywall.org',
    'www.crossref.org', 'crossref.org',
    'clinicaltrials.gov', 'api.jikeyan.cn', 'glama.ai', 'static.modelcontextprotocol.io', 'registry.npmjs.org', 'www.w3.org']);
  const urls = FILES.filter(f => f !== 'package-lock.json')
    .flatMap(f => [...read(f).matchAll(/https?:\/\/[^\s"'`,)\]]+/g)].map(m => m[0]));
  for (const raw of urls) {
    let host;
    try { host = new URL(raw.replace(/[.,;]+$/, '')).host; } catch { continue; }
    assert.ok(allowed.has(host), `unexpected host ${host} in ${raw}`);
  }
});
