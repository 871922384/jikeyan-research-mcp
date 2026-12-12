import test from 'node:test';
import assert from 'node:assert/strict';
import * as prisma from '../../src/tools/generate-prisma-2020-flow.js';

const validCounts = {
  records_databases: 1200,
  records_registers: 80,
  records_identified_total: 1280,
  duplicates_removed: 200,
  records_screened: 1080,
  records_excluded: 900,
  reports_sought: 180,
  reports_not_retrieved: 0,
  reports_assessed: 180,
  reports_excluded: 40,
  studies_included: 140
};

test('generate_prisma_2020_flow: four identities pass for a consistent flow', () => {
  const { data, markdown } = prisma.run(validCounts);
  assert.equal(data.valid, true);
  assert.equal(data.checks.length, 4);
  assert.ok(data.checks.every(check => check.pass));
  assert.deepEqual(data.failed_checks, []);
  assert.equal(data.derived.identified_total, 1280);
  assert.equal(data.derived.after_duplicates, 1080);
  assert.equal(data.derived.after_title_abstract, 180);
  assert.equal(data.derived.after_full_text, 140);
  assert.equal(data.derived.reports_retrieved, 180);
  assert.equal(data.sought_retrieval_consistent, true);
  assert.match(markdown, /PASS — identified total/);
  assert.match(markdown, /4\/4 conservation identities pass/);
});

test('generate_prisma_2020_flow: returns a saveable vector SVG with every count', () => {
  const { data } = prisma.run(validCounts);
  assert.match(data.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(data.svg, /viewBox="0 0 920 760"/);
  assert.match(data.svg, /<\/svg>$/);
  assert.match(data.svg, /Studies included in review/);
  assert.match(data.svg, /n = 140/);
  assert.match(data.svg, /n = 1200/);
  assert.equal(data.svg_filename, 'prisma-2020-flow.svg');
  assert.ok(data.svg.length > 3000);
});

test('generate_prisma_2020_flow: markdown table lists all eleven stages', () => {
  const { data } = prisma.run(validCounts);
  const lines = data.markdown_table.split('\n');
  assert.equal(lines.length, 13);
  assert.match(lines[0], /^\| PRISMA 2020 stage \| n \|$/);
  assert.match(data.markdown_table, /\| Studies included in review \| 140 \|/);
  assert.match(data.markdown_table, /\| Duplicates removed \| 200 \|/);
});

test('generate_prisma_2020_flow: a broken identity is reported, not silently fixed', () => {
  const broken = { ...validCounts, studies_included: 139 };
  const { data, markdown } = prisma.run(broken);
  assert.equal(data.valid, false);
  assert.deepEqual(data.failed_checks, [4]);
  assert.equal(data.checks[3].pass, false);
  assert.equal(data.checks[3].difference, -1);
  assert.match(data.svg, /conservation identities fail/);
  assert.match(markdown, /FAIL — included = assessed/);
});

test('generate_prisma_2020_flow: zero counts form a valid empty flow', () => {
  const zero = Object.fromEntries(Object.keys(validCounts).map(key => [key, 0]));
  const { data } = prisma.run(zero);
  assert.equal(data.valid, true);
  assert.equal(data.derived.identified_total, 0);
  assert.equal(data.counts.studies_included, 0);
});

test('generate_prisma_2020_flow: retrieval consistency is reported separately', () => {
  const inconsistent = { ...validCounts, reports_sought: 200, reports_not_retrieved: 10 };
  const { data } = prisma.run(inconsistent);
  assert.equal(data.valid, true);
  assert.equal(data.sought_retrieval_consistent, false);
  assert.equal(data.derived.reports_retrieved, 190);
});

test('generate_prisma_2020_flow: SVG text is XML-escaped', () => {
  assert.equal(prisma.__testing.esc('<n & "x">'), '&lt;n &amp; &quot;x&quot;&gt;');
});

test('generate_prisma_2020_flow: zod rejects negative, fractional and extra fields', () => {
  assert.equal(prisma.inputSchema.safeParse({ ...validCounts, records_databases: -1 }).success, false);
  assert.equal(prisma.inputSchema.safeParse({ ...validCounts, records_databases: 1.5 }).success, false);
  assert.equal(prisma.inputSchema.safeParse({ ...validCounts, patient_id: 'x' }).success, false);
  assert.equal(prisma.inputSchema.safeParse({ ...validCounts, studies_included: '140' }).success, false);
});
