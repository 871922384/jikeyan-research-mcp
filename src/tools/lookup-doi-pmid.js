import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import { buildLink, validateLink } from '../lib/links.js';
import { byokSummary, crossrefHeaders, ncbiUrl, readByokConfig, redactSecrets, redactUrl } from '../lib/academic-byok.js';

export const name = 'lookup_doi_pmid';
export const title = 'DOI / PMID bibliographic metadata lookup';
export const description = 'Look up bibliographic metadata for a DOI or PubMed PMID using only legal, public, no-auth academic APIs (Crossref REST, NCBI PubMed E-utilities, Europe PMC REST). Returns title, authors, journal, year, volume, issue, pages, DOI, PMID, PMCID and open-access/licence information when available, plus Vancouver, APA 7 and GB/T 7714 formatted citations and jiyue:// deep links. Optional Academic BYOK: NCBI_API_KEY and NCBI_EMAIL are attached to E-utilities calls when set, and CROSSREF_MAILTO upgrades the Crossref User-Agent to the polite pool; keys and addresses are never logged or returned. With an empty environment the tool stays fully zero-auth. Metadata only: no full-text retrieval, no paywall or publisher access-control circumvention, no journal metrics or impact factors. Unit tests can inject a fetch mock.';

export const inputSchema = z.object({
  identifier: z.string().min(3).max(300)
    .describe('A DOI (e.g. 10.1136/bmj.n71 or https://doi.org/10.1136/bmj.n71) or a numeric PubMed PMID (e.g. 32835734).')
}).strict();

const DOI_RE = /^10\.\d{4,9}\/\S+$/i;
const PMID_RE = /^\d{1,12}$/;

export function normalizeIdentifier(raw) {
  let value = String(raw ?? '').trim();
  value = value.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  value = value.replace(/^(doi|pmid)\s*[:=]\s*/i, '');
  value = value.replace(/^https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//i, '');
  value = value.trim();
  if (DOI_RE.test(value)) return { type: 'doi', value: value.replace(/\.$/, '') };
  if (PMID_RE.test(value)) return { type: 'pmid', value };
  throw new Error('Identifier must be a DOI (10.xxxx/...) or a numeric PubMed PMID');
}

const yearOf = (...candidates) => {
  for (const c of candidates) {
    const m = /(19|20)\d{2}/.exec(String(c ?? ''));
    if (m) return Number(m[0]);
  }
  return null;
};

function parseCrossref(msg) {
  if (!msg) return null;
  const authors = (msg.author ?? []).map(a => ({ family: a.family, given: a.given }));
  return {
    title: msg.title?.[0] ?? null,
    authors,
    journal: msg['container-title']?.[0] ?? null,
    journal_abbrev: msg['short-container-title']?.[0] ?? null,
    year: yearOf(msg.published?.['date-parts']?.[0]?.[0], msg['published-print']?.['date-parts']?.[0]?.[0], msg.issued?.['date-parts']?.[0]?.[0], msg.created?.['date-time']),
    volume: msg.volume ?? null,
    issue: msg.issue ?? null,
    pages: msg.page ?? null,
    doi: msg.DOI ?? null,
    pmid: null,
    pmcid: null,
    type: msg.type ?? null,
    publisher_url: msg.URL ?? null,
    license: msg.license?.[0]?.URL ?? null
  };
}

function parseEuropePmc(hit) {
  if (!hit) return null;
  const authors = (hit.authorList?.author ?? []).map(a => ({
    family: a.lastName ?? a.fullName ?? '',
    given: a.initials ?? a.firstName ?? ''
  }));
  const authorsFromString = authors.length ? authors : (hit.authorString ?? '').split(',').map(s => ({ family: s.trim(), given: '' }));
  const ji = hit.journalInfo ?? {};
  return {
    title: hit.title ?? null,
    authors: authorsFromString,
    journal: ji.journal?.title ?? hit.journalTitle ?? null,
    journal_abbrev: ji.journal?.medlineAbbreviation ?? null,
    year: yearOf(hit.pubYear, ji.dateOfPublication, hit.firstPublicationDate),
    volume: ji.volume ?? hit.journalInfo?.volume ?? null,
    issue: ji.issue ?? null,
    pages: hit.pageInfo ?? null,
    doi: hit.doi ?? null,
    pmid: hit.pmid ? String(hit.pmid) : null,
    pmcid: hit.pmcid ?? null,
    is_open_access: hit.isOpenAccess === 'Y' || hit.inEPMC === 'Y' || undefined,
    license: hit.license ?? null,
    europe_pmc_url: hit.id ? `https://europepmc.org/article/${hit.source ?? 'MED'}/${hit.id}` : null
  };
}

function parseNcbi(payload, pmid) {
  const rec = payload?.result?.[pmid];
  if (!rec || rec.error) return null;
  const ids = rec.articleids ?? [];
  const doi = ids.find(i => i.idtype === 'doi')?.value ?? rec.elocationid?.match(/10\.\d{4,9}\/\S+/)?.[0] ?? null;
  return {
    title: rec.title ?? null,
    authors: (rec.authors ?? []).filter(a => a.authtype === 'Author').map(a => ({ family: a.name, given: '' })),
    journal: rec.fulljournalname ?? null,
    journal_abbrev: rec.source ?? null,
    year: yearOf(rec.pubdate, rec.sortpubdate),
    volume: rec.volume ?? null,
    issue: rec.issue ?? null,
    pages: rec.pages ?? null,
    doi,
    pmid: String(pmid),
    pmcid: ids.find(i => i.idtype === 'pmc')?.value ?? null,
    pubmed_url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`
  };
}

function mergeMetadata(parts) {
  const present = parts.filter(Boolean);
  if (!present.length) return null;
  const pick = key => present.map(p => p[key]).find(v => v !== null && v !== undefined && v !== '') ?? null;
  const authors = present.map(p => p.authors).find(a => Array.isArray(a) && a.length) ?? [];
  return {
    title: pick('title'),
    authors,
    journal: pick('journal'),
    journal_abbrev: pick('journal_abbrev'),
    year: pick('year'),
    volume: pick('volume'),
    issue: pick('issue'),
    pages: pick('pages'),
    doi: pick('doi'),
    pmid: pick('pmid'),
    pmcid: pick('pmcid'),
    type: pick('type'),
    license: pick('license'),
    is_open_access: pick('is_open_access'),
    urls: {
      doi: pick('publisher_url') ?? (pick('doi') ? `https://doi.org/${pick('doi')}` : null),
      pubmed: pick('pubmed_url') ?? (pick('pmid') ? `https://pubmed.ncbi.nlm.nih.gov/${pick('pmid')}/` : null),
      europe_pmc: pick('europe_pmc_url')
    }
  };
}

