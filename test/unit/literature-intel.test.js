import test from 'node:test';
import assert from 'node:assert/strict';
import * as multi from '../../src/tools/search-multi-source-literature.js';
import * as fulltext from '../../src/tools/read-oa-paper-fulltext-slice.js';
import * as graph from '../../src/tools/explore-citation-graph.js';
import * as verify from '../../src/tools/verify-and-auto-cite.js';
import * as ctgov from '../../src/tools/search-clinical-trials-gov.js';
import {
  CROSSREF_FIXTURE,
  CTGOV_SECOND_STUDY,
  CTGOV_STUDY,
  EPMC_FIXTURE,
  FULLTEXT_SEARCH_FIXTURE,
  FULLTEXT_XML,
  MULTI_SOURCE_FIXTURES,
  OPENALEX_GRAPH_FIXTURES
} from './helpers.js';

const jsonResponse = payload => ({ ok: true, status: 200, json: async () => payload });
const textResponse = body => ({ ok: true, status: 200, text: async () => body });

// ----------------------------------------- search_multi_source_literature ---
test('search_multi_source_literature: four sources, DOI deduplication and merged provenance', async () => {
  const fetchImpl = async url => {
    const u = String(url);
    if (u.includes('SRC%3APPR') || u.includes('SRC:PPR')) return jsonResponse(MULTI_SOURCE_FIXTURES.preprint);
    if (u.includes('europepmc')) return jsonResponse(MULTI_SOURCE_FIXTURES.europe_pmc);
    if (u.includes('api.openalex.org')) return jsonResponse(MULTI_SOURCE_FIXTURES.openalex);
    if (u.includes('api.crossref.org')) return jsonResponse(MULTI_SOURCE_FIXTURES.crossref);
    throw new Error(`unexpected ${url}`);
  };

  const { data, markdown } = await multi.run({ query: 'sepsis biomarkers', limit: 10 }, { fetchImpl });
  assert.equal(data.sources_queried.length, 4);
  assert.ok(data.sources_queried.every(s => s.status === 'ok'));
  assert.equal(data.deduplicated_count, 4);
  assert.equal(data.result_count, 4);
  assert.deepEqual(data.results.map(r => r.title), [
    'Machine learning for early warning scores',
    'Open access biomarkers in sepsis',
    'Sepsis bundle compliance and outcomes',
    'Biomarker trajectories in sepsis: a preprint'
  ]);

  const sepsis = data.results.find(r => r.title === 'Open access biomarkers in sepsis');
  assert.deepEqual([...sepsis.sources].sort(), ['crossref', 'europe_pmc', 'openalex']);
  assert.equal(sepsis.cited_by_count, 55);
  assert.equal(sepsis.doi, '10.1186/s13054-023-00001-1');
  assert.equal(sepsis.pmid, '37000001');
  assert.equal(sepsis.pmcid, 'PMC9000001');
  assert.ok(sepsis.oa_url.includes('PMC9000001'));
  assert.equal(sepsis.is_preprint, false);

  const preprint = data.results.find(r => r.is_preprint);
  assert.ok(preprint);
  assert.deepEqual(preprint.sources, ['biorxiv_medrxiv']);
  assert.equal(preprint.doi, '10.1101/2024.01.01.000001');
  assert.match(markdown, /Multi-source literature/);
  assert.match(data.compliance, /No paywall or publisher access-control circumvention/);
});

test('search_multi_source_literature: year, OA and study-design filters reach every query', async () => {
  const urls = [];
  const fetchImpl = async url => {
    urls.push(decodeURIComponent(String(url)));
    const u = String(url);
    if (u.includes('SRC%3APPR')) return jsonResponse({ resultList: { result: [] } });
    if (u.includes('europepmc')) return jsonResponse(MULTI_SOURCE_FIXTURES.europe_pmc);
    if (u.includes('api.openalex.org')) return jsonResponse({ results: [] });
    return jsonResponse({ message: { items: [] } });
  };

  await multi.run({ query: 'sepsis', year_from: 2020, year_to: 2024, oa_only: true, study_design: 'rct' }, { fetchImpl });
  const epmc = urls.find(u => u.includes('europepmc/webservices/rest/search') && !u.includes('SRC:PPR'));
  assert.ok(epmc.includes('PUB_YEAR:[2020 TO 2024]'));
  assert.ok(epmc.includes('OPEN_ACCESS:Y'));
  assert.ok(epmc.includes('PUB_TYPE:"Randomized Controlled Trial"'));
  const openalex = urls.find(u => u.includes('api.openalex.org'));
  assert.ok(openalex.includes('from_publication_date:2020-01-01'));
  assert.ok(openalex.includes('is_oa:true'));
  assert.ok(openalex.includes('randomized controlled trial'));
  const crossref = urls.find(u => u.includes('api.crossref.org'));
  assert.ok(crossref.includes('from-pub-date:2020-01-01'));
  assert.ok(crossref.includes('has-license:true'));
});

