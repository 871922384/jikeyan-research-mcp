import test from 'node:test';
import assert from 'node:assert/strict';
import * as cluster from '../../src/tools/calculate-cluster-rct-icc.js';

const close = (actual, expected, tol = 1e-9) => {
  assert.ok(Number.isFinite(actual), `expected a finite number, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

// Reference values computed with R 4.6.1 from the same cluster summaries:
// one-way ANOVA mean squares, Searle n0, F-based ICC CI and the noncentral-t
// power (pt(qt(0.975, df), df, ncp)).
const CLUSTERS = [
  { cluster: 'c1', n: 5, mean: 10, sd: 2 },
  { cluster: 'c2', n: 4, mean: 12, sd: 1.5 },
  { cluster: 'c3', n: 6, mean: 11, sd: 2.5 },
  { cluster: 'c4', n: 5, mean: 15, sd: 3 },
  { cluster: 'c5', n: 3, mean: 13, sd: 1 },
  { cluster: 'c6', n: 7, mean: 14, sd: 2.2 },
  { cluster: 'c7', n: 4, mean: 9, sd: 1.8 },
  { cluster: 'c8', n: 5, mean: 16, sd: 2.6 }
];

test('calculate_cluster_rct_icc: unequal-cluster ICC(1), CI and design effects match R', () => {
  const { data, markdown } = cluster.run({ mode: 'icc', clusters: CLUSTERS });
  const a = data.icc_analysis;
  assert.equal(a.cluster_count, 8);
  assert.equal(a.total_n, 39);
  close(a.n0, 4.83516483516, 1e-9);
  close(a.ms_between, 29.032967033, 1e-9);
  close(a.ms_within, 5.09032258065, 1e-9);
  close(a.f, 5.70356133094, 1e-9);
  close(a.icc, 0.493101620597, 1e-9);
  close(a.ci_low, 0.183858651607, 1e-9);
  close(a.ci_high, 0.831393726074, 1e-9);
  close(a.cv, 0.255676606104, 1e-9);
  close(a.design_effect, 2.89112599548, 1e-9);
  close(a.eldridge_design_effect, 3.06791105451, 1e-9);
  close(a.effective_sample_size, 13.4895539181, 1e-9);
  assert.equal(a.balanced, false);
  assert.match(markdown, /^# Cluster-randomised trial design/);
});

test('calculate_cluster_rct_icc: raw observations reduce to the same ANOVA ICC', () => {
  const observations = [
    { cluster: 'A', outcome: 10 }, { cluster: 'A', outcome: 12 }, { cluster: 'A', outcome: 11 }, { cluster: 'A', outcome: 13 },
    { cluster: 'B', outcome: 14 }, { cluster: 'B', outcome: 15 }, { cluster: 'B', outcome: 13 }, { cluster: 'B', outcome: 16 }, { cluster: 'B', outcome: 15 },
    { cluster: 'C', outcome: 9 }, { cluster: 'C', outcome: 11 }, { cluster: 'C', outcome: 10 }, { cluster: 'C', outcome: 12 },
    { cluster: 'D', outcome: 18 }, { cluster: 'D', outcome: 17 }, { cluster: 'D', outcome: 19 }, { cluster: 'D', outcome: 20 }, { cluster: 'D', outcome: 18 }, { cluster: 'D', outcome: 19 }
  ];
  const a = cluster.run({ mode: 'icc', observations }).data.icc_analysis;
  assert.equal(a.cluster_count, 4);
  assert.equal(a.total_n, 19);
  close(a.n0, 4.70175438596, 1e-9);
  close(a.icc, 0.9076296, 1e-7);
  close(a.ci_low, 0.687952, 1e-5);
  close(a.ci_high, 0.9930491, 1e-7);
});

test('calculate_cluster_rct_icc: continuous power uses the noncentral t distribution', () => {
  const { data } = cluster.run({
    mode: 'power', outcome_type: 'continuous', mean_difference: 5, sd: 10,
    icc: 0.1, cluster_size: 20, cv: 0.3, clusters_per_arm: 10
  });
  close(data.design.design_effect, 3.08, 1e-12);
  close(data.power.achieved_power, 0.768658099475, 1e-9);
  close(data.power.noncentrality, 2.84901441149, 1e-9);
  assert.equal(data.power.total_clusters, 20);
  assert.equal(data.power.total_n, 400);
});

test('calculate_cluster_rct_icc: continuous sample size iterates to the target power', () => {
  const { data } = cluster.run({
    mode: 'sample_size', outcome_type: 'continuous', mean_difference: 5, sd: 10,
    icc: 0.1, cluster_size: 20, cv: 0.3, power: 0.8
  });
  assert.equal(data.sample_size.clusters_per_arm, 11);
  assert.equal(data.sample_size.total_clusters, 22);
  close(data.sample_size.achieved_power, 0.81112432985, 1e-9);
  assert.ok(data.sample_size.achieved_power >= 0.8);
});

test('calculate_cluster_rct_icc: binary sample size inflates the individual n by the design effect', () => {
  const { data } = cluster.run({
    mode: 'sample_size', outcome_type: 'binary', p1: 0.3, p2: 0.5,
    icc: 0.05, cluster_size: 25, cv: 0.2, power: 0.8
  });
  close(data.design.design_effect, 2.25, 1e-12);
  close(data.sample_size.individual_n_per_arm, 92.9988448275, 1e-9);
  close(data.sample_size.inflated_n_per_arm, 209.247400862, 1e-9);
  assert.equal(data.sample_size.clusters_per_arm, 9);
  close(data.sample_size.achieved_power, 0.82810940272, 1e-9);
});

test('calculate_cluster_rct_icc: validation and strict schema', () => {
  assert.throws(() => cluster.run({ mode: 'icc' }), /requires clusters or observations/);
  assert.throws(() => cluster.run({ mode: 'icc', clusters: CLUSTERS, observations: [{ cluster: 'A', outcome: 1 }, { cluster: 'B', outcome: 2 }] }), /not both/);
  assert.throws(() => cluster.run({ mode: 'icc', clusters: [CLUSTERS[0]] }), /at least 2|Invalid/i);
  assert.throws(() => cluster.run({ mode: 'power', outcome_type: 'continuous', mean_difference: 5, sd: 10 }), /icc is required/);
  assert.throws(() => cluster.run({ mode: 'power', outcome_type: 'continuous', sd: 10, icc: 0.1, cluster_size: 10, clusters_per_arm: 5 }), /mean_difference/);
  assert.throws(() => cluster.run({ mode: 'power', outcome_type: 'binary', p1: 0.5, p2: 0.5, icc: 0.1, cluster_size: 10, clusters_per_arm: 5 }), /must differ/);
  assert.throws(() => cluster.run({ mode: 'icc', clusters: CLUSTERS, extra: true }), /Unrecognized|Invalid/);
});
