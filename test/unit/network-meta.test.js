import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as tool from '../../src/tools/run-network-meta-analysis.js';
import { adjustMultiarm, buildNetwork, fitNetwork, nodeSplit } from '../../src/lib/networkmeta.js';

const close = (actual, expected, tol = 1e-10) => {
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

// 100% synthetic 12-study, 5-treatment network (S12 is a three-arm trial).
const CONTRASTS = [
  { study: 'S01', treat1: 'Drug_A', treat2: 'Placebo', effect: -0.405465108108, se: 0.264837476368 },
  { study: 'S02', treat1: 'Drug_A', treat2: 'Placebo', effect: -1.319085611426, se: 0.286468446994 },
  { study: 'S03', treat1: 'Drug_B', treat2: 'Placebo', effect: -0.510022584528, se: 0.229337124167 },
  { study: 'S04', treat1: 'Drug_B', treat2: 'Placebo', effect: -0.276753001920, se: 0.279808366156 },
  { study: 'S05', treat1: 'Drug_C', treat2: 'Placebo', effect: -0.510825623766, se: 0.253722289127 },
  { study: 'S06', treat1: 'Drug_D', treat2: 'Placebo', effect: -0.735471804965, se: 0.361889342517 },
  { study: 'S07', treat1: 'Drug_A', treat2: 'Drug_B', effect: 0.347232695669, se: 0.293872703095 },
  { study: 'S08', treat1: 'Drug_A', treat2: 'Drug_B', effect: -0.032789822823, se: 0.239922329128 },
  { study: 'S09', treat1: 'Drug_A', treat2: 'Drug_C', effect: 0.417618494158, se: 0.321363600014 },
  { study: 'S10', treat1: 'Drug_B', treat2: 'Drug_C', effect: 0.431272992064, se: 0.324804505906 },
  { study: 'S11', treat1: 'Drug_B', treat2: 'Drug_D', effect: 0.927340568061, se: 0.371598706419 },
  { study: 'S12', treat1: 'Drug_A', treat2: 'Drug_C', effect: 0.075106474483, se: 0.264548656765 },
  { study: 'S12', treat1: 'Drug_A', treat2: 'Placebo', effect: -0.383228966661, se: 0.244836552706 },
  { study: 'S12', treat1: 'Drug_C', treat2: 'Placebo', effect: -0.458335441145, se: 0.250082095031 }
];

// R 4.6.1 base-R cross-check (examples/r_nma_cross_check.R) and netmeta 3.9.0.
const R = {
  tau2: 0.044178224425813,
  Q: 14.225300267989493,
  QWithin: 6.903297982163117,
  QBetween: 7.322002285826375,
  thetaRe: {
    Placebo: 0.5267713726773467,
    Drug_A: 0.02545002242476667,
    Drug_B: 0.09511975411695131,
    Drug_C: -0.1330926871873105,
    Drug_D: -0.5142484620317541
  },
  pscoreRe: {
    Placebo: 0.001533343598568586,
    Drug_A: 0.47837695785448797,
    Drug_B: 0.37548586531754713,
    Drug_C: 0.6981691124849659,
    Drug_D: 0.9464347207444306
  }
};

test('run_network_meta_analysis: network geometry and multi-arm detection', () => {
  const net = buildNetwork(CONTRASTS);
  assert.equal(net.K, 5);
  assert.equal(net.blocks.length, 12);
  assert.equal(net.edgeStudies.size, 8);
  assert.deepEqual(net.multiArmStudies, ['S12']);
  assert.equal(net.reference, 'Placebo');
  assert.deepEqual(net.treatments, ['Placebo', 'Drug_A', 'Drug_B', 'Drug_C', 'Drug_D']);
});

test('run_network_meta_analysis: multi-arm pseudoinverse variances match netmeta 3.9.0', () => {
  const net = buildNetwork(CONTRASTS);
  const block = net.blocks.find(b => b.study === 'S12');
  assert.deepEqual(block.arms, ['Drug_A', 'Drug_C', 'Placebo']);
  const adjusted = adjustMultiarm(block.variances, block.k);
  [0.11656979, 0.08431712, 0.09081356].forEach((expected, i) => close(adjusted[i], expected, 1e-8));
  adjusted.forEach((value, i) => assert.ok(value > block.variances[i]));
});

test('run_network_meta_analysis: tau2, Q decomposition, theta and P-scores match R 4.6.1', () => {
  const net = buildNetwork(CONTRASTS);
  const fe = fitNetwork(net, { model: 'fe' });
  const re = fitNetwork(net, { model: 're' });
  close(re.tau2, R.tau2, 1e-12);
  close(fe.Q, R.Q, 1e-9);
  close(fe.QWithin, R.QWithin, 1e-9);
  close(fe.QBetween, R.QBetween, 1e-9);
  assert.equal(fe.df, 9);
  close(fe.Q, fe.QWithin + fe.QBetween, 1e-9);
  assert.equal(fe.df, fe.dfWithin + fe.dfBetween);
  for (const [name, value] of Object.entries(R.thetaRe)) close(re.theta[name], value, 1e-9);
  for (const [name, value] of Object.entries(R.pscoreRe)) close(re.pscores[name], value, 1e-9);
  const sum = Object.values(re.pscores).reduce((a, b) => a + b, 0);
  close(sum, net.K / 2, 1e-12);
});

test('run_network_meta_analysis: node-splitting back-calculation matches netmeta', () => {
  const net = buildNetwork(CONTRASTS);
  const rows = nodeSplit(net, 'fe');
  assert.equal(rows.length, 8);
  const row = rows.find(r => r.treat1 === 'Drug_A' && r.treat2 === 'Placebo');
  assert.equal(row.studies, 3);
  close(row.direct, -0.6550201555001443, 1e-9);
  close(row.indirect, -0.19608688453323064, 1e-9);
  close(row.diff, -0.4589332709669136, 1e-9);
  close(row.p, 0.0800309587176465, 1e-8);
});

test('run_network_meta_analysis: tool output has reference estimates, league table and ranking', () => {
  const { data, markdown } = tool.run({ contrasts: CONTRASTS, model: 're' });
  assert.equal(data.network.reference, 'Placebo');
  assert.equal(data.network.treatments.length, 5);
  assert.equal(data.estimates_vs_reference.length, 4);
  const drugD = data.estimates_vs_reference.find(e => e.treatment === 'Drug_D');
  close(drugD.log_effect, R.thetaRe.Drug_D - R.thetaRe.Placebo, 1e-9);
  assert.equal(data.p_scores.sum_ok, true);
  close(data.p_scores.sum, 2.5, 1e-12);
  assert.equal(data.p_scores.ranking[0].treatment, 'Drug_D');
  assert.equal(data.p_scores.ranking.at(-1).treatment, 'Placebo');
  assert.equal(data.league_table.matrix.length, 5);
  assert.match(data.league_table.markdown, /\| Treatment \|/);
  assert.equal(data.node_splitting.available, true);
  assert.equal(data.node_splitting.rows.length, 7);
  assert.match(markdown, /^# Network meta-analysis/);
  assert.match(data.compliance, /不构成医疗诊断或药物推荐/);
  assert.equal(data.links.github, 'https://github.com/871922384/clinical-network-meta-analysis-cli');
});

test('run_network_meta_analysis: small_values flips P-scores and exp_scale exponentiates effects', () => {
  const good = tool.run({ contrasts: CONTRASTS, model: 're', small_values: 'good' }).data;
  const bad = tool.run({ contrasts: CONTRASTS, model: 're', small_values: 'bad' }).data;
  for (const name of Object.keys(good.p_scores.scores)) {
    close(good.p_scores.scores[name] + bad.p_scores.scores[name], 1, 1e-12);
  }
  const exp = tool.run({ contrasts: CONTRASTS, model: 're', exp_scale: true }).data;
  const row = exp.estimates_vs_reference[0];
  close(row.effect_exp, Math.exp(row.log_effect), 1e-12);
  close(row.ci_low_exp, Math.exp(row.log_ci_low), 1e-12);
});

test('run_network_meta_analysis: disconnected and incomplete multi-arm networks are rejected', () => {
  assert.throws(() => buildNetwork([
    { study: 'A', treat1: 'T1', treat2: 'T2', effect: 0.1, se: 0.2 },
    { study: 'B', treat1: 'T3', treat2: 'T4', effect: 0.1, se: 0.2 }
  ]), /disconnected/);
  assert.throws(() => buildNetwork([
    { study: 'M', treat1: 'A', treat2: 'B', effect: 0.1, se: 0.2 },
    { study: 'M', treat1: 'A', treat2: 'C', effect: 0.2, se: 0.25 }
  ]), /must list every pairwise comparison/);
  assert.throws(() => buildNetwork(CONTRASTS, 'Drug_Z'), /not in the network/);
  assert.throws(() => tool.run({ contrasts: CONTRASTS, model: 'x' }), /Invalid|literal/);
  assert.equal(tool.inputSchema.safeParse({ contrasts: CONTRASTS, extra: true }).success, false);
});

test('run_network_meta_analysis: consistent triangle has zero node-splitting difference', () => {
  const net = buildNetwork([
    { study: 'X', treat1: 'A', treat2: 'B', effect: 1.0, se: 0.2 },
    { study: 'Y', treat1: 'A', treat2: 'C', effect: 1.5, se: 0.25 },
    { study: 'Z', treat1: 'B', treat2: 'C', effect: 0.5, se: 0.3 }
  ]);
  for (const model of ['fe', 're']) {
    for (const row of nodeSplit(net, model)) close(row.diff, 0, 1e-10);
  }
});

test('run_network_meta_analysis: every jikeyan.cn link exists in the local sitemap', () => {
  const dir = '/Users/rex/code/astro_junshian/site-icon18/dist/jikeyan';
  if (!existsSync(dir)) return;
  const known = new Set();
  for (const file of ['sitemap-1.xml', 'sitemap-2.xml', 'sitemap-3.xml']) {
    const text = readFileSync(`${dir}/${file}`, 'utf8');
    for (const match of text.matchAll(/<loc>([^<]+)<\/loc>/g)) known.add(match[1]);
  }
  const urls = Object.values(tool.LINKS).filter(u => /jikeyan\.cn/.test(u) && !u.includes('github.com'));
  assert.ok(urls.length >= 4);
  for (const url of urls) {
    const path = url.replace('https://global.jikeyan.cn', 'https://jikeyan.cn');
    assert.ok(known.has(path), `dead jikeyan URL: ${url}`);
  }
});
