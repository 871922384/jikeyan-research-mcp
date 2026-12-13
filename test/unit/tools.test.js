import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, TOOL_NAMES } from '../../src/tools/index.js';
import * as recommend from '../../src/tools/recommend-clinical-stat.js';
import * as sampleSize from '../../src/tools/calculate-sample-size.js';
import * as phrasebank from '../../src/tools/search-sci-phrasebank.js';
import * as checklist from '../../src/tools/reporting-checklist.js';
import * as lookup from '../../src/tools/lookup-doi-pmid.js';
import * as oa from '../../src/tools/search-open-access.js';
import * as timeline from '../../src/tools/generate-submission-timeline.js';
import * as shift from '../../src/tools/generate-shift-cycle.js';
import * as glossary from '../../src/tools/lookup-clinical-glossary.js';
import * as protocol from '../../src/tools/design-clinical-study-protocol.js';
import { validateLink } from '../../src/lib/links.js';
import { loadShiftTemplates } from '../../src/lib/data.js';
import { CROSSREF_FIXTURE, EPMC_FIXTURE, NCBI_FIXTURE, OA_FIXTURES, makeFetchMock } from './helpers.js';

test('all 44 tools expose name, description, zod schema and run()', () => {
  assert.equal(TOOLS.length, 44);
  assert.deepEqual(TOOL_NAMES, [
    'recommend_clinical_stat', 'calculate_sample_size', 'search_sci_phrasebank',
    'reporting_checklist', 'lookup_doi_pmid', 'search_open_access',
    'generate_submission_timeline', 'generate_shift_cycle',
    'search_oa_medical_journals', 'get_2027_holiday_shift_calendar',
    'lookup_clinical_glossary', 'design_clinical_study_protocol',
    'run_meta_analysis', 'evaluate_diagnostic_accuracy', 'calculate_survival_km_logrank',
    'generate_clinical_table1', 'evaluate_covariate_balance_psm',
    'run_clinical_regression', 'generate_rct_randomization', 'evaluate_agreement_reliability',
    'grade_evidence_sof', 'pool_multiple_imputation_rubin', 'adjust_multiple_testing_fdr',
    'analyze_competing_risks_cif', 'run_network_meta_analysis',
    'build_pubmed_clinical_query', 'generate_prisma_2020_flow',
    'evaluate_model_calibration', 'calculate_cluster_rct_icc',
    'run_interrupted_time_series', 'run_nonparametric_clinical_test',
    'search_multi_source_literature', 'read_oa_paper_fulltext_slice',
    'explore_citation_graph', 'verify_and_auto_cite', 'search_clinical_trials_gov',
    'get_academic_byok_status', 'quote_hosted_reference_check',
    'run_hosted_reference_check', 'get_hosted_reference_check_job', 'get_hosted_tool_credits',
    'quote_hosted_manuscript_review', 'run_hosted_manuscript_review', 'recheck_hosted_manuscript_review'
  ]);
  for (const tool of TOOLS) {
    assert.match(tool.name, /^[a-z0-9_]+$/);
    assert.ok(tool.description.length > 100, `${tool.name} description too short`);
    assert.equal(typeof tool.run, 'function');
    assert.equal(tool.inputSchema._def.typeName, 'ZodObject');
    assert.equal(tool.inputSchema._def.unknownKeys, 'strict');
  }
});

// ---------------------------------------------------------------- tool 1 ---
test('recommend_clinical_stat: covariate-adjusted binary two-group scenario', () => {
  const { data, markdown } = recommend.run({ outcome_type: 'binary', groups: 2, design: 'independent', distribution: 'unknown', covariates: true });
  assert.match(data.primary_test, /logistic regression/i);
  assert.match(data.effect_size, /odds ratio|risk ratio/i);
  assert.ok(data.r_code.includes('glm'));
  assert.ok(data.python_code.includes('statsmodels'));
  assert.ok(data.assumptions.length >= 3);
  assert.equal(data.links.tools_cn, 'https://jikeyan.cn/tools/');
  assert.equal(data.links.tools_en, 'https://global.jikeyan.cn/en/tools/');
  assert.match(markdown, /Primary test/);
});

