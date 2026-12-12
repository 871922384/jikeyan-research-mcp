import test from 'node:test';
import assert from 'node:assert/strict';
import * as survival from '../../src/tools/calculate-survival-km-logrank.js';

const close = (actual, expected, tol = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

const A = [
  [6, 1], [6, 0], [6, 0], [6, 0], [7, 1], [9, 0], [10, 1], [10, 0], [11, 0],
  [13, 1], [16, 1], [17, 0], [19, 0], [20, 0], [22, 1], [23, 1], [25, 0],
  [32, 0], [32, 0], [34, 0], [35, 0]
];
const B = [
  [1, 1], [1, 1], [2, 1], [2, 1], [3, 1], [4, 1], [4, 1], [5, 1], [5, 1],
  [8, 1], [8, 1], [8, 1], [8, 1], [11, 1], [11, 1], [12, 1], [12, 1], [15, 1],
  [17, 1], [22, 1], [23, 1]
];
const OBS = [
  ...A.map(([time, event]) => ({ time, event, group: 'A' })),
  ...B.map(([time, event]) => ({ time, event, group: 'B' }))
];

test('calculate_survival_km_logrank: KM, median and Brookmeyer-Crowley CIs match R survival (log-log)', () => {
  const { data, markdown } = survival.run({ observations: OBS, landmarks: [12, 24], rmst_tau: 24 });
  assert.equal(data.group_count, 2);
  const [a, b] = data.groups;
  assert.equal(a.n, 21);
  assert.equal(a.events, 7);
  assert.equal(a.censored, 14);
  assert.equal(a.median_survival.median, 23);
  assert.equal(a.median_survival.ci_low, 13);
  assert.equal(a.median_survival.ci_high, null);
  close(a.landmarks[0].survival, 0.8366013071895424, 1e-12);
  close(a.landmarks[0].ci_low, 0.5715797179458932, 1e-12);
  close(a.landmarks[0].ci_high, 0.9446848139786698, 1e-12);
  close(a.landmarks[1].survival, 0.4979769685652038, 1e-12);

  assert.equal(b.n, 21);
  assert.equal(b.events, 21);
  assert.equal(b.median_survival.median, 8);
  assert.equal(b.median_survival.ci_low, 4);
  assert.equal(b.median_survival.ci_high, 11);
  close(b.landmarks[0].survival, 0.19047619047619052, 1e-12);
  assert.match(markdown, /^# Survival analysis/);
});

test('calculate_survival_km_logrank: exact Mantel-Haenszel log-rank matches R survdiff', () => {
  const { data } = survival.run({ observations: OBS });
  const lr = data.log_rank;
  assert.equal(lr.available, true);
  close(lr.chi_square, 20.64423262770494, 1e-8);
  assert.equal(lr.df, 1);
  close(lr.p_value, 5.530352573433849e-6, 1e-12);
  assert.deepEqual(lr.observed, [7, 21]);
  close(lr.expected[0], 17.97777367530386, 1e-9);
  close(lr.expected[1], 10.022226324696142, 1e-9);
});

test('calculate_survival_km_logrank: RMST and delta-RMST match R survival at tau=24', () => {
  const { data } = survival.run({ observations: OBS, rmst_tau: 24 });
  const [a, b] = data.groups;
  close(a.rmst.rmst, 19.730469965764087, 1e-9);
  close(a.rmst.se, 1.5030630012245785, 1e-9);
  close(b.rmst.rmst, 8.666666666666668, 1e-9);
  close(b.rmst.se, 1.3773900412645488, 1e-9);
  const comp = data.rmst_comparison;
  close(comp.delta_rmst, 11.063803299097419, 1e-9);
  close(comp.se, 2.03872551154514, 1e-9);
  close(comp.ci_low, 7.067974722105948, 1e-9);
  close(comp.ci_high, 15.05963187608889, 1e-9);
  close(comp.p_value, 5.736583874593748e-8, 1e-14);
});

test('calculate_survival_km_logrank: single group, early landmark and three-group log-rank', () => {
  const single = survival.run({
    observations: [
      { time: 1, event: 1 }, { time: 2, event: 1 }, { time: 3, event: 1 },
      { time: 4, event: 1 }, { time: 5, event: 1 }
    ],
    landmarks: [0.5]
  }).data;
  assert.equal(single.group_count, 1);
  assert.equal(single.log_rank.available, false);
  assert.equal(single.groups[0].median_survival.median, 3);
  assert.equal(single.groups[0].landmarks[0].survival, 1);

  const three = survival.run({
    observations: [
      { time: 1, event: 1, group: 'g1' }, { time: 2, event: 1, group: 'g1' },
      { time: 3, event: 1, group: 'g2' }, { time: 5, event: 1, group: 'g2' },
      { time: 7, event: 1, group: 'g3' }, { time: 9, event: 1, group: 'g3' }
    ]
  }).data;
  assert.equal(three.log_rank.available, true);
  assert.equal(three.log_rank.df, 2);
  assert.ok(three.log_rank.p_value > 0 && three.log_rank.p_value < 1);
});

test('calculate_survival_km_logrank: schema rejects invalid observations and tau', () => {
  assert.throws(() => survival.run({ observations: [{ time: 1, event: 1 }] }), /at least 2|too small|Invalid/);
  assert.throws(() => survival.run({ observations: [{ time: -1, event: 1 }, { time: 2, event: 0 }] }), /greater than or equal to 0|Invalid/);
  assert.throws(() => survival.run({ observations: [{ time: 1, event: 2 }, { time: 2, event: 0 }] }), /Invalid|literal/i);
  assert.throws(() => survival.run({ observations: [{ time: 1, event: 1 }, { time: 2, event: 0 }], rmst_tau: 0 }), /greater than 0|Invalid/);
  assert.equal(survival.inputSchema.safeParse({ observations: [{ time: 1, event: 1 }, { time: 2, event: 0 }], extra: true }).success, false);
});
