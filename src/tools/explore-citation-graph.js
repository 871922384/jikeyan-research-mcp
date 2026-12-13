import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import { normalizeDoi, normalizePmid } from '../lib/literature.js';
import { byokSummary, openAlexUrl, readByokConfig, redactSecrets, semanticScholarHeaders } from '../lib/academic-byok.js';

export const name = 'explore_citation_graph';
export const title = 'Zero-auth OpenAlex citation graph explorer';
export const description = 'Explore the citation neighbourhood of a paper through the public, no-auth OpenAlex Works API (a polite mailto is supplied, no key is required). Accepts a DOI, a PMID or an OpenAlex Work ID and returns the focal paper metadata, its citation counts by year, backward references (the works it cites), forward citations (the works that cite it, ranked by citation count or recency) and OpenAlex concept-linked related works. Direction can be both, references, cited_by or related, with limit 1-20. Each sub-query is isolated, so a partial upstream failure returns the parts that succeeded plus an explicit error note instead of failing the whole graph. Optional Academic BYOK: OPENALEX_API_KEY and OPENALEX_MAILTO are attached to every OpenAlex request, and SEMANTIC_SCHOLAR_API_KEY adds a non-blocking Semantic Scholar TLDR and citation enrichment block for the focal paper. Keys are never logged or returned. Metadata and citation linkage only: no paywall or publisher access-control circumvention and no journal metrics, impact factor or quartile claims. A fetch implementation can be injected for fully offline unit tests.';

export const inputSchema = z.object({
  identifier: z.string().min(3).max(300).describe('A DOI (10.xxxx/...), a numeric PMID, an OpenAlex Work ID (W1234567890) or an openalex.org / doi.org URL.'),
  direction: z.enum(['both', 'references', 'cited_by', 'related']).default('both').describe('Which edges of the citation graph to return. both = references + cited_by.'),
  cited_by_sort: z.enum(['citations', 'recency']).default('citations').describe('Rank forward citations by citation count or by publication date.'),
  limit: z.number().int().min(1).max(20).default(10).describe('Maximum records per edge type (1-20).')
}).strict();

export function resolveOpenAlexId(raw) {
  const value = String(raw ?? '').trim();
  const openAlex = /(W\d{6,})/i.exec(value);
  if (openAlex && /^(w\d|https?:\/\/api\.openalex\.org|https?:\/\/openalex\.org)/i.test(value)) {
    return { type: 'openalex', value: openAlex[1].toUpperCase() };
  }
  if (/^\d{1,12}$/.test(value)) return { type: 'pmid', value };
  const doi = normalizeDoi(value);
  if (doi && /^10\.\d{4,9}\/\S+$/.test(doi)) return { type: 'doi', value: doi };
  if (openAlex) return { type: 'openalex', value: openAlex[1].toUpperCase() };
  throw new Error('Identifier must be a DOI, a numeric PMID or an OpenAlex Work ID (W...)');
}

const workPath = id => (id.type === 'openalex' ? id.value : id.type === 'pmid' ? `pmid:${id.value}` : `doi:${encodeURIComponent(id.value).replace(/%2F/gi, '/')}`);

const compactWork = hit => (hit ? {
  openalex_id: hit.id ? String(hit.id).replace('https://openalex.org/', '') : null,
  doi: normalizeDoi(hit.doi),
  pmid: normalizePmid(hit.ids?.pmid),
  title: hit.display_name ?? hit.title ?? null,
  year: hit.publication_year ?? null,
  journal: hit.primary_location?.source?.display_name ?? null,
  cited_by_count: hit.cited_by_count ?? 0
} : null);

async function fetchWorks(url, ctx) {
  const payload = await fetchJson(url, ctx);
  return (payload?.results ?? []).map(compactWork).filter(Boolean);
}

