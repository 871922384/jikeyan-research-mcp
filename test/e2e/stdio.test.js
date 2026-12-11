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
  const client = new Client({ name: 'jikeyan-e2e-test', version: '1.2.0' }, { capabilities: {} });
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

test('MCP stdio E2E: initialize -> tools/list (12) -> tools/call (7 local tools)', { timeout: 30000 }, async () => {
  await withClient(async client => {
    // initialize
    const server = client.getServerVersion();
    assert.equal(server.name, 'jikeyan-research-mcp');
    assert.equal(server.version, '1.2.0');
    assert.ok(client.getServerCapabilities().tools);

    // tools/list
    const { tools } = await client.listTools();
    assert.equal(tools.length, 12);
    assert.deepEqual(tools.map(t => t.name).sort(), [
      'calculate_sample_size', 'design_clinical_study_protocol', 'generate_shift_cycle',
      'generate_submission_timeline', 'get_2027_holiday_shift_calendar', 'lookup_clinical_glossary',
      'lookup_doi_pmid', 'recommend_clinical_stat', 'reporting_checklist',
      'search_oa_medical_journals', 'search_open_access', 'search_sci_phrasebank'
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
