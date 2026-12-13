import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import { dedupeRecords, fromCrossref, fromEuropePmc, fromOpenAlex, fromSemanticScholar, toPublicRecord } from '../lib/literature.js';
import {
  byokSummary,
  crossrefHeaders,
  openAlexUrl,
  readByokConfig,
  redactSecrets,
  semanticScholarHeaders,
  unpaywallUrl
} from '../lib/academic-byok.js';

export const name = 'search_multi_source_literature';
export const title = 'Multi-source zero-auth literature search';
export const description = 'Search peer-reviewed and preprint biomedical literature across four legal, no-auth, no-API-key sources in one call: Europe PMC, OpenAlex, Crossref and bioRxiv/medRxiv preprints (indexed by Europe PMC as SRC:PPR). Results are deduplicated by DOI and normalized title, then merged into one record per paper carrying every provenance source, DOI, PMID, PMCID, open-access URL and citation count. Supports year_from / year_to, oa_only, a study_design concept filter (rct, meta_analysis, cohort, diagnostic, any) and limit 1-25. Every upstream request is isolated, so one slow or failing API degrades gracefully and never fails the whole search. Optional Academic BYOK upgrades activate only when local environment variables are set: OPENALEX_API_KEY / OPENALEX_MAILTO are attached to OpenAlex requests, CROSSREF_MAILTO upgrades the Crossref User-Agent to the polite pool, SEMANTIC_SCHOLAR_API_KEY adds the Semantic Scholar Graph API as a fifth parallel source with TLDR summaries and citation counts, and UNPAYWALL_EMAIL enriches missing open-access links through Unpaywall v2. Keys are never logged or returned; only boolean configured flags are reported. Metadata only: no paywall or publisher access-control circumvention and no journal metrics, impact factor or quartile claims. A fetch implementation can be injected for fully offline unit tests.';
export const STUDY_DESIGNS = ['rct', 'meta_analysis', 'cohort', 'diagnostic', 'any'];

export const inputSchema = z.object({
  query: z.string().min(2).max(300).describe('Free-text topic, disease, intervention or question, in English or Chinese.'),
  year_from: z.number().int().min(1900).max(2100).optional().describe('Earliest publication year (inclusive).'),
  year_to: z.number().int().min(1900).max(2100).optional().describe('Latest publication year (inclusive).'),
  oa_only: z.boolean().default(false).describe('Restrict to records flagged open access by the upstream API.'),
  study_design: z.enum(STUDY_DESIGNS).default('any').describe('Study-design concept filter. Applied as a publication-type / MeSH clause on Europe PMC and as keyword terms on keyword-only APIs.'),
  limit: z.number().int().min(1).max(25).default(10).describe('Maximum deduplicated records to return (1-25).')
}).strict();

const DESIGN_CLAUSES = {
  rct: {
    label: 'randomized controlled trial',
    epmc: '(PUB_TYPE:"Randomized Controlled Trial" OR TITLE_ABS:randomized OR TITLE_ABS:randomised)',
    keywords: 'randomized controlled trial'
  },
  meta_analysis: {
    label: 'systematic review / meta-analysis',
    epmc: '(PUB_TYPE:"Meta-Analysis" OR TITLE_ABS:"meta-analysis" OR TITLE_ABS:"systematic review")',
    keywords: 'systematic review meta-analysis'
  },
  cohort: {
    label: 'observational cohort',
    epmc: '(MESH:"Cohort Studies" OR TITLE_ABS:cohort OR TITLE_ABS:longitudinal)',
    keywords: 'cohort study'
  },
  diagnostic: {
    label: 'diagnostic accuracy',
    epmc: '(MESH:"Sensitivity and Specificity" OR TITLE_ABS:"diagnostic accuracy" OR TITLE_ABS:"sensitivity and specificity")',
    keywords: 'diagnostic accuracy sensitivity specificity'
  }
};

function epmcQuery({ query, oa_only, study_design, from, to, preprintsOnly = false }) {
  const parts = [`(${query})`];
  if (preprintsOnly) parts.push('SRC:PPR');
  else if (study_design !== 'any') parts.push(DESIGN_CLAUSES[study_design].epmc);
  if (oa_only) parts.push('OPEN_ACCESS:Y');
  if (from || to) parts.push(`PUB_YEAR:[${from ?? 1900} TO ${to ?? new Date().getUTCFullYear()}]`);
  return parts.join(' AND ');
}

const openAlexFilters = ({ oa_only, from, to }) => {
  const filters = [];
  if (oa_only) filters.push('is_oa:true');
  if (from) filters.push(`from_publication_date:${from}-01-01`);
  if (to) filters.push(`to_publication_date:${to}-12-31`);
  return filters;
};

