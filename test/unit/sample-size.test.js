import test from 'node:test';
import assert from 'node:assert/strict';
import { inverseNormalCdf, zOneSided, zPower, zTwoSided } from '../../src/lib/stats.js';
import * as sampleSize from '../../src/tools/calculate-sample-size.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `expected ${a} ≈ ${b}`);

test('AS241 inverse normal CDF matches published z quantiles', () => {
  const known = [
    [0.975, 1.959963984540054], [0.8, 0.8416212335729143],
    [0.9, 1.2815515655446004], [0.95, 1.6448536269514722],
    [0.995, 2.5758293035489004], [0.999, 3.0902323061678132],
    [0.025, -1.959963984540054], [0.0001, -3.71901648545568], [0.5, 0]
  ];
  for (const [p, expected] of known) close(inverseNormalCdf(p), expected, 1e-9);
  close(zTwoSided(0.05), 1.959963984540054);
  close(zOneSided(0.05), 1.6448536269514722);
  close(zPower(0.8), 0.8416212335729143);
  assert.throws(() => inverseNormalCdf(0));
  assert.throws(() => inverseNormalCdf(1));
});

test('two_means: n = (1+1/k)(z_a+z_b)^2 sigma^2 / delta^2', () => {
  const za = zTwoSided(0.05), zb = zPower(0.8);
  for (const k of [1, 2, 0.5]) {
    const { data } = sampleSize.run({ method: 'two_means', mean_difference: 5, sd: 10, allocation_ratio: k });
    const raw = (1 + 1 / k) * (za + zb) ** 2 * 100 / 25;
    close(data.unrounded_reference_n, raw, 1e-9);
    assert.equal(data.per_group_n, Math.ceil(raw));
    assert.equal(data.per_group_n_by_arm.group2, Math.ceil(raw * k));
    assert.equal(data.total_n, Math.ceil(raw) + Math.ceil(raw * k));
    assert.equal(data.z_values.z_alpha_two_sided, za);
    assert.equal(data.z_values.z_power, zb);
  }
});

test('two_proportions: pooled-variance Z formula, allocation ratio and dropout inflation', () => {
  const za = zTwoSided(0.05), zb = zPower(0.9), k = 2, dropout = 0.15;
  const { data } = sampleSize.run({ method: 'two_proportions', p1: 0.35, p2: 0.25, power: 0.9, allocation_ratio: k, dropout_rate: dropout });
  const pbar = (0.35 + k * 0.25) / (1 + k);
  const raw = (za * Math.sqrt(pbar * (1 - pbar) * (1 + 1 / k)) +
    zb * Math.sqrt(0.35 * 0.65 + 0.25 * 0.75 / k)) ** 2 / (0.35 - 0.25) ** 2;
  close(data.unrounded_reference_n, raw, 1e-9);
  assert.equal(data.per_group_n, Math.ceil(raw));
  assert.equal(data.per_group_n_by_arm.group2, Math.ceil(raw * k));
  assert.equal(data.total_n_with_dropout, Math.ceil(data.total_n / (1 - dropout)));
  close(data.dropout_inflation_factor, 1 / (1 - dropout));
  close(data.extra.pooled_proportion, pbar);
});

test('paired_means and single_proportion analytic formulas', () => {
  const za = zTwoSided(0.05), zb = zPower(0.8);
  const paired = sampleSize.run({ method: 'paired_means', mean_difference: 4, paired_sd: 8 }).data;
  close(paired.unrounded_reference_n, (za + zb) ** 2 * 64 / 16, 1e-9);
  assert.equal(paired.per_group_n_by_arm.group2, 0);
  assert.equal(paired.total_n, Math.ceil((za + zb) ** 2 * 64 / 16));

  const one = sampleSize.run({ method: 'single_proportion', null_proportion: 0.5, expected_proportion: 0.65 }).data;
  const raw = (za * Math.sqrt(0.25) + zb * Math.sqrt(0.65 * 0.35)) ** 2 / 0.15 ** 2;
  close(one.unrounded_reference_n, raw, 1e-9);
  assert.equal(one.per_group_n, Math.ceil(raw));

  const precision = sampleSize.run({ method: 'single_proportion', expected_proportion: 0.5, precision_mode: true, margin_of_error: 0.05 }).data;
  const rawPrecision = za ** 2 * 0.25 / 0.05 ** 2;
  close(precision.unrounded_reference_n, rawPrecision, 1e-9);
  assert.equal(precision.per_group_n, Math.ceil(rawPrecision));
  assert.equal(precision.extra.precision_mode, true);
});