test('search_multi_source_literature: one failing source degrades gracefully', async () => {
  const fetchImpl = async url => {
    const u = String(url);
    if (u.includes('api.crossref.org')) throw new Error('crossref offline');
    if (u.includes('SRC%3APPR')) return jsonResponse({ resultList: { result: [] } });
    if (u.includes('europepmc')) return jsonResponse(MULTI_SOURCE_FIXTURES.europe_pmc);
    return jsonResponse(MULTI_SOURCE_FIXTURES.openalex);
  };
  const { data } = await multi.run({ query: 'sepsis', limit: 5 }, { fetchImpl });
  const crossref = data.sources_queried.find(s => s.source === 'crossref');
  assert.equal(crossref.status, 'error');
  assert.match(crossref.error, /crossref offline/);
  assert.ok(data.result_count > 0);
  assert.equal(data.results[0].title, 'Machine learning for early warning scores');
});

test('search_multi_source_literature: schema bounds and year order', async () => {
  assert.equal(multi.inputSchema.safeParse({ query: 'x' }).success, false);
  assert.equal(multi.inputSchema.safeParse({ query: 'sepsis', limit: 26 }).success, false);
  assert.equal(multi.inputSchema.safeParse({ query: 'sepsis', study_design: 'case_report' }).success, false);
  assert.equal(multi.inputSchema.parse({ query: 'sepsis' }).limit, 10);
  await assert.rejects(multi.run({ query: 'sepsis', year_from: 2024, year_to: 2020 }), /year_from must be <= year_to/);
});

// ------------------------------------- read_oa_paper_fulltext_slice ---
const fulltextFetch = ({ xml = FULLTEXT_XML, search = FULLTEXT_SEARCH_FIXTURE, failXml = false } = {}) => async url => {
  const u = String(url);
  if (u.includes('fullTextXML')) {
    if (failXml) throw new Error('HTTP 404 from www.ebi.ac.uk');
    return textResponse(xml);
  }
  return jsonResponse(search);
};

test('read_oa_paper_fulltext_slice: XML sections, section filter and pagination', async () => {
  const { data, markdown } = await fulltext.run(
    { identifier: 'PMC9000001', section: 'Methods', max_chars: 500 },
    { fetchImpl: fulltextFetch() }
  );
  assert.equal(data.available, true);
  assert.equal(data.document.title, 'Sepsis biomarkers & outcomes');
  assert.match(data.document.abstract, /Background: sepsis is common\. Methods: we measured biomarkers\./);
  assert.deepEqual(data.document.sections.map(s => s.heading), ['Introduction', 'Methods', 'Statistical analysis', 'Results', 'Discussion']);
  assert.equal(data.document.section_count, 5);
  assert.ok(data.document.sections.every(s => s.chars > 0 && s.index >= 0));
  assert.equal(data.slice.section_used, 'Methods');
  assert.equal(data.slice.section_found, true);
  assert.equal(data.slice.offset, 0);
  assert.ok(data.slice.returned_chars <= 500);
  assert.equal(data.slice.has_more, true);
  assert.equal(data.slice.next_offset, data.slice.returned_chars);
  assert.match(data.slice.text, /enrolled adults with suspected sepsis/);
  assert.match(markdown, /Europe PMC open-access XML/);

  const next = await fulltext.run(
    { identifier: 'PMC9000001', section: 'Methods', offset: data.slice.next_offset, max_chars: 20000 },
    { fetchImpl: fulltextFetch() }
  );
  assert.equal(next.data.slice.has_more, false);
  assert.equal(next.data.slice.next_offset, null);
  assert.equal(data.slice.returned_chars + next.data.slice.returned_chars, next.data.document.total_chars);
  assert.ok(!next.data.slice.text.startsWith(data.slice.text.slice(-20)));
});

