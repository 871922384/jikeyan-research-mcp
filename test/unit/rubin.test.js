import test from 'node:test';
import assert from 'node:assert/strict';
import * as tool from '../../src/tools/pool-multiple-imputation-rubin.js';
import { poolRubin, tippingBinary } from '../../src/lib/rubin.js';

const INPUT = {
  imputations: [
    { estimate: 1.20, variance: 0.040 },
    { estimate: 1.50, variance: 0.050 },
    { estimate: 1.35, variance: 0.045 },
    { estimate: 1.40, variance: 0.047 },
    { estimate: 1.45, variance: 0.043 }
  ],
  df_com: 100,
  alpha: 0.05
};

test('Rubin pooling matches R reference values including Barnard-Rubin df and FMI', () => {
  const { data, markdown } = tool.run(INPUT);
  const p = data.imputation_pooling;
  assert.equal(p.m, 5);
  assert.ok(Math.abs(p.qbar - 1.38) < 1e-12);
  assert.ok(Math.abs(p.ubar - 0.045) < 1e-12);
  assert.ok(Math.abs(p.between - 0.01325) < 1e-12);
  assert.ok(Math.abs(p.total - 0.0609) < 1e-12);
  assert.ok(Math.abs(p.pooled_se - 0.246779253585061) < 1e-12);
  assert.ok(Math.abs(p.riv - 0.353333333333333) < 1e-12);
  assert.ok(Math.abs(p.lambda - 0.261083743842365) < 1e-12);
  assert.ok(Math.abs(p.df_old - 58.681381274475) < 1e-9);
  assert.ok(Math.abs(p.df_obs - 72.4568367688555) < 1e-9);
  assert.ok(Math.abs(p.df_adj - 32.4227927435365) < 1e-9);
  assert.ok(Math.abs(p.fmi - 0.285042878378264) < 1e-12);
  assert.ok(Math.abs(p.t_critical - 2.035891867) < 1e-6);
  assert.ok(p.ci_low < p.qbar && p.qbar < p.ci_high);
  assert.ok(p.p_value > 0 && p.p_value < 1);
  assert.match(markdown, /Barnard-Rubin adjusted/);
});

test('Rubin pooling accepts se and variance interchangeably', () => {
  const withSe = poolRubin(INPUT.imputations.map(item => ({ estimate: item.estimate, se: Math.sqrt(item.variance) })), { dfCom: 100 });
  const withVariance = poolRubin(INPUT.imputations, { dfCom: 100 });
  assert.ok(Math.abs(withSe.total - withVariance.total) < 1e-12);
  assert.ok(Math.abs(withSe.df_adj - withVariance.df_adj) < 1e-12);
});

test('Rubin pooling schema rejects a single imputation and duplicate variance fields', () => {
  assert.throws(() => tool.run({ imputations: [{ estimate: 1, se: 0.2 }] }), /2|Invalid/);
  assert.throws(() => tool.run({ imputations: [{ estimate: 1, se: 0.2, variance: 0.04 }, { estimate: 2, se: 0.3 }] }), /exactly one|Invalid/);
  assert.throws(() => tool.run({}), /imputations and\/or tipping_binary/);
});

test('Binary tipping point reports MAR, best/worst cases and a 5x5 grid', () => {
  const result = tippingBinary({
    e1: 20, n1_obs: 100, n1_miss: 20,
    e0: 30, n0_obs: 100, n0_miss: 15,
    alpha: 0.05
  });
  assert.ok(Math.abs(result.mar.risk_1 - 0.2) < 1e-12);
  assert.ok(Math.abs(result.mar.risk_0 - 0.3) < 1e-12);
  assert.equal(result.best_case.events_0, 45);
  assert.equal(result.best_case.events_1, 20);
  assert.equal(result.worst_case.events_1, 40);
  assert.equal(result.worst_case.events_0, 30);
  assert.equal(result.grid.length, 25);
  assert.equal(result.flip_summary.total_cells, 25);
  assert.ok(result.flip_summary.flipped_cells >= 0);
  const cells = new Set(result.grid.map(cell => `${cell.extra_events_1}-${cell.extra_events_0}`));
  assert.equal(cells.size, 25);
  assert.ok(result.grid.every(cell => cell.total_1 === 120 && cell.total_0 === 115));
});

test('Binary tipping point plus Rubin pooling can be requested together', () => {
  const { data, markdown } = tool.run({
    ...INPUT,
    tipping_binary: { e1: 20, n1_obs: 100, n1_miss: 20, e0: 30, n0_obs: 100, n0_miss: 15 }
  });
  assert.ok(data.imputation_pooling);
  assert.ok(data.tipping_analysis);
  assert.match(markdown, /Binary tipping-point analysis/);
  assert.equal(data.links.github, 'https://github.com/871922384/missing-data-rubins-rules-cli');
});
