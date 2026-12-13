import { z } from 'zod';
import { fetchJson, fetchText } from '../lib/http.js';
import { normalizeDoi, normalizePmcid, normalizePmid } from '../lib/literature.js';
import { byokSummary, readByokConfig, unpaywallUrl } from '../lib/academic-byok.js';

export const name = 'read_oa_paper_fulltext_slice';
export const title = 'Legal open-access full-text section slicer';
export const description = 'Resolve the legal open-access full text of a paper from the Europe PMC open-access subset (PMCID, PMID or DOI accepted) and return a clean, readable slice instead of raw XML. The Europe PMC fullTextXML endpoint is parsed into a structured document (title, abstract, ordered body sections with heading, character count and index) and then paginated with either a section filter or offset plus max_chars (default 6000, maximum 20000), always reporting has_more and next_offset so an AI agent can read long papers without overflowing its context window. If no open-access full-text XML exists, the tool returns a non-error response with the bibliographic metadata and the legal publisher and DOI links rather than attempting any paywall bypass. When the optional UNPAYWALL_EMAIL environment variable is set, a missing JATS XML falls back to a Unpaywall v2 lookup that reports the legal open-access PDF or landing page for the DOI; without it the tool stays fully zero-auth. Open-access full text only: no subscription content, no publisher access-control circumvention and no full-text redistribution beyond what the open licence permits. A fetch implementation can be injected for fully offline unit tests.';

const MAX_CHARS = 20000;

export const inputSchema = z.object({
  identifier: z.string().min(3).max(300).describe('A PMCID (PMC1234567), a numeric PMID, a DOI (10.xxxx/...), or a corresponding europepmc.org / doi.org URL.'),
  section: z.string().min(2).max(120).optional().describe('Case-insensitive section heading filter, e.g. Methods, Results or Discussion.'),
  offset: z.number().int().min(0).max(5_000_000).default(0).describe('Character offset within the selected text (0-based).'),
  max_chars: z.number().int().min(500).max(MAX_CHARS).default(6000).describe('Maximum characters to return per call (500-20000).')
}).strict();

export function parseIdentifier(raw) {
  const value = String(raw ?? '').trim();
  if (/^PMC\d+$/i.test(value)) return { type: 'pmcid', value: value.toUpperCase() };
  if (/^\d{1,12}$/.test(value)) return { type: 'pmid', value };
  const doi = normalizeDoi(value);
  if (doi && /^10\.\d{4,9}\/\S+$/.test(doi)) return { type: 'doi', value: doi };
  const pmcMatch = /(PMC\d+)/i.exec(value);
  if (pmcMatch) return { type: 'pmcid', value: pmcMatch[1].toUpperCase() };
  throw new Error('Identifier must be a PMCID (PMC...), a numeric PMID or a DOI (10.xxxx/...)');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeXmlEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, key) => ENTITIES[key.toLowerCase()] ?? match);
}

