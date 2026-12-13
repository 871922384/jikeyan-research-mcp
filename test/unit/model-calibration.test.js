import test from 'node:test';
import assert from 'node:assert/strict';
import * as calibration from '../../src/tools/evaluate-model-calibration.js';

const close = (actual, expected, tol = 1e-9) => {
  assert.ok(Number.isFinite(actual), `expected a finite number, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

// Reference values computed with R 4.6.1: glm(..., offset = qlogis(p)),
// poisson.test(), manual Brier/Spiegelhalter/DeLong and Hosmer-Lemeshow.
const P = [0.02, 0.05, 0.08, 0.12, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4,
  0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9];
const Y = [0, 0, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1];

test('evaluate_model_calibration: calibration-in-the-large and Cox recalibration match R', () => {
  const { data, markdown } = calibration.run({ probabilities: P, outcomes: Y });
  close(data.calibration_in_the_large.intercept, 0.994559635225, 1e-9);
  close(data.calibration_in_the_large.se, 0.557841712903, 1e-9);
  close(data.calibration_in_the_large.p_value, 0.0746073565263, 1e-9);
  close(data.cox_calibration.intercept, 1.15413751177, 1e-9);
  close(data.cox_calibration.slope, 1.24430779046, 1e-9);
  close(data.cox_calibration.slope_se, 0.555129728743, 1e-9);
  close(data.cox_calibration.wald_slope_1_p_value, 0.659870948282, 1e-9);
  assert.match(markdown, /^# Prediction-model calibration/);
});

test('evaluate_model_calibration: O/E ratio, Brier, scaled Brier and Spiegelhalter z match R', () => {
  const { data } = calibration.run({ probabilities: P, outcomes: Y });
  close(data.observed_expected.ratio, 1.38408304498, 1e-9);
  close(data.observed_expected.ci_low, 0.715175906427, 1e-9);
  close(data.observed_expected.ci_high, 2.41771453843, 1e-9);
  close(data.brier.score, 0.179185, 1e-12);
  close(data.brier.max, 0.24, 1e-12);
  close(data.brier.scaled, 0.253395833333, 1e-9);
  close(data.spiegelhalter.z, 0.237081401416, 1e-9);
  close(data.spiegelhalter.p_value, 0.812593640616, 1e-9);
});

test('evaluate_model_calibration: Hosmer-Lemeshow and DeLong AUC match R', () => {
  const { data } = calibration.run({ probabilities: P, outcomes: Y });
  close(data.hosmer_lemeshow.chi_square, 7.47950561638, 1e-9);
  assert.equal(data.hosmer_lemeshow.df, 8);
  close(data.hosmer_lemeshow.p_value, 0.485887629214, 1e-9);
  assert.equal(data.hosmer_lemeshow.table.length, 10);
  close(data.auc.value, 0.864583333333, 1e-9);
  close(data.auc.se, 0.0832148779311, 1e-9);
  close(data.auc.ci_low, 0.7014822, 1e-5);
  assert.equal(data.auc.ci_high, 1);
});

test('evaluate_model_calibration: decision-curve net benefit matches R', () => {
  const { data } = calibration.run({ probabilities: P, outcomes: Y, thresholds: [0.2] });
  const row = data.net_benefit.rows[0];
  assert.equal(row.threshold, 0.2);
  assert.equal(row.flagged, 15);
  assert.equal(row.true_positives, 11);
  assert.equal(row.false_positives, 4);
  close(row.net_benefit_model, 0.5, 1e-12);
  close(row.net_benefit_treat_all, 0.5, 1e-12);
  close(row.advantage_over_treat_all, 0, 1e-12);
  assert.equal(data.net_benefit.best_threshold, 0.2);
});

test('evaluate_model_calibration: schema and alignment guards', () => {
  assert.throws(() => calibration.run({ probabilities: P, outcomes: Y.slice(1) }), /same length/);
  assert.throws(() => calibration.run({ probabilities: P, outcomes: P.map(() => 0) }), /at least one 0 and one 1/);
  assert.throws(() => calibration.run({ probabilities: P, outcomes: Y, groups: 21 }), /less than or equal to 20|Invalid/);
  assert.throws(() => calibration.run({ probabilities: P.slice(0, 10), outcomes: Y.slice(0, 10), groups: 11 }), /cannot exceed/);
  assert.throws(() => calibration.run({ probabilities: [0, ...P.slice(1)], outcomes: Y }), /greater than 0|Invalid/);
  assert.throws(() => calibration.run({ probabilities: P, outcomes: Y, extra: true }), /Unrecognized|Invalid/);
});
