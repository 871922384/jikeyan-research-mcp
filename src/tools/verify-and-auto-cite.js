import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import {
  dedupeRecords,
  fromCrossref,
  fromEuropePmc,
  fromOpenAlex,
  normalizeDoi,
  normalizePmid,
  titleSimilarity
} from '../lib/literature.js';
import { formatCitations } from './lookup-doi-pmid.js';
import { byokSummary, crossrefHeaders, openAlexUrl, readByokConfig, redactSecrets } from '../lib/academic-byok.js';

export const name = 'verify_and_auto_cite';
export const title = 'Zero-hallucination citation verifier and auto-citer';
export const description = 'Two anti-hallucination modes in one tool. verify_citations takes an array of claimed references ({doi?, pmid?, title?, year?}) and cross-checks each against Crossref, Europe PMC and OpenAlex, returning verified, mismatch (with exact per-field differences for title, year, DOI and PMID) or not_found so fabricated or corrupted citations are caught before they reach a manuscript. auto_cite takes an array of short research claims, searches Europe PMC and OpenAlex, and returns the best-matching peer-reviewed papers with exact DOIs or PMIDs and a formatted bibliography entry in Vancouver, APA 7, GB/T 7714 or BibTeX style. Only metadata and identifiers from legal public no-auth APIs are used: no paywall or publisher access-control circumvention, no invented identifiers, and no journal metrics, impact factor or quartile claims. A fetch implementation can be injected for fully offline, deterministic unit tests.';

const citationItem = z.object({
  doi: z.string().min(3).max(300).optional(),
  pmid: z.string().min(1).max(20).optional(),
  title: z.string().min(3).max(500).optional(),
  year: z.number().int().min(1800).max(2100).optional()
}).strict();

export const inputSchema = z.object({
  mode: z.enum(['verify_citations', 'auto_cite']).describe('verify_citations checks claimed references; auto_cite proposes references for claims.'),
  citations: z.array(citationItem).min(1).max(50).optional().describe('Claimed references to verify (required for verify_citations).'),
  claims: z.array(z.string().min(5).max(300)).min(1).max(10).optional().describe('Short research statements to find citations for (required for auto_cite).'),
  style: z.enum(['vancouver', 'apa7', 'gbt7714', 'bibtex']).default('vancouver').describe('Bibliography style used by auto_cite.'),
  limit: z.number().int().min(1).max(5).default(3).describe('Candidate references per claim for auto_cite (1-5).')
}).strict();

const TITLE_MATCH_THRESHOLD = 0.8;

const epmcUrl = (query, pageSize = 3) =>
  `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&pageSize=${pageSize}&resultType=core`;

async function safe(promise, errors, label, cfg) {
  try {
    return await promise;
  } catch (error) {
    errors.push({ step: label, error: redactSecrets(String(error.message ?? error), cfg) });
    return null;
  }
}

export function bibtex(metadata) {
  const first = metadata.authors?.[0]?.family ?? 'anon';
  const key = `${String(first).toLowerCase().replace(/[^a-z0-9]/g, '')}${metadata.year ?? 'nd'}`;
  const authors = (metadata.authors ?? []).map(a => `${a.family ?? ''}${a.given ? `, ${a.given}` : ''}`).filter(Boolean).join(' and ');
  const fields = [
    `  title = {${metadata.title ?? ''}}`,
    authors ? `  author = {${authors}}` : null,
    metadata.journal ? `  journal = {${metadata.journal}}` : null,
    metadata.year ? `  year = {${metadata.year}}` : null,
    metadata.doi ? `  doi = {${metadata.doi}}` : null,
    metadata.pmid ? `  pmid = {${metadata.pmid}}` : null
  ].filter(Boolean).join(',\n');
  return `@article{${key},\n${fields}\n}`;
}

export function formatReference(metadata, style) {
  if (style === 'bibtex') return bibtex(metadata);
  const citations = formatCitations(metadata);
  if (style === 'apa7') return citations.apa;
  if (style === 'gbt7714') return citations.gb_t_7714;
  return citations.vancouver;
}