// ---- citation formatting -------------------------------------------------
const initials = given => String(given ?? '').split(/[\s.-]+/).filter(Boolean).map(s => `${s[0].toUpperCase()}.`).join('');

function vancouverAuthors(authors) {
  const list = authors.slice(0, 6).map(a => {
    const family = String(a.family ?? '').trim();
    const ini = initials(a.given).replaceAll('.', '');
    return `${family}${ini ? ` ${ini}` : ''}`;
  });
  if (authors.length > 6) list.push('et al');
  return list.join(', ');
}

function apaAuthors(authors) {
  const list = authors.slice(0, 20).map(a => `${a.family ?? ''}, ${initials(a.given)}`.trim());
  if (!list.length) return 'Unknown author';
  if (list.length === 1) return list[0];
  return `${list.slice(0, -1).join(', ')}, & ${list.at(-1)}`;
}

function gbtAuthors(authors) {
  const list = authors.slice(0, 3).map(a => `${String(a.family ?? '').toUpperCase()} ${initials(a.given).replaceAll('.', '')}`.trim());
  if (authors.length > 3) list.push('et al');
  return list.join(', ');
}

export function formatCitations(m) {
  const authorsV = vancouverAuthors(m.authors);
  const title = m.title ?? 'Untitled';
  const journal = m.journal_abbrev || m.journal || '';
  const volIssuePages = [m.volume, m.issue ? `(${m.issue})` : '', m.pages ? `:${m.pages}` : ''].join('').replace(/^:/, '');
  const doiSuffix = m.doi ? ` doi:${m.doi}.` : '';
  const pmidSuffix = m.pmid ? ` PMID: ${m.pmid}.` : '';

  return {
    vancouver: `${authorsV ? `${authorsV}. ` : ''}${title}. ${journal}${m.year ? `. ${m.year}` : ''}${volIssuePages ? `;${volIssuePages}` : ''}.${doiSuffix}${pmidSuffix}`.replace(/\s+/g, ' ').trim(),
    apa: `${apaAuthors(m.authors)} (${m.year ?? 'n.d.'}). ${title}. ${journal}${m.volume ? `, ${m.volume}` : ''}${m.issue ? `(${m.issue})` : ''}${m.pages ? `, ${m.pages}` : ''}.${m.doi ? ` https://doi.org/${m.doi}` : ''}`.replace(/\s+/g, ' ').trim(),
    gb_t_7714: `[1] ${gbtAuthors(m.authors)}. ${title}[J]. ${m.journal ?? journal}, ${m.year ?? ''}${m.volume ? `, ${m.volume}` : ''}${m.issue ? `(${m.issue})` : ''}${m.pages ? `: ${m.pages}` : ''}.${m.doi ? ` DOI:${m.doi}.` : ''}`.replace(/\s+/g, ' ').trim()
  };
}

async function safeFetch(url, deps) {
  try {
    return await fetchJson(url, { fetchImpl: deps.fetchImpl, timeoutMs: deps.timeoutMs, headers: deps.headers ?? {} });
  } catch (error) {
    deps.sources.push({ url: redactUrl(url), status: 'error', error: redactSecrets(String(error.message ?? error), deps.cfg) });
    return null;
  }
}

