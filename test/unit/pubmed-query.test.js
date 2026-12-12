import test from 'node:test';
import assert from 'node:assert/strict';
import * as query from '../../src/tools/build-pubmed-clinical-query.js';

const DESIGNS = Object.keys(query.__testing.DESIGNS);

test('build_pubmed_clinical_query: exactly ten study designs are supported', () => {
  assert.equal(DESIGNS.length, 10);
  assert.deepEqual(DESIGNS, [
    'randomized_trial', 'observational_cohort', 'case_control', 'cross_sectional',
    'systematic_review', 'meta_analysis', 'diagnostic_accuracy', 'prediction_model',
    'quality_improvement', 'translational_research'
  ]);
});

test('build_pubmed_clinical_query: every design yields balanced PubMed and Europe PMC queries', () => {
  for (const design of DESIGNS) {
    const { data } = query.run({ mesh_term: 'Sepsis', design });
    assert.equal(data.parentheses_balanced, true, design);
    assert.equal(query.__testing.isBalanced(data.pubmed_query), true, design);
    assert.equal(query.__testing.isBalanced(data.europe_pmc_query), true, design);
    assert.match(data.pubmed_query, /"Sepsis"\[MeSH Terms\]/);
    assert.match(data.europe_pmc_query, /MESH:"Sepsis"/);
    assert.ok(data.pubmed_query.length > 60, design);
  }
});

test('build_pubmed_clinical_query: broad scope OR-s synonyms and adds no PICO limit', () => {
  const { data, markdown } = query.run({
    mesh_term: 'Acute Kidney Injury',
    design: 'observational_cohort',
    synonyms: ['AKI', 'acute renal failure'],
    intervention: 'contrast',
    scope: 'broad'
  });
  assert.match(data.pubmed_query, /"AKI"\[Title\/Abstract\]/);
  assert.match(data.pubmed_query, /"acute renal failure"\[Title\/Abstract\]/);
  assert.ok(!data.pubmed_query.includes('"contrast"[Title/Abstract]'));
  assert.deepEqual(data.pico_elements_used, []);
  assert.match(markdown, /^# PubMed \/ Europe PMC clinical query/);
});

test('build_pubmed_clinical_query: narrow scope includes every supplied PICO element', () => {
  const { data } = query.run({
    mesh_term: 'Sepsis',
    design: 'randomized_trial',
    synonyms: ['septicemia'],
    intervention: 'early goal-directed therapy',
    comparator: 'usual care',
    outcome: 'mortality',
    scope: 'narrow'
  });
  for (const term of ['early goal-directed therapy', 'usual care', 'mortality']) {
    assert.ok(data.pubmed_query.includes(`"${term}"[Title/Abstract]`), term);
    assert.ok(data.europe_pmc_query.includes(`TITLE_ABS:"${term}"`), term);
  }
  assert.deepEqual(data.pico_elements_used, ['intervention', 'comparator', 'outcome']);
  assert.match(data.pubmed_query, /"septicemia"\[Title\/Abstract\]/);
});

test('build_pubmed_clinical_query: narrow scope without PICO adds a has-abstract limit', () => {
  const { data } = query.run({ mesh_term: 'Delirium', design: 'cross_sectional', scope: 'narrow' });
  assert.ok(data.pubmed_query.endsWith('hasabstract[text]'));
  assert.ok(data.europe_pmc_query.endsWith('HAS_ABSTRACT:Y'));
  assert.deepEqual(data.limits, ['has abstract']);
});

test('build_pubmed_clinical_query: PRISMA-S record and links are complete', () => {
  const { data } = query.run({ mesh_term: 'Sepsis', design: 'meta_analysis' });
  assert.match(data.prisma_s_record, /^PRISMA-S \| database: PubMed \| date: \d{4}-\d{2}-\d{2}/);
  assert.ok(data.prisma_s_record.includes(data.pubmed_query));
  assert.ok(data.prisma_s_record.includes(data.europe_pmc_query));
  assert.equal(data.links.mesh_en, 'https://global.jikeyan.cn/en/mesh/');
  assert.equal(data.links.pubmed, 'https://pubmed.ncbi.nlm.nih.gov/');
  assert.match(data.compliance, /not medical advice/);
});

test('build_pubmed_clinical_query: quotes and newlines are stripped from user terms', () => {
  const { data } = query.run({
    mesh_term: 'Sepsis" OR "everything',
    design: 'randomized_trial',
    synonyms: ['septic\nemia']
  });
  assert.equal(data.parentheses_balanced, true);
  assert.ok(!data.pubmed_query.includes('"everything"'));
  assert.match(data.pubmed_query, /"septic emia"\[Title\/Abstract\]/);
});

test('build_pubmed_clinical_query: balanced-parenthesis helper ignores quoted parentheses', () => {
  const { isBalanced } = query.__testing;
  assert.equal(isBalanced('(a OR "b)")'), true);
  assert.equal(isBalanced('(a OR b'), false);
  assert.equal(isBalanced('a) OR (b'), false);
  assert.equal(isBalanced('"unclosed'), false);
});

test('build_pubmed_clinical_query: zod rejects invalid input and extra keys', () => {
  assert.equal(query.inputSchema.safeParse({ mesh_term: '', design: 'randomized_trial' }).success, false);
  assert.equal(query.inputSchema.safeParse({ mesh_term: 'Sepsis', design: 'not_a_design' }).success, false);
  assert.equal(query.inputSchema.safeParse({ mesh_term: 'Sepsis', design: 'randomized_trial', patient_id: 'x' }).success, false);
  assert.equal(query.inputSchema.safeParse({
    mesh_term: 'Sepsis', design: 'randomized_trial', synonyms: Array.from({ length: 21 }, (_, i) => `s${i}`)
  }).success, false);
});