const crossrefFilters = ({ oa_only, from, to }) => {
  const filters = [];
  if (oa_only) filters.push('has-license:true');
  if (from) filters.push(`from-pub-date:${from}-01-01`);
  if (to) filters.push(`until-pub-date:${to}-12-31`);
  return filters;
};

function requestPlan(params, perSource, cfg) {
  const { query, oa_only, study_design, year_from, year_to } = params;
  const from = year_from ?? null;
  const to = year_to ?? null;
  const design = study_design === 'any' ? null : DESIGN_CLAUSES[study_design];
  const keywordQuery = design ? `${query} ${design.keywords}` : query;
  const plan = [];

  plan.push({
    source: 'europe_pmc',
    url: `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(epmcQuery({ query, oa_only, study_design, from, to }))}&format=json&pageSize=${perSource}&resultType=core`,
    headers: {},
    parse: payload => (payload?.resultList?.result ?? []).map(hit => fromEuropePmc(hit))
  });
  plan.push({
    source: 'openalex',
    url: openAlexUrl((() => {
      const filters = openAlexFilters({ oa_only, from, to });
      const suffix = filters.length ? `&filter=${encodeURIComponent(filters.join(','))}` : '';
      return `https://api.openalex.org/works?search=${encodeURIComponent(keywordQuery)}&per-page=${perSource}&sort=cited_by_count:desc${suffix}`;
    })(), cfg),
    headers: {},
    parse: payload => (payload?.results ?? []).map(hit => fromOpenAlex(hit))
  });
  plan.push({
    source: 'crossref',
    url: (() => {
      const filters = crossrefFilters({ oa_only, from, to });
      const suffix = filters.length ? `&filter=${encodeURIComponent(filters.join(','))}` : '';
      return `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(keywordQuery)}&rows=${perSource}&select=DOI,title,author,container-title,published,published-print,issued,license,type,is-referenced-by-count${suffix}`;
    })(),
    headers: crossrefHeaders(cfg),
    parse: payload => (payload?.message?.items ?? []).map(hit => fromCrossref(hit))
  });
  plan.push({
    source: 'biorxiv_medrxiv',
    url: `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(epmcQuery({ query, oa_only: false, study_design, from, to, preprintsOnly: true }))}&format=json&pageSize=${perSource}&resultType=core`,
    headers: {},
    parse: payload => (payload?.resultList?.result ?? []).map(hit => fromEuropePmc(hit, { source: 'biorxiv_medrxiv', isPreprint: true }))
  });
  if (cfg?.semanticScholarApiKey) {
    plan.push({
      source: 'semantic_scholar',
      url: `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(keywordQuery)}&limit=${Math.min(100, perSource)}&fields=title,authors,year,venue,externalIds,abstract,tldr,citationCount,openAccessPdf`,
      headers: semanticScholarHeaders(cfg),
      parse: payload => (payload?.data ?? []).map(hit => fromSemanticScholar(hit))
    });
  }

  return plan;
}

/** Fetch an Unpaywall v2 record for a DOI; returns null on any failure. */
async function lookupUnpaywall(doi, cfg, ctx) {
  const url = unpaywallUrl(doi, cfg);
  if (!url) return null;
  try {
    const payload = await fetchJson(url, ctx);
    const location = payload?.best_oa_location ?? payload?.first_oa_location ?? null;
    const pdf = location?.url_for_pdf ?? null;
    const landing = location?.url ?? location?.url_for_landing_page ?? null;
    if (!pdf && !landing) return null;
    return {
      oa_status: payload?.oa_status ?? null,
      is_oa: Boolean(payload?.is_oa),
      pdf_url: pdf,
      landing_page_url: landing,
      host_type: location?.host_type ?? null,
      license: location?.license ?? null
    };
  } catch {
    return null;
  }
}

/** Enrich records that lack an OA link when UNPAYWALL_EMAIL is configured. */
async function enrichOaUrls(records, cfg, ctx) {
  if (!cfg?.unpaywallEmail) return { queried: 0, enriched: 0 };
  const targets = records.filter(record => record.doi && !record.oa_url).slice(0, 5);
  let enriched = 0;
  await Promise.all(targets.map(async record => {
    const oa = await lookupUnpaywall(record.doi, cfg, ctx);
    if (!oa) return;
    record.oa_url = oa.pdf_url ?? oa.landing_page_url;
    record.oa_status = oa.oa_status;
    enriched++;
  }));
  return { queried: targets.length, enriched };
}