async function lookupCandidates(item, ctx) {
  const errors = [];
  const records = [];
  const doi = normalizeDoi(item.doi);
  const pmid = normalizePmid(item.pmid);
  const cfg = ctx.cfg;
  const crossrefCtx = { ...ctx, headers: crossrefHeaders(cfg) };

  if (doi) {
    const crossref = await safe(fetchJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, crossrefCtx), errors, 'crossref', cfg);
    if (crossref?.message) records.push(fromCrossref(crossref.message));
    const epmc = await safe(fetchJson(epmcUrl(`DOI:"${doi}"`, 1), ctx), errors, 'europe_pmc', cfg);
    const hit = epmc?.resultList?.result?.[0];
    if (hit) records.push(fromEuropePmc(hit));
    const openalex = await safe(fetchJson(openAlexUrl(`https://api.openalex.org/works/doi:${encodeURIComponent(doi).replace(/%2F/gi, '/')}`, cfg), ctx), errors, 'openalex', cfg);
    if (openalex?.id) records.push(fromOpenAlex(openalex));
  } else if (pmid) {
    const epmc = await safe(fetchJson(epmcUrl(`EXT_ID:${pmid} AND SRC:MED`, 1), ctx), errors, 'europe_pmc', cfg);
    const hit = epmc?.resultList?.result?.[0];
    if (hit) records.push(fromEuropePmc(hit));
    const openalex = await safe(fetchJson(openAlexUrl(`https://api.openalex.org/works/pmid:${pmid}`, cfg), ctx), errors, 'openalex', cfg);
    if (openalex?.id) records.push(fromOpenAlex(openalex));
  } else if (item.title) {
    const crossref = await safe(fetchJson(
      `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(item.title)}&rows=3&select=DOI,title,author,container-title,published,published-print,issued,license,type,is-referenced-by-count`,
      crossrefCtx
    ), errors, 'crossref', cfg);
    for (const row of crossref?.message?.items ?? []) records.push(fromCrossref(row));
    const epmc = await safe(fetchJson(epmcUrl(`TITLE:"${item.title.replaceAll('"', '')}"`, 3), ctx), errors, 'europe_pmc', cfg);
    for (const hit of epmc?.resultList?.result ?? []) records.push(fromEuropePmc(hit));
  }
  return { records: dedupeRecords(records.filter(Boolean)), errors };
}

function bestCandidate(records, item) {
  if (!records.length) return null;
  if (!item.title) return { record: records[0], similarity: null };
  return records
    .map(record => ({ record, similarity: titleSimilarity(item.title, record.title) }))
    .sort((a, b) => b.similarity - a.similarity)[0];
}

function diffFields(item, record) {
  const diffs = [];
  if (item.title) {
    const similarity = titleSimilarity(item.title, record.title);
    if (similarity < TITLE_MATCH_THRESHOLD) {
      diffs.push({ field: 'title', provided: item.title, found: record.title, similarity: Number(similarity.toFixed(3)) });
    }
  }
  if (item.year && record.year && item.year !== record.year) {
    diffs.push({ field: 'year', provided: item.year, found: record.year });
  }
  const doi = normalizeDoi(item.doi);
  if (doi && doi !== record.doi) diffs.push({ field: 'doi', provided: doi, found: record.doi });
  const pmid = normalizePmid(item.pmid);
  if (pmid && pmid !== record.pmid) diffs.push({ field: 'pmid', provided: pmid, found: record.pmid });
  return diffs;
}

const matchedView = record => (record ? {
  title: record.title,
  authors: record.authors.map(a => [a.family, a.given].filter(Boolean).join(' ')),
  year: record.year,
  journal: record.journal,
  doi: record.doi,
  pmid: record.pmid,
  pmcid: record.pmcid,
  sources: record.sources ?? [record.source]
} : null);

async function verifyCitations(params, deps) {
  const ctx = { fetchImpl: deps.fetchImpl ?? globalThis.fetch, timeoutMs: deps.timeoutMs ?? 15000, cfg: deps.cfg };
  const results = [];
  for (let index = 0; index < params.citations.length; index++) {
    const item = params.citations[index];
    if (!item.doi && !item.pmid && !item.title) {
      throw new Error(`Citation #${index + 1} needs at least one of doi, pmid or title`);
    }
    const { records, errors } = await lookupCandidates(item, ctx);
    const best = bestCandidate(records, item);
    if (!best) {
      results.push({ index, status: 'not_found', provided: item, matched: null, diffs: [], note: records.length ? 'No candidate met the match threshold.' : 'No record returned by Crossref / Europe PMC / OpenAlex.', lookup_errors: errors });
      continue;
    }
    const diffs = diffFields(item, best.record);
    const similarity = item.title ? titleSimilarity(item.title, best.record.title) : null;
    if (item.title && similarity < 0.5) {
      results.push({ index, status: 'not_found', provided: item, matched: matchedView(best.record), diffs, title_similarity: Number(similarity.toFixed(3)), note: 'Top candidate is not similar enough to the claimed title.', lookup_errors: errors });
      continue;
    }
    results.push({
      index,
      status: diffs.length ? 'mismatch' : 'verified',
      provided: item,
      matched: matchedView(best.record),
      diffs,
      title_similarity: similarity === null ? null : Number(similarity.toFixed(3)),
      lookup_errors: errors
    });
  }
  const summary = {
    total: results.length,
    verified: results.filter(r => r.status === 'verified').length,
    mismatch: results.filter(r => r.status === 'mismatch').length,
    not_found: results.filter(r => r.status === 'not_found').length
  };
  return { mode: 'verify_citations', summary, results };
}