/** Optional Semantic Scholar enrichment of the focal paper; never fatal. */
async function semanticScholarEnrichment(focal, resolved, cfg, ctx) {
  if (!cfg.semanticScholarApiKey) {
    return { enabled: false, status: 'skipped', note: 'Set SEMANTIC_SCHOLAR_API_KEY to add TLDR and citation enrichment.' };
  }
  const paperId = focal.doi
    ? `DOI:${focal.doi}`
    : focal.pmid
      ? `PMID:${focal.pmid}`
      : resolved.type === 'openalex'
        ? `CorpusId:${resolved.value}`
        : null;
  if (!paperId) return { enabled: true, status: 'skipped', note: 'No DOI or PMID available for a Semantic Scholar lookup.' };
  const url = `https://api.semanticscholar.org/graph/v1/paper/${encodeURIComponent(paperId).replace(/%3A/gi, ':').replace(/%2F/gi, '/')}?fields=title,year,venue,tldr,citationCount,influentialCitationCount`;
  try {
    const payload = await fetchJson(url, { ...ctx, headers: semanticScholarHeaders(cfg) });
    return {
      enabled: true,
      status: 'ok',
      tldr: payload?.tldr?.text ?? null,
      citation_count: payload?.citationCount ?? null,
      influential_citation_count: payload?.influentialCitationCount ?? null,
      venue: payload?.venue ?? null
    };
  } catch (error) {
    return { enabled: true, status: 'error', error: redactSecrets(String(error.message ?? error), cfg) };
  }
}

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} deps */
export async function run(params, deps = {}) {
  const { identifier, direction, cited_by_sort, limit } = inputSchema.parse(params);
  const resolved = resolveOpenAlexId(identifier);
  const cfg = readByokConfig(deps.env ?? globalThis.process?.env ?? {});
  const ctx = { fetchImpl: deps.fetchImpl ?? globalThis.fetch, timeoutMs: deps.timeoutMs ?? 15000 };
  const errors = [];

  const focalUrl = openAlexUrl(`https://api.openalex.org/works/${workPath(resolved)}`, cfg);
  const focalRaw = await fetchJson(focalUrl, ctx);
  const focal = compactWork(focalRaw) ?? {};
  const focalId = focal.openalex_id ?? (resolved.type === 'openalex' ? resolved.value : null);

  const wantReferences = direction === 'both' || direction === 'references';
  const wantCitedBy = direction === 'both' || direction === 'cited_by';
  const wantRelated = direction === 'related';

  const references = [];
  const cited_by = [];
  const related_works = [];

  const tasks = [];

  if (wantReferences) {
    const ids = (focalRaw.referenced_works ?? []).slice(0, 50);
    if (ids.length) {
      const filter = encodeURIComponent(`openalex_id:${ids.join('|')}`);
      const url = openAlexUrl(`https://api.openalex.org/works?filter=${filter}&per-page=${limit}&sort=cited_by_count:desc`, cfg);
      tasks.push(fetchWorks(url, ctx).then(rows => references.push(...rows)).catch(error => errors.push({ edge: 'references', error: redactSecrets(String(error.message ?? error), cfg) })));
    }
  }

  if (wantCitedBy && focalId) {
    const sort = cited_by_sort === 'recency' ? 'publication_date:desc' : 'cited_by_count:desc';
    const url = openAlexUrl(`https://api.openalex.org/works?filter=${encodeURIComponent(`cites:${focalId}`)}&per-page=${limit}&sort=${sort}`, cfg);
    tasks.push(fetchWorks(url, ctx).then(rows => cited_by.push(...rows)).catch(error => errors.push({ edge: 'cited_by', error: redactSecrets(String(error.message ?? error), cfg) })));
  }

  if (wantRelated) {
    const ids = (focalRaw.related_works ?? []).slice(0, 50);
    if (ids.length) {
      const filter = encodeURIComponent(`openalex_id:${ids.join('|')}`);
      const url = openAlexUrl(`https://api.openalex.org/works?filter=${filter}&per-page=${limit}&sort=cited_by_count:desc`, cfg);
      tasks.push(fetchWorks(url, ctx).then(rows => related_works.push(...rows)).catch(error => errors.push({ edge: 'related', error: redactSecrets(String(error.message ?? error), cfg) })));
    }
  }

  await Promise.all(tasks);
  const semantic_scholar = await semanticScholarEnrichment(focal, resolved, cfg, ctx);

  const data = {
    tool: name,
    query: { raw: identifier, type: resolved.type, value: resolved.value },
    focal: {
      ...focal,
      counts_by_year: (focalRaw.counts_by_year ?? []).map(row => ({ year: row.year, cited_by_count: row.cited_by_count }))
    },
    direction,
    limit,
    references,
    cited_by,
    related_works,
    edge_counts: {
      references: references.length,
      cited_by: cited_by.length,
      related_works: related_works.length
    },
    partial_errors: errors,
    semantic_scholar,
    byok: byokSummary(cfg),
    links: {
      openalex_work: focalId ? `https://openalex.org/${focalId}` : null,
      tools_zh: 'https://jikeyan.cn/tools/',
      tools_en: 'https://global.jikeyan.cn/en/tools/'
    },
    compliance: 'Citation linkage from the public, no-auth OpenAlex Works API only. Citation counts are reported as supplied by OpenAlex and are not a journal ranking, impact factor or quartile measure. No paywall or publisher access-control circumvention.'
  };

  const fmt = row => `- **${row.title ?? 'Untitled'}** (${row.year ?? 'n.d.'}) — ${row.journal ?? 'n/a'} · cited by ${row.cited_by_count}${row.doi ? ` · doi:${row.doi}` : ''}`;
  const markdown = [
    `# Citation graph: ${focal.title ?? resolved.value}`,
    `- **Focal** (${focal.year ?? 'n.d.'}) — ${focal.journal ?? 'n/a'} · cited by ${focal.cited_by_count}${focal.doi ? ` · doi:${focal.doi}` : ''}`,
    data.focal.counts_by_year.length
      ? `- Citations by year: ${data.focal.counts_by_year.map(r => `${r.year}:${r.cited_by_count}`).join(' · ')}`
      : '- Citations by year: not reported',
    '',
    `## References (${references.length})`,
    ...(references.length ? references.map(fmt) : ['_No references returned._']),
    '',
    `## Cited by (${cited_by.length})`,
    ...(cited_by.length ? cited_by.map(fmt) : ['_No citing works returned._']),
    ...(wantRelated ? ['', `## Related works (${related_works.length})`, ...(related_works.length ? related_works.map(fmt) : ['_No related works returned._'])] : []),
    ...(errors.length ? ['', `**Partial errors**: ${errors.map(e => `${e.edge} (${e.error})`).join('; ')}`] : []),
    ...(semantic_scholar.tldr ? ['', `**Semantic Scholar TLDR**: ${semantic_scholar.tldr}`] : []),
    ...(semantic_scholar.status === 'error' ? ['', `**Semantic Scholar enrichment failed**: ${semantic_scholar.error}`] : []),
    '',
    `_${data.compliance}_`
  ].join('\n');

  return { data, markdown };
}
