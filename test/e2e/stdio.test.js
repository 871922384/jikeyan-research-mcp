import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const BIN = fileURLToPath(new URL('../../bin/jikeyan-research-mcp.js', import.meta.url));

const BYOK_ENV_VARS = new Set([
  'OPENALEX_API_KEY', 'OPENALEX_MAILTO', 'NCBI_API_KEY', 'NCBI_EMAIL',
  'SEMANTIC_SCHOLAR_API_KEY', 'UNPAYWALL_EMAIL', 'CROSSREF_MAILTO',
  'JIKEYAN_TOOL_API_KEY', 'JIKEYAN_API_BASE_URL'
]);

/** Hermetic child environment: never inherit a developer's optional BYOK keys. */
const cleanEnv = extra => Object.fromEntries(
  Object.entries({ ...process.env, ...extra }).filter(([key]) => extra?.[key] !== undefined || !BYOK_ENV_VARS.has(key))
);

async function withClient(fn, extraEnv = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN],
    stderr: 'pipe',
    env: cleanEnv(extraEnv)
  });
  const client = new Client({ name: 'jikeyan-e2e-test', version: '2.3.0' }, { capabilities: {} });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

const structured = result => {
  assert.equal(result.isError, undefined, `tool error: ${JSON.stringify(result.content)}`);
  assert.ok(result.structuredContent, 'structuredContent must be present');
  assert.equal(result.content.length, 2);
  assert.equal(result.content[0].type, 'text');
  assert.match(result.content[0].text, /^#/); // Markdown summary
  assert.deepEqual(JSON.parse(result.content[1].text), result.structuredContent);
  return result.structuredContent;
};

test('MCP stdio E2E: initialize -> tools/list (44) -> tools/call (local statistical engines)', { timeout: 30000 }, async () => {
  await withClient(async client => {
    // initialize
    const server = client.getServerVersion();
    assert.equal(server.name, 'jikeyan-research-mcp');
    assert.equal(server.version, '2.3.0');
    assert.ok(client.getServerCapabilities().tools);

    // tools/list
    const { tools } = await client.listTools();
    assert.equal(tools.length, 44);
    assert.deepEqual(tools.map(t => t.name).sort(), [
      'adjust_multiple_testing_fdr', 'analyze_competing_risks_cif', 'build_pubmed_clinical_query',
      'calculate_cluster_rct_icc', 'calculate_sample_size', 'calculate_survival_km_logrank',
      'design_clinical_study_protocol', 'evaluate_agreement_reliability',
      'evaluate_covariate_balance_psm', 'evaluate_diagnostic_accuracy',
      'evaluate_model_calibration', 'explore_citation_graph', 'generate_clinical_table1',
      'generate_prisma_2020_flow', 'generate_rct_randomization', 'generate_shift_cycle',
      'generate_submission_timeline', 'get_2027_holiday_shift_calendar', 'get_academic_byok_status',
      'get_hosted_reference_check_job', 'get_hosted_tool_credits', 'grade_evidence_sof',
      'lookup_clinical_glossary', 'lookup_doi_pmid', 'pool_multiple_imputation_rubin',
      'quote_hosted_manuscript_review',
      'quote_hosted_reference_check',
      'read_oa_paper_fulltext_slice', 'recheck_hosted_manuscript_review', 'recommend_clinical_stat',
      'reporting_checklist',
      'run_clinical_regression', 'run_hosted_manuscript_review', 'run_hosted_reference_check',
      'run_interrupted_time_series',
      'run_meta_analysis', 'run_network_meta_analysis', 'run_nonparametric_clinical_test',
      'search_clinical_trials_gov', 'search_multi_source_literature',
      'search_oa_medical_journals', 'search_open_access', 'search_sci_phrasebank',
      'verify_and_auto_cite'
    ]);
    const writableTools = new Set([
      'run_hosted_reference_check',
      'run_hosted_manuscript_review',
      'recheck_hosted_manuscript_review'
    ]);
    for (const t of tools) {
      assert.equal(t.inputSchema.type, 'object');
      assert.ok(Object.keys(t.inputSchema.properties).length > 0, `${t.name} missing properties`);
      assert.ok(t.description.length > 100);
      assert.equal(t.annotations.readOnlyHint, writableTools.has(t.name) ? false : true, t.name);
    }

    // tools/call 0: optional Academic BYOK status under a key-free environment
    const byokZero = structured(await client.callTool({ name: 'get_academic_byok_status', arguments: {} }));
    assert.equal(byokZero.active_count, 0);
    assert.equal(byokZero.rate_limit_tier.tier, 'zero_auth');
    assert.ok(Object.values(byokZero.channels).every(channel => channel.configured === false));
    assert.ok(Object.values(byokZero.channels).every(channel => Object.keys(channel).includes('env_var')));
    assert.equal(byokZero.jikeyan_tool_api_key, false);
    assert.equal(byokZero.total_channels, 8);

    // tools/call 0b: all seven hosted pilot tools degrade to structured guidance, with no network and no spend
    const hostedGuidance = [
      await client.callTool({ name: 'quote_hosted_reference_check', arguments: { citations: [{ doi: '10.1136/bmj.n71' }] } }),
      await client.callTool({ name: 'run_hosted_reference_check', arguments: { quote_id: 'q_2027_7f3a91', max_points: 5, confirm_spend: true } }),
      await client.callTool({ name: 'get_hosted_reference_check_job', arguments: { job_id: 'job_2027_44b2e1' } }),
      await client.callTool({ name: 'get_hosted_tool_credits', arguments: {} }),
      await client.callTool({
        name: 'quote_hosted_manuscript_review',
        arguments: {
          language: 'en',
          services: ['reader'],
          blocks: [{ block_id: 'a1', section: 'Abstract', text: 'Exposure X reduced the event rate.' }],
          private_upload_consent: true
        }
      }),
      await client.callTool({
        name: 'run_hosted_manuscript_review',
        arguments: { quote_id: 'q_ms_2027_9c4e21', max_points: 280, private_upload_consent: true, confirm_spend: true }
      }),
      await client.callTool({ name: 'recheck_hosted_manuscript_review', arguments: { parent_job_id: 'job_ms_2027_71ab30' } })
    ];
    for (const result of hostedGuidance) {
      const guidance = structured(result);
      assert.equal(guidance.available, false);
      assert.equal(guidance.status, 'hosted_key_not_configured');
      if (guidance.offline_demo) {
        assert.equal(guidance.offline_demo.arguments.action, 'demo');
        assert.equal(guidance.free_zero_auth.tool_count, 37);
        assert.match(result.content[0].text, /demo/);
      } else {
        assert.equal(guidance.free_alternative.tool, 'verify_and_auto_cite');
        assert.equal(guidance.free_alternative.zero_auth, true);
        assert.match(result.content[0].text, /verify_and_auto_cite/);
      }
    }

    // tools/call 0c: the manuscript-review demo is fully offline even without a key
    const demo = structured(await client.callTool({
      name: 'quote_hosted_manuscript_review', arguments: { action: 'demo' }
    }));
    assert.equal(demo.offline, true);
    assert.equal(demo.network_calls, 0);
    assert.equal(demo.synthetic_manuscript.id, 'demo-v1');
    assert.equal(demo.example_finding.finding_id, 'F1');

    // tools/call 1: sample size
    const n = structured(await client.callTool({
      name: 'calculate_sample_size',
      arguments: { method: 'two_means', mean_difference: 5, sd: 10, dropout_rate: 0.1 }
    }));
    assert.equal(n.per_group_n, 63);
    assert.equal(n.total_n, 126);
    assert.equal(n.total_n_with_dropout, 140);

    // tools/call 2: statistics recommendation
    const stat = structured(await client.callTool({
      name: 'recommend_clinical_stat',
      arguments: { outcome_type: 'survival', groups: 2, design: 'independent', distribution: 'unknown', covariates: true }
    }));
    assert.match(stat.primary_test, /Cox|log-rank|RMST/i);
    assert.ok(stat.r_code && stat.python_code);
    assert.equal(stat.links.tools_en, 'https://global.jikeyan.cn/en/tools/');

    // tools/call 3: phrasebank + checklist
    const phrases = structured(await client.callTool({
      name: 'search_sci_phrasebank',
      arguments: { section: 'Abstract', keyword: 'randomised', language: 'both', limit: 10 }
    }));
    assert.equal(phrases.corpus_size, 128);
    assert.ok(phrases.results.length > 0 && phrases.results[0].en && phrases.results[0].zh);

    const consort = structured(await client.callTool({
      name: 'reporting_checklist', arguments: { standard: 'CONSORT' }
    }));
    assert.ok(consort.item_count_returned >= 25);
    assert.ok(consort.markdown_checklist.includes('- [ ]'));

    // tools/call 4: timeline and shift cycle (5 calls total, all local)
    const tl = structured(await client.callTool({
      name: 'generate_submission_timeline',
      arguments: { project_name: 'E2E cohort', study_type: 'observational_cohort', target_submission_date: '2026-10-15' }
    }));
    assert.equal(tl.compliance.status, 'pass');
    assert.equal(tl.import_links.deep_link.protocol, 'jikeyan:');

    const rota = structured(await client.callTool({
      name: 'generate_shift_cycle',
      arguments: { days: 7, start_date: '2026-01-05', template: 'three_shift_8h' }
    }));
    assert.equal(rota.schedule.length, 7);
    assert.equal(rota.ics.validation.event_count, 7);
    assert.equal(rota.import_links.website.protocol, 'https:');
    assert.equal(rota.import_links.deep_link.protocol, 'jipaiban:');

    // tools/call 5: offline OA medical journal search
    const oaJournals = structured(await client.callTool({
      name: 'search_oa_medical_journals',
      arguments: { query: 'cardiology', limit: 3, no_apc_only: false }
    }));
    assert.equal(oaJournals.dataset.journal_count, 7500);
    assert.equal(oaJournals.dataset.subject_count, 41);
    assert.equal(oaJournals.returned, 3);
    assert.ok(oaJournals.results.every(hit =>
      hit.links.journal_zh.startsWith('https://jikeyan.cn/journals/') &&
      hit.links.journal_en.startsWith('https://global.jikeyan.cn/en/journals/') &&
      hit.links.oa_finder.includes('/tools/oa-finder/?q=') &&
      hit.links.submission_timeline.includes('/tools/submission-timeline/?journal=')));

    // tools/call 6: 2027 holiday + shift calendar
    const holidayCalendar = structured(await client.callTool({
      name: 'get_2027_holiday_shift_calendar',
      arguments: { country: 'china', template_slug: 'two-shift-12h-2on2off' }
    }));
    assert.equal(holidayCalendar.country.slug, 'china');
    assert.equal(holidayCalendar.overlap.total_holidays, 7);
    assert.equal(holidayCalendar.overlap.on_day_shift + holidayCalendar.overlap.on_night_shift + holidayCalendar.overlap.on_rest_day, 7);
    assert.equal(holidayCalendar.ics.validation.event_count, 372);
    assert.equal(holidayCalendar.ics.validation.crlf, true);
    assert.equal(holidayCalendar.links.website, 'https://jipaiban.junshian.cn/calendars-2027/country/china/');
    assert.equal(holidayCalendar.links.deep_link.startsWith('jipaiban://open/cycle?'), true);

    // tools/call 7: clinical glossary lookup
    const glossaryHit = structured(await client.callTool({
      name: 'lookup_clinical_glossary',
      arguments: { query: 'HR', limit: 3 }
    }));
    assert.equal(glossaryHit.dataset.term_count, 120);
    assert.equal(glossaryHit.results[0].slug, 'hazard-ratio');
    assert.equal(glossaryHit.results[0].links.zh, 'https://jikeyan.cn/glossary/hazard-ratio/');
    assert.equal(glossaryHit.results[0].links.en, 'https://global.jikeyan.cn/en/glossary/hazard-ratio/');

    // tools/call 8: study protocol blueprint
    const blueprint = structured(await client.callTool({
      name: 'design_clinical_study_protocol',
      arguments: { study_type: 'rct', outcome_type: 'survival', lang: 'zh' }
    }));
    assert.equal(blueprint.reporting_standard.id, 'CONSORT');
    assert.equal(blueprint.outcome_supported, true);
    assert.match(blueprint.statistical_methods, /Cox|Kaplan/);
    assert.ok(blueprint.bias_controls.length >= 3);
    assert.match(blueprint.compliance, /不构成医疗诊断/);

    // tools/call 9: meta-analysis (binary OR, DL + FE)
    const meta = structured(await client.callTool({
      name: 'run_meta_analysis',
      arguments: {
        input_type: 'binary', measure: 'OR', model: 'both',
        studies: [
          { name: 'Trial A', e1: 20, n1: 100, e2: 10, n2: 100 },
          { name: 'Trial B', e1: 30, n1: 120, e2: 15, n2: 110 },
          { name: 'Trial C', e1: 25, n1: 90, e2: 12, n2: 95 }
        ]
      }
    }));
    assert.equal(meta.k, 3);
    assert.ok(Math.abs(meta.pooled.estimate - 2.3150055) < 1e-5);
    assert.ok(Math.abs(meta.heterogeneity.Q - 0.2027272) < 1e-6);
    assert.equal(meta.prediction_interval.available, true);
    assert.equal(meta.egger.available, true);
    assert.equal(meta.links.github, 'https://github.com/871922384/meta-analysis-calculator-cli');

    // tools/call 10: diagnostic accuracy + DCA
    const diag = structured(await client.callTool({
      name: 'evaluate_diagnostic_accuracy',
      arguments: { tp: 40, fp: 10, fn: 10, tn: 140 }
    }));
    assert.equal(diag.metrics.sensitivity.value, 0.8);
    assert.ok(Math.abs(diag.metrics.specificity.value - 140 / 150) < 1e-12);
    assert.ok(Math.abs(diag.metrics.lr_positive.value - 12) < 1e-10);
    assert.equal(diag.metrics.dor.value, 56);
    assert.ok(Math.abs(diag.metrics.kappa.value - 0.7333333333333334) < 1e-12);
    assert.equal(diag.dca.rows.length, 5);

    // tools/call 11: Kaplan-Meier + log-rank + RMST
    const surv = structured(await client.callTool({
      name: 'calculate_survival_km_logrank',
      arguments: {
        observations: [
          { time: 6, event: 1, group: 'A' }, { time: 10, event: 0, group: 'A' },
          { time: 13, event: 1, group: 'A' }, { time: 22, event: 1, group: 'A' },
          { time: 23, event: 1, group: 'A' },
          { time: 1, event: 1, group: 'B' }, { time: 2, event: 1, group: 'B' },
          { time: 4, event: 1, group: 'B' }, { time: 8, event: 1, group: 'B' },
          { time: 12, event: 1, group: 'B' }
        ],
        landmarks: [12], rmst_tau: 24
      }
    }));
    assert.equal(surv.group_count, 2);
    assert.equal(surv.log_rank.available, true);
    assert.ok(surv.log_rank.chi_square > 0);
    assert.ok(surv.log_rank.p_value < 1);
    assert.equal(surv.rmst_comparison.delta_rmst !== undefined, true);

    // tools/call 12: Table 1 baseline characteristics
    const table1 = structured(await client.callTool({
      name: 'generate_clinical_table1',
      arguments: {
        rows: [
          { group: 'A', age: 30, los: 2, sex: 'M' }, { group: 'A', age: 34, los: 3, sex: 'M' },
          { group: 'A', age: 38, los: 5, sex: 'M' }, { group: 'A', age: 42, los: 9, sex: 'M' },
          { group: 'A', age: 46, los: 20, sex: 'F' },
          { group: 'B', age: 40, los: 1, sex: 'M' }, { group: 'B', age: 44, los: 4, sex: 'M' },
          { group: 'B', age: 48, los: 6, sex: 'M' }, { group: 'B', age: 52, los: 7, sex: 'M' },
          { group: 'B', age: 56, los: 8, sex: 'M' }
        ],
        continuous: ['age'], nonnormal: ['los'], categorical: ['sex'], format: 'both'
      }
    }));
    const ageRow = table1.table.rows.find(r => r.variable === 'age');
    assert.equal(ageRow.overall.text, '43.00 ± 7.96');
    assert.equal(ageRow.test, "Welch's t-test");
    assert.ok(Math.abs(ageRow.p_value - 0.0369420377136) < 1e-9);
    const losRow = table1.table.rows.find(r => r.variable === 'los');
    assert.equal(losRow.overall.text, '5.50 [3.25, 7.75]');
    assert.equal(losRow.test, 'Mann-Whitney U');
    assert.equal(table1.table.rows.find(r => r.variable === 'sex').test, 'Fisher exact test');
    assert.match(table1.latex, /\\toprule/);
    assert.match(table1.compliance, /不构成医疗诊断/);

    // tools/call 13: propensity-score covariate balance with Kish ESS
    const balance = structured(await client.callTool({
      name: 'evaluate_covariate_balance_psm',
      arguments: {
        rows: [
          { treatment: 1, age: 40, sex: 1, w: 1 }, { treatment: 1, age: 45, sex: 1, w: 1 },
          { treatment: 1, age: 50, sex: 0, w: 1 }, { treatment: 1, age: 55, sex: 0, w: 1 },
          { treatment: 0, age: 30, sex: 1, w: 3 }, { treatment: 0, age: 40, sex: 0, w: 1 },
          { treatment: 0, age: 50, sex: 0, w: 1 }, { treatment: 0, age: 60, sex: 0, w: 1 }
        ],
        covariates: ['age', 'sex'], weight_field: 'w'
      }
    }));
    const ageBalance = balance.covariates.find(c => c.covariate === 'age');
    assert.ok(Math.abs(ageBalance.before.smd - 0.244948974278) < 1e-9);
    assert.ok(Math.abs(ageBalance.before.variance_ratio - 0.25) < 1e-12);
    const sexBalance = balance.covariates.find(c => c.covariate === 'sex');
    assert.equal(sexBalance.type, 'binary');
    assert.ok(Math.abs(sexBalance.before.smd - 0.534522483825) < 1e-9);
    assert.equal(sexBalance.after.smd, 0);
    assert.equal(sexBalance.ess.control, 3);
    assert.ok(Math.abs(sexBalance.ess.total - 6.25) < 1e-12);

    // tools/call 14: Table 2 logistic regression
    const regression = structured(await client.callTool({
      name: 'run_clinical_regression',
      arguments: {
        model: 'logistic',
        rows: [
          { event: 1, age: 41, trt: 1 }, { event: 0, age: 45, trt: 1 },
          { event: 1, age: 48, trt: 1 }, { event: 1, age: 52, trt: 1 },
          { event: 0, age: 55, trt: 1 }, { event: 1, age: 58, trt: 1 },
          { event: 0, age: 43, trt: 0 }, { event: 1, age: 47, trt: 0 },
          { event: 0, age: 50, trt: 0 }, { event: 0, age: 53, trt: 0 },
          { event: 1, age: 56, trt: 0 }, { event: 0, age: 59, trt: 0 }
        ],
        outcome: 'event',
        predictors: ['age', 'trt'],
        format: 'both'
      }
    }));
    assert.equal(regression.model, 'logistic');
    assert.equal(regression.multivariable.terms.length, 2);
    assert.equal(regression.effect_measure, 'OR');
    assert.ok(regression.multivariable.fit.auc >= 0 && regression.multivariable.fit.auc <= 1);
    assert.equal(regression.links.github, 'https://github.com/871922384/clinical-regression-models-cli');
    assert.match(regression.latex, /\\toprule/);

    // tools/call 15: stratified randomization with SHA-256 digest
    const allocation = structured(await client.callTool({
      name: 'generate_rct_randomization',
      arguments: {
        method: 'stratified', arms: ['Treatment', 'Control'], ratio: [1, 1], n: 24,
        block_sizes: [4, 6], strata: { center: ['C1', 'C2'], risk: ['low', 'high'] }, seed: 20270101
      }
    }));
    assert.equal(allocation.allocation.length, 24);
    assert.match(allocation.allocation_sha256, /^[0-9a-f]{64}$/);
    assert.equal(allocation.allocation_sha256,
      structured(await client.callTool({
        name: 'generate_rct_randomization',
        arguments: {
          method: 'stratified', arms: ['Treatment', 'Control'], ratio: [1, 1], n: 24,
          block_sizes: [4, 6], strata: { center: ['C1', 'C2'], risk: ['low', 'high'] }, seed: 20270101
        }
      })).allocation_sha256);
    assert.equal(allocation.links.github, 'https://github.com/871922384/clinical-trial-randomization-cli');

    // tools/call 16: kappa + Gwet AC1
    const agreement = structured(await client.callTool({
      name: 'evaluate_agreement_reliability',
      arguments: {
        method: 'kappa',
        rater1: [1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 1, 2, 2, 3, 4, 4, 5, 5, 1, 2],
        rater2: [1, 2, 3, 3, 2, 3, 4, 5, 5, 4, 1, 1, 2, 3, 4, 4, 5, 4, 2, 2]
      }
    }));
    assert.ok(Math.abs(agreement.kappa - 0.559748427672956) < 1e-12);
    assert.ok(Math.abs(agreement.ac1 - 0.563352826510721) < 1e-12);
    assert.equal(agreement.links.github, 'https://github.com/871922384/clinical-agreement-reliability-cli');

    // tools/call 17: GRADE summary of findings (OR -> risk, ARD, NNT, certainty)
    const grade = structured(await client.callTool({
      name: 'grade_evidence_sof',
      arguments: {
        outcomes: [
          {
            name: 'All-cause mortality', study_design: 'rct', measure: 'OR',
            effect: 2, ci_low: 1.2, ci_high: 3.4, acr: 0.2,
            downgrades: { risk_of_bias: 1, inconsistency: 0, indirectness: 0, imprecision: 0, publication_bias: 0 }
          },
          { name: 'Pain score', study_design: 'observational', measure: 'SMD', effect: -0.4, ci_low: -0.7, ci_high: -0.1 }
        ],
        format: 'both'
      }
    }));
    assert.equal(grade.outcome_count, 2);
    const mortality = grade.outcomes[0];
    assert.ok(Math.abs(mortality.corresponding_risk_per_1000 - 1000 / 3) < 1e-9);
    assert.ok(Math.abs(mortality.absolute_risk_difference_per_1000 - 1000 / 7.5) < 1e-9);
    assert.equal(mortality.nnt.type, 'NNTH');
    assert.ok(Math.abs(mortality.nnt.value - 7.5) < 1e-12);
    assert.equal(mortality.certainty.level, 'Moderate');
    assert.equal(mortality.certainty.symbol, '⊕⊕⊕◯');
    assert.equal(grade.outcomes[1].absolute_risk_difference_per_1000, null);
    assert.match(grade.latex, /\\toprule/);
    assert.equal(grade.links.github, 'https://github.com/871922384/clinical-evidence-grading-grade-cli');

    // tools/call 18: Rubin + Barnard-Rubin pooling (reference values from R)
    const pooled = structured(await client.callTool({
      name: 'pool_multiple_imputation_rubin',
      arguments: {
        imputations: [
          { estimate: 1.20, variance: 0.040 }, { estimate: 1.50, variance: 0.050 },
          { estimate: 1.35, variance: 0.045 }, { estimate: 1.40, variance: 0.047 },
          { estimate: 1.45, variance: 0.043 }
        ],
        df_com: 100,
        alpha: 0.05
      }
    }));
    const rubin = pooled.imputation_pooling;
    assert.ok(Math.abs(rubin.qbar - 1.38) < 1e-12);
    assert.ok(Math.abs(rubin.total - 0.0609) < 1e-12);
    assert.ok(Math.abs(rubin.pooled_se - 0.246779253585061) < 1e-12);
    assert.ok(Math.abs(rubin.riv - 0.353333333333333) < 1e-12);
    assert.ok(Math.abs(rubin.lambda - 0.261083743842365) < 1e-12);
    assert.ok(Math.abs(rubin.df_old - 58.681381274475) < 1e-9);
    assert.ok(Math.abs(rubin.df_adj - 32.422792743537) < 1e-9);
    assert.ok(Math.abs(rubin.fmi - 0.285042878378264) < 1e-12);
    assert.equal(pooled.links.github, 'https://github.com/871922384/missing-data-rubins-rules-cli');

    // tools/call 19: R-parity p.adjust (7 methods)
    const adjusted = structured(await client.callTool({
      name: 'adjust_multiple_testing_fdr',
      arguments: { mode: 'adjust', p_values: [0.01, 0.04, 0.03, 0.005, 0.2], alpha: 0.05 }
    }));
    const byMethod = Object.fromEntries(adjusted.adjustment.methods.map(m => [m.method, m.rows.map(r => r.adjusted_p)]));
    assert.ok(Math.abs(byMethod.hommel[2] - 0.06) < 1e-15);
    assert.ok(Math.abs(byMethod.by[0] - 0.0570833333333333) < 1e-15);
    assert.ok(Math.abs(byMethod.sidak[0] - 0.0490099501) < 1e-15);
    assert.equal(adjusted.links.github, 'https://github.com/871922384/clinical-multiple-testing-fdr-cli');

    // tools/call 20: Lan-DeMets O'Brien-Fleming four-look boundaries
    const spending = structured(await client.callTool({
      name: 'adjust_multiple_testing_fdr',
      arguments: { mode: 'spending', looks: [0.25, 0.5, 0.75, 1.0], family: 'of', alpha: 0.05 }
    }));
    const zBounds = spending.spending.looks.map(l => l.z_boundary);
    assert.ok(Math.abs(zBounds[0] - 4.333) < 0.001);
    assert.ok(Math.abs(zBounds[1] - 2.963) < 0.001);
    assert.ok(Math.abs(zBounds[2] - 2.359) < 0.001);
    assert.ok(Math.abs(zBounds[3] - 2.014) < 0.001);

    // tools/call 21: competing-risks Aalen-Johansen CIF + Gray test (R 4.6.1 values)
    const cif = structured(await client.callTool({
      name: 'analyze_competing_risks_cif',
      arguments: {
        observations: [
          { time: 2, status: 1, group: 'A' }, { time: 4, status: 2, group: 'A' },
          { time: 5, status: 0, group: 'A' }, { time: 6, status: 1, group: 'A' },
          { time: 8, status: 2, group: 'A' }, { time: 10, status: 1, group: 'A' },
          { time: 12, status: 0, group: 'A' }, { time: 14, status: 1, group: 'A' },
          { time: 16, status: 2, group: 'A' }, { time: 18, status: 0, group: 'A' },
          { time: 20, status: 1, group: 'A' }, { time: 24, status: 0, group: 'A' },
          { time: 1, status: 1, group: 'B' }, { time: 3, status: 1, group: 'B' },
          { time: 4, status: 2, group: 'B' }, { time: 5, status: 1, group: 'B' },
          { time: 7, status: 0, group: 'B' }, { time: 9, status: 1, group: 'B' },
          { time: 11, status: 2, group: 'B' }, { time: 13, status: 1, group: 'B' },
          { time: 15, status: 0, group: 'B' }, { time: 17, status: 1, group: 'B' },
          { time: 19, status: 2, group: 'B' }, { time: 22, status: 1, group: 'B' }
        ],
        cause: 1, landmarks: [6, 12, 24]
      }
    }));
    assert.equal(cif.group_count, 2);
    assert.equal(cif.groups[0].landmarks[1].n_at_risk, 6);
    assert.ok(Math.abs(cif.groups[0].landmarks[1].cif - 0.268518518518518) < 1e-12);
    assert.ok(cif.groups[0].landmarks[1].bias > 0);
    assert.equal(cif.groups[0].partition.ok, true);
    assert.equal(cif.gray_test.available, true);
    assert.ok(Math.abs(cif.gray_test.statistic - 0.451795897585811) < 1e-10);
    assert.equal(cif.links.github, 'https://github.com/871922384/clinical-competing-risks-cif-cli');

    // tools/call 22: graph-theoretical network meta-analysis (R 4.6.1 values)
    const nma = structured(await client.callTool({
      name: 'run_network_meta_analysis',
      arguments: {
        model: 're',
        contrasts: [
          { study: 'S01', treat1: 'Drug_A', treat2: 'Placebo', effect: -0.405465108108, se: 0.264837476368 },
          { study: 'S02', treat1: 'Drug_A', treat2: 'Placebo', effect: -1.319085611426, se: 0.286468446994 },
          { study: 'S03', treat1: 'Drug_B', treat2: 'Placebo', effect: -0.510022584528, se: 0.229337124167 },
          { study: 'S04', treat1: 'Drug_B', treat2: 'Placebo', effect: -0.276753001920, se: 0.279808366156 },
          { study: 'S05', treat1: 'Drug_C', treat2: 'Placebo', effect: -0.510825623766, se: 0.253722289127 },
          { study: 'S06', treat1: 'Drug_D', treat2: 'Placebo', effect: -0.735471804965, se: 0.361889342517 },
          { study: 'S07', treat1: 'Drug_A', treat2: 'Drug_B', effect: 0.347232695669, se: 0.293872703095 },
          { study: 'S08', treat1: 'Drug_A', treat2: 'Drug_B', effect: -0.032789822823, se: 0.239922329128 },
          { study: 'S09', treat1: 'Drug_A', treat2: 'Drug_C', effect: 0.417618494158, se: 0.321363600014 },
          { study: 'S10', treat1: 'Drug_B', treat2: 'Drug_C', effect: 0.431272992064, se: 0.324804505906 },
          { study: 'S11', treat1: 'Drug_B', treat2: 'Drug_D', effect: 0.927340568061, se: 0.371598706419 },
          { study: 'S12', treat1: 'Drug_A', treat2: 'Drug_C', effect: 0.075106474483, se: 0.264548656765 },
          { study: 'S12', treat1: 'Drug_A', treat2: 'Placebo', effect: -0.383228966661, se: 0.244836552706 },
          { study: 'S12', treat1: 'Drug_C', treat2: 'Placebo', effect: -0.458335441145, se: 0.250082095031 }
        ]
      }
    }));
    assert.equal(nma.network.treatments.length, 5);
    assert.equal(nma.network.multi_arm_studies[0], 'S12');
    assert.ok(Math.abs(nma.heterogeneity.tau2 - 0.044178224425813) < 1e-10);
    assert.ok(Math.abs(nma.heterogeneity.Q_total - 14.225300267989493) < 1e-8);
    assert.ok(Math.abs(nma.p_scores.sum - 2.5) < 1e-12);
    assert.equal(nma.p_scores.ranking[0].treatment, 'Drug_D');
    assert.equal(nma.league_table.matrix.length, 5);
    assert.equal(nma.node_splitting.available, true);
    assert.equal(nma.links.github, 'https://github.com/871922384/clinical-network-meta-analysis-cli');

    // tools/call 23: balanced PubMed / Europe PMC query with PRISMA-S record
    const query = structured(await client.callTool({
      name: 'build_pubmed_clinical_query',
      arguments: {
        mesh_term: 'Sepsis', design: 'randomized_trial', synonyms: ['septicemia'],
        intervention: 'early goal-directed therapy', comparator: 'usual care',
        outcome: 'mortality', scope: 'narrow'
      }
    }));
    assert.match(query.pubmed_query, /"Sepsis"\[MeSH Terms\]/);
    assert.match(query.europe_pmc_query, /MESH:"Sepsis"/);
    assert.equal(query.parentheses_balanced, true);
    assert.match(query.prisma_s_record, /^PRISMA-S/);
    assert.equal(query.links.mesh_en, 'https://global.jikeyan.cn/en/mesh/');
    assert.deepEqual(query.pico_elements_used, ['intervention', 'comparator', 'outcome']);

    // tools/call 24: PRISMA 2020 SVG flow and four conservation identities
    const prisma = structured(await client.callTool({
      name: 'generate_prisma_2020_flow',
      arguments: {
        records_databases: 1200, records_registers: 80, records_identified_total: 1280,
        duplicates_removed: 200, records_screened: 1080, records_excluded: 900,
        reports_sought: 180, reports_not_retrieved: 0, reports_assessed: 180,
        reports_excluded: 40, studies_included: 140
      }
    }));
    assert.equal(prisma.valid, true);
    assert.equal(prisma.checks.length, 4);
    assert.equal(prisma.derived.identified_total, 1280);
    assert.match(prisma.svg, /^<svg /);
    assert.match(prisma.svg, /<\/svg>$/);
    assert.match(prisma.svg, /Studies included in review/);
    assert.match(prisma.markdown_table, /\| Studies included in review \| 140 \|/);
    assert.equal(prisma.svg_filename, 'prisma-2020-flow.svg');

    // tools/call 25: prediction-model calibration + DCA
    const calib = structured(await client.callTool({
      name: 'evaluate_model_calibration',
      arguments: {
        probabilities: [0.02, 0.05, 0.08, 0.12, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4,
          0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9],
        outcomes: [0, 0, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1]
      }
    }));
    assert.ok(Math.abs(calib.auc.value - 0.864583333333) < 1e-9);
    assert.ok(Math.abs(calib.brier.score - 0.179185) < 1e-12);
    assert.equal(calib.hosmer_lemeshow.df, 8);
    assert.equal(calib.net_benefit.rows.length, 6);
    assert.equal(calib.links.github, 'https://github.com/871922384/jikeyan-research-mcp');

    // tools/call 26: cluster-RCT ICC + design effect
    const icc = structured(await client.callTool({
      name: 'calculate_cluster_rct_icc',
      arguments: {
        mode: 'icc',
        clusters: [
          { cluster: 'c1', n: 5, mean: 10, sd: 2 }, { cluster: 'c2', n: 4, mean: 12, sd: 1.5 },
          { cluster: 'c3', n: 6, mean: 11, sd: 2.5 }, { cluster: 'c4', n: 5, mean: 15, sd: 3 },
          { cluster: 'c5', n: 3, mean: 13, sd: 1 }, { cluster: 'c6', n: 7, mean: 14, sd: 2.2 },
          { cluster: 'c7', n: 4, mean: 9, sd: 1.8 }, { cluster: 'c8', n: 5, mean: 16, sd: 2.6 }
        ]
      }
    }));
    assert.ok(Math.abs(icc.icc_analysis.icc - 0.493101620597) < 1e-9);
    assert.ok(Math.abs(icc.icc_analysis.design_effect - 2.89112599548) < 1e-9);
    assert.equal(icc.icc_analysis.total_n, 39);

    // tools/call 27: interrupted time series (OLS + Newey-West)
    const its = structured(await client.callTool({
      name: 'run_interrupted_time_series',
      arguments: {
        outcomes: [100, 102, 101, 104, 103, 105, 107, 106, 108, 109, 110, 112,
          118, 120, 119, 122, 123, 124, 126, 125, 127, 128, 130, 131],
        intervention_index: 12, horizons: [1, 12]
      }
    }));
    assert.ok(Math.abs(its.ols.coefficients[2].estimate - 5.75990675991) < 1e-9);
    assert.ok(Math.abs(its.newey_west.coefficients[3].se - 0.055441630305) < 1e-9);
    assert.ok(Math.abs(its.durbin_watson - 2.98191396191) < 1e-9);
    assert.equal(its.counterfactual.rows.length, 2);

    // tools/call 28: nonparametric Mann-Whitney U
    const np = structured(await client.callTool({
      name: 'run_nonparametric_clinical_test',
      arguments: {
        method: 'mann_whitney',
        x: [12, 15, 14, 10, 18, 16, 13, 11, 17, 19],
        y: [16, 19, 18, 21, 22, 17, 20, 15, 23, 24]
      }
    }));
    assert.equal(np.u, 12.5);
    assert.ok(Math.abs(np.z + 2.84007706513) < 1e-9);
    assert.ok(Math.abs(np.p_value - 0.00451026363118) < 1e-9);
    assert.equal(np.hodges_lehmann_shift, 5);
  });
});

test('MCP stdio E2E: zod validation errors are returned as tool errors, not protocol errors', { timeout: 30000 }, async () => {
  await withClient(async client => {
    const bad = await client.callTool({ name: 'calculate_sample_size', arguments: { method: 'not_a_method' } });
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /Error|Invalid/i);
    const good = await client.callTool({ name: 'calculate_sample_size', arguments: { method: 'two_proportions' } });
    assert.equal(good.isError, undefined);
  });
});

