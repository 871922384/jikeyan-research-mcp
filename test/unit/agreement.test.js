import test from 'node:test';
import assert from 'node:assert/strict';
import * as agreement from '../../src/tools/evaluate-agreement-reliability.js';
import {
  agreementBlandAltman, agreementCronbach, agreementIcc, agreementKappa
} from '../../src/lib/agreement.js';

const close = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Number.isFinite(actual), `expected a finite number, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
};

// Reference values computed with R 4.6.1 base functions (table(), aov-free
// two-way ANOVA mean squares, var(), qf()).
const R1 = [1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 1, 2, 2, 3, 4, 4, 5, 5, 1, 2];
const R2 = [1, 2, 3, 3, 2, 3, 4, 5, 5, 4, 1, 1, 2, 3, 4, 4, 5, 4, 2, 2];

const ICC_MATRIX = [
  [10, 11, 10], [12, 12, 13], [14, 13, 15], [16, 15, 16], [18, 19, 17],
  [20, 19, 21], [22, 23, 21], [24, 23, 25], [26, 25, 26], [28, 29, 27]
];

const M1 = [10.1, 12.2, 14.0, 15.8, 17.9, 19.7, 21.8, 23.9, 25.7, 27.8,
  29.9, 31.7, 33.8, 35.9, 37.7, 39.8, 41.9, 43.7, 45.8, 47.9];
const M2 = [10.4, 12.0, 14.3, 15.6, 18.2, 19.4, 22.1, 23.6, 26.0, 27.5,
  30.2, 31.4, 34.1, 35.6, 38.0, 39.5, 42.2, 43.4, 46.1, 47.6];

const ITEMS = [
  [4, 5, 4, 3, 5], [3, 4, 3, 3, 4], [5, 5, 5, 4, 5], [2, 3, 2, 2, 3], [4, 4, 5, 3, 4],
  [3, 3, 3, 2, 3], [5, 4, 5, 4, 5], [4, 4, 4, 3, 4], [2, 2, 3, 2, 2], [5, 5, 4, 4, 5]
];

test('kappa: Cohen unweighted, quadratic weighted and Gwet AC1 match R', () => {
  const { data, markdown } = agreement.run({ method: 'kappa', rater1: R1, rater2: R2 });
  close(data.kappa, 0.559748427672956, 1e-12);
  close(data.observed_agreement, 0.65, 1e-12);
  close(data.expected_agreement, 0.205, 1e-12);
  close(data.percent_agreement, 0.65, 1e-12);
  close(data.ac1, 0.563352826510721, 1e-12);
  assert.equal(data.category_count, 5);
  assert.equal(data.interpretation, 'moderate');
  assert.ok(data.kappa_se > 0);
  assert.ok(data.kappa_ci_low < data.kappa && data.kappa < data.kappa_ci_high);
  assert.match(markdown, /Gwet AC1/);

  const weighted = agreement.run({ method: 'kappa', rater1: R1, rater2: R2, weights: 'quadratic' }).data;
  close(weighted.observed_agreement, 0.978125, 1e-12);
  close(weighted.expected_agreement, 0.778125, 1e-12);
  close(weighted.kappa, 0.901408450704225, 1e-12);
  assert.equal(weighted.weights, 'quadratic');
});

test('ICC: all six Shrout-Fleiss forms, mean squares, F and p match R', () => {
  const { data, markdown } = agreement.run({ method: 'icc', ratings: ICC_MATRIX });
  close(data.bms, 105.703703703704, 1e-9);
  close(data.jms, 0.100000000000003, 1e-9);
  close(data.ems, 0.803703703703708, 1e-9);
  close(data.f, 131.520737327188, 1e-8);
  close(data.p_value, 1.46700141923177e-14, 1e-18);
  const forms = Object.fromEntries(data.forms.map(f => [f.form, f.icc]));
  close(forms['ICC(1,1)'], 0.977531580037275, 1e-12);
  close(forms['ICC(1,k)'], 0.99239663629993, 1e-12);
  close(forms['ICC(2,1)'], 0.979458450046685, 1e-12);
  close(forms['ICC(2,k)'], 0.99305774692332, 1e-12);
  close(forms['ICC(3,1)'], 0.977531580037275, 1e-12);
  close(forms['ICC(3,k)'], 0.99239663629993, 1e-12);
  assert.equal(data.forms.length, 6);
  assert.ok(data.forms.every(f => f.ci_low <= f.icc && f.icc <= f.ci_high));
  assert.match(markdown, /ICC\(2,1\)/);
});

test('Bland-Altman: bias, LoA, proportional bias and Lin CCC match R', () => {
  const { data, markdown } = agreement.run({ method: 'bland_altman', method1: M1, method2: M2 });
  close(data.bias, -0.0100000000000009, 1e-12);
  close(data.sd_diff, 0.298945515190698, 1e-12);
  close(data.loa_low, -0.595933209773769, 1e-12);
  close(data.loa_high, 0.575933209773767, 1e-12);
  close(data.proportional_bias.slope, 0.00307359176135562, 1e-12);
  close(data.proportional_bias.se, 0.00595345934490141, 1e-12);
  close(data.proportional_bias.t, 0.516269883322185, 1e-9);
  close(data.proportional_bias.p_value, 0.611950182909493, 1e-9);
  close(data.ccc, 0.999675973749966, 1e-12);
  assert.ok(data.loa_low_ci_low < data.loa_low && data.loa_low < data.loa_low_ci_high);
  assert.match(markdown, /Limits of agreement/);
});

test('Cronbach alpha: alpha, Feldt CI and alpha-if-deleted match R', () => {
  const { data, markdown } = agreement.run({ method: 'cronbach', items: ITEMS });
  close(data.alpha, 0.959331337325349, 1e-12);
  close(data.ci_low, 0.898643748765137, 1e-9);
  close(data.ci_high, 0.988459251115918, 1e-9);
  const deleted = data.alpha_if_deleted.map(row => row.alpha);
  close(deleted[0], 0.937123169681309, 1e-12);
  close(deleted[1], 0.953962264150943, 1e-12);
  close(deleted[2], 0.966269841269841, 1e-12);
  close(deleted[3], 0.947768281101614, 1e-12);
  close(deleted[4], 0.941050375133976, 1e-12);
  assert.equal(data.alpha_if_deleted.length, 5);
  assert.equal(data.interpretation, 'excellent');
  assert.match(markdown, /Alpha if deleted/);
});

test('agreement engines reject malformed inputs', () => {
  assert.throws(() => agreementKappa([1, 2], [1]), /same length/);
  assert.throws(() => agreementKappa([1, 1], [1, 1]), /two distinct/);
  assert.throws(() => agreementIcc([[1, 2], [3]]), /rectangular/);
  assert.throws(() => agreementBlandAltman([1, 2], [1, 2]), /three paired/);
  assert.throws(() => agreementCronbach([[1, 2], [1, 2]]), /Total score variance|zero/i);
  assert.throws(() => agreement.run({ method: 'icc' }), /ratings matrix/);
  assert.throws(() => agreement.run({ method: 'kappa', rater1: [1, 2] }), /rater2/);
});
