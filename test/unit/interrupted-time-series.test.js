import test from 'node:test';
import assert from 'node:assert/strict';
import * as its from '../../src/tools/run-interrupted-time-series.js';

const close = (actual, expected, tol = 1e-9) => {
  assert.ok(Number.isFinite(actual), `expected a finite number, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

// Reference values computed with R 4.6.1: lm(y ~ t + post + ta), manual
// Durbin-Watson and sandwich::NeweyWest(lag = 2, prewhite = FALSE, adjust = FALSE).
const Y = [100, 102, 101, 104, 103, 105, 107, 106, 108, 109, 110, 112,
  118, 120, 119, 122, 123, 124, 126, 125, 127, 128, 130, 131];

test('run_interrupted_time_series: OLS coefficients match R', () => {
  const { data, markdown } = its.run({ outcomes: Y, intervention_index: 12 });
  const c = data.ols.coefficients;
  close(c[0].estimate, 99.9871794872, 1e-9);
  close(c[1].estimate, 1.01748251748, 1e-9);
  close(c[2].estimate, 5.75990675991, 1e-9);
  close(c[3].estimate, 0.132867132867, 1e-9);
  close(c[2].se, 0.650354454369, 1e-9);
  close(c[2].p_value, 2.33909237593e-8, 1e-12);
  close(data.ols.r_squared, 0.9949326, 1e-7);
  assert.equal(data.pre_periods, 12);
  assert.equal(data.post_periods, 12);
  assert.match(markdown, /^# Interrupted time-series/);
});

test('run_interrupted_time_series: Newey-West HAC standard errors and Durbin-Watson match R', () => {
  const { data } = its.run({ outcomes: Y, intervention_index: 12 });
  assert.equal(data.design.hac_lag, 2);
  const nw = data.newey_west.coefficients;
  close(nw[0].se, 0.250810809624, 1e-9);
  close(nw[1].se, 0.0409435804476, 1e-9);
  close(nw[2].se, 0.311417986792, 1e-9);
  close(nw[3].se, 0.055441630305, 1e-9);
  close(nw[3].p_value, 0.0264416710703, 1e-9);
  close(data.durbin_watson, 2.98191396191, 1e-9);
});

test('run_interrupted_time_series: counterfactual absolute and relative effects at horizons', () => {
  const { data } = its.run({ outcomes: Y, intervention_index: 12, horizons: [1, 12] });
  const rows = data.counterfactual.rows;
  assert.equal(rows.length, 2);
  assert.equal(rows[0].time_index, 12);
  close(rows[0].counterfactual, 112.196969697, 1e-9);
  close(rows[0].absolute_effect, 5.89277389277, 1e-9);
  close(rows[0].relative_percent, 5.25216849322, 1e-9);
  assert.equal(rows[1].horizon, 12);
  close(rows[1].absolute_effect, 5.75990675991 + 0.132867132867 * 12, 1e-9);
  assert.equal(rows[1].observed, 131);
});

test('run_interrupted_time_series: post array is equivalent to intervention_index', () => {
  const post = Y.map((_, i) => i >= 12);
  const a = its.run({ outcomes: Y, intervention_index: 12 }).data;
  const b = its.run({ outcomes: Y, post }).data;
  close(a.ols.coefficients[2].estimate, b.ols.coefficients[2].estimate, 1e-12);
  assert.equal(b.intervention_index, 12);
});

test('run_interrupted_time_series: validation and strict schema', () => {
  assert.throws(() => its.run({ outcomes: Y, intervention_index: 12, post: Y.map(() => true) }), /not both/);
  assert.throws(() => its.run({ outcomes: Y }), /Provide intervention_index or post/);
  assert.throws(() => its.run({ outcomes: Y, intervention_index: 1 }), /two pre-intervention/);
  assert.throws(() => its.run({ outcomes: Y, intervention_index: 23 }), /two post-intervention/);
  assert.throws(() => its.run({ outcomes: Y, post: Y.map(() => false) }), /no post-intervention/);
  assert.throws(() => its.run({ outcomes: Y, post: [false, true, false, ...Y.slice(3).map(() => true)] }), /contiguous/);
  assert.throws(() => its.run({ outcomes: Y, intervention_index: 12, horizons: [13] }), /exceeds/);
  assert.throws(() => its.run({ outcomes: Y.slice(0, 5), intervention_index: 2 }), /at least 6|Invalid/);
  assert.throws(() => its.run({ outcomes: Y, intervention_index: 12, extra: true }), /Unrecognized|Invalid/);
});
