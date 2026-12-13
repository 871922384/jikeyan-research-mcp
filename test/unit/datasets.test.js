import test from 'node:test';
import assert from 'node:assert/strict';
import { read, readJson, parseCsv, ROOT } from './helpers.js';
import { loadPhrasebank, loadDecisionTree, loadChecklists, loadShiftTemplates, loadGlossary, loadStudyProtocols } from '../../src/lib/data.js';
import { matchRule } from '../../src/tools/recommend-clinical-stat.js';

const SECTIONS = ['Abstract', 'Introduction', 'Methods', 'Ethics & Statistics', 'Results',
  'Discussion & Limitations', 'Cover Letter', 'Response to Reviewers'];

test('phrasebank JSONL: >= 120 rows, 8 sections x 16, unique ids and bilingual content', () => {
  const rows = loadPhrasebank();
  assert.ok(rows.length >= 120);
  assert.equal(rows.length, 128);
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  for (const section of SECTIONS) {
    assert.equal(rows.filter(r => r.section === section).length, 16, section);
  }
  for (const r of rows) {
    assert.deepEqual(Object.keys(r).sort(), ['category', 'en', 'id', 'section', 'zh']);
    assert.ok(r.en.length > 25 && r.zh.length > 8, r.id);
    assert.ok(/[.!?]$/.test(r.en.trim()), `${r.id} English must end with punctuation`);
    assert.ok(r.category.length > 2);
    assert.equal((r.en.match(/\[[^\]]+\]/g) ?? []).length,
      (r.zh.match(/\[[^\]]+\]/g) ?? []).length, `${r.id} placeholder counts must match`);
  }
  const raw = read('datasets/sci-medical-phrasebank-bilingual.jsonl');
  assert.equal(raw.trim().split('\n').length, 128);
});

test('phrasebank CSV mirrors JSONL byte-for-byte at the field level', () => {
  const csv = read('datasets/sci-medical-phrasebank-bilingual.csv');
  assert.ok(csv.includes('\r\n'));
  const table = parseCsv(csv);
  assert.equal(table.length, 129); // header + 128 rows
  assert.deepEqual(table[0], ['id', 'section', 'category', 'en', 'zh']);
  const rows = loadPhrasebank();
  table.slice(1).forEach((line, i) => {
    assert.deepEqual(line, [rows[i].id, rows[i].section, rows[i].category, rows[i].en, rows[i].zh]);
  });
});

test('decision tree: 49 rules, consistent metadata and total input coverage', () => {
  const tree = loadDecisionTree();
  assert.equal(tree.rule_count, tree.rules.length);
  assert.ok(tree.rules.length >= 40);
  assert.equal(tree.license, 'CC-BY-4.0');
  assert.equal(new Set(tree.rules.map(r => r.id)).size, tree.rules.length);
  for (const rule of tree.rules) {
    for (const key of Object.keys(rule.when)) {
      assert.ok(key in tree.inputs, `${rule.id} unknown input ${key}`);
      assert.ok(tree.inputs[key].includes(rule.when[key]), `${rule.id} invalid ${key}`);
    }
    assert.ok(rule.primary_test && rule.nonparametric_alternative && rule.effect_size && rule.r_code && rule.python_code && rule.notes);
    assert.ok(Array.isArray(rule.assumptions) && rule.assumptions.length >= 2);
  }
  let combos = 0;
  for (const outcome_type of tree.inputs.outcome_type)
    for (const groups of tree.inputs.groups)
      for (const design of tree.inputs.design)
        for (const distribution of tree.inputs.distribution)
          for (const covariates of tree.inputs.covariates) {
            assert.ok(matchRule(tree.rules, { outcome_type, groups, design, distribution, covariates }),
              `no rule for ${outcome_type}/${groups}/${design}/${distribution}/${covariates}`);
            combos++;
          }
  assert.equal(combos, 180);
});

