import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as tool from '../../src/tools/analyze-competing-risks-cif.js';
import {
  aalenJohansen, cifAt, grayTest, kmBiasAt, seAt, stepValue
} from '../../src/lib/competingrisks.js';

const close = (actual, expected, tol = 1e-11) => {
  assert.ok(Math.abs(actual - expected) <= tol, `expected ${actual} ~= ${expected}`);
};

// 100% synthetic teaching cohort: 24 subjects, 2 groups, 3 causes.
const TIME = [2, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 24, 1, 3, 4, 5, 7, 9, 11, 13, 15, 17, 19, 22];
const STATUS = [1, 2, 0, 1, 2, 1, 0, 1, 2, 0, 1, 0, 1, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2, 1];
const GROUP = [...new Array(12).fill('A'), ...new Array(12).fill('B')];
const OBS = TIME.map((time, i) => ({ time, status: STATUS[i], group: GROUP[i] }));

// R 4.6.1 survival::survfit(Surv(time, factor(status)) ~ group, conf.type = "log-log")
const R_AJ = {
  A: {
    6: [0.175925925925926, 0.113328777578624, 0.0275004353093558, 0.43159167191945, 9],
    12: [0.268518518518518, 0.13304760479809, 0.0638029537813672, 0.533548713555298, 6],
    24: [0.546296296296296, 0.17251540379945, 0.185831228342304, 0.804766989812124, 1]
  },
  B: {
    6: [0.25, 0.125, 0.0601445557333313, 0.504758833298432, 8],
    12: [0.345238095238095, 0.140745207264357, 0.104934748367268, 0.605490748473289, 5],
    24: [0.694444444444444, 0.148774246259378, 0.315574171563514, 0.891112669217525, 0]
  }
};

test('analyze_competing_risks_cif: Aalen-Johansen CIF, Aalen SE and log-log CI match R survival 4.6.1', () => {
  for (const tag of ['A', 'B']) {
    const idx = GROUP.map((g, i) => (g === tag ? i : -1)).filter(i => i >= 0);
    const fit = aalenJohansen(idx.map(i => TIME[i]), idx.map(i => STATUS[i]));
    for (const t of [6, 12, 24]) {
      const [cif, se, low, high] = R_AJ[tag][t];
      close(cifAt(fit, 1, t), cif, 1e-12);
      close(seAt(fit, 1, t), se, 1e-12);
      close(stepValue(fit.eventTimes, fit.curves.get(1).lower, t), low, 1e-12);
      close(stepValue(fit.eventTimes, fit.curves.get(1).upper, t), high, 1e-12);
    }
  }
});

test('analyze_competing_risks_cif: sum_k CIF_k + S_event_free equals 1 at every event time', () => {
  const fit = aalenJohansen(TIME, STATUS);
  for (let i = 0; i < fit.eventTimes.length; i++) {
    const total = fit.survival[i] + fit.causes.reduce((sum, c) => sum + fit.curves.get(c).cif[i], 0);
    close(total, 1, 1e-12);
  }
  assert.deepEqual(fit.causes, [1, 2]);
});

test('analyze_competing_risks_cif: 1 - KM over-estimates the CIF and bias grows monotonically', () => {
  const fit = aalenJohansen(TIME, STATUS);
  for (const c of fit.causes) {
    let previous = -1;
    const curve = fit.curves.get(c);
    fit.kmComplement.get(c).forEach((km, i) => {
      assert.ok(km >= curve.cif[i] - 1e-12);
      const gap = km - curve.cif[i];
      assert.ok(gap >= previous - 1e-12);
      previous = gap;
    });
  }
  close(kmBiasAt(fit, 1, 12), 0.026367389060887314, 1e-12);
  assert.ok(kmBiasAt(fit, 1, 12) > 0);
});

test('analyze_competing_risks_cif: Gray test matches cmprsk::cuminc on the same cohort', () => {
  const result = grayTest(TIME, STATUS, GROUP, 1);
  close(result.statistic, 0.451795897585811, 1e-12);
  close(result.pValue, 0.501483342793279, 1e-12);
  assert.equal(result.df, 1);
  assert.deepEqual(result.groups, ['A', 'B']);
});

test('analyze_competing_risks_cif: no competing events reduces exactly to the Mantel-Haenszel log-rank test', () => {
  const status = STATUS.map(s => (s === 1 ? 1 : 0));
  const result = grayTest(TIME, status, GROUP, 1);
  close(result.statistic, 0.60380048019765, 1e-12);
  assert.equal(result.df, 1);
  assert.equal(result.scores.length, 1);
});

test('analyze_competing_risks_cif: tool output carries landmarks, bias, partition and Gray test', () => {
  const { data, markdown } = tool.run({ observations: OBS, cause: 1, landmarks: [6, 12, 24] });
  assert.equal(data.group_count, 2);
  assert.equal(data.cause, 1);
  const a = data.groups.find(g => g.group === 'A');
  close(a.landmarks[1].cif, 0.268518518518518, 1e-12);
  close(a.landmarks[1].bias, 0.0330687830688, 1e-12);
  assert.ok(a.landmarks[1].bias > 0);
  assert.equal(a.landmarks[1].n_at_risk, 6);
  assert.equal(a.partition.ok, true);
  assert.equal(data.gray_test.available, true);
  close(data.gray_test.statistic, 0.451795897585811, 1e-12);
  close(data.gray_test.p_value, 0.501483342793279, 1e-12);
  assert.match(markdown, /^# Competing-risks CIF/);
  assert.match(data.compliance, /不构成医疗诊断或临床预后评估/);
  assert.equal(data.links.github, 'https://github.com/871922384/clinical-competing-risks-cif-cli');
});

test('analyze_competing_risks_cif: single group, three causes and early landmark', () => {
  const observations = [
    { time: 1, status: 1 }, { time: 2, status: 2 }, { time: 3, status: 3 },
    { time: 4, status: 0 }, { time: 5, status: 1 }, { time: 6, status: 2 },
    { time: 7, status: 3 }, { time: 8, status: 0 }
  ];
  const { data } = tool.run({ observations, landmarks: [0.5, 5] });
  assert.equal(data.group_count, 1);
  assert.equal(data.gray_test.available, false);
  assert.deepEqual(data.groups[0].causes, [1, 2, 3]);
  assert.equal(data.groups[0].landmarks[0].cif, 0);
  assert.equal(data.groups[0].partition.ok, true);
});

test('analyze_competing_risks_cif: schema rejects invalid input and a cause with no events', () => {
  assert.throws(() => tool.run({ observations: [{ time: -1, status: 1 }, { time: 2, status: 0 }] }), /greater than or equal to 0|Invalid/);
  assert.throws(() => tool.run({ observations: [{ time: 1, status: 0 }, { time: 2, status: 0 }] }), /no events/);
  assert.throws(() => tool.run({ observations: OBS, cause: 9 }), /cause 9 has no events/);
  assert.equal(tool.inputSchema.safeParse({ observations: OBS, extra: true }).success, false);
});

test('analyze_competing_risks_cif: every jikeyan.cn link exists in the local sitemap', () => {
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
