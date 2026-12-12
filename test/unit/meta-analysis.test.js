import test from 'node:test';
import assert from 'node:assert/strict';
import * as meta from '../../src/tools/run-meta-analysis.js';

const close = (actual, expected, tol = 1e-4) => {
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

const BINARY_3 = [
  { name: 'Trial A', e1: 20, n1: 100, e2: 10, n2: 100 },
  { name: 'Trial B', e1: 30, n1: 120, e2: 15, n2: 110 },
  { name: 'Trial C', e1: 25, n1: 90, e2: 12, n2: 95 }
];

test('run_meta_analysis: binary OR matches metafor (DL, FE, Q, I2, tau2, z, p, Egger)', () => {
  const { data, markdown } = meta.run({ input_type: 'binary', measure: 'OR', model: 'both', studies: BINARY_3 });
  assert.equal(data.k, 3);
  assert.equal(data.measure, 'OR');
  assert.equal(data.effect_scale.startsWith('ratio'), true);
  // Fixed and random effects coincide because tau2 = 0 in this homogeneous set.
  close(data.fixed_effect.log_estimate, 0.8394121, 1e-6);
  close(data.random_effect.log_estimate, 0.8394121, 1e-6);
  close(data.pooled.estimate, 2.3150055, 1e-5);
  close(data.pooled.ci_low, 1.5033959, 1e-5);
  close(data.pooled.ci_high, 3.5647634, 1e-5);
  close(data.pooled.z, 3.811147, 1e-5);
  close(data.pooled.p_value, 0.0001383232, 1e-9);
  close(data.heterogeneity.Q, 0.2027272, 1e-6);
  assert.equal(data.heterogeneity.df, 2);
  close(data.heterogeneity.p_Q, 0.9036044, 1e-7);
  assert.equal(data.heterogeneity.I2_percent, 0);
  close(data.heterogeneity.tau2, 0, 1e-12);
  assert.equal(data.prediction_interval.available, true);
  assert.equal(data.egger.available, true);
  close(data.egger.intercept, 1.5601931, 1e-4);
  close(data.egger.t, 0.4917130, 1e-5);
  close(data.egger.p_value, 0.7090673, 1e-6);
  assert.equal(data.egger.df, 1);
  assert.equal(data.links.github, 'https://github.com/871922384/meta-analysis-calculator-cli');
  assert.match(data.compliance, /科研方法学统计/);
  assert.match(markdown, /^# Meta-analysis/);
});

test('run_meta_analysis: heterogeneous SMD separates fixed and random effects', () => {
  const studies = [
    { name: 'S1', m1: 10, sd1: 2, n1: 30, m2: 7, sd2: 2, n2: 30 },
    { name: 'S2', m1: 9, sd1: 2, n1: 30, m2: 8.8, sd2: 2, n2: 30 },
    { name: 'S3', m1: 13, sd1: 3, n1: 30, m2: 8, sd2: 3, n2: 30 },
    { name: 'S4', m1: 8, sd1: 1.5, n1: 30, m2: 7, sd2: 1.5, n2: 30 },
    { name: 'S5', m1: 14, sd1: 2.5, n1: 30, m2: 6, sd2: 2.5, n2: 30 }
  ];
  const { data } = meta.run({ input_type: 'continuous', measure: 'SMD', model: 'both', studies });
  close(data.studies[0].effect, 1.4805195, 1e-6);
  close(data.fixed_effect.estimate, 1.1516380, 1e-5);
  close(data.random_effect.estimate, 1.3818265, 1e-5);
  close(data.heterogeneity.Q, 50.9639, 1e-3);
  close(data.heterogeneity.tau2, 1.012771, 1e-5);
  close(data.heterogeneity.I2_percent, 92.1513, 1e-3);
  assert.equal(data.heterogeneity.df, 4);
  close(data.prediction_interval.low, -1.7019108, 1e-4);
  close(data.prediction_interval.high, 4.4655639, 1e-4);
  close(data.egger.t, 5.963235, 1e-5);
  close(data.egger.p_value, 0.009434459, 1e-8);
  assert.equal(data.egger.df, 3);
  assert.ok(data.random_effect.se > data.fixed_effect.se);
  assert.equal(data.studies.every(s => s.hedges_correction > 0.9 && s.hedges_correction < 1), true);
});

test('run_meta_analysis: generic MD inverse-variance pooling matches metafor', () => {
  const { data } = meta.run({
    input_type: 'generic', measure: 'MD', model: 'both',
    studies: [
      { name: 'g1', effect: 2, se: 0.5 },
      { name: 'g2', effect: 1, se: 0.4 },
      { name: 'g3', effect: 3, se: 0.8 }
    ]
  });
  close(data.fixed_effect.estimate, 1.603175, 1e-6);
  close(data.fixed_effect.se, 0.2909572, 1e-6);
  close(data.random_effect.estimate, 1.840774, 1e-5);
  close(data.heterogeneity.tau2, 0.5691429, 1e-6);
  close(data.heterogeneity.Q, 5.952381, 1e-6);
  close(data.heterogeneity.p_Q, 0.0509867, 1e-7);
  close(data.heterogeneity.I2_percent, 66.4, 1e-9);
});

test('run_meta_analysis: generic estimate + CI is converted to log scale for HR', () => {
  const { data } = meta.run({
    input_type: 'generic', measure: 'HR',
    studies: [
      { name: 'h1', estimate: 1.2, ci_low: 0.9, ci_high: 1.6 },
      { name: 'h2', estimate: 0.9, ci_low: 0.75, ci_high: 1.08 },
      { name: 'h3', estimate: 1.1, ci_low: 0.95, ci_high: 1.27 }
    ]
  });
  close(data.studies[0].log_effect, Math.log(1.2), 1e-9);
  close(data.studies[0].effect, 1.2, 1e-9);
  close(data.pooled.estimate, Math.exp(data.pooled.log_estimate), 1e-12);
  assert.ok(data.pooled.ci_low < data.pooled.estimate && data.pooled.estimate < data.pooled.ci_high);
});

test('run_meta_analysis: Haldane +0.5 correction handles zero cells and is flagged', () => {
  const { data } = meta.run({
    input_type: 'binary', measure: 'OR',
    studies: [{ name: 'Zero cell', e1: 0, n1: 50, e2: 5, n2: 50 }]
  });
  assert.equal(data.studies[0].zero_cell_corrected, true);
  close(data.studies[0].effect, 22.75 / 277.75, 1e-9);
  assert.ok(Number.isFinite(data.studies[0].se));
  assert.equal(data.prediction_interval.available, false);
  assert.equal(data.egger.available, false);
  assert.equal(data.k, 1);
});

test('run_meta_analysis: RD uses raw risks and RR is pooled on the log scale', () => {
  const rd = meta.run({
    input_type: 'binary', measure: 'RD',
    studies: [
      { name: 'r1', e1: 40, n1: 100, e2: 30, n2: 100 },
      { name: 'r2', e1: 45, n1: 120, e2: 32, n2: 110 }
    ]
  }).data;
  close(rd.studies[0].effect, 0.1, 1e-9);
  close(rd.studies[0].se, Math.sqrt(0.4 * 0.6 / 100 + 0.3 * 0.7 / 100), 1e-9);
  const rr = meta.run({
    input_type: 'binary', measure: 'RR',
    studies: [
      { name: 'r1', e1: 40, n1: 100, e2: 30, n2: 100 },
      { name: 'r2', e1: 45, n1: 120, e2: 32, n2: 110 }
    ]
  }).data;
  close(rr.studies[0].log_effect, Math.log(1.3333333333), 1e-8);
});

test('run_meta_analysis: schema and semantic validation reject invalid inputs', () => {
  assert.throws(() => meta.run({ input_type: 'binary', measure: 'SMD', studies: BINARY_3 }), /not valid/);
  assert.throws(() => meta.run({ input_type: 'binary', studies: [{ name: 'x', e1: 10, n1: 5, e2: 1, n2: 10 }] }), /e1 must be <= n1/);
  assert.throws(() => meta.run({ input_type: 'binary', studies: [{ name: 'x', e1: 1.5, n1: 10, e2: 1, n2: 10 }] }), /integer/);
  assert.throws(() => meta.run({ input_type: 'continuous', studies: [{ name: 'x', m1: 1, sd1: 1, n1: 1, m2: 1, sd2: 1, n2: 10 }] }), /n1 >= 2/);
  assert.throws(() => meta.run({ input_type: 'generic', studies: [{ name: 'x', effect: 1 }] }), /effect \+ se/);
  assert.equal(meta.inputSchema.safeParse({ input_type: 'binary', studies: [{ name: 'x', e1: 1, n1: 2, e2: 0, n2: 2, extra: true }] }).success, false);
  assert.equal(meta.inputSchema.safeParse({ input_type: 'not_a_type', studies: BINARY_3 }).success, false);
  assert.equal(meta.inputSchema.safeParse({ input_type: 'binary', studies: [] }).success, false);
});
