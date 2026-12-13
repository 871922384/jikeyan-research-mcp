import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import { validateLink } from '../lib/links.js';
import { byokSummary, openAlexUrl, readByokConfig, redactUrl } from '../lib/academic-byok.js';

export const name = 'search_open_access';
export const title = 'Legally open-access literature search';
export const description = 'Search legally open-access biomedical literature using public, no-auth APIs: Europe PMC, OpenAlex and DOAJ. Every hit carries an explicit source tag and licence information (e.g. CC-BY, CC-BY-NC, CC0) when the API supplies it, plus DOI/PMID links and a clear note when licence metadata is missing. Optional Academic BYOK: OPENALEX_MAILTO and OPENALEX_API_KEY are attached to OpenAlex requests when set; keys and addresses are never logged or returned, and an empty environment keeps the tool fully zero-auth. Only metadata and publisher/DOAJ/Europe PMC landing pages are returned: no paywall, publisher access control or subscription content is bypassed. No JCR, impact factor, quartile, ranking or Zotero/Clarivate affiliation claims. Fetch can be injected for unit tests.';

export const SOURCES = ['europe_pmc', 'openalex', 'doaj'];

export const inputSchema = z.object({
  query: z.string().min(2).max(300).describe('Free-text literature query (topic, disease, intervention, author, etc.).'),
  source: z.enum(['all', ...SOURCES]).default('all').describe('Search all three APIs or a single one.'),
  max_results: z.number().int().min(1).max(25).default(5).describe('Maximum results per API (1-25).'),
  license: z.string().min(2).max(60).optional()
    .describe('Optional case-insensitive licence substring filter, e.g. CC-BY or CC0. Results without licence metadata are retained and flagged.')
}).strict();

const compact = hit => Object.fromEntries(
  Object.entries(hit).filter(([k, v]) => k === 'license' || (v !== undefined && v !== null && v !== ''))
);

function parseEuropePmc(payload) {
  return (payload?.resultList?.result ?? []).map(hit => compact({
    source: 'europe_pmc',
    source_url: 'https://europepmc.org/',
    title: hit.title,
    authors: hit.authorString ?? (hit.authorList?.author ?? []).map(a => a.fullName).join(', '),
    journal: hit.journalInfo?.journal?.title ?? hit.journalTitle,
    year: Number(hit.pubYear) || null,
    doi: hit.doi,
    pmid: hit.pmid ? String(hit.pmid) : null,
    pmcid: hit.pmcid,
    oa_status: hit.isOpenAccess === 'Y' ? 'open_access' : String(hit.isOpenAccess ?? 'unknown'),
    license: hit.license ?? null,
    license_note: hit.license ? 'Reported by Europe PMC' : 'Licence not supplied by the API; verify on the article page',
    url: hit.doi ? `https://doi.org/${hit.doi}` : (hit.pmid ? `https://europepmc.org/article/MED/${hit.pmid}` : null)
  }));
}

