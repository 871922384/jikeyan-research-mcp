import test from 'node:test';
import assert from 'node:assert/strict';
import * as byok from '../../src/tools/get-academic-byok-status.js';
import * as multi from '../../src/tools/search-multi-source-literature.js';
import * as graph from '../../src/tools/explore-citation-graph.js';
import * as fulltext from '../../src/tools/read-oa-paper-fulltext-slice.js';
import * as lookup from '../../src/tools/lookup-doi-pmid.js';
import {
  byokFlags,
  ncbiUrl,
  openAlexUrl,
  readByokConfig,
  redactSecrets,
  redactUrl,
  unpaywallUrl
} from '../../src/lib/academic-byok.js';
import { EPMC_FIXTURE, MULTI_SOURCE_FIXTURES, NCBI_FIXTURE, OPENALEX_GRAPH_FIXTURES, makeFetchMock } from './helpers.js';

const jsonResponse = payload => ({ ok: true, status: 200, json: async () => payload });

const SECRETS = {
  OPENALEX_API_KEY: 'test-openalex-key-123',
  OPENALEX_MAILTO: 'lab-openalex@example.org',
  NCBI_API_KEY: 'test-ncbi-key-456',
  NCBI_EMAIL: 'lab-ncbi@example.org',
  SEMANTIC_SCHOLAR_API_KEY: 'test-s2-key-789',
  UNPAYWALL_EMAIL: 'lab-unpaywall@example.org',
  CROSSREF_MAILTO: 'lab-crossref@example.org'
};

const S2_FIXTURE = {
  data: [{
    title: 'Semantic Scholar TLDR paper',
    authors: [{ name: 'R. Patel' }],
    year: 2024,
    venue: 'The Lancet',
    externalIds: { DOI: '10.9999/s2-0001', PubMed: '39000001' },
    tldr: { text: 'Machine learning improves early sepsis detection.' },
    citationCount: 77,
    openAccessPdf: null
  }]
};

const UNPAYWALL_FIXTURE = {
  is_oa: true,
  oa_status: 'green',
  best_oa_location: {
    url_for_pdf: 'https://www.ebi.ac.uk/oa-copy.pdf',
    url: 'https://www.ebi.ac.uk/oa-landing',
    host_type: 'repository',
    license: 'cc-by'
  }
};