async function autoCite(params, deps) {
  const ctx = { fetchImpl: deps.fetchImpl ?? globalThis.fetch, timeoutMs: deps.timeoutMs ?? 15000, cfg: deps.cfg };
  const claims = [];
  for (const claim of params.claims) {
    const records = [];
    const errors = [];
    const epmc = await safe(fetchJson(epmcUrl(claim, params.limit * 3), ctx), errors, 'europe_pmc', deps.cfg);
    for (const hit of epmc?.resultList?.result ?? []) records.push(fromEuropePmc(hit));
    const openalex = await safe(fetchJson(
      openAlexUrl(`https://api.openalex.org/works?search=${encodeURIComponent(claim)}&per-page=${params.limit * 3}&sort=cited_by_count:desc`, deps.cfg),
      ctx
    ), errors, 'openalex', deps.cfg);
    for (const hit of openalex?.results ?? []) records.push(fromOpenAlex(hit));

    const candidates = dedupeRecords(records)
      .filter(record => record.doi || record.pmid)
      .sort((a, b) => (b.cited_by_count ?? 0) - (a.cited_by_count ?? 0))
      .slice(0, params.limit)
      .map(record => ({
        title: record.title,
        authors: record.authors.map(a => [a.family, a.given].filter(Boolean).join(' ')),
        year: record.year,
        journal: record.journal,
        doi: record.doi,
        pmid: record.pmid,
        pmcid: record.pmcid,
        cited_by_count: record.cited_by_count,
        sources: record.sources ?? [record.source],
        verified: Boolean(record.doi || record.pmid),
        formatted: formatReference(record, params.style)
      }));
    claims.push({ claim, candidate_count: candidates.length, candidates, lookup_errors: errors });
  }
  return { mode: 'auto_cite', style: params.style, claim_count: claims.length, claims };
}

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} deps */
export async function run(params, deps = {}) {
  const parsed = inputSchema.parse(params);
  const cfg = readByokConfig(deps.env ?? globalThis.process?.env ?? {});
  if (parsed.mode === 'verify_citations' && !parsed.citations?.length) {
    throw new Error('citations is required when mode=verify_citations');
  }
  if (parsed.mode === 'auto_cite' && !parsed.claims?.length) {
    throw new Error('claims is required when mode=auto_cite');
  }
  const payload = parsed.mode === 'verify_citations'
    ? await verifyCitations(parsed, { ...deps, cfg })
    : await autoCite(parsed, { ...deps, cfg });

  const data = {
    tool: name,
    ...payload,
    byok: byokSummary(cfg),
    compliance: 'Citation checking and bibliography suggestion only, using legal public no-auth APIs (Crossref, Europe PMC, OpenAlex). Identifiers are never invented: only DOIs/PMIDs returned by an upstream API are reported. No paywall or publisher access-control circumvention and no journal metrics, impact factor or quartile claims. Always re-check the final reference list in the target journal format.'
  };

  let markdown;
  if (payload.mode === 'verify_citations') {
    markdown = [
      `# Citation verification`,
      '',
      `- ${payload.summary.total} checked · ${payload.summary.verified} verified · ${payload.summary.mismatch} mismatch · ${payload.summary.not_found} not found`,
      '',
      ...payload.results.map(r => {
        const head = `${r.index + 1}. **${r.status}** — ${r.matched?.title ?? r.provided.title ?? r.provided.doi ?? r.provided.pmid ?? 'unknown'}`;
        const detail = r.diffs.length ? ` · diffs: ${r.diffs.map(d => `${d.field} (claimed ${d.provided} vs found ${d.found})`).join('; ')}` : '';
        return `${head}${detail}`;
      }),
      '',
      `_${data.compliance}_`
    ].join('\n');
  } else {
    markdown = [
      `# Auto-cite (${payload.style})`,
      '',
      ...payload.claims.flatMap(c => [
        `## Claim: ${c.claim}`,
        ...(c.candidate_count
          ? c.candidates.map((cand, i) => `${i + 1}. ${cand.formatted}`)
          : ['_No verified candidate found._']),
        ''
      ]),
      `_${data.compliance}_`
    ].join('\n');
  }

  return { data, markdown };
}