export function studyDesignClause(design) {
  return design === 'any' ? null : DESIGN_CLAUSES[design];
}

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} deps */
export async function run(params, deps = {}) {
  const parsed = inputSchema.parse(params);
  if (parsed.year_from && parsed.year_to && parsed.year_from > parsed.year_to) {
    throw new Error('year_from must be <= year_to');
  }
  const cfg = readByokConfig(deps.env ?? globalThis.process?.env ?? {});
  const ctx = { fetchImpl: deps.fetchImpl ?? globalThis.fetch, timeoutMs: deps.timeoutMs ?? 15000 };
  const perSource = Math.min(25, parsed.limit * 2);
  const plan = requestPlan(parsed, perSource, cfg);
  const sources = [];
  const collected = [];

  await Promise.all(plan.map(async entry => {
    try {
      const payload = await fetchJson(entry.url, { ...ctx, headers: entry.headers });
      const hits = entry.parse(payload).filter(Boolean);
      collected.push(...hits);
      sources.push({ source: entry.source, status: 'ok', count: hits.length });
    } catch (error) {
      sources.push({
        source: entry.source,
        status: 'error',
        count: 0,
        error: redactSecrets(String(error.message ?? error), cfg)
      });
    }
  }));

  const merged = dedupeRecords(collected);
  const design = parsed.study_design === 'any' ? null : DESIGN_CLAUSES[parsed.study_design];
  const ranked = merged
    .sort((a, b) => (b.cited_by_count ?? 0) - (a.cited_by_count ?? 0) || (b.year ?? 0) - (a.year ?? 0));

  const top = ranked.slice(0, parsed.limit);
  const unpaywall = await enrichOaUrls(top, cfg, ctx);

  const results = top.map(toPublicRecord);
  sources.sort((a, b) => plan.findIndex(p => p.source === a.source) - plan.findIndex(p => p.source === b.source));

  const data = {
    tool: name,
    query: parsed.query,
    filters: {
      year_from: parsed.year_from ?? null,
      year_to: parsed.year_to ?? null,
      oa_only: parsed.oa_only,
      study_design: parsed.study_design,
      limit: parsed.limit
    },
    design_concept: design?.label ?? null,
    result_count: results.length,
    deduplicated_count: merged.length,
    results,
    sources_queried: sources,
    optional_enrichments: {
      semantic_scholar: cfg.semanticScholarApiKey ? 'active' : 'inactive (set SEMANTIC_SCHOLAR_API_KEY to add TLDR + citation enrichment)',
      unpaywall_oa_links: cfg.unpaywallEmail ? `active (queried ${unpaywall.queried}, enriched ${unpaywall.enriched})` : 'inactive (set UNPAYWALL_EMAIL to resolve legal OA links)'
    },
    byok: byokSummary(cfg),
    public_apis: [
      'https://www.ebi.ac.uk/europepmc/webservices/rest/',
      'https://api.openalex.org/',
      'https://api.crossref.org/',
      ...(cfg.semanticScholarApiKey ? ['https://api.semanticscholar.org/graph/'] : []),
      ...(cfg.unpaywallEmail ? ['https://api.unpaywall.org/'] : [])
    ],
    links: {
      tools_zh: 'https://jikeyan.cn/tools/',
      tools_en: 'https://global.jikeyan.cn/en/tools/'
    },
    compliance: 'Zero-auth and zero-API-key metadata search across public academic APIs only; optional BYOK keys stay local and are never logged or returned. Results carry explicit provenance; citation counts come from OpenAlex, Europe PMC or Semantic Scholar as reported. No paywall or publisher access-control circumvention, no full-text redistribution, and no JCR, impact factor, quartile or ranking claims.'
  };

  const markdown = [
    `# Multi-source literature: ${parsed.query}`,
    '',
    `- **${results.length}** unique records after DOI/title deduplication (${merged.length} raw merged).`,
    `- Filters: years ${parsed.year_from ?? 'any'}-${parsed.year_to ?? 'any'} · OA only: ${parsed.oa_only ? 'yes' : 'no'} · design: ${parsed.study_design}`,
    `- Sources: ${sources.map(s => `${s.source} (${s.status}, ${s.count})`).join(' · ')}`,
    '',
    ...(results.length
      ? results.map((r, i) => `${i + 1}. **${r.title ?? 'Untitled'}** (${r.year ?? 'n.d.'}) — ${r.journal ?? 'n/a'} · ${r.authors ?? 'authors n/a'} · sources: ${r.sources.join('+')} · cited by ${r.cited_by_count}${r.doi ? ` · doi:${r.doi}` : ''}${r.is_preprint ? ' · preprint' : ''}${r.tldr ? `\n   TLDR: ${r.tldr}` : ''}`)
      : ['_No records returned by the selected public APIs._']),
    '',
    `_${data.compliance}_`
  ].join('\n');

  return { data, markdown };
}