test('recommend_clinical_stat: all 180 input combinations resolve to a rule', () => {
  for (const outcome_type of ['continuous', 'binary', 'survival', 'ordinal', 'count'])
    for (const groups of [1, 2, 3])
      for (const design of ['independent', 'paired'])
        for (const distribution of ['normal', 'non_normal', 'unknown'])
          for (const covariates of [true, false]) {
            const { data } = recommend.run({ outcome_type, groups, design, distribution, covariates });
            assert.ok(data.matched_rule_id.startsWith('R'), `${outcome_type}/${groups}/${design}/${distribution}/${covariates}`);
            assert.ok(data.primary_test && data.nonparametric_alternative && data.r_code && data.python_code);
          }
});

test('recommend_clinical_stat: zod rejects invalid outcome and extra keys', () => {
  assert.equal(recommend.inputSchema.safeParse({ outcome_type: 'invalid', groups: 2 }).success, false);
  assert.equal(recommend.inputSchema.safeParse({ outcome_type: 'continuous', groups: 4 }).success, false);
  assert.equal(recommend.inputSchema.safeParse({ outcome_type: 'continuous', groups: 2, patient_id: 'x' }).success, false);
});

// ---------------------------------------------------------------- tool 2 ---
test('calculate_sample_size: two_means default alpha/power gives 63 per arm', () => {
  const { data, markdown } = sampleSize.run({ method: 'two_means', mean_difference: 5, sd: 10 });
  assert.equal(data.per_group_n, 63);
  assert.equal(data.total_n, 126);
  assert.equal(data.total_n_with_dropout, 126);
  assert.equal(data.parameters.alpha, 0.05);
  assert.equal(data.parameters.power, 0.8);
  assert.match(data.formula, /z_\(1-alpha\/2\)/);
  assert.match(markdown, /Sample size: two_means/);
});

test('calculate_sample_size: every method returns finite counts and formula', () => {
  const methods = ['two_proportions', 'two_means', 'paired_means', 'survival_logrank', 'single_proportion', 'roc_auc', 'non_inferiority_proportion'];
  for (const method of methods) {
    const { data } = sampleSize.run({ method, dropout_rate: 0.1 });
    assert.ok(data.per_group_n > 0 && Number.isInteger(data.per_group_n), method);
    assert.ok(data.total_n >= data.per_group_n, method);
    assert.equal(data.total_n_with_dropout, Math.ceil(data.total_n / 0.9), method);
    assert.ok(data.formula.length > 20, method);
    assert.ok(data.parameters.alpha === 0.05, method);
  }
});

// ---------------------------------------------------------------- tool 3 ---
test('search_sci_phrasebank: section + keyword + language filters', () => {
  const { data, markdown } = phrasebank.run({ section: 'Discussion & Limitations', keyword: 'limitation', language: 'en', limit: 50 });
  assert.equal(data.corpus_size, 128);
  assert.ok(data.total_matched > 0);
  assert.ok(data.results.length > 0);
  for (const r of data.results) {
    assert.equal(r.section, 'Discussion & Limitations');
    assert.ok('en' in r && !('zh' in r));
  }
  assert.ok(data.results.some(r => /limitation/i.test(r.en)));
  assert.equal(data.link, 'https://jikeyan.cn/phrasebank/');
  assert.match(markdown, /SCI medical phrasebank results/);
});

test('search_sci_phrasebank: zh-only, both, no matches and limit', () => {
  const zh = phrasebank.run({ language: 'zh', limit: 3 }).data;
  assert.equal(zh.results.length, 3);
  assert.ok('zh' in zh.results[0] && !('en' in zh.results[0]));
  const both = phrasebank.run({ keyword: 'randomised', language: 'both', limit: 128 }).data;
  assert.ok(both.results.every(r => r.en && r.zh));
  assert.equal(phrasebank.run({ keyword: 'zzz-no-such-phrase' }).data.total_matched, 0);
  assert.equal(phrasebank.inputSchema.safeParse({ limit: 999 }).success, false);
});