test('survival_logrank: Schoenfeld required-events formula', () => {
  const za = zTwoSided(0.05), zb = zPower(0.8), k = 1, hr = 0.7, eventRate = 0.8;
  const { data } = sampleSize.run({ method: 'survival_logrank', hazard_ratio: hr, event_rate: eventRate });
  const events = (za + zb) ** 2 / ((1 / (1 + k)) * (k / (1 + k)) * Math.log(hr) ** 2);
  const totalRaw = events / eventRate;
  close(data.extra.required_events, Math.ceil(events));
  close(data.unrounded_reference_n, totalRaw / (1 + k), 1e-8);
  assert.equal(data.total_n, Math.ceil(totalRaw / (1 + k)) + Math.ceil(totalRaw * k / (1 + k)));
  assert.ok(Math.abs(events - 247.1) < 1); // published-style sanity bound
});

test('roc_auc: Hanley-McNeil binormal variance approximation', () => {
  const za = zTwoSided(0.05), zb = zPower(0.8), A = 0.8, A0 = 0.5, k = 1;
  const { data } = sampleSize.run({ method: 'roc_auc', auc: A, auc_null: A0, allocation_ratio: k });
  const Q1 = A / (2 - A), Q2 = 2 * A ** 2 / (1 + A);
  const unitVar = (Q1 - A ** 2) / k + (Q2 - A ** 2);
  const raw = (za + zb) ** 2 * unitVar / (A - A0) ** 2;
  close(data.extra.q1, Q1);
  close(data.extra.q2, Q2);
  close(data.unrounded_reference_n, raw, 1e-9);
  assert.equal(data.per_group_n, Math.ceil(raw));
  assert.equal(data.per_group_n_by_arm.group2, Math.ceil(raw * k));
  assert.ok(raw > 0 && raw < 1000);
});

test('non_inferiority_proportion: one-sided alpha and margin', () => {
  const za = zOneSided(0.05), zb = zPower(0.8);
  const { data } = sampleSize.run({ method: 'non_inferiority_proportion', control_proportion: 0.6, experimental_proportion: 0.6, noninferiority_margin: 0.1 });
  const raw = (za + zb) ** 2 * (0.6 * 0.4 + 0.6 * 0.4) / (0 + 0.1) ** 2;
  close(data.unrounded_reference_n, raw, 1e-9);
  assert.equal(data.per_group_n, Math.ceil(raw));
  assert.equal(data.extra.one_sided_alpha, true);
  assert.ok(data.per_group_n > 200);
});

test('parameter echo contains only common + method-relevant keys', () => {
  const { data } = sampleSize.run({ method: 'roc_auc' });
  assert.deepEqual(Object.keys(data.parameters).sort(),
    ['alpha', 'power', 'allocation_ratio', 'dropout_rate', 'auc', 'auc_null'].sort());
  assert.equal(data.parameters.auc, 0.75);
  assert.equal(data.parameters.alpha, 0.05);
});

test('validation rejects impossible inputs', () => {
  assert.equal(sampleSize.inputSchema.safeParse({ method: 'two_proportions', p1: 1.5 }).success, false);
  assert.equal(sampleSize.inputSchema.safeParse({ method: 'two_means', alpha: 0 }).success, false);
  assert.equal(sampleSize.inputSchema.safeParse({ method: 'two_means', dropout_rate: 0.9 }).success, false);
  assert.equal(sampleSize.inputSchema.safeParse({ method: 'made_up' }).success, false);
  assert.throws(() => sampleSize.run({ method: 'two_proportions', p1: 0.3, p2: 0.3 }), /must differ/);
});