test('read_oa_paper_fulltext_slice: unknown section falls back with a clear flag', async () => {
  const { data } = await fulltext.run({ identifier: '37000001', section: 'Appendix' }, { fetchImpl: fulltextFetch() });
  assert.equal(data.available, true);
  assert.equal(data.slice.section_found, false);
  assert.equal(data.slice.section_used, null);
  assert.ok(data.slice.text.includes('Introduction'));
  assert.equal(data.document.abstract_chars > 0, true);
});

test('read_oa_paper_fulltext_slice: no PMCID and missing XML return a non-error legal response', async () => {
  const noPmc = await fulltext.run(
    { identifier: '10.1136/bmj.n71' },
    { fetchImpl: fulltextFetch({ search: { resultList: { result: [{ title: 'No PMC paper', doi: '10.1136/bmj.n71', pmid: '1', pmcid: null }] } } }) }
  );
  assert.equal(noPmc.data.available, false);
  assert.match(noPmc.data.reason, /No PMCID/);
  assert.equal(noPmc.data.legal_links.doi, 'https://doi.org/10.1136/bmj.n71');
  assert.match(noPmc.markdown, /unavailable/i);

  const missing = await fulltext.run({ identifier: 'PMC9000001' }, { fetchImpl: fulltextFetch({ failXml: true }) });
  assert.equal(missing.data.available, false);
  assert.match(missing.data.reason, /no open-access full-text XML/i);
});

test('read_oa_paper_fulltext_slice: identifier parsing and XML parser', () => {
  assert.deepEqual(fulltext.parseIdentifier('PMC9000001'), { type: 'pmcid', value: 'PMC9000001' });
  assert.deepEqual(fulltext.parseIdentifier('37000001'), { type: 'pmid', value: '37000001' });
  assert.deepEqual(fulltext.parseIdentifier('https://doi.org/10.1186/s13054-023-00001-1'), { type: 'doi', value: '10.1186/s13054-023-00001-1' });
  assert.throws(() => fulltext.parseIdentifier('not-an-id'), /Identifier must be/);

  const doc = fulltext.parseFullTextXml(FULLTEXT_XML);
  assert.equal(doc.title, 'Sepsis biomarkers & outcomes');
  assert.deepEqual(doc.sections.map(s => s.heading), ['Introduction', 'Methods', 'Statistical analysis', 'Results', 'Discussion']);
  assert.ok(doc.sections.find(s => s.heading === 'Methods').text.length > 800);
  assert.throws(() => fulltext.inputSchema.parse({ identifier: 'PMC1', max_chars: 50000 }), /less than or equal to 20000|Invalid/);
});

// --------------------------------------------- explore_citation_graph ---
test('explore_citation_graph: focal metadata, counts by year, references and cited_by', async () => {
  const urls = [];
  const fetchImpl = async url => {
    const u = String(url);
    urls.push(u);
    if (u.includes('/works/doi:')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.focal);
    if (u.includes('cites%3A') || u.includes('cites:')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.cited_by);
    if (u.includes('W201') || u.includes('W202')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.references);
    if (u.includes('W301')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.related);
    throw new Error(`unexpected ${url}`);
  };

  const { data, markdown } = await graph.run({ identifier: '10.1186/s13054-023-00001-1', direction: 'both' }, { fetchImpl });
  assert.equal(data.focal.openalex_id, 'W111');
  assert.equal(data.focal.cited_by_count, 42);
  assert.deepEqual(data.focal.counts_by_year, [{ year: 2024, cited_by_count: 30 }, { year: 2025, cited_by_count: 12 }]);
  assert.equal(data.references.length, 2);
  assert.equal(data.references[0].openalex_id, 'W201');
  assert.equal(data.cited_by.length, 2);
  assert.equal(data.edge_counts.cited_by, 2);
  assert.deepEqual(data.related_works, []);
  assert.ok(!urls.some(u => u.includes('W301')));
  assert.equal(data.links.openalex_work, 'https://openalex.org/W111');
  assert.match(markdown, /Citation graph/);
});

