import test from 'node:test';
import assert from 'node:assert/strict';
import * as table1 from '../../src/tools/generate-clinical-table1.js';
import {
  fisherExact2x2, quantileType7, smdBinary, smdContinuous
} from '../../src/lib/clinicalstats.js';

const TWO_GROUP = [
  { group: 'A', age: 30, los: 2, sex: 'M' },
  { group: 'A', age: 34, los: 3, sex: 'M' },
  { group: 'A', age: 38, los: 5, sex: 'M' },
  { group: 'A', age: 42, los: 9, sex: 'M' },
  { group: 'A', age: 46, los: 20, sex: 'F' },
  { group: 'B', age: 40, los: 1, sex: 'M' },
  { group: 'B', age: 44, los: 4, sex: 'M' },
  { group: 'B', age: 48, los: 6, sex: 'M' },
  { group: 'B', age: 52, los: 7, sex: 'M' },
  { group: 'B', age: 56, los: 8, sex: 'M' }
];

const THREE_GROUP = [
  ...TWO_GROUP,
  { group: 'C', age: 50, los: 3, sex: 'F' },
  { group: 'C', age: 54, los: 4, sex: 'F' },
  { group: 'C', age: 58, los: 6, sex: 'M' },
  { group: 'C', age: 62, los: 8, sex: 'F' },
  { group: 'C', age: 66, los: 11, sex: 'F' }
];

const row = (data, variable, level = null) =>
  data.table.rows.find(r => r.variable === variable && r.level === level);