function parseOpenAlex(payload) {
  return (payload?.results ?? []).map(hit => compact({
    source: 'openalex',
    source_url: 'https://openalex.org/',
    title: hit.display_name,
    authors: (hit.authorships ?? []).map(a => a.author?.display_name).filter(Boolean).join(', '),
    journal: hit.primary_location?.source?.display_name,
    year: hit.publication_year,
    doi: hit.doi ? String(hit.doi).replace(/^https:\/\/doi\.org\//, '') : null,
    pmid: hit.ids?.pmid ? String(hit.ids.pmid).replace(/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//, '') : null,
    oa_status: hit.open_access?.is_oa ? (hit.open_access.oa_status ?? 'open_access') : 'unknown',
    license: hit.best_oa_location?.license ?? hit.primary_location?.license ?? null,
    license_note: (hit.best_oa_location?.license ?? hit.primary_location?.license) ? 'Reported by OpenAlex OA location' : 'Licence not supplied by the API; verify on the article page',
    url: hit.doi ?? hit.primary_location?.landing_page_url ?? hit.id
  }));
}

function parseDoaj(payload) {
  return (payload?.results ?? []).map(hit => {
    const b = hit.bibjson ?? {};
    const doiEntry = (b.identifier ?? []).find(i => i.type === 'doi');
    const fulltext = (b.link ?? []).find(l => l.type === 'fulltext');
    const license = b.license?.[0]?.type ?? b.journal?.license?.[0]?.type ?? null;
    return compact({
      source: 'doaj',
      source_url: 'https://doaj.org/',
      title: b.title,
      authors: (b.author ?? []).map(a => a.name).join(', '),
      journal: b.journal?.title,
      year: b.year ? Number(b.year) : null,
      doi: doiEntry?.id ?? null,
      pmid: null,
      oa_status: 'doaj_indexed_open_access',
      license,
      license_note: license ? 'Reported by DOAJ journal/article metadata' : 'Licence not supplied by the API; verify on the article page',
      url: fulltext?.url ?? (doiEntry ? `https://doi.org/${doiEntry.id}` : null)
    });
  });
}

const REQUESTS = {
  europe_pmc: (q, n) => ({
    url: `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`(${q}) AND OPEN_ACCESS:Y`)}&format=json&pageSize=${n}&resultType=core`,
    parse: parseEuropePmc
  }),
  openalex: (q, n, cfg) => ({
    url: openAlexUrl(`https://api.openalex.org/works?search=${encodeURIComponent(q)}&filter=is_oa:true&per-page=${n}`, cfg),
    parse: parseOpenAlex
  }),
  doaj: (q, n) => ({
    url: `https://doaj.org/api/search/articles/${encodeURIComponent(q)}?pageSize=${n}`,
    parse: parseDoaj
  })
};

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} deps */
export async function run(params, deps = {}) {
  const { query, source, max_results, license } = inputSchema.parse(params);
  const cfg = readByokConfig(deps.env ?? globalThis.process?.env ?? {});
  const selected = source === 'all' ? SOURCES : [source];
  const sources = [];
  let results = [];

  for (const key of selected) {
    const { url, parse } = REQUESTS[key](query, max_results, cfg);
    try {
      const payload = await fetchJson(url, { fetchImpl: deps.fetchImpl ?? globalThis.fetch, timeoutMs: deps.timeoutMs ?? 15000 });
      const hits = parse(payload).slice(0, max_results);
      results = results.concat(hits);
      sources.push({ source: key, url: redactUrl(url), status: 'ok', count: hits.length });
    } catch (error) {
      sources.push({ source: key, url: redactUrl(url), status: 'error', count: 0, error: String(error.message ?? error) });
    }
  }

  const licenseNeedle = license?.toLowerCase();
  const filtered = licenseNeedle
    ? results.filter(r => (r.license ?? '').toLowerCase().includes(licenseNeedle) || !r.license)
    : results;
  const withLicense = filtered.filter(r => r.license).length;

  const link = 'https://jikeyan.cn/tools/oa-finder/';
  validateLink(link, 'https:');

  const data = {
    tool: name,
    query,
    filters: { source, max_results, license: license ?? null },
    result_count: filtered.length,
    results_with_explicit_license: withLicense,
    results: filtered,
    sources_queried: sources,
    public_apis: {
      europe_pmc: 'https://www.ebi.ac.uk/europepmc/webservices/rest/',
      openalex: 'https://api.openalex.org/',
      doaj: 'https://doaj.org/api/'
    },
    byok: byokSummary(cfg),
    link,
    compliance: 'Legally open-access metadata only. Every result is tagged with its API source and licence (e.g. CC-BY, CC-BY-NC, CC0) when available; missing licence metadata is explicitly flagged rather than assumed. No paywall or publisher access-control circumvention, no full-text download, no JCR/impact factor/quartile or Zotero/Clarivate affiliation claims.'
  };

  const markdown = [
    `# Open-access search: ${query}`,
    '',
    `- ${filtered.length} results from ${sources.filter(s => s.status === 'ok').map(s => s.source).join(', ') || 'no reachable source'}; ${withLicense} with explicit licence metadata.`,
    `- Sources: ${sources.map(s => `${s.source} (${s.status}, ${s.count})`).join(' · ')}`,
    '',
    ...(filtered.length
      ? filtered.map(r => `- **${r.title ?? 'Untitled'}** (${r.year ?? 'n.d.'}) — ${r.journal ?? 'n/a'} · source: ${r.source} · licence: ${r.license ?? 'not reported'}${r.doi ? ` · doi:${r.doi}` : ''}`)
      : ['_No results returned by the selected public APIs._']),
    '',
    `OA finder: ${link}`,
    '',
    `_${data.compliance}_`
  ].join('\n');

  return { data, markdown };
}