// ------------------------------------------------------- status tool ---
test('get_academic_byok_status: zero-auth default with an empty environment', async () => {
  const { data, markdown } = await byok.run({}, { env: {} });
  assert.equal(data.zero_auth_default, true);
  assert.equal(data.active_count, 0);
  assert.equal(data.rate_limit_tier.tier, 'zero_auth');
  assert.equal(Object.keys(data.channels).length, 8);
  assert.equal(data.total_channels, 8);
  assert.equal(data.academic_byok_channels, 7);
  assert.equal(data.jikeyan_tool_api_key, false);
  assert.equal(data.channels.jikeyan_tool_api_key.configured, false);
  for (const channel of Object.values(data.channels)) {
    assert.equal(typeof channel.configured, 'boolean');
    assert.equal(channel.configured, false);
    assert.match(channel.env_var, /^[A-Z_]+$/);
    assert.match(channel.registration_url, /^https:\/\//);
  }
  assert.match(markdown, /Academic BYOK status/);
  assert.match(markdown, /Optional channels active: \*\*0\/8\*\*/);
});

test('get_academic_byok_status: all channels active with zero raw values leaked', async () => {
  const { data, markdown } = await byok.run({ verbose: true }, { env: SECRETS });
  assert.equal(data.active_count, 7);
  assert.equal(data.rate_limit_tier.tier, 'byok_enhanced');
  assert.ok(Object.entries(data.channels).every(([key, channel]) => channel.configured === (key !== 'jikeyan_tool_api_key')));
  assert.equal(data.jikeyan_tool_api_key, false);
  const payload = `${JSON.stringify(data)}\n${markdown}`;
  for (const value of Object.values(SECRETS)) {
    assert.ok(!payload.includes(value), `secret leaked: ${value}`);
  }
});

test('get_academic_byok_status: verbose=false omits registration guidance but keeps flags', async () => {
  const { data } = await byok.run({ verbose: false }, { env: SECRETS });
  assert.equal(data.active_count, 7);
  assert.equal(data.channels.openalex_key.registration_url, undefined);
  assert.equal(data.channels.openalex_key.configured, true);
  assert.equal(data.channels.jikeyan_tool_api_key.registration_url, undefined);
  assert.equal(byok.inputSchema.safeParse({ verbose: 'yes' }).success, false);
});

test('get_academic_byok_status: hosted pilot key is reported as a boolean only', async () => {
  const hostedKey = 'hosted-status-key-5c8d2f';
  const { data, markdown } = await byok.run({ verbose: true }, { env: { ...SECRETS, JIKEYAN_TOOL_API_KEY: hostedKey } });
  assert.equal(data.jikeyan_tool_api_key, true);
  assert.equal(data.channels.jikeyan_tool_api_key.configured, true);
  assert.equal(data.channels.jikeyan_tool_api_key.env_var, 'JIKEYAN_TOOL_API_KEY');
  assert.equal(data.active_count, 8);
  assert.equal(data.hosted_tools.pilot, true);
  assert.equal(data.hosted_tools.free_alternative, 'verify_and_auto_cite');
  assert.equal(data.hosted_tools.tools.length, 4);
  const payload = `${JSON.stringify(data)}\n${markdown}`;
  assert.ok(!payload.includes(hostedKey), 'hosted key leaked');
  assert.match(markdown, /Hosted tool pilot key .*configured/);
});

// ------------------------------------------------ config + helpers ---
test('academic BYOK helpers attach credentials without re-encoding the query', () => {
  const cfg = readByokConfig(SECRETS);
  assert.deepEqual(byokFlags(cfg), {
    openalex_key: true, openalex_mailto: true, ncbi_key: true, ncbi_email: true,
    semantic_scholar_key: true, unpaywall_email: true, crossref_mailto: true
  });

  const oa = openAlexUrl('https://api.openalex.org/works?search=sepsis%20biomarkers', cfg);
  assert.ok(oa.includes('api_key=test-openalex-key-123'));
  assert.ok(oa.includes('mailto=lab-openalex%40example.org'));
  assert.ok(oa.includes('search=sepsis%20biomarkers'));

  const ncbi = ncbiUrl('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=1', cfg);
  assert.ok(ncbi.includes('api_key=test-ncbi-key-456'));
  assert.ok(ncbi.includes('email=lab-ncbi%40example.org'));

  assert.equal(unpaywallUrl('10.1136/bmj.n71', cfg), 'https://api.unpaywall.org/v2/10.1136%2Fbmj.n71?email=lab-unpaywall%40example.org');
  assert.equal(unpaywallUrl('10.1136/bmj.n71', readByokConfig({})), null);
});

test('redaction strips query credentials and free-text secrets', () => {
  const cfg = readByokConfig(SECRETS);
  const url = redactUrl('https://api.openalex.org/works?api_key=test-openalex-key-123&mailto=lab-openalex@example.org');
  assert.ok(!url.includes('test-openalex-key-123'));
  assert.ok(!url.includes('lab-openalex@example.org'));
  assert.ok(url.includes('api_key=REDACTED'));

  const message = redactSecrets('failed: test-openalex-key-123 / lab-ncbi@example.org', cfg);
  assert.equal(message, 'failed: [redacted] / [redacted]');
  assert.equal(redactSecrets('clean message', readByokConfig({})), 'clean message');
});

// ------------------------------------- multi-source BYOK propagation ---
test('search_multi_source_literature: keys, headers, Semantic Scholar and Unpaywall are applied', async () => {
  const urls = [];
  const headers = [];
  const fetchImpl = async (url, options = {}) => {
    const u = String(url);
    urls.push(u);
    headers.push({ url: u, headers: options.headers ?? {} });
    if (u.includes('api.semanticscholar.org')) return jsonResponse(S2_FIXTURE);
    if (u.includes('api.unpaywall.org')) return jsonResponse(UNPAYWALL_FIXTURE);
    if (u.includes('SRC%3APPR') || u.includes('SRC:PPR')) return jsonResponse({ resultList: { result: [] } });
    if (u.includes('europepmc')) return jsonResponse(MULTI_SOURCE_FIXTURES.europe_pmc);
    if (u.includes('api.openalex.org')) return jsonResponse(MULTI_SOURCE_FIXTURES.openalex);
    if (u.includes('api.crossref.org')) return jsonResponse(MULTI_SOURCE_FIXTURES.crossref);
    throw new Error(`unexpected ${url}`);
  };

  const { data } = await multi.run({ query: 'sepsis biomarkers', limit: 10 }, { fetchImpl, env: SECRETS });

  const openalexReq = urls.find(u => u.includes('api.openalex.org'));
  assert.ok(openalexReq.includes('api_key=test-openalex-key-123'));
  assert.ok(openalexReq.includes('mailto=lab-openalex%40example.org'));

  const crossrefReq = headers.find(h => h.url.includes('api.crossref.org'));
  assert.match(crossrefReq.headers['User-Agent'], /JikeyanResearchMCP\/2\.3\.0 \(mailto:lab-crossref@example\.org\)/);

  const s2Req = headers.find(h => h.url.includes('api.semanticscholar.org'));
  assert.equal(s2Req.headers['x-api-key'], 'test-s2-key-789');
  assert.ok(s2Req.url.includes('fields='));
  assert.ok(s2Req.url.includes('tldr'));

  const s2Result = data.results.find(r => r.title === 'Semantic Scholar TLDR paper');
  assert.equal(s2Result.tldr, 'Machine learning improves early sepsis detection.');
  assert.equal(s2Result.cited_by_count, 77);
  assert.deepEqual(s2Result.sources, ['semantic_scholar']);

  assert.equal(data.sources_queried.length, 5);
  assert.ok(data.sources_queried.some(s => s.source === 'semantic_scholar' && s.status === 'ok'));
  assert.match(data.optional_enrichments.semantic_scholar, /active/);
  assert.match(data.optional_enrichments.unpaywall_oa_links, /active/);

  const enriched = data.results.find(r => r.doi === '10.1136/bmjopen-2022-000002');
  assert.equal(enriched.oa_url, 'https://www.ebi.ac.uk/oa-copy.pdf');

  const payload = JSON.stringify(data);
  for (const value of Object.values(SECRETS)) assert.ok(!payload.includes(value), `secret leaked: ${value}`);
});

test('search_multi_source_literature: optional sources stay inactive under an empty environment', async () => {
  const urls = [];
  const fetchImpl = async url => {
    const u = String(url);
    urls.push(u);
    if (u.includes('SRC%3APPR') || u.includes('SRC:PPR')) return jsonResponse({ resultList: { result: [] } });
    if (u.includes('europepmc')) return jsonResponse(MULTI_SOURCE_FIXTURES.europe_pmc);
    if (u.includes('api.openalex.org')) return jsonResponse(MULTI_SOURCE_FIXTURES.openalex);
    return jsonResponse(MULTI_SOURCE_FIXTURES.crossref);
  };
  const { data } = await multi.run({ query: 'sepsis biomarkers' }, { fetchImpl, env: {} });
  assert.equal(data.sources_queried.length, 4);
  assert.ok(!urls.some(u => u.includes('api.semanticscholar.org')));
  assert.ok(!urls.some(u => u.includes('api.unpaywall.org')));
  assert.ok(!urls.some(u => u.includes('api_key=')));
  assert.equal(data.byok.active_count, 0);
  assert.match(data.optional_enrichments.semantic_scholar, /inactive/);
});

test('search_multi_source_literature: upstream errors never echo a configured key', async () => {
  const fetchImpl = async url => {
    const u = String(url);
    if (u.includes('api.openalex.org')) throw new Error(`HTTP 403 for ${url}`);
    if (u.includes('SRC%3APPR') || u.includes('SRC:PPR')) return jsonResponse({ resultList: { result: [] } });
    if (u.includes('europepmc')) return jsonResponse(MULTI_SOURCE_FIXTURES.europe_pmc);
    return jsonResponse(MULTI_SOURCE_FIXTURES.crossref);
  };
  const { data } = await multi.run({ query: 'sepsis biomarkers' }, { fetchImpl, env: SECRETS });
  const openalex = data.sources_queried.find(s => s.source === 'openalex');
  assert.equal(openalex.status, 'error');
  assert.ok(!openalex.error.includes('test-openalex-key-123'));
  assert.ok(!openalex.error.includes('lab-openalex@example.org'));
  assert.ok(!JSON.stringify(data).includes('test-openalex-key-123'));
});

// --------------------------------------------- citation-graph enrichment ---
test('explore_citation_graph: Semantic Scholar enrichment uses x-api-key and degrades safely', async () => {
  const headers = [];
  const fetchImpl = async (url, options = {}) => {
    const u = String(url);
    headers.push({ url: u, headers: options.headers ?? {} });
    if (u.includes('api.semanticscholar.org')) return jsonResponse({ tldr: { text: 'Short summary.' }, citationCount: 99, influentialCitationCount: 11 });
    if (u.includes('/works/doi:')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.focal);
    if (u.includes('cites%3A') || u.includes('cites:')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.cited_by);
    if (u.includes('W201') || u.includes('W202')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.references);
    throw new Error(`unexpected ${url}`);
  };
  const { data } = await graph.run({ identifier: '10.1186/s13054-023-00001-1' }, { fetchImpl, env: SECRETS });
  assert.equal(data.semantic_scholar.status, 'ok');
  assert.equal(data.semantic_scholar.tldr, 'Short summary.');
  assert.equal(data.semantic_scholar.citation_count, 99);
  const openalexReq = headers.find(h => h.url.includes('api.openalex.org'));
  assert.ok(openalexReq.url.includes('api_key=test-openalex-key-123'));
  const s2Req = headers.find(h => h.url.includes('api.semanticscholar.org'));
  assert.equal(s2Req.headers['x-api-key'], 'test-s2-key-789');

  const failing = await graph.run({ identifier: '10.1186/s13054-023-00001-1' }, {
    env: SECRETS,
    fetchImpl: async url => {
      if (String(url).includes('api.semanticscholar.org')) throw new Error(`boom ${url}`);
      return jsonResponse(OPENALEX_GRAPH_FIXTURES.focal);
    }
  });
  assert.equal(failing.data.semantic_scholar.status, 'error');
  assert.ok(!failing.data.semantic_scholar.error.includes('test-s2-key-789'));
});

test('explore_citation_graph: without a Semantic Scholar key the enrichment is skipped, not an error', async () => {
  const { data } = await graph.run(
    { identifier: '10.1186/s13054-023-00001-1', direction: 'references' },
    {
      env: {},
      fetchImpl: async url => {
        const u = String(url);
        if (u.includes('/works/doi:')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.focal);
        return jsonResponse(OPENALEX_GRAPH_FIXTURES.references);
      }
    }
  );
  assert.equal(data.semantic_scholar.enabled, false);
  assert.equal(data.semantic_scholar.status, 'skipped');
  assert.equal(data.byok.active_count, 0);
});

// ----------------------------------------------- Unpaywall full-text fallback ---
test('read_oa_paper_fulltext_slice: Unpaywall resolves a legal OA copy when JATS XML is absent', async () => {
  const urls = [];
  const fetchImpl = async url => {
    const u = String(url);
    urls.push(u);
    if (u.includes('api.unpaywall.org')) return jsonResponse(UNPAYWALL_FIXTURE);
    if (u.includes('fullTextXML')) throw new Error('HTTP 404');
    return jsonResponse({
      resultList: {
        result: [{
          title: 'No PMC paper', doi: '10.1136/bmj.n71', pmid: '33687921', pmcid: 'PMC1234567', isOpenAccess: 'Y'
        }]
      }
    });
  };
  const { data, markdown } = await fulltext.run({ identifier: '10.1136/bmj.n71' }, { fetchImpl, env: SECRETS });
  assert.equal(data.available, false);
  assert.equal(data.unpaywall.oa_status, 'green');
  assert.equal(data.unpaywall.pdf_url, 'https://www.ebi.ac.uk/oa-copy.pdf');
  assert.equal(data.legal_links.unpaywall_pdf, 'https://www.ebi.ac.uk/oa-copy.pdf');
  assert.match(data.reason, /Unpaywall reports a legal open-access copy/);
  assert.match(markdown, /Unpaywall legal OA PDF/);
  const unpaywallReq = urls.find(u => u.includes('api.unpaywall.org'));
  assert.ok(unpaywallReq.includes('email=lab-unpaywall%40example.org'));
  assert.ok(!JSON.stringify(data).includes('lab-unpaywall@example.org'));
});

test('read_oa_paper_fulltext_slice: no Unpaywall call without UNPAYWALL_EMAIL', async () => {
  const urls = [];
  const fetchImpl = async url => {
    urls.push(String(url));
    throw new Error('HTTP 404');
  };
  const { data } = await fulltext.run({ identifier: '10.1136/bmj.n71' }, { fetchImpl, env: {} });
  assert.equal(data.available, false);
  assert.equal(data.unpaywall, null);
  assert.ok(!urls.some(u => u.includes('api.unpaywall.org')));
});

// ------------------------------------------------------ NCBI key propagation ---
test('lookup_doi_pmid: NCBI key and contact e-mail reach E-utilities and stay redacted in sources', async () => {
  const seen = [];
  const fetchImpl = async url => {
    seen.push(String(url));
    if (String(url).includes('eutils')) return jsonResponse(NCBI_FIXTURE);
    return jsonResponse(EPMC_FIXTURE);
  };
  const { data } = await lookup.run({ identifier: '33687921' }, { fetchImpl, env: SECRETS });
  const ncbiReq = seen.find(u => u.includes('eutils'));
  assert.ok(ncbiReq.includes('api_key=test-ncbi-key-456'));
  assert.ok(ncbiReq.includes('email=lab-ncbi%40example.org'));
  const reported = data.sources_queried.find(s => s.url.includes('eutils')).url;
  assert.ok(!reported.includes('test-ncbi-key-456'));
  assert.ok(reported.includes('api_key=REDACTED'));
  assert.ok(!JSON.stringify(data).includes('lab-ncbi@example.org'));
});

test('lookup_doi_pmid: Crossref polite-pool User-Agent is applied only when CROSSREF_MAILTO is set', async () => {
  const uas = [];
  const fetchImpl = async (url, options = {}) => {
    uas.push(options.headers?.['User-Agent'] ?? null);
    if (String(url).includes('crossref')) return jsonResponse({ message: { title: ['X'], DOI: '10.1136/bmj.n71' } });
    return jsonResponse(EPMC_FIXTURE);
  };
  await lookup.run({ identifier: '10.1136/bmj.n71' }, { fetchImpl, env: SECRETS });
  assert.match(uas.find(Boolean), /JikeyanResearchMCP\/2\.3\.0 \(mailto:lab-crossref@example\.org\)/);

  const baseUas = [];
  await lookup.run({ identifier: '10.1136/bmj.n71' }, {
    env: {},
    fetchImpl: async (url, options = {}) => {
      baseUas.push(options.headers?.['User-Agent'] ?? null);
      if (String(url).includes('crossref')) return jsonResponse({ message: { title: ['X'], DOI: '10.1136/bmj.n71' } });
      return jsonResponse(EPMC_FIXTURE);
    }
  });
  assert.match(baseUas.filter(Boolean)[0], /jikeyan-research-mcp/i);
});