test('explore_citation_graph: related direction, recency sort and partial failure', async () => {
  const urls = [];
  const fetchImpl = async url => {
    const u = String(url);
    urls.push(u);
    if (u.includes('/works/pmid:')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.focal);
    if (u.includes('W201') || u.includes('W202')) throw new Error('references offline');
    if (u.includes('W301')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.related);
    if (u.includes('cites%3A')) return jsonResponse(OPENALEX_GRAPH_FIXTURES.cited_by);
    throw new Error(`unexpected ${url}`);
  };

  const { data } = await graph.run({ identifier: '37000001', direction: 'related' }, { fetchImpl });
  assert.equal(data.related_works.length, 1);
  assert.equal(data.references.length, 0);
  assert.equal(data.cited_by.length, 0);
  assert.equal(data.partial_errors.length, 0);

  const both = await graph.run({ identifier: '37000001', direction: 'both', cited_by_sort: 'recency' }, { fetchImpl });
  assert.equal(both.data.references.length, 0);
  assert.equal(both.data.partial_errors.length, 1);
  assert.equal(both.data.partial_errors[0].edge, 'references');
  assert.equal(both.data.cited_by.length, 2);
  assert.ok(urls.some(u => u.includes('sort=publication_date')));
  assert.throws(() => graph.resolveOpenAlexId('not-an-id'), /Identifier must be/);
});

// ------------------------------------------------ verify_and_auto_cite ---
const verifyFetch = async url => {
  const u = String(url);
  if (u.includes('api.crossref.org/works/10.1136')) return jsonResponse(CROSSREF_FIXTURE);
  if (u.includes('api.crossref.org/works?query.bibliographic')) return jsonResponse({ message: { items: [] } });
  if (u.includes('europepmc') && u.includes('TITLE')) return jsonResponse({ resultList: { result: [] } });
  if (u.includes('europepmc')) return jsonResponse(EPMC_FIXTURE);
  if (u.includes('api.openalex.org/works/doi:')) {
    return jsonResponse({
      id: 'https://openalex.org/W500',
      display_name: 'Effect of a clinical decision support intervention on mortality',
      publication_year: 2021,
      doi: 'https://doi.org/10.1136/bmj.n71',
      cited_by_count: 100,
      ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/33687921/' },
      primary_location: { source: { display_name: 'BMJ' } }
    });
  }
  throw new Error(`unexpected ${url}`);
};

test('verify_and_auto_cite: verified, year mismatch with field diff, and not_found', async () => {
  const { data, markdown } = await verify.run({
    mode: 'verify_citations',
    citations: [
      { doi: '10.1136/bmj.n71', title: 'Effect of a clinical decision support intervention on mortality', year: 2021 },
      { doi: '10.1136/bmj.n71', title: 'Effect of a clinical decision support intervention on mortality', year: 2019 },
      { title: 'A completely fabricated clinical claim about nothing' }
    ]
  }, { fetchImpl: verifyFetch });

  assert.equal(data.summary.total, 3);
  assert.equal(data.summary.verified, 1);
  assert.equal(data.summary.mismatch, 1);
  assert.equal(data.summary.not_found, 1);
  assert.equal(data.results[0].status, 'verified');
  assert.equal(data.results[0].matched.doi, '10.1136/bmj.n71');
  assert.equal(data.results[0].matched.pmid, '33687921');
  assert.deepEqual(data.results[0].diffs, []);
  assert.equal(data.results[1].status, 'mismatch');
  assert.deepEqual(data.results[1].diffs, [{ field: 'year', provided: 2019, found: 2021 }]);
  assert.equal(data.results[2].status, 'not_found');
  assert.match(markdown, /3 checked · 1 verified · 1 mismatch · 1 not found/);
});