test('MCP stdio E2E: optional Academic BYOK flags activate and never leak secret values', { timeout: 30000 }, async () => {
  const secrets = {
    OPENALEX_API_KEY: 'e2e-openalex-key-value',
    OPENALEX_MAILTO: 'e2e-openalex@example.org',
    NCBI_API_KEY: 'e2e-ncbi-key-value',
    NCBI_EMAIL: 'e2e-ncbi@example.org',
    SEMANTIC_SCHOLAR_API_KEY: 'e2e-s2-key-value',
    UNPAYWALL_EMAIL: 'e2e-unpaywall@example.org',
    CROSSREF_MAILTO: 'e2e-crossref@example.org'
  };
  await withClient(async client => {
    const result = await client.callTool({ name: 'get_academic_byok_status', arguments: { verbose: true } });
    const data = structured(result);
    assert.equal(data.active_count, 7);
    assert.equal(data.rate_limit_tier.tier, 'byok_enhanced');
    assert.ok(Object.entries(data.channels).every(([key, channel]) =>
      key === 'jikeyan_tool_api_key'
        ? channel.configured === false
        : channel.configured === true && channel.registration_url.startsWith('https://')));
    const payload = result.content.map(part => part.text).join('\n');
    for (const value of Object.values(secrets)) assert.ok(!payload.includes(value), `secret leaked: ${value}`);
  }, secrets);
});

