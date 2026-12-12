import test from 'node:test';
import assert from 'node:assert/strict';
import * as psm from '../../src/tools/evaluate-covariate-balance-psm.js';
import { kishEss, smdBinary, smdContinuous } from '../../src/lib/clinicalstats.js';

const ROWS = [
  { treatment: 1, age: 40, sex: 1, w: 1 },
  { treatment: 1, age: 45, sex: 1, w: 1 },
  { treatment: 1, age: 50, sex: 0, w: 1 },
  { treatment: 1, age: 55, sex: 0, w: 1 },
  { treatment: 0, age: 30, sex: 1, w: 3 },
  { treatment: 0, age: 40, sex: 0, w: 1 },
  { treatment: 0, age: 50, sex: 0, w: 1 },
  { treatment: 0, age: 60, sex: 0, w: 1 }
];

const byName = (data, name) => data.covariates.find(c => c.covariate === name);

test('evaluate_covariate_balance_psm: continuous SMD and variance ratio before weighting', () => {
  const { data, markdown } = psm.run({ rows: ROWS, covariates: ['age'] });
  const age = byName(data, 'age');
  assert.equal(age.type, 'continuous');
  assert.equal(age.before.mean_treated, 47.5);
  assert.equal(age.before.mean_control, 45);
  assert.ok(Math.abs(age.before.smd - smdContinuous(47.5, Math.sqrt(125 / 3), 45, Math.sqrt(500 / 3))) < 1e-9);
  assert.ok(Math.abs(age.before.smd - 0.244948974278) < 1e-9);
  assert.ok(Math.abs(age.before.variance_ratio - 0.25) < 1e-12);
  assert.equal(age.before.balanced, false);
  assert.equal(age.after, null);
  assert.equal(data.weight_field, null);
  assert.match(markdown, /^# Covariate balance/);
  assert.match(markdown, /propensity-score-matching-cli/);
  assert.match(data.compliance, /不构成疗效估计/);
  assert.equal(data.links.stats_zh, 'https://jikeyan.cn/stats/propensity-score-matching/');
});

test('evaluate_covariate_balance_psm: binary covariates use the p(1-p) denominator', () => {
  const { data } = psm.run({ rows: ROWS, covariates: ['sex'] });
  const sex = byName(data, 'sex');
  assert.equal(sex.type, 'binary');
  assert.ok(Math.abs(sex.before.smd - smdBinary(0.5, 0.25)) < 1e-12);
  assert.ok(Math.abs(sex.before.smd - 0.534522483825) < 1e-9);
  assert.equal(sex.before.balanced, false);
});

test('evaluate_covariate_balance_psm: weighting reports Kish ESS and post-weight SMD', () => {
  const { data, markdown } = psm.run({
    rows: ROWS, covariates: ['age', 'sex'], weight_field: 'w'
  });
  const sex = byName(data, 'sex');
  assert.ok(Math.abs(sex.before.smd - 0.534522483825) < 1e-9);
  assert.equal(sex.after.smd, 0);
  assert.equal(sex.after.balanced, true);
  assert.ok(Math.abs(sex.after.variance_ratio - 1) < 1e-12);
  assert.equal(sex.ess.treated, 4);
  assert.equal(sex.ess.control, 3);
  assert.ok(Math.abs(sex.ess.total - 6.25) < 1e-12);
  assert.ok(Math.abs(sex.ess.effective_sample_pct - 78.125) < 1e-9);
  assert.equal(kishEss([1, 1, 1, 1]), 4);
  assert.equal(kishEss([3, 1, 1, 1]), 3);
  assert.match(markdown, /Kish ESS/);
  assert.match(markdown, /SMD before/);
  assert.equal(data.summary.covariates_balanced_after, 1);
  assert.equal(data.summary.all_balanced_after, false);
});

test('evaluate_covariate_balance_psm: custom threshold changes the balanced flag', () => {
  const strict = psm.run({ rows: ROWS, covariates: ['age'], smd_threshold: 0.05 }).data;
  const loose = psm.run({ rows: ROWS, covariates: ['age'], smd_threshold: 0.5 }).data;
  assert.equal(byName(strict, 'age').before.balanced, false);
  assert.equal(byName(loose, 'age').before.balanced, true);
  assert.equal(loose.summary.all_balanced_before, true);
});

test('evaluate_covariate_balance_psm: rejects non-binary treatment, bad weights and non-numeric covariates', () => {
  assert.throws(
    () => psm.run({ rows: [{ treatment: 2, age: 40 }, { treatment: 0, age: 50 }], covariates: ['age'] }),
    /coded 0\/1/
  );
  assert.throws(
    () => psm.run({
      rows: [{ treatment: 1, age: 40, w: -1 }, { treatment: 0, age: 50, w: 1 }],
      covariates: ['age'], weight_field: 'w'
    }),
    /non-negative/
  );
  assert.throws(
    () => psm.run({
      rows: [{ treatment: 1, age: 'high' }, { treatment: 0, age: 'low' }],
      covariates: ['age']
    }),
    /non-numeric/
  );
  assert.throws(
    () => psm.run({ rows: [{ treatment: 1, age: 40 }, { treatment: 1, age: 50 }], covariates: ['age'] }),
    /Both treatment groups/
  );
});

test('evaluate_covariate_balance_psm: strict schema requires covariates and a 0/1 threshold', () => {
  assert.equal(psm.inputSchema.safeParse({ rows: ROWS, covariates: [] }).success, false);
  assert.equal(psm.inputSchema.safeParse({ rows: ROWS }).success, false);
  assert.equal(psm.inputSchema.safeParse({ rows: ROWS, covariates: ['age'], smd_threshold: 1 }).success, false);
  assert.equal(psm.inputSchema.safeParse({ rows: ROWS, covariates: ['age'], extra: true }).success, false);
  assert.equal(psm.inputSchema.parse({ rows: ROWS, covariates: ['age'] }).treatment_field, 'treatment');
});