test('verify_and_auto_cite: auto_cite formats Vancouver and BibTeX from verified records', async () => {
  const fetchImpl = async url => {
    const u = String(url);
    if (u.includes('europepmc')) return jsonResponse(MULTI_SOURCE_FIXTURES.europe_pmc);
    return jsonResponse(MULTI_SOURCE_FIXTURES.openalex);
  };

  const van = await verify.run({ mode: 'auto_cite', claims: ['sepsis biomarkers'], style: 'vancouver', limit: 2 }, { fetchImpl });
  assert.equal(van.data.mode, 'auto_cite');
  assert.equal(van.data.claims[0].candidates.length, 2);
  assert.ok(van.data.claims[0].candidates.every(c => c.verified && c.formatted.includes('doi:')));
  assert.equal(van.data.claims[0].candidates[0].title, 'Machine learning for early warning scores');

  const bib = await verify.run({ mode: 'auto_cite', claims: ['sepsis biomarkers'], style: 'bibtex', limit: 1 }, { fetchImpl });
  assert.match(bib.data.claims[0].candidates[0].formatted, /^@article\{/);
  assert.match(bib.data.claims[0].candidates[0].formatted, /doi = \{/);
});

test('verify_and_auto_cite: mode-specific requirements are enforced at run time', async () => {
  await assert.rejects(verify.run({ mode: 'verify_citations' }), /citations is required/);
  await assert.rejects(verify.run({ mode: 'auto_cite' }), /claims is required/);
  await assert.rejects(verify.run({ mode: 'verify_citations', citations: [{}] }), /at least one of doi, pmid or title/);
  assert.equal(verify.inputSchema.safeParse({ mode: 'auto_cite', claims: ['tiny'] }).success, false);
  assert.equal(verify.inputSchema.safeParse({ mode: 'verify_citations', citations: [{ doi: '10.1/x' }], style: 'mla' }).success, false);
});

// --------------------------------------------- search_clinical_trials_gov ---
test('search_clinical_trials_gov: list search parses protocol fields and filters', async () => {
  let seen = '';
  const fetchImpl = async url => {
    seen = String(url);
    return jsonResponse({ studies: [CTGOV_STUDY, CTGOV_SECOND_STUDY], totalCount: 2 });
  };
  const { data, markdown } = await ctgov.run({ query: 'sepsis', status: 'RECRUITING', phase: 'PHASE2', limit: 10 }, { fetchImpl });
  assert.equal(data.result_count, 2);
  assert.equal(data.total_available, 2);
  const decoded = decodeURIComponent(seen);
  assert.ok(decoded.includes('query.term=sepsis'));
  assert.ok(decoded.includes('filter.overallStatus=RECRUITING'));
  assert.ok(decoded.includes('filter.advanced=AREA[Phase]PHASE2'));

  const first = data.studies[0];
  assert.equal(first.nct_id, 'NCT01234567');
  assert.equal(first.title, 'Early warning scores in sepsis');
  assert.equal(first.status, 'RECRUITING');
  assert.equal(first.phase, 'PHASE2');
  assert.equal(first.study_type, 'INTERVENTIONAL');
  assert.equal(first.allocation, 'RANDOMIZED');
  assert.equal(first.masking, 'DOUBLE');
  assert.equal(first.enrollment, 240);
  assert.deepEqual(first.conditions, ['Sepsis']);
  assert.deepEqual(first.interventions, [{ name: 'Drug X', type: 'DRUG' }]);
  assert.deepEqual(first.primary_outcomes, ['28-day mortality']);
  assert.equal(first.start_date, '2024-01-15');
  assert.equal(first.completion_date, '2026-06-30');
  assert.equal(first.sponsor, 'Example University');
  assert.equal(first.url, 'https://clinicaltrials.gov/study/NCT01234567');
  assert.match(markdown, /ClinicalTrials.gov/);
});

test('search_clinical_trials_gov: direct NCT lookup returns one full protocol', async () => {
  const fetchImpl = async () => jsonResponse(CTGOV_STUDY);
  const { data } = await ctgov.run({ nct_id: 'nct01234567' }, { fetchImpl });
  assert.equal(data.result_count, 1);
  assert.equal(data.studies[0].nct_id, 'NCT01234567');
  assert.equal(data.query.nct_id, 'NCT01234567');
  assert.match(data.source.url, /studies\/NCT01234567/);
});

test('search_clinical_trials_gov: schema requires a query or NCT ID and validates enums', async () => {
  assert.equal(ctgov.inputSchema.safeParse({ nct_id: 'NCT123' }).success, false);
  assert.equal(ctgov.inputSchema.safeParse({ query: 'sepsis', status: 'PAUSED' }).success, false);
  assert.equal(ctgov.inputSchema.safeParse({ query: 'sepsis', phase: 'PHASE9' }).success, false);
  assert.equal(ctgov.inputSchema.safeParse({ query: 'sepsis', limit: 21 }).success, false);
  assert.equal(ctgov.inputSchema.safeParse({ query: 'sepsis', nct_id: 'NCT01234567' }).success, true);
  await assert.rejects(ctgov.run({}), /Provide either query or nct_id/);
});