// ---------------------------------------------------------------- tool 4 ---
test('reporting_checklist: CONSORT items + copyable Markdown checklist', () => {
  const { data, markdown } = checklist.run({ standard: 'CONSORT' });
  assert.equal(data.standard, 'CONSORT');
  assert.ok(data.item_count_returned >= 25);
  assert.equal(data.item_count_returned, data.items.length);
  assert.ok(data.items.every(i => i.number && i.section && i.requirement));
  assert.equal(data.markdown_checklist.split('- [ ]').length - 1, data.items.length);
  assert.match(data.official_url, /^https:\/\/www\.equator-network\.org\//);
  assert.match(markdown, /CONSORT reporting checklist/);
});

test('reporting_checklist: all six standards and section filter', () => {
  for (const standard of checklist.STANDARDS) {
    const { data } = checklist.run({ standard });
    assert.equal(data.standard, standard);
    assert.ok(data.item_count_returned >= 13);
    assert.equal(data.markdown_checklist.split('- [ ]').length - 1, data.items.length);
  }
  const methods = checklist.run({ standard: 'CONSORT', section: 'Methods' }).data;
  assert.ok(methods.items.length > 0 && methods.items.every(i => /Methods/i.test(i.section)));
  assert.equal(checklist.inputSchema.safeParse({ standard: 'JCR' }).success, false);
});

// ---------------------------------------------------------------- tool 5 ---
test('lookup_doi_pmid: DOI via Crossref + Europe PMC mocks, citations and jiyue:// deep link', async () => {
  const fetchImpl = makeFetchMock([
    { match: u => u.includes('api.crossref.org'), payload: CROSSREF_FIXTURE },
    { match: u => u.includes('europepmc'), payload: EPMC_FIXTURE }
  ]);
  const { data, markdown } = await lookup.run({ identifier: 'https://doi.org/10.1136/bmj.n71' }, { fetchImpl });
  assert.equal(data.query.type, 'doi');
  assert.equal(data.metadata.doi, '10.1136/bmj.n71');
  assert.equal(data.metadata.pmid, '33687921');
  assert.equal(data.metadata.year, 2021);
  assert.equal(data.sources_queried.length, 2);
  assert.ok(data.sources_queried.every(s => s.status === 'ok'));
  assert.match(data.citations.vancouver, /Doe J, Smith A\. Effect of/);
  assert.match(data.citations.vancouver, /doi:10\.1136\/bmj\.n71/);
  assert.match(data.citations.apa, /\(2021\)/);
  assert.match(data.citations.gb_t_7714, /^\[1\] DOE J/);
  assert.equal(data.deep_links.length, 2);
  assert.equal(data.deep_links[0].protocol, 'jiyue:');
  validateLink(data.deep_links[0].url, 'jiyue:', ['doi']);
  validateLink(data.deep_links[1].url, 'jiyue:', ['pmid']);
  assert.equal(data.link, 'https://jikeyan.cn/tools/doi-pmid-lookup/');
  assert.match(markdown, /Vancouver/);
  assert.match(data.compliance, /No paywall|no paywall/);
});

test('lookup_doi_pmid: PMID via NCBI E-utilities + Europe PMC mocks', async () => {
  const fetchImpl = makeFetchMock([
    { match: u => u.includes('eutils.ncbi.nlm.nih.gov'), payload: NCBI_FIXTURE },
    { match: u => u.includes('europepmc'), payload: EPMC_FIXTURE }
  ]);
  const { data } = await lookup.run({ identifier: 'PMID: 33687921' }, { fetchImpl });
  assert.equal(data.query.type, 'pmid');
  assert.equal(data.metadata.pmid, '33687921');
  assert.equal(data.metadata.doi, '10.1136/bmj.n71');
  assert.match(data.metadata.journal, /BMJ/);
  assert.ok(data.citations.vancouver.includes('PMID: 33687921'));
});

test('lookup_doi_pmid: one failing source still succeeds, invalid identifier rejected', async () => {
  let calls = 0;
  const fetchImpl = async url => {
    calls++;
    if (String(url).includes('crossref')) throw new Error('offline');
    return { ok: true, status: 200, json: async () => EPMC_FIXTURE };
  };
  const { data } = await lookup.run({ identifier: '10.1136/bmj.n71' }, { fetchImpl });
  assert.equal(calls, 2);
  assert.equal(data.sources_queried[0].status, 'error');
  assert.equal(data.metadata.pmid, '33687921');
  assert.throws(() => lookup.normalizeIdentifier('not-an-id'));
  assert.equal(lookup.inputSchema.safeParse({ identifier: '10.1/x', extra: 1 }).success, false);
});

test('lookup_doi_pmid: all sources failing yields a clear error path', async () => {
  const fetchImpl = async () => { throw new Error('network down'); };
  await assert.rejects(() => lookup.run({ identifier: '10.1136/bmj.n71' }, { fetchImpl }), /No bibliographic metadata found/);
});

// ---------------------------------------------------------------- tool 6 ---
test('search_open_access: three legal APIs, explicit source + licence tagging', async () => {
  const fetchImpl = makeFetchMock([
    { match: u => u.includes('europepmc'), payload: OA_FIXTURES.europe_pmc },
    { match: u => u.includes('openalex'), payload: OA_FIXTURES.openalex },
    { match: u => u.includes('doaj.org/api'), payload: OA_FIXTURES.doaj }
  ]);
  const { data, markdown } = await oa.run({ query: 'sepsis biomarkers', max_results: 5 }, { fetchImpl });
  assert.equal(data.result_count, 3);
  assert.deepEqual(data.results.map(r => r.source).sort(), ['doaj', 'europe_pmc', 'openalex']);
  assert.equal(data.results_with_explicit_license, 3);
  assert.ok(data.results.every(r => /CC-BY|cc-by/i.test(r.license)));
  assert.equal(data.sources_queried.length, 3);
  assert.ok(data.sources_queried.every(s => s.status === 'ok'));
  assert.equal(data.link, 'https://jikeyan.cn/tools/oa-finder/');
  assert.match(data.compliance, /No paywall or publisher access-control circumvention/);
  assert.match(markdown, /Open-access search/);
});

test('search_open_access: single source, licence filter, missing licence flagged', async () => {
  const fetchImpl = makeFetchMock([
    { match: u => u.includes('openalex'), payload: { results: [{ display_name: 'No licence paper', publication_year: 2020, open_access: { is_oa: true }, primary_location: {} }] } }
  ]);
  const { data } = await oa.run({ query: 'nursing', source: 'openalex', license: 'CC-BY' }, { fetchImpl });
  assert.equal(data.sources_queried.length, 1);
  assert.equal(data.result_count, 1);
  assert.equal(data.results[0].license, null);
  assert.match(data.results[0].license_note, /not supplied/);
  assert.equal(oa.inputSchema.safeParse({ query: 'x' }).success, false);
});

test('search_open_access: API errors are reported per source', async () => {
  const fetchImpl = async () => { throw new Error('offline'); };
  const { data } = await oa.run({ query: 'sepsis', source: 'all' }, { fetchImpl });
  assert.equal(data.result_count, 0);
  assert.equal(data.sources_queried.length, 3);
  assert.ok(data.sources_queried.every(s => s.status === 'error'));
});

// ---------------------------------------------------------------- tool 7 ---
test('generate_submission_timeline: dated milestones, phases and validated deep links', () => {
  const { data, markdown } = timeline.run({
    project_name: 'Multicentre sepsis cohort',
    study_type: 'observational_cohort',
    target_submission_date: '2026-10-15',
    ethics_submission_date: '2026-01-20',
    milestones: [
      { name: 'Database lock', days_before_submission: 75, owner_role: 'statistician' },
      { name: 'Editorial decision', date: '2026-12-01' }
    ]
  });
  assert.equal(data.custom_milestone_count, 2);
  assert.equal(data.milestone_count, data.timeline.length);
  assert.ok(data.timeline.some(m => m.name === 'Database lock' && m.date === '2026-08-01'));
  assert.ok(data.timeline.some(m => m.phase === 'post_submission'));
  assert.equal(data.dates.target_submission_date, '2026-10-15');
  assert.equal(data.import_links.website.protocol, 'https:');
  assert.equal(data.import_links.website.host, 'jikeyan.cn');
  assert.equal(data.import_links.deep_link.protocol, 'jikeyan:');
  assert.equal(data.import_links.deep_link.params.submission, '2026-10-15');
  validateLink(data.import_links.website.url, 'https:', ['project', 'type', 'submission']);
  validateLink(data.import_links.deep_link.url, 'jikeyan:', ['project', 'type', 'submission']);
  assert.equal(data.link_validation.status, 'validated');
  assert.equal(data.compliance.status, 'pass');
  assert.deepEqual(data.compliance.forbidden_fields_found, []);
  assert.match(markdown, /Submission timeline/);
});

test('generate_submission_timeline: strict schema rejects PHI fields and duplicate date fields', () => {
  assert.equal(timeline.inputSchema.safeParse({
    project_name: 'Study', study_type: 'randomized_trial', target_submission_date: '2026-10-15', patient_id: 'P-001'
  }).success, false);
  assert.equal(timeline.inputSchema.safeParse({
    project_name: 'Study', study_type: 'randomized_trial', target_submission_date: '2026-10-15',
    milestones: [{ name: 'Lock', date: '2026-08-01', days_before_submission: 75 }]
  }).success, false);
  assert.equal(timeline.inputSchema.safeParse({
    project_name: 'Study', study_type: 'randomized_trial', target_submission_date: '2026-10-15',
    milestones: [{ name: 'Lock', date: '2026-08-01', patient_name: 'X' }]
  }).success, false);
  assert.throws(() => timeline.run({ project_name: 'S', study_type: 'randomized_trial', target_submission_date: '2026-02-30' }), /real calendar date/);
});

test('generate_submission_timeline: review study type uses PRISMA-oriented phases', () => {
  const { data } = timeline.run({ project_name: 'Review', study_type: 'systematic_review', target_submission_date: '2027-01-10' });
  assert.ok(data.timeline.some(m => /PRISMA/.test(m.name)));
  assert.ok(data.timeline.some(m => /PROSPERO/.test(m.name)));
});

// ---------------------------------------------------------------- tool 8 ---
test('generate_shift_cycle: preset rota, statistics, RFC 5545 ICS and validated import links', () => {
  const { data, markdown } = shift.run({ days: 14, start_date: '2026-01-05', template: 'four_crews_three_shifts' });
  assert.equal(data.schedule.length, 14);
  assert.equal(data.parameters.end_date, '2026-01-18');
  assert.equal(data.statistics.days_generated, 14);
  assert.equal(data.statistics.worked_days + data.statistics.rest_days, 14);
  assert.equal(data.statistics.total_estimated_hours,
    data.schedule.reduce((a, s) => a + s.hours, 0));
  const ics = data.ics.text;
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal(ics.split('BEGIN:VEVENT').length - 1, 14);
  assert.equal(data.ics.validation.event_count, 14);
  assert.ok(ics.includes('VERSION:2.0\r\n'));
  assert.ok(ics.includes('DTSTAMP:'));
  assert.ok(ics.includes('DTSTART:20260105T070000'));
  assert.ok(ics.split('\r\n').every(l => Buffer.byteLength(l, 'utf8') <= 75));
  assert.equal(data.import_links.website.protocol, 'https:');
  assert.equal(data.import_links.website.host, 'jipaiban.junshian.cn');
  assert.equal(data.import_links.deep_link.protocol, 'jipaiban:');
  validateLink(data.import_links.website.url, 'https:', ['cycle', 'date', 'days']);
  validateLink(data.import_links.deep_link.url, 'jipaiban:', ['cycle', 'date', 'days']);
  assert.equal(data.import_links.deep_link.params.cycle, 'M,M,A,A,G,G,O,O');
  assert.match(data.compliance, /NOT payroll/);
  assert.match(markdown, /NOT payroll, wage, overtime or salary calculations/i);
  assert.ok(data.available_templates.length >= 16);
});

test('generate_shift_cycle: custom cycle, overnight DTEND, days bounds and unknown codes', () => {
  const { data } = shift.run({ days: 3, start_date: '2026-03-01', template: 'two_shift_12h_2on2off', cycle: ['N', 'O', 'D'] });
  assert.deepEqual(data.parameters.cycle, ['N', 'O', 'D']);
  assert.equal(data.parameters.cycle_source, 'custom');
  assert.ok(data.ics.text.includes('DTSTART:20260301T190000'));
  assert.ok(data.ics.text.includes('DTEND:20260302T070000')); // overnight shift ends next day
  assert.equal(data.statistics.shift_counts.N.days, 1);
  assert.equal(data.statistics.total_estimated_hours, 24);
  assert.equal(shift.inputSchema.safeParse({ days: 32 }).success, false);
  assert.equal(shift.inputSchema.safeParse({ days: 0 }).success, false);
  assert.throws(() => shift.run({ days: 2, start_date: '2026-01-01', template: 'four_crews_three_shifts', cycle: ['Z'] }), /Unknown shift codes/);
  assert.throws(() => shift.run({ days: 2, template: 'does_not_exist' }), /Unknown template/);
});

test('generate_shift_cycle: 31-day maximum and .ics validation for every template', () => {
  for (const t of loadShiftTemplates().templates) {
    const { data } = shift.run({ days: 31, start_date: '2026-06-01', template: t.id });
    assert.equal(data.schedule.length, 31, t.id);
    assert.equal(data.ics.validation.event_count, 31, t.id);
    assert.ok(data.ics.validation.crlf, t.id);
    assert.equal(data.statistics.nominal_hours_per_full_cycle, t.estimated_hours_per_cycle, t.id);
  }
});

// --------------------------------------------------------------- tool 11 ---
test('lookup_clinical_glossary: English, abbreviation, Chinese and p-value queries', () => {
  const hr = glossary.run({ query: 'hazard ratio', limit: 5 }).data;
  assert.equal(hr.dataset.term_count, 120);
  assert.equal(hr.dataset.category_count, 15);
  assert.equal(hr.results[0].slug, 'hazard-ratio');
  assert.ok(hr.results[0].definition.includes('hazard'));
  assert.ok(hr.results[0].formula.includes('HR'));
  assert.ok(hr.results[0].pitfall.length > 20);
  assert.ok(hr.results[0].manuscript_sentence.length > 20);
  assert.equal(hr.results[0].links.zh, 'https://jikeyan.cn/glossary/hazard-ratio/');
  assert.equal(hr.results[0].links.en, 'https://global.jikeyan.cn/en/glossary/hazard-ratio/');

  assert.equal(glossary.run({ query: 'HR', limit: 1 }).data.results[0].slug, 'hazard-ratio');
  assert.equal(glossary.run({ query: 'ITT', limit: 1 }).data.results[0].slug, 'intention-to-treat');
  assert.equal(glossary.run({ query: 'CONSORT', limit: 1 }).data.results[0].slug, 'consort-2010');
  assert.equal(glossary.run({ query: 'p-value', limit: 1 }).data.results[0].slug, 'p-value');
  assert.equal(glossary.run({ query: '随机对照', limit: 1 }).data.results[0].slug, 'consort-2010');
});

test('lookup_clinical_glossary: Chinese output, category filter, limits and schema', () => {
  const zh = glossary.run({ query: 'hazard ratio', lang: 'zh', limit: 1 }).data.results[0];
  assert.match(zh.definition, /风险比/);
  assert.match(zh.pitfall, /HR/);
  assert.equal(zh.term_zh, '风险比');

  const category = glossary.run({ query: 'ratio', category: 'effect', limit: 20 }).data;
  assert.ok(category.total_matches > 0);
  assert.ok(category.results.every(r => r.category.id === 'effect'));
  assert.equal(glossary.inputSchema.parse({ query: 'x' }).limit, 5);
  assert.equal(glossary.run({ query: 'zzzz-no-such-term' }).data.total_matches, 0);
  assert.throws(() => glossary.run({ query: 'x', limit: 21 }), /less than or equal to 20|Invalid/);
  assert.throws(() => glossary.run({ query: 'x', category: 'astrology' }), /Invalid|enum/i);
  assert.throws(() => glossary.run({ query: 'x', extra: true }), /Unrecognized|Invalid/);
  const { markdown } = glossary.run({ query: 'HR', limit: 1 });
  assert.match(markdown, /^# Clinical glossary/);
  assert.ok(markdown.includes('https://jikeyan.cn/glossary/hazard-ratio/'));
});

// --------------------------------------------------------------- tool 12 ---
test('design_clinical_study_protocol: all eight designs map to the right reporting standard', () => {
  const expected = {
    rct: 'CONSORT', cohort: 'STROBE', case_control: 'STROBE', cross_sectional: 'STROBE',
    diagnostic: 'STARD', meta_analysis: 'PRISMA', case_report: 'CARE', prediction_model: 'TRIPOD'
  };
  for (const [studyType, standard] of Object.entries(expected)) {
    const { data, markdown } = protocol.run({ study_type: studyType });
    assert.equal(data.study_type, studyType);
    assert.equal(data.reporting_standard.id, standard, studyType);
    assert.ok(data.name && data.design_family, studyType);
    assert.ok(data.elements.population && data.elements.outcome, studyType);
    assert.ok(data.statistical_methods.length > 20, studyType);
    assert.ok(data.sample_size.entry && data.sample_size.formula_hint, studyType);
    assert.ok(data.bias_controls.length >= 3, studyType);
    assert.ok(data.timeline.typical_weeks > 0 && data.timeline.phases.length >= 3, studyType);
    assert.ok(data.links.tool_zh.startsWith('https://jikeyan.cn/tools/'));
    assert.ok(data.links.guideline_en.startsWith('https://global.jikeyan.cn/en/checklists/'));
    assert.match(markdown, /protocol blueprint/);
    assert.match(markdown, /科研方法学规划/);
  }
});

test('design_clinical_study_protocol: outcome-type methods, Chinese output and schema', () => {
  const rctSurvival = protocol.run({ study_type: 'rct', outcome_type: 'survival' }).data;
  assert.equal(rctSurvival.outcome_type, 'survival');
  assert.equal(rctSurvival.outcome_supported, true);
  assert.match(rctSurvival.statistical_methods, /Cox|Kaplan/i);

  const diagnostic = protocol.run({ study_type: 'diagnostic', outcome_type: 'diagnostic_accuracy' }).data;
  assert.match(diagnostic.statistical_methods, /Sensitivity|ROC/i);

  const zh = protocol.run({ study_type: 'cohort', lang: 'zh' }).data;
  assert.match(zh.name, /队列/);
  assert.match(zh.elements.population, /人群/);
  assert.match(zh.compliance, /不构成医疗诊断/);

  const fallback = protocol.run({ study_type: 'case_report', outcome_type: 'survival' }).data;
  assert.equal(fallback.outcome_supported, false);
  assert.ok(fallback.statistical_methods.length > 20);

  assert.throws(() => protocol.run({ study_type: 'not_a_design' }), /Invalid|enum/i);
  assert.throws(() => protocol.run({ study_type: 'rct', extra: true }), /Unrecognized|Invalid/);
});