/**
 * @param {object} params
 * @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} [deps]
 */
export async function run(params, deps = {}) {
  const { identifier } = inputSchema.parse(params);
  const cfg = readByokConfig(deps.env ?? globalThis.process?.env ?? {});
  const normalized = normalizeIdentifier(identifier);
  const ctx = {
    fetchImpl: deps.fetchImpl ?? globalThis.fetch,
    timeoutMs: deps.timeoutMs ?? 15000,
    cfg,
    sources: []
  };
  const ok = url => ctx.sources.push({ url: redactUrl(url), status: 'ok' });
  const parts = [];

  if (normalized.type === 'doi') {
    const doi = normalized.value;
    const crossrefUrl = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
    const crossref = await safeFetch(crossrefUrl, { ...ctx, headers: crossrefHeaders(cfg) });
    if (crossref) { ok(crossrefUrl); parts.push(parseCrossref(crossref.message)); }

    const epmcUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`DOI:"${doi}"`)}&format=json&pageSize=1&resultType=core`;
    const epmc = await safeFetch(epmcUrl, ctx);
    if (epmc) { ok(epmcUrl); parts.push(parseEuropePmc(epmc.resultList?.result?.[0])); }
  } else {
    const pmid = normalized.value;
    const ncbiUrlValue = ncbiUrl(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${encodeURIComponent(pmid)}&retmode=json`, cfg);
    const ncbi = await safeFetch(ncbiUrlValue, ctx);
    if (ncbi) { ok(ncbiUrlValue); parts.push(parseNcbi(ncbi, pmid)); }

    const epmcUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(`EXT_ID:${pmid} AND SRC:MED`)}&format=json&pageSize=1&resultType=core`;
    const epmc = await safeFetch(epmcUrl, ctx);
    if (epmc) { ok(epmcUrl); parts.push(parseEuropePmc(epmc.resultList?.result?.[0])); }
  }

  const metadata = mergeMetadata(parts);
  if (!metadata || (!metadata.title && !metadata.doi && !metadata.pmid)) {
    throw new Error(`No bibliographic metadata found for ${normalized.type}=${normalized.value} (public APIs only)`);
  }
  if (!metadata.doi) metadata.doi = normalized.type === 'doi' ? normalized.value : null;
  if (!metadata.pmid) metadata.pmid = normalized.type === 'pmid' ? normalized.value : null;

  const citations = formatCitations(metadata);
  const deepLinks = [];
  if (metadata.doi) deepLinks.push(buildLink('jiyue://open/doi', { doi: metadata.doi }, ['doi']));
  if (metadata.pmid) deepLinks.push(buildLink('jiyue://open/pmid', { pmid: metadata.pmid }, ['pmid']));

  const data = {
    tool: name,
    query: { raw: identifier, type: normalized.type, value: normalized.value },
    metadata,
    citations,
    citation_note: 'Citations are generated from public metadata; verify author lists, abbreviations and punctuation against the target journal instructions.',
    sources_queried: ctx.sources,
    public_apis: [
      'https://api.crossref.org/',
      'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/',
      'https://www.ebi.ac.uk/europepmc/webservices/rest/'
    ],
    deep_links: deepLinks,
    byok: byokSummary(cfg),
    link: 'https://jikeyan.cn/tools/doi-pmid-lookup/',
    compliance: 'Metadata lookup only via legal public no-auth APIs. No full text retrieval, no paywall or publisher access-control circumvention, no JCR/impact factor/quartile claims, no Zotero or Clarivate affiliation.'
  };
  validateLink(data.link, 'https:');

  const markdown = [
    `# ${metadata.title ?? normalized.value}`,
    '',
    `- **Journal**: ${metadata.journal ?? 'n/a'} (${metadata.year ?? 'n/a'})${metadata.volume ? `; ${metadata.volume}${metadata.issue ? `(${metadata.issue})` : ''}${metadata.pages ? `:${metadata.pages}` : ''}` : ''}`,
    `- **Authors**: ${metadata.authors.length ? metadata.authors.map(a => `${a.family} ${a.given ?? ''}`.trim()).slice(0, 6).join(', ') : 'n/a'}${metadata.authors.length > 6 ? ' et al' : ''}`,
    `- **DOI**: ${metadata.doi ?? 'n/a'} · **PMID**: ${metadata.pmid ?? 'n/a'} · **PMCID**: ${metadata.pmcid ?? 'n/a'}`,
    `- **Sources**: ${ctx.sources.filter(s => s.status === 'ok').map(s => new URL(s.url).host).join(', ')}`,
    '',
    '**Vancouver**: ' + citations.vancouver,
    '',
    '**APA 7**: ' + citations.apa,
    '',
    '**GB/T 7714**: ' + citations.gb_t_7714,
    '',
    `Lookup tool: ${data.link}`,
    ...deepLinks.map(l => `Deep link: ${l.url}`),
    '',
    `_${data.compliance}_`
  ].join('\n');

  return { data, markdown };
}
