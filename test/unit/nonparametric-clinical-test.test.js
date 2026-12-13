import test from 'node:test';
import assert from 'node:assert/strict';
import * as nonparametric from '../../src/tools/run-nonparametric-clinical-test.js';

const close = (actual, expected, tol = 1e-9) => {
  assert.ok(Number.isFinite(actual), `expected a finite number, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

// Reference values computed with R 4.6.1: wilcox.test(exact = FALSE) for the
// rank statistics, the median of pairwise differences for the Hodges-Lehmann
// shift, and fisher.test() for the exact p-value and conditional MLE OR.
const X = [12, 15, 14, 10, 18, 16, 13, 11, 17, 19];
const Y = [16, 19, 18, 21, 22, 17, 20, 15, 23, 24];
const BEFORE = [10, 12, 11, 13, 9, 14, 10, 12, 11, 13, 10, 12];
const AFTER = [11, 11, 12, 12, 10, 15, 9, 13, 10, 14, 11, 11];

test('run_nonparametric_clinical_test: Mann-Whitney U, W and tie-corrected z match R', () => {
  const { data, markdown } = nonparametric.run({ method: 'mann_whitney', x: X, y: Y });
  close(data.u, 12.5, 1e-12);
  close(data.wilcoxon_w, 67.5, 1e-12);
  close(data.u_other, 87.5, 1e-12);
  close(data.z, -2.84007706513, 1e-9);
  close(data.p_value, 0.00451026363118, 1e-9);
  assert.equal(data.ties_corrected, true);
  assert.match(markdown, /^# Mann-Whitney U test/);
});

test('run_nonparametric_clinical_test: Hodges-Lehmann shift, Moses CI, Cliff delta and Vargha-Delaney A', () => {
  const { data } = nonparametric.run({ method: 'mann_whitney', x: X, y: Y });
  close(data.hodges_lehmann_shift, 5, 1e-12);
  close(data.shift_ci_low, 2, 1e-12);
  close(data.shift_ci_high, 8, 1e-12);
  close(data.cliffs_delta, 0.75, 1e-12);
  close(data.vargha_delaney_a, 0.875, 1e-12);
});

test('run_nonparametric_clinical_test: Wilcoxon signed-rank V, z, pseudomedian and rank-biserial match R', () => {
  const { data, markdown } = nonparametric.run({ method: 'wilcoxon_paired', before: BEFORE, after: AFTER });
  close(data.v, 45.5, 1e-12);
  close(data.w_minus, 32.5, 1e-12);
  close(data.z, 0.532938710021, 1e-9);
  close(data.p_value, 0.594076007811, 1e-9);
  close(data.hodges_lehmann_pseudomedian, 0, 1e-12);
  close(data.matched_rank_biserial, 0.166666666667, 1e-9);
  assert.equal(data.non_zero_pairs, 12);
  assert.match(markdown, /^# Wilcoxon signed-rank test/);
});

test('run_nonparametric_clinical_test: Fisher exact p-value and conditional MLE odds ratio match R', () => {
  const { data, markdown } = nonparametric.run({ method: 'fisher_2x2', table: [8, 2, 1, 7] });
  close(data.p_value, 0.0152200740436, 1e-9);
  close(data.p_observed, 0.00740436034554, 1e-9);
  close(data.odds_ratio, 28, 1e-12);
  close(data.conditional_odds_ratio, 21.39941, 1e-3);
  assert.deepEqual(data.table, [[8, 2], [1, 7]]);
  assert.match(markdown, /^# Fisher exact test/);
});

test('run_nonparametric_clinical_test: validation, zero-cell handling and strict schema', () => {
  assert.throws(() => nonparametric.run({ method: 'mann_whitney', x: X }), /requires both x and y/);
  assert.throws(() => nonparametric.run({ method: 'mann_whitney', x: [1], y: Y }), /at least two|at least 2|Invalid/);
  assert.throws(() => nonparametric.run({ method: 'wilcoxon_paired', before: BEFORE, after: AFTER.slice(1) }), /same length/);
  assert.throws(() => nonparametric.run({ method: 'wilcoxon_paired', before: [1, 2, 3], after: [1, 2, 3] }), /All paired differences are zero/);
  assert.throws(() => nonparametric.run({ method: 'fisher_2x2', table: [0, 0, 0, 0] }), /empty/);
  assert.throws(() => nonparametric.run({ method: 'fisher_2x2', table: [1, 2, 3] }), /4 element|Invalid/i);
  assert.throws(() => nonparametric.run({ method: 'fisher_2x2', table: [1, 2, 3, 4], extra: true }), /Unrecognized|Invalid/);
  const zeroCell = nonparametric.run({ method: 'fisher_2x2', table: [5, 0, 0, 5] }).data;
  // roundDeep maps non-finite numbers to null in the JSON payload.
  assert.equal(zeroCell.odds_ratio, null);
  assert.equal(zeroCell.conditional_odds_ratio, null);
  assert.equal(nonparametric.__testing.fisher2x2([5, 0, 0, 5]).odds_ratio, Infinity);
});
