import test from 'node:test';
import assert from 'node:assert/strict';
import * as diagnostic from '../../src/tools/evaluate-diagnostic-accuracy.js';

const close = (actual, expected, tol = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

test('evaluate_diagnostic_accuracy: TP40/FP10/FN10/TN140 exact point estimates', () => {
  const { data, markdown } = diagnostic.run({ tp: 40, fp: 10, fn: 10, tn: 140 });
  const m = data.metrics;
  close(m.sensitivity.value, 0.80, 1e-12);
  close(m.specificity.value, 0.9333333333333333, 1e-12);
  close(m.ppv.value, 0.80, 1e-12);
  close(m.npv.value, 0.9333333333333333, 1e-12);
  close(m.accuracy.value, 0.90, 1e-12);
  close(m.f1, 0.80, 1e-12);
  close(m.youden_j, 0.7333333333333333, 1e-12);
  close(m.kappa.value, 0.7333333333333333, 1e-12);
  close(m.kappa.se, 0.0565685424949238, 1e-12);
  close(m.lr_positive.value, 12.0, 1e-10);
  close(m.lr_negative.value, 0.2142857142857143, 1e-12);
  close(m.dor.value, 56, 1e-12);
  assert.equal(m.dor.zero_cell_corrected, false);
  close(m.dor.ci_low, 21.780550964453, 1e-9);
  close(m.dor.ci_high, 143.98166534529, 1e-9);
  assert.match(data.compliance, /不构成医疗诊断或临床筛查决策/);
  assert.match(markdown, /^# Diagnostic accuracy/);
});

test('evaluate_diagnostic_accuracy: Wilson and Clopper-Pearson intervals match R', () => {
  const m = diagnostic.run({ tp: 40, fp: 10, fn: 10, tn: 140 }).data.metrics;
  close(m.sensitivity.ci_wilson.low, 0.6696289406777459, 1e-12);
  close(m.sensitivity.ci_wilson.high, 0.887562499842239, 1e-12);
  close(m.sensitivity.ci_clopper_pearson.low, 0.6628168916165129, 1e-12);
  close(m.sensitivity.ci_clopper_pearson.high, 0.8996977625274287, 1e-12);
  close(m.specificity.ci_wilson.low, 0.8816376448839411, 1e-12);
  close(m.specificity.ci_clopper_pearson.high, 0.9675702718413228, 1e-12);
  close(m.accuracy.ci_wilson.low, 0.8505941875672827, 1e-12);
  close(m.accuracy.ci_clopper_pearson.high, 0.9378406337459353, 1e-12);
  close(m.lr_positive.ci_low, 6.490232003863131, 1e-9);
  close(m.lr_positive.ci_high, 22.187188364651394, 1e-8);
});

test('evaluate_diagnostic_accuracy: DCA net benefit versus treat-all and treat-none', () => {
  const { data } = diagnostic.run({ tp: 40, fp: 10, fn: 10, tn: 140 });
  const rows = data.dca.rows;
  assert.deepEqual(rows.map(r => r.threshold), [0.05, 0.10, 0.20, 0.30, 0.50]);
  close(rows[2].net_benefit_model, 0.1875, 1e-12);
  close(rows[2].net_benefit_treat_all, 0.0625, 1e-12);
  close(rows[2].advantage_over_treat_all, 0.125, 1e-12);
  close(rows[2].net_benefit_treat_none, 0, 1e-12);
  assert.equal(data.prevalence.source, '2x2 table sample prevalence');
  close(data.prevalence.used_for_dca, 0.25, 1e-12);
});

test('evaluate_diagnostic_accuracy: prevalence recalibrates PPV/NPV', () => {
  const { data } = diagnostic.run({ tp: 40, fp: 10, fn: 10, tn: 140, prevalence: 0.10 });
  close(data.prevalence_adjusted.ppv, 0.5714285714285714, 1e-12);
  close(data.prevalence_adjusted.npv, 0.9767441860465116, 1e-12);
  close(data.prevalence.used_for_dca, 0.10, 1e-12);
  assert.equal(data.dca.rows[0].net_benefit_treat_all, 0.1 - 0.9 * (0.05 / 0.95));
});

test('evaluate_diagnostic_accuracy: zero-cell Haldane correction is applied and flagged', () => {
  const { data } = diagnostic.run({ tp: 0, fp: 10, fn: 5, tn: 20 });
  assert.equal(data.metrics.dor.zero_cell_corrected, true);
  close(data.metrics.dor.value, 10.25 / 57.75, 1e-12);
  assert.match(data.metrics.dor.correction, /Haldane/);
  assert.ok(Number.isFinite(data.metrics.dor.ci_low));
  assert.equal(data.metrics.sensitivity.value, 0);
  assert.equal(data.metrics.lr_positive.value, null);
});

test('evaluate_diagnostic_accuracy: schema rejects invalid counts and thresholds', () => {
  assert.throws(() => diagnostic.run({ tp: -1, fp: 0, fn: 0, tn: 1 }), /greater than or equal to 0|Invalid/);
  assert.throws(() => diagnostic.run({ tp: 1.5, fp: 0, fn: 0, tn: 1 }), /Expected integer|Invalid/);
  assert.throws(() => diagnostic.run({ tp: 0, fp: 0, fn: 0, tn: 0 }), /table is empty/);
  assert.throws(() => diagnostic.run({ tp: 0, fp: 10, fn: 0, tn: 10 }), /No reference-standard positives/);
  assert.throws(() => diagnostic.run({ tp: 10, fp: 0, fn: 5, tn: 0 }), /No reference-standard negatives/);
  assert.throws(() => diagnostic.run({ tp: 1, fp: 1, fn: 1, tn: 1, prevalence: 1 }), /less than 1|Invalid/);
  assert.throws(() => diagnostic.run({ tp: 1, fp: 1, fn: 1, tn: 1, dca_thresholds: [0] }), /greater than 0|Invalid/);
  assert.equal(diagnostic.inputSchema.safeParse({ tp: 1, fp: 1, fn: 1, tn: 1, extra: true }).success, false);
});