test('reporting checklists: 6 standards, >= 200 items, unique numbers, official URLs', () => {
  const corpus = loadChecklists();
  assert.equal(corpus.standard_count, corpus.standards.length);
  assert.equal(corpus.license, 'CC-BY-4.0');
  assert.deepEqual(corpus.standards.map(s => s.id), ['CONSORT', 'STROBE', 'PRISMA', 'TRIPOD', 'CARE', 'STARD']);
  assert.ok(corpus.standards.reduce((a, s) => a + s.item_count, 0) >= 200);
  for (const s of corpus.standards) {
    assert.equal(s.item_count, s.items.length, s.id);
    assert.equal(new Set(s.items.map(i => i.number)).size, s.items.length, s.id);
    assert.match(s.official_url, /^https:\/\/www\.equator-network\.org\//);
    assert.ok(s.version && s.scope);
    assert.ok(s.items.every(i => i.number && i.section && i.requirement.length > 10));
  }
});

test('shift templates: >= 16 templates, valid codes, honest hours', () => {
  const corpus = loadShiftTemplates();
  assert.ok(corpus.template_count >= 16);
  assert.equal(corpus.template_count, corpus.templates.length);
  assert.equal(corpus.license, 'CC-BY-4.0');
  assert.equal(new Set(corpus.templates.map(t => t.id)).size, corpus.templates.length);
  for (const t of corpus.templates) {
    assert.ok(t.cycle.length >= 1 && t.cycle.length <= 31, t.id);
    assert.equal(t.cycle_length_days, t.cycle.length, t.id);
    const codes = new Set(t.shift_types.map(s => s.code));
    assert.ok(t.cycle.every(c => codes.has(c)), `${t.id} undefined code`);
    assert.equal(t.estimated_hours_per_cycle,
      t.cycle.reduce((a, c) => a + t.shift_types.find(s => s.code === c).hours, 0), t.id);
    for (const s of t.shift_types) {
      if (!s.start || !s.end) {
        assert.equal(s.hours, 0, `${t.id}/${s.code}`);
        continue;
      }
      const [sh, sm] = s.start.split(':').map(Number);
      const [eh, em] = s.end.split(':').map(Number);
      let minutes = (eh * 60 + em) - (sh * 60 + sm);
      if (minutes <= 0) minutes += 1440;
      assert.equal(s.hours, minutes / 60, `${t.id}/${s.code} hours vs start/end`);
      assert.equal(s.overnight, (eh * 60 + em) <= (sh * 60 + sm), `${t.id}/${s.code} overnight flag`);
    }
    assert.ok(t.notes && t.region && t.description);
  }
});

test('glossary dataset: 120 bilingual terms, 15 categories, formulas, pitfalls and first-party links', () => {
  const corpus = loadGlossary();
  assert.equal(corpus.license, 'CC-BY-4.0');
  assert.equal(corpus.term_count, 120);
  assert.equal(corpus.terms.length, 120);
  assert.equal(new Set(corpus.terms.map(t => t.slug)).size, 120);
  assert.equal(corpus.categories.length, 15);
  const categoryIds = new Set(corpus.categories.map(c => c.id));
  for (const term of corpus.terms) {
    assert.ok(categoryIds.has(term.category), term.slug);
    assert.ok(term.term && term.formula && term.pitfall && term.sentence, term.slug);
    assert.ok(term.definition.en.length > 30 && term.definition['zh-CN'].length > 10, term.slug);
    assert.equal(term.links.zh, `https://jikeyan.cn/glossary/${term.slug}/`);
    assert.equal(term.links.en, `https://global.jikeyan.cn/en/glossary/${term.slug}/`);
  }
});

test('study protocol blueprints: eight designs with PICO, standards, methods, bias controls and timelines', () => {
  const corpus = loadStudyProtocols();
  assert.equal(corpus.license, 'CC-BY-4.0');
  assert.equal(corpus.blueprint_count, 8);
  assert.equal(corpus.blueprints.length, 8);
  assert.deepEqual(corpus.study_types.sort(), ['case_control', 'case_report', 'cohort', 'cross_sectional',
    'diagnostic', 'meta_analysis', 'prediction_model', 'rct']);
  for (const bp of corpus.blueprints) {
    assert.ok(bp.name.en && bp.name.zh, bp.id);
    assert.ok(Object.keys(bp.elements).length >= 5, bp.id);
    assert.ok(bp.reporting_standard.id && bp.reporting_standard.official_url, bp.id);
    assert.ok(Object.keys(bp.recommended_methods).length >= 1, bp.id);
    assert.ok(bp.sample_size.entry.en && bp.sample_size.formula_hint.zh, bp.id);
    assert.ok(bp.bias_controls.length >= 3, bp.id);
    assert.ok(bp.timeline.typical_weeks > 0 && bp.timeline.phases.length >= 3, bp.id);
    assert.ok(bp.links.tool_zh.startsWith('https://jikeyan.cn/tools/'), bp.id);
    assert.ok(bp.links.guideline_en.startsWith('https://global.jikeyan.cn/en/checklists/'), bp.id);
  }
  assert.match(corpus.compliance_note, /research methodology planning only/i);
});

test('datasets/README.md: HuggingFace card frontmatter, fields, compliance and BibTeX', () => {
  const card = read('datasets/README.md');
  assert.ok(card.startsWith('---\n'));
  assert.match(card, /license:\s*\n\s*- cc-by-4\.0/);
  assert.match(card, /language:\s*\n\s*- en\s*\n\s*- zh/);
  assert.match(card, /num_examples: 128/);
  assert.match(card, /version: 1\.3\.0/);
  assert.match(card, /@misc\{jikeyan_research_mcp_datasets_2026/);
  assert.match(card, /No patient data|compliance statement/i);
  assert.match(card, /Field reference/);
  assert.match(card, /BibTeX|Citation/);
});

test('ecosystem manifests are valid JSON and consistent with package.json', () => {
  const pkg = readJson('package.json');
  const registry = readJson('server.json');
  const glama = readJson('glama.json');
  assert.equal(pkg.name, 'jikeyan-research-mcp');
  assert.equal(pkg.bin['jikeyan-research-mcp'], './bin/jikeyan-research-mcp.js');
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.engines.node, '>=20');
  assert.equal(pkg.repository.url, 'https://github.com/871922384/jikeyan-research-mcp');
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ['@modelcontextprotocol/sdk', 'zod']);
  assert.match(pkg.scripts.test, /^node --test/);
  for (const kw of ['mcp', 'clinical-research', 'biostatistics', 'pubmed', 'open-access', 'nursing', 'shift-schedule', 'sci-writing', 'literature-search', 'citation-graph', 'clinicaltrials-gov']) {
    assert.ok(pkg.keywords.includes(kw), kw);
  }
  assert.equal(registry.name, 'io.github.871922384/jikeyan-research-mcp');
  assert.equal(registry.version, pkg.version);
  assert.equal(registry.packages[0].version, pkg.version);
  assert.match(registry.description, /44 tools and 8 CC-BY-4\.0 datasets/);
  assert.equal(registry.packages[0].identifier, 'jikeyan-research-mcp');
  assert.equal(registry.packages[0].transport.type, 'stdio');
  const envVars = registry.packages[0].environmentVariables;
  assert.equal(envVars.length, 9);
  assert.deepEqual(envVars.map(v => v.name), [
    'OPENALEX_API_KEY', 'OPENALEX_MAILTO', 'NCBI_API_KEY', 'NCBI_EMAIL',
    'SEMANTIC_SCHOLAR_API_KEY', 'UNPAYWALL_EMAIL', 'CROSSREF_MAILTO',
    'JIKEYAN_TOOL_API_KEY', 'JIKEYAN_API_BASE_URL'
  ]);
  assert.ok(envVars.every(v => v.isRequired === false));
  assert.ok(envVars.filter(v => v.name !== 'JIKEYAN_API_BASE_URL').every(v => v.isSecret === true));
  assert.equal(envVars.find(v => v.name === 'JIKEYAN_API_BASE_URL').isSecret, false);
  assert.equal(pkg.version, '2.3.0');
  assert.equal(glama.repository, 'https://github.com/871922384/jikeyan-research-mcp');
  assert.equal(glama.requiresAuth, false);
  assert.match(glama.description, /44 tools/);
  assert.match(read('smithery.yaml'), /44 tools/);
  assert.match(read('smithery.yaml'), /type: stdio/);
  assert.match(read('LICENSE'), /MIT License/);
  assert.match(read('.gitignore'), /node_modules/);
  assert.ok(read('bin/jikeyan-research-mcp.js').startsWith('#!/usr/bin/env node'));
  assert.ok(new URL('package.json', ROOT).pathname.endsWith('/package.json'));
});