test('generate_clinical_table1: Mean ± SD, Welch t and SMD for a two-group continuous column', () => {
  const { data, markdown } = table1.run({
    rows: TWO_GROUP, continuous: ['age'], nonnormal: ['los'], categorical: ['sex']
  });
  const age = row(data, 'age');
  assert.equal(age.overall.text, '43.00 ± 7.96');
  assert.equal(age.by_group.A.text, '38.00 ± 6.32');
  assert.equal(age.by_group.B.text, '48.00 ± 6.32');
  assert.equal(age.test, "Welch's t-test");
  assert.ok(Math.abs(age.statistic - -2.5) < 1e-12);
  assert.equal(age.df, 8);
  assert.ok(Math.abs(age.p_value - 0.0369420377136) < 1e-9);
  assert.ok(Math.abs(age.smd - smdContinuous(38, Math.sqrt(40), 48, Math.sqrt(40))) < 1e-9);
  assert.equal(age.missing ?? 0, 0);
  assert.match(markdown, /^# Table 1/);
  assert.match(markdown, /Welch's t-test/);
  assert.match(markdown, /clinical-table1-baseline-cli/);
  assert.match(data.compliance, /不构成医疗诊断/);
  assert.equal(data.links.phrases_zh, 'https://jikeyan.cn/phrases/baseline-table-one/');
});

test('generate_clinical_table1: Median [Q1, Q3] uses R type-7 quantiles and Mann-Whitney U', () => {
  const { data } = table1.run({
    rows: TWO_GROUP, continuous: ['age'], nonnormal: ['los'], categorical: ['sex']
  });
  const los = row(data, 'los');
  assert.equal(los.overall.text, '5.50 [3.25, 7.75]');
  assert.equal(los.by_group.A.text, '5.00 [3.00, 9.00]');
  assert.equal(los.by_group.B.text, '6.00 [4.00, 7.00]');
  assert.equal(los.test, 'Mann-Whitney U');
  assert.ok(los.p_value > 0 && los.p_value < 1);
  // Type-7 spot checks: Q1 and Q3 of 1..20 at n = 10.
  assert.equal(quantileType7([1, 2, 3, 4, 5, 6, 7, 8, 9, 20], 0.25), 3.25);
  assert.equal(quantileType7([1, 2, 3, 4, 5, 6, 7, 8, 9, 20], 0.75), 7.75);
});

test('generate_clinical_table1: 2x2 with small expected counts switches to Fisher exact', () => {
  const rows = [
    { group: 'A', sex: 'M' }, { group: 'A', sex: 'M' }, { group: 'A', sex: 'M' },
    { group: 'A', sex: 'M' }, { group: 'A', sex: 'M' },
    { group: 'B', sex: 'M' }, { group: 'B', sex: 'M' }, { group: 'B', sex: 'M' },
    { group: 'B', sex: 'F' }, { group: 'B', sex: 'F' }
  ];
  const { data } = table1.run({ rows, categorical: ['sex'] });
  const sex = row(data, 'sex');
  assert.equal(sex.test, 'Fisher exact test');
  assert.ok(Math.abs(sex.p_value - 112 / 252) < 1e-12);
  assert.ok(Math.abs(sex.smd - smdBinary(1, 0.6)) < 1e-12);
  assert.equal(row(data, 'sex', 'M').overall.text, '8 (80.0%)');
  assert.equal(row(data, 'sex', 'F').overall.text, '2 (20.0%)');
  const direct = fisherExact2x2([[5, 3], [0, 2]]);
  assert.equal(direct.test, 'Fisher exact test');
  assert.ok(Math.abs(direct.p_value - 112 / 252) < 1e-12);
});

test('generate_clinical_table1: 3+ groups use one-way ANOVA and Kruskal-Wallis with tie correction', () => {
  const { data } = table1.run({
    rows: THREE_GROUP, continuous: ['age'], nonnormal: ['los'], categorical: ['sex']
  });
  const age = row(data, 'age');
  assert.equal(age.test, 'One-way ANOVA');
  assert.ok(Math.abs(age.statistic - 12.5) < 1e-9);
  assert.equal(age.df, 2);
  assert.ok(age.p_value > 0 && age.p_value < 0.01);
  const los = row(data, 'los');
  assert.equal(los.test, 'Kruskal-Wallis H');
  assert.equal(los.df, 2);
  assert.ok(los.p_value >= 0 && los.p_value <= 1);
  assert.equal(data.table.groups.length, 3);
  assert.ok(Math.abs(age.smd) > 0);
});

test('generate_clinical_table1: missing values are counted, not silently dropped', () => {
  const rows = [
    { group: 'A', age: 30 }, { group: 'A', age: null }, { group: 'A', age: 'NA' },
    { group: 'B', age: 50 }, { group: 'B', age: 60 }
  ];
  const { data } = table1.run({ rows, continuous: ['age'] });
  const age = row(data, 'age');
  assert.equal(age.overall.n, 3);
  assert.equal(age.overall.missing, 2);
  assert.equal(age.by_group.A.missing, 2);
  assert.equal(age.by_group.B.missing, 0);
});

test('generate_clinical_table1: auto-classifies numeric columns and renders LaTeX booktabs', () => {
  const { data } = table1.run({ rows: TWO_GROUP, format: 'latex' });
  const variables = data.table.rows.filter(r => r.level === null).map(r => r.variable).sort();
  assert.deepEqual(variables, ['age', 'los', 'sex']);
  assert.ok(row(data, 'age').type === 'continuous' || row(data, 'age').type === 'nonnormal');
  assert.equal(data.markdown, null);
  assert.match(data.latex, /\\begin\{tabular\}/);
  assert.match(data.latex, /\\toprule/);
  assert.match(data.latex, /\\midrule/);
  assert.match(data.latex, /\\bottomrule/);
  assert.match(data.latex, /\\caption\{Baseline characteristics/);
});

test('generate_clinical_table1: both formats and SMD can be disabled', () => {
  const both = table1.run({
    rows: TWO_GROUP, continuous: ['age'], format: 'both'
  }).data;
  assert.match(both.markdown, /Table 1/);
  assert.match(both.latex, /\\begin\{tabular\}/);
  const noSmd = table1.run({
    rows: TWO_GROUP, continuous: ['age'], include_smd: false
  }).data;
  assert.equal(noSmd.table.include_smd, false);
  assert.ok(!noSmd.table.columns.includes('SMD'));
  assert.equal(row(noSmd, 'age').smd, null);
});

test('generate_clinical_table1: strict schema rejects unknown keys, bad format and duplicates', () => {
  assert.equal(table1.inputSchema.safeParse({ rows: TWO_GROUP, format: 'html' }).success, false);
  assert.equal(table1.inputSchema.safeParse({ rows: TWO_GROUP, patient_id: 'P1' }).success, false);
  assert.equal(table1.inputSchema.safeParse({ rows: [{ group: 'A' }] }).success, false);
  assert.throws(() => table1.run({ rows: TWO_GROUP, continuous: ['age'], nonnormal: ['age'] }), /more than once/);
  assert.throws(() => table1.run({ rows: TWO_GROUP, continuous: ['nope'] }), /not present/);
});