export function xmlText(fragment) {
  if (!fragment) return '';
  return decodeXmlEntities(
    String(fragment)
      .replace(/<\?[\s\S]*?\?>/g, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}

const firstTag = (xml, tag) => {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  return match ? match[1] : null;
};

/**
 * Parse an Europe PMC JATS fullTextXML document into ordered sections.
 * Pure and deterministic so fixtures drive the unit tests.
 */
export function parseFullTextXml(xml) {
  const source = String(xml ?? '');
  const title = xmlText(firstTag(source, 'article-title')) || xmlText(firstTag(source, 'title'));
  const abstract = xmlText(firstTag(source, 'abstract'));
  const body = firstTag(source, 'body') ?? '';

  const sections = [];
  if (body) {
    const starts = [...body.matchAll(/<sec\b[^>]*>/g)];
    const preamble = xmlText(body.slice(0, starts.length ? starts[0].index : body.length));
    if (preamble) sections.push({ heading: 'Body', text: preamble });
    for (let i = 0; i < starts.length; i++) {
      const start = starts[i].index + starts[i][0].length;
      const end = i + 1 < starts.length ? starts[i + 1].index : body.length;
      const chunk = body.slice(start, end);
      const heading = xmlText(firstTag(chunk, 'title')) || `Section ${i + 1}`;
      const content = xmlText(chunk.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, ' '));
      if (content) sections.push({ heading, text: content });
    }
  }

  return { title, abstract, sections };
}

const countSections = sections => sections.map((s, index) => ({
  index,
  heading: s.heading,
  chars: s.text.length
}));

function selectText(document, section) {
  const pool = [document.title ? { heading: 'Title', text: document.title } : null, document.abstract ? { heading: 'Abstract', text: document.abstract } : null]
    .filter(Boolean)
    .concat(document.sections);
  if (!section) {
    return {
      section_used: null,
      section_found: null,
      text: pool.map(s => `${s.heading}\n${s.text}`).join('\n\n')
    };
  }
  const needle = section.trim().toLowerCase();
  const hit = pool.find(s => s.heading.toLowerCase().includes(needle));
  return hit
    ? { section_used: hit.heading, section_found: true, text: hit.text }
    : { section_used: null, section_found: false, text: pool.map(s => `${s.heading}\n${s.text}`).join('\n\n') };
}

function sliceText(text, offset, maxChars) {
  const start = Math.min(offset, text.length);
  let end = Math.min(start + maxChars, text.length);
  if (end < text.length) {
    const boundary = text.lastIndexOf(' ', end);
    if (boundary > start + Math.floor(maxChars * 0.6)) end = boundary;
  }
  return {
    text: text.slice(start, end).trim(),
    returned_chars: end - start,
    has_more: end < text.length,
    next_offset: end < text.length ? end : null
  };
}

const metadataOf = hit => hit ? {
  title: hit.title ?? null,
  journal: hit.journalInfo?.journal?.title ?? null,
  year: Number(hit.pubYear) || null,
  doi: normalizeDoi(hit.doi),
  pmid: normalizePmid(hit.pmid),
  pmcid: normalizePmcid(hit.pmcid),
  license: hit.license ?? null,
  is_open_access: hit.isOpenAccess === 'Y'
} : null;

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} deps */
export async function run(params, deps = {}) {
  const { identifier, section, offset, max_chars } = inputSchema.parse(params);
  const id = parseIdentifier(identifier);
  const cfg = readByokConfig(deps.env ?? globalThis.process?.env ?? {});
  const ctx = { fetchImpl: deps.fetchImpl ?? globalThis.fetch, timeoutMs: deps.timeoutMs ?? 15000 };
  const searchQuery = id.type === 'pmcid'
    ? `PMCID:${id.value}`
    : id.type === 'pmid'
      ? `EXT_ID:${id.value} AND SRC:MED`
      : `DOI:"${id.value}"`;
  const searchUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(searchQuery)}&format=json&pageSize=1&resultType=core`;

  let hit = null;
  try {
    const payload = await fetchJson(searchUrl, ctx);
    hit = payload?.resultList?.result?.[0] ?? null;
  } catch {
    hit = null;
  }

  const metadata = metadataOf(hit);
  const pmcid = id.type === 'pmcid' ? id.value : metadata?.pmcid ?? null;
  const doi = id.type === 'doi' ? id.value : metadata?.doi ?? null;
  const pmid = id.type === 'pmid' ? id.value : metadata?.pmid ?? null;

  const resolveUnpaywall = async () => {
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
  };

  const unavailable = async (reason) => {
    const unpaywall = await resolveUnpaywall();
    const resolvedReason = unpaywall
      ? `${reason} Unpaywall reports a legal open-access copy (${unpaywall.oa_status ?? 'oa'}), linked below.`
      : reason;
    const data = {
      tool: name,
      available: false,
      query: { raw: identifier, type: id.type, value: id.value },
      resolved: { pmcid, pmid, doi },
      metadata,
      reason: resolvedReason,
      unpaywall,
      legal_links: {
        doi: doi ? `https://doi.org/${doi}` : null,
        europe_pmc: pmid ? `https://europepmc.org/article/MED/${pmid}` : null,
        unpaywall_pdf: unpaywall?.pdf_url ?? null,
        unpaywall_landing_page: unpaywall?.landing_page_url ?? null
      },
      byok: byokSummary(cfg),
      compliance: 'Legal open-access full text only. No paywall, subscription or publisher access-control bypass is attempted; when no open-access XML exists the reader links to the DOI, the publisher landing page and any legal Unpaywall open-access copy instead.'
    };
    return {
      data,
      markdown: [
        `# Open-access full text unavailable${metadata?.title ? `: ${metadata.title}` : ''}`,
        '',
        `- ${resolvedReason}`,
        `- DOI: ${doi ?? 'n/a'} · PMID: ${pmid ?? 'n/a'} · PMCID: ${pmcid ?? 'n/a'}`,
        ...(doi ? [`- Legal publisher/DOI link: https://doi.org/${doi}`] : []),
        ...(unpaywall?.pdf_url ? [`- Unpaywall legal OA PDF: ${unpaywall.pdf_url}`] : []),
        ...(unpaywall?.landing_page_url ? [`- Unpaywall OA landing page: ${unpaywall.landing_page_url}`] : []),
        '',
        `_${data.compliance}_`
      ].join('\n')
    };
  };

  if (!pmcid) return unavailable('No PMCID was found for this record, so no Europe PMC open-access full-text XML is available.');

  const xmlUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/${pmcid}/fullTextXML`;
  let xml = null;
  try {
    xml = await fetchText(xmlUrl, ctx);
  } catch {
    xml = null;
  }
  if (!xml || !String(xml).trim()) return unavailable(`Europe PMC has no open-access full-text XML for ${pmcid}.`);

  const document = parseFullTextXml(xml);
  if (!document.sections.length && !document.abstract) return unavailable(`The ${pmcid} full-text XML contained no readable body sections.`);

  const selected = selectText(document, section);
  const sliced = sliceText(selected.text, offset, max_chars);
  const sections = countSections(document.sections);
  const totalChars = selected.text.length;

  const data = {
    tool: name,
    available: true,
    query: { raw: identifier, type: id.type, value: id.value },
    resolved: { pmcid, pmid, doi },
    metadata,
    document: {
      title: document.title || metadata?.title || null,
      abstract: document.abstract || null,
      abstract_chars: (document.abstract || '').length,
      section_count: sections.length,
      sections,
      total_chars: totalChars
    },
    slice: {
      section_requested: section ?? null,
      section_used: selected.section_used,
      section_found: selected.section_found,
      offset,
      max_chars,
      returned_chars: sliced.returned_chars,
      has_more: sliced.has_more,
      next_offset: sliced.next_offset,
      text: sliced.text
    },
    source: { api: 'Europe PMC open-access full-text XML', url: xmlUrl, pmcid },
    byok: byokSummary(cfg),
    compliance: 'Legal open-access full text only, read from the Europe PMC open-access subset. No paywall, subscription or publisher access-control circumvention; respect the article licence when reusing text.'
  };

  const markdown = [
    `# ${data.document.title ?? pmcid}`,
    '',
    `- **Source**: Europe PMC open-access XML (${pmcid}) · sections: ${sections.length} · ${totalChars} chars`,
    selected.section_found === false
      ? `- Section "${section}" not found; returning the full document instead. Available: ${['Abstract', ...sections.map(s => s.heading)].join(' · ')}`
      : `- Section: ${selected.section_used ?? 'whole document'} · offset ${offset} · returned ${sliced.returned_chars}/${max_chars} chars${sliced.has_more ? ` · next_offset ${sliced.next_offset}` : ' · end of text'}`,
    '',
    sliced.text || '_Empty slice._',
    '',
    `_${data.compliance}_`
  ].join('\n');

  return { data, markdown };
}