test('MCP stdio E2E: hosted pilot key is reported as a boolean and never leaked', { timeout: 30000 }, async () => {
  const key = 'e2e-hosted-pilot-key-4a7d19';
  await withClient(async client => {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 44);
    const result = await client.callTool({ name: 'get_academic_byok_status', arguments: { verbose: true } });
    const data = structured(result);
    assert.equal(data.jikeyan_tool_api_key, true);
    assert.equal(data.channels.jikeyan_tool_api_key.configured, true);
    assert.equal(data.active_count, 1);
    assert.equal(data.hosted_tools.jikeyan_tool_api_key, true);
    const payload = result.content.map(part => part.text).join('\n');
    assert.ok(!payload.includes(key), 'hosted key leaked');
  }, { JIKEYAN_TOOL_API_KEY: key });
});

test('MCP stdio E2E: hosted spend gate rejects a call without confirm_spend: true', { timeout: 30000 }, async () => {
  await withClient(async client => {
    const blocked = await client.callTool({
      name: 'run_hosted_reference_check',
      arguments: { quote_id: 'q_2027_7f3a91', max_points: 5, confirm_spend: false }
    });
    assert.equal(blocked.isError, true);
    assert.match(blocked.content[0].text, /Error|Invalid|confirm_spend/i);
  }, { JIKEYAN_TOOL_API_KEY: 'e2e-hosted-pilot-key-4a7d19' });
});

test('MCP stdio E2E: manuscript-review consent and spend gates reject before any network call', { timeout: 30000 }, async () => {
  const args = { quote_id: 'q_ms_2027_9c4e21', max_points: 280, private_upload_consent: true, confirm_spend: true };
  await withClient(async client => {
    for (const blockedArgs of [
      { ...args, confirm_spend: false },
      { ...args, private_upload_consent: false },
      { quote_id: args.quote_id, max_points: 280, private_upload_consent: true }
    ]) {
      const blocked = await client.callTool({ name: 'run_hosted_manuscript_review', arguments: blockedArgs });
      assert.equal(blocked.isError, true);
      assert.match(blocked.content[0].text, /Error|Invalid|confirm_spend|consent/i);
    }
    const recheckBlocked = await client.callTool({
      name: 'recheck_hosted_manuscript_review', arguments: { action: 'delete_artifact' }
    });
    assert.equal(recheckBlocked.isError, true);
    assert.match(recheckBlocked.content[0].text, /artifact_id_required|Error/i);
  }, { JIKEYAN_TOOL_API_KEY: 'e2e-hosted-pilot-key-4a7d19' });
});
