/**
 * Shared literature-record helpers for the multi-source, full-text and
 * citation tools. Pure functions only: no network access lives here, so every
 * parser can be unit-tested with static fixtures.
 */

export function normalizeDoi(value) {
  if (!value) return null;
  return String(value)
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi\s*:\s*/i, '')
    .replace(/[.,;]+$/, '')
    .toLowerCase() || null;
}

export function normalizePmid(value) {
  if (value === null || value === undefined) return null;
  const match = /(\d{1,12})/.exec(String(value));
  return match ? match[1] : null;
}

export function normalizePmcid(value) {
  if (!value) return null;
  const match = /(PMC\d+)/i.exec(String(value));
  return match ? match[1].toUpperCase() : null;
}

/** Lower-case, punctuation-free title used for deduplication and matching. */
export function normalizeTitle(title) {
  return String(title ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Jaccard token similarity in [0, 1] with an exact-equality shortcut.
 * Used to detect citation hallucinations without calling an LLM.
 */
export function titleSimilarity(a, b) {
  const left = normalizeTitle(a);
  const right = normalizeTitle(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const setA = new Set(left.split(' '));
  const setB = new Set(right.split(' '));
  let intersection = 0;
  for (const token of setA) if (setB.has(token)) intersection++;
  const union = setA.size + setB.size - intersection;
  return union ? intersection / union : 0;
}

const cleanText = value => String(value ?? '').replace(/\s+/g, ' ').trim() || null;

/** Europe PMC core result -> normalized internal record. */
export function fromEuropePmc(hit, { source = 'europe_pmc', isPreprint = false } = {}) {
  if (!hit) return null;
  const authors = (hit.authorList?.author ?? []).map(a => ({
    family: a.lastName ?? a.collectiveName ?? a.fullName ?? '',
    given: a.initials ?? a.firstName ?? ''
  })).filter(a => a.family);
  if (!authors.length && hit.authorString) {
    authors.push(...String(hit.authorString).split(',').map(name => ({ family: name.trim(), given: '' })).filter(a => a.family));
  }
  const year = Number(hit.pubYear) || null;
  return {
    title: cleanText(hit.title),
    authors,
    year,
    journal: cleanText(hit.journalInfo?.journal?.title ?? hit.journalTitle),
    doi: normalizeDoi(hit.doi),
    pmid: normalizePmid(hit.pmid),
    pmcid: normalizePmcid(hit.pmcid),
    oa_url: hit.isOpenAccess === 'Y' && hit.pmcid
      ? `https://europepmc.org/articles/${hit.pmcid}`
      : null,
    cited_by_count: Number.isFinite(hit.citedByCount) ? hit.citedByCount : 0,
    is_preprint: Boolean(isPreprint || hit.source === 'PPR' || hit.pubType?.toLowerCase().includes('preprint')),
    source
  };
}

/** OpenAlex work -> normalized internal record. */
export function fromOpenAlex(hit, { source = 'openalex' } = {}) {
  if (!hit) return null;
  const authors = (hit.authorships ?? []).map(a => ({
    family: a.author?.display_name ?? '',
    given: ''
  })).filter(a => a.family);
  const oa = hit.best_oa_location ?? hit.primary_location ?? null;
  return {
    title: cleanText(hit.display_name ?? hit.title),
    authors,
    year: Number(hit.publication_year) || null,
    journal: cleanText(hit.primary_location?.source?.display_name),
    doi: normalizeDoi(hit.doi),
    pmid: normalizePmid(hit.ids?.pmid),
    pmcid: normalizePmcid(hit.ids?.pmcid),
    oa_url: oa?.pdf_url ?? (hit.open_access?.is_oa ? oa?.landing_page_url ?? null : null),
    cited_by_count: Number.isFinite(hit.cited_by_count) ? hit.cited_by_count : 0,
    is_preprint: Boolean(hit.type === 'preprint' || String(hit.type ?? '').includes('preprint')),
    source
  };
}

/** Crossref work -> normalized internal record. */
export function fromCrossref(msg, { source = 'crossref' } = {}) {
  if (!msg) return null;
  const date = msg.published?.['date-parts']?.[0]?.[0]
    ?? msg['published-print']?.['date-parts']?.[0]?.[0]
    ?? msg.issued?.['date-parts']?.[0]?.[0]
    ?? null;
  return {
    title: cleanText(Array.isArray(msg.title) ? msg.title[0] : msg.title),
    authors: (msg.author ?? []).map(a => ({
      family: a.family ?? a.name ?? '',
      given: a.given ?? ''
    })).filter(a => a.family),
    year: Number(date) || null,
    journal: cleanText(msg['container-title']?.[0]),
    doi: normalizeDoi(msg.DOI),
    pmid: null,
    pmcid: null,
    oa_url: msg.license?.length && msg.DOI ? `https://doi.org/${msg.DOI}` : null,
    cited_by_count: Number.isFinite(msg['is-referenced-by-count']) ? msg['is-referenced-by-count'] : 0,
    is_preprint: String(msg.type ?? '').includes('posted-content'),
    source
  };
}

/** Semantic Scholar Graph API paper -> normalized internal record. */
export function fromSemanticScholar(hit, { source = 'semantic_scholar' } = {}) {
  if (!hit) return null;
  const external = hit.externalIds ?? {};
  const authors = (hit.authors ?? []).map(a => ({
    family: String(a?.name ?? '').trim(),
    given: ''
  })).filter(a => a.family);
  return {
    title: cleanText(hit.title),
    authors,
    year: Number(hit.year) || null,
    journal: cleanText(hit.venue),
    doi: normalizeDoi(external.DOI),
    pmid: normalizePmid(external.PubMed),
    pmcid: normalizePmcid(external.PubMedCentral),
    oa_url: hit.openAccessPdf?.url ?? null,
    cited_by_count: Number.isFinite(hit.citationCount) ? hit.citationCount : 0,
    is_preprint: false,
    tldr: cleanText(hit.tldr?.text),
    source
  };
}

const mergeUnique = (a = [], b = []) => {
  const seen = new Set(a.map(x => JSON.stringify(x)));
  return a.concat(b.filter(x => {
    const key = JSON.stringify(x);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }));
};

function mergeRecord(into, extra) {
  return {
    ...into,
    title: into.title ?? extra.title,
    authors: into.authors.length >= extra.authors.length ? into.authors : extra.authors,
    year: into.year ?? extra.year,
    journal: into.journal ?? extra.journal,
    doi: into.doi ?? extra.doi,
    pmid: into.pmid ?? extra.pmid,
    pmcid: into.pmcid ?? extra.pmcid,
    oa_url: into.oa_url ?? extra.oa_url,
    cited_by_count: Math.max(into.cited_by_count ?? 0, extra.cited_by_count ?? 0),
    is_preprint: into.is_preprint && extra.is_preprint,
    tldr: into.tldr ?? extra.tldr,
    source: into.source,
    sources: mergeUnique(into.sources, extra.sources)
  };
}

/**
 * Deduplicate by DOI first, then normalized title, merging provenance.
 * Preprint status is only kept when every contributing source is a preprint.
 */
export function dedupeRecords(records) {
  const out = [];
  const byDoi = new Map();
  const byTitle = new Map();
  for (const raw of records.filter(Boolean)) {
    const record = { ...raw, sources: mergeUnique([], [raw.source]) };
    const doiKey = record.doi;
    const titleKey = normalizeTitle(record.title);
    const existing = (doiKey && byDoi.get(doiKey)) || (titleKey.length > 12 && byTitle.get(titleKey));
    if (existing) {
      const merged = mergeRecord(existing, record);
      const index = out.indexOf(existing);
      out[index] = merged;
      if (merged.doi) byDoi.set(merged.doi, merged);
      if (titleKey) byTitle.set(titleKey, merged);
      continue;
    }
    out.push(record);
    if (doiKey) byDoi.set(doiKey, record);
    if (titleKey.length > 12) byTitle.set(titleKey, record);
  }
  return out;
}

/** Public, stable record shape shared by the literature tools. */
export function toPublicRecord(record) {
  const familyOnly = record.authors.map(a => a.family).filter(Boolean);
  return {
    title: record.title,
    authors: familyOnly.length
      ? `${familyOnly.slice(0, 3).join(', ')}${familyOnly.length > 3 ? ', et al' : ''}`
      : null,
    year: record.year,
    journal: record.journal,
    doi: record.doi,
    pmid: record.pmid,
    pmcid: record.pmcid,
    oa_url: record.oa_url,
    cited_by_count: record.cited_by_count,
    sources: record.sources ?? [record.source],
    is_preprint: record.is_preprint,
    tldr: record.tldr ?? null
  };
}
