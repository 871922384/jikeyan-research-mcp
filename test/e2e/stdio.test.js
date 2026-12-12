import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const BIN = fileURLToPath(new URL('../../bin/jikeyan-research-mcp.js', import.meta.url));

async function withClient(fn) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN],
    stderr: 'pipe'
  });
  const client = new Client({ name: 'jikeyan-e2e-test', version: '1.5.0' }, { capabilities: {} });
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

test('MCP stdio E2E: initialize -> tools/list (20) -> tools/call (15 local tools)', { timeout: 30000 }, async () => {
  await withClient(async client => {
    // initialize
    const server = client.getServerVersion();
    assert.equal(server.name, 'jikeyan-research-mcp');
    assert.equal(server.version, '1.5.0');
    assert.ok(client.getServerCapabilities().tools);

    // tools/list
    const { tools } = await client.listTools();
    assert.equal(tools.length, 20);
    assert.deepEqual(tools.map(t => t.name).sort(), [
      'calculate_sample_size', 'calculate_survival_km_logrank', 'design_clinical_study_protocol',
      'evaluate_agreement_reliability', 'evaluate_covariate_balance_psm', 'evaluate_diagnostic_accuracy',
      'generate_clinical_table1', 'generate_rct_randomization', 'generate_shift_cycle',
      'generate_submission_timeline', 'get_2027_holiday_shift_calendar', 'lookup_clinical_glossary',
      'lookup_doi_pmid', 'recommend_clinical_stat', 'reporting_checklist', 'run_clinical_regression',
      'run_meta_analysis', 'search_oa_medical_journals', 'search_open_access', 'search_sci_phrasebank'
    ]);
    for (const t of tools) {
      assert.equal(t.inputSchema.type, 'object');
      assert.ok(Object.keys(t.inputSchema.properties).length > 0, `${t.name} missing properties`);
      assert.ok(t.description.length > 100);
      assert.equal(t.annotations.readOnlyHint, true);
    }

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
