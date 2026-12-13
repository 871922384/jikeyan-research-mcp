import { z } from 'zod';
import { chiSquareCdf, chiSquareSf, normalCdf, normalTwoSidedP } from '../lib/biostats.js';
import { logisticFit } from '../lib/clinicalmodels.js';
import { roundDeep } from '../lib/clinicalstats.js';

export const name = 'evaluate_model_calibration';
export const title = 'Clinical prediction-model calibration and net-benefit evaluation';
export const description = 'Pure-mathematical calibration engine for a binary prediction model: calibration-in-the-large intercept with a Wald CI, Cox logistic recalibration (intercept, slope and a Wald test of slope = 1), observed/expected ratio with an exact Poisson CI, Brier score and scaled Brier (index of prediction accuracy), Spiegelhalter z test, Hosmer-Lemeshow chi-square with grouped observed-versus-expected detail, DeLong AUC with a 95% CI, and decision-curve net benefit across user thresholds versus treat-all and treat-none. Research-methodology evaluation only; it is not a medical diagnostic tool and does not constitute diagnosis, screening or patient-level clinical decisions.';

const probability = z.number().finite().gt(0).lt(1);

export const inputSchema = z.object({
  probabilities: z.array(probability).min(10).max(100000)
    .describe('Predicted event probabilities, each strictly between 0 and 1.'),
  outcomes: z.array(z.union([z.literal(0), z.literal(1)])).min(10).max(100000)
    .describe('Observed binary outcomes coded 0 or 1, aligned element-wise with probabilities.'),
  groups: z.number().int().min(2).max(20).default(10)
    .describe('Number of risk groups for the Hosmer-Lemeshow goodness-of-fit test (default 10).'),
  thresholds: z.array(probability).min(1).max(20)
    .default([0.05, 0.10, 0.20, 0.30, 0.40, 0.50])
    .describe('Decision-curve threshold probabilities at which to compute net benefit.')
}).strict();

export const LINKS = {
  calibration_zh: 'https://jikeyan.cn/stats/calibration-prediction-model/',
  calibration_en: 'https://global.jikeyan.cn/en/stats/calibration-prediction-model/',
  brier_zh: 'https://jikeyan.cn/glossary/brier-score/',
  brier_en: 'https://global.jikeyan.cn/en/glossary/brier-score/',
  dca_zh: 'https://jikeyan.cn/tools/decision-curve-analysis/',
  dca_en: 'https://global.jikeyan.cn/en/tools/decision-curve-analysis/',
  github: 'https://github.com/871922384/jikeyan-research-mcp'
};

export const COMPLIANCE = '仅用于科研方法学的预测模型校准评估，不构成医疗诊断、筛查或患者层面的临床决策。Research-methodology calibration evaluation only; this is not a medical diagnostic tool and must not be used to diagnose, screen, triage or make patient-level clinical decisions.';

const expit = x => 1 / (1 + Math.exp(-x));
const logit = p => Math.log(p / (1 - p));

function chiSquareQuantile(p, df) {
  if (!(p > 0 && p < 1)) throw new Error('chiSquareQuantile: p must be in (0,1)');
  let lo = 0;
  let hi = Math.max(10, df * 4);
  while (chiSquareCdf(hi, df) < p) hi *= 2;
  for (let i = 0; i < 200; i++) {
    const mid = 0.5 * (lo + hi);
    if (chiSquareCdf(mid, df) < p) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** Exact Poisson confidence interval for a count (Garwood / chi-square form). */
function poissonInterval(count, alpha) {
  const low = count === 0 ? 0 : chiSquareQuantile(alpha / 2, 2 * count) / 2;
  const high = chiSquareQuantile(1 - alpha / 2, 2 * (count + 1)) / 2;
  return { low, high };
}

/** Calibration-in-the-large: intercept-only logistic model with logit(p) as offset. */
function calibrationInTheLarge(y, lp) {
  let a = 0;
  const observed = y.reduce((s, v) => s + v, 0);
  for (let iter = 0; iter < 200; iter++) {
    let f = -observed;
    let df = 0;
    for (let i = 0; i < y.length; i++) {
      const p = expit(a + lp[i]);
      f += p;
      df += p * (1 - p);
    }
    if (df <= 0) throw new Error('Calibration-in-the-large is undefined: all fitted probabilities are degenerate');
    const step = f / df;
    a -= step;
    if (Math.abs(step) < 1e-12) break;
  }
  let info = 0;
  for (let i = 0; i < y.length; i++) {
    const p = expit(a + lp[i]);
    info += p * (1 - p);
  }
  const se = 1 / Math.sqrt(info);
  const z = a / se;
  return { intercept: a, se, ci_low: a - 1.959963984540054 * se, ci_high: a + 1.959963984540054 * se, z, p_value: normalTwoSidedP(z) };
}

/** DeLong variance of the rank-based AUC. */
function delongAuc(y, score) {
  const pos = [];
  const neg = [];
  for (let i = 0; i < y.length; i++) (y[i] === 1 ? pos : neg).push(score[i]);
  const m = pos.length;
  const n = neg.length;
  if (m === 0 || n === 0) return { value: null, se: null, ci_low: null, ci_high: null };
  const v10 = new Array(m).fill(0);
  const v01 = new Array(n).fill(0);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      if (pos[i] > neg[j]) { v10[i] += 1; v01[j] += 1; }
      else if (pos[i] === neg[j]) { v10[i] += 0.5; v01[j] += 0.5; }
    }
  }
  for (let i = 0; i < m; i++) v10[i] /= n;
  for (let j = 0; j < n; j++) v01[j] /= m;
  const mean = arr => arr.reduce((s, v) => s + v, 0) / arr.length;
  const variance = arr => {
    if (arr.length < 2) return 0;
    const mu = mean(arr);
    return arr.reduce((s, v) => s + (v - mu) ** 2, 0) / (arr.length - 1);
  };
  const auc = mean(v10);
  const varAuc = variance(v10) / m + variance(v01) / n;
  const se = Math.sqrt(Math.max(varAuc, 0));
  const zCrit = 1.959963984540054;
  return {
    value: auc,
    se,
    ci_low: Math.max(0, auc - zCrit * se),
    ci_high: Math.min(1, auc + zCrit * se)
  };
}

export function run(params) {
  const p = inputSchema.parse(params);
  const { probabilities, outcomes, groups, thresholds } = p;
  if (probabilities.length !== outcomes.length) {
    throw new Error(`probabilities (${probabilities.length}) and outcomes (${outcomes.length}) must have the same length`);
  }
  const n = outcomes.length;
  const observed = outcomes.reduce((s, v) => s + v, 0);
  if (observed === 0 || observed === n) {
    throw new Error('Calibration is undefined when every outcome is identical: at least one 0 and one 1 are required');
  }
  if (groups > n) throw new Error(`groups (${groups}) cannot exceed the number of observations (${n})`);

  const lp = probabilities.map(logit);
  const expected = probabilities.reduce((s, v) => s + v, 0);
  const prevalence = observed / n;

  const citl = calibrationInTheLarge(outcomes, lp);

  const cox = logisticFit(probabilities.map((prob, i) => [1, lp[i]]), outcomes);
  const slope = cox.beta[1];
  const slopeSe = cox.se[1];
  const waldZ = (slope - 1) / slopeSe;
  const coxCalibration = {
    intercept: cox.beta[0],
    intercept_se: cox.se[0],
    slope,
    slope_se: slopeSe,
    slope_ci_low: slope - 1.959963984540054 * slopeSe,
    slope_ci_high: slope + 1.959963984540054 * slopeSe,
    wald_slope_1_z: waldZ,
    wald_slope_1_p_value: normalTwoSidedP(waldZ),
    wald_intercept_z: cox.z[0],
    wald_intercept_p_value: cox.p_value[0]
  };

  const oeRatio = expected > 0 ? observed / expected : null;
  const poisson = poissonInterval(observed, 0.05);
  const observedExpected = {
    observed,
    expected,
    ratio: oeRatio,
    ci_low: expected > 0 ? poisson.low / expected : null,
    ci_high: expected > 0 ? poisson.high / expected : null,
    method: 'Exact Poisson (Garwood) CI for observed counts divided by expected events'
  };

  const brier = outcomes.reduce((s, y, i) => s + (probabilities[i] - y) ** 2, 0) / n;
  const brierMax = prevalence * (1 - prevalence);
  const scaledBrier = brierMax > 0 ? 1 - brier / brierMax : null;

  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < n; i++) {
    const pi = probabilities[i];
    numerator += (outcomes[i] - pi) * (1 - 2 * pi);
    denominator += (1 - 2 * pi) ** 2 * pi * (1 - pi);
  }
  const spiegelhalterZ = denominator > 0 ? numerator / Math.sqrt(denominator) : null;

  const order = probabilities.map((_, i) => i).sort((a, b) => probabilities[a] - probabilities[b] || a - b);
  const hlRows = [];
  let hlChi = 0;
  for (let g = 0; g < groups; g++) {
    const start = Math.floor((g * n) / groups);
    const end = Math.floor(((g + 1) * n) / groups);
    if (end <= start) continue;
    let o = 0;
    let e = 0;
    for (let k = start; k < end; k++) {
      const idx = order[k];
      o += outcomes[idx];
      e += probabilities[idx];
    }
    const count = end - start;
    const denom = e * (1 - e / count);
    if (denom > 0) hlChi += (o - e) ** 2 / denom;
    hlRows.push({ group: g + 1, n: count, observed: o, expected: e, observed_rate: o / count, expected_rate: e / count });
  }
  const hlDf = hlRows.length - 2;
  const hosmerLemeshow = {
    chi_square: hlChi,
    df: hlDf,
    p_value: hlDf > 0 ? chiSquareSf(hlChi, hlDf) : null,
    groups: hlRows.length,
    table: hlRows
  };

  const auc = delongAuc(outcomes, probabilities);

  const netBenefitRows = thresholds.map(threshold => {
    let tp = 0;
    let fp = 0;
    for (let i = 0; i < n; i++) {
      if (probabilities[i] >= threshold) {
        if (outcomes[i] === 1) tp += 1;
        else fp += 1;
      }
    }
    const odds = threshold / (1 - threshold);
    const nbModel = tp / n - (fp / n) * odds;
    const nbAll = prevalence - (1 - prevalence) * odds;
    return {
      threshold,
      flagged: tp + fp,
      true_positives: tp,
      false_positives: fp,
      net_benefit_model: nbModel,
      net_benefit_treat_all: nbAll,
      net_benefit_treat_none: 0,
      advantage_over_treat_all: nbModel - nbAll
    };
  });
  const best = netBenefitRows.reduce((acc, row) => (acc === null || row.net_benefit_model > acc.net_benefit_model ? row : acc), null);

  const data = {
    tool: name,
    n,
    events: observed,
    prevalence,
    calibration_in_the_large: citl,
    cox_calibration: coxCalibration,
    observed_expected: observedExpected,
    brier: { score: brier, max: brierMax, scaled: scaledBrier },
    spiegelhalter: { z: spiegelhalterZ, p_value: spiegelhalterZ === null ? null : normalTwoSidedP(spiegelhalterZ) },
    hosmer_lemeshow: hosmerLemeshow,
    auc: { ...auc, method: 'DeLong (1988) variance with normal-approximation 95% CI' },
    net_benefit: {
      thresholds,
      rows: netBenefitRows,
      max_net_benefit: best ? best.net_benefit_model : null,
      best_threshold: best ? best.threshold : null
    },
    compliance: COMPLIANCE,
    links: LINKS
  };

  const fmt = (v, d = 4) => (v === null || v === undefined || !Number.isFinite(v) ? 'n/a' : v.toFixed(d));
  const fmtP = v => (v === null || !Number.isFinite(v) ? 'n/a' : v < 0.001 ? '<0.001' : v.toFixed(4));
  const md = [
    '# Prediction-model calibration evaluation',
    '',
    `- **N / events**: ${n} / ${observed} (prevalence ${fmt(prevalence)})`,
    `- **Calibration-in-the-large intercept**: ${fmt(citl.intercept)} (SE ${fmt(citl.se)}; 95% CI ${fmt(citl.ci_low)}–${fmt(citl.ci_high)})`,
    `- **Cox calibration slope**: ${fmt(slope)} (95% CI ${fmt(coxCalibration.slope_ci_low)}–${fmt(coxCalibration.slope_ci_high)}; Wald slope=1 p = ${fmtP(coxCalibration.wald_slope_1_p_value)})`,
    `- **O/E ratio**: ${fmt(oeRatio)} (95% CI ${fmt(observedExpected.ci_low)}–${fmt(observedExpected.ci_high)})`,
    `- **Brier / scaled Brier**: ${fmt(brier)} / ${fmt(scaledBrier)}`,
    `- **Spiegelhalter z**: ${fmt(spiegelhalterZ, 3)} (p = ${fmtP(data.spiegelhalter.p_value)})`,
    `- **Hosmer-Lemeshow**: χ² = ${fmt(hlChi, 3)}, df = ${hlDf}, p = ${fmtP(hosmerLemeshow.p_value)}`,
    `- **DeLong AUC**: ${fmt(auc.value)} (95% CI ${fmt(auc.ci_low)}–${fmt(auc.ci_high)})`,
    '',
    '| Threshold | Net benefit (model) | Treat all | Advantage |',
    '| --- | --- | --- | --- |',
    ...netBenefitRows.map(r => `| ${r.threshold} | ${r.net_benefit_model.toFixed(4)} | ${r.net_benefit_treat_all.toFixed(4)} | ${r.advantage_over_treat_all.toFixed(4)} |`),
    '',
    `Links: ${LINKS.calibration_zh} · ${LINKS.calibration_en}`,
    '',
    `_${COMPLIANCE}_`
  ];
  return { data: roundDeep(data), markdown: md.join('\n') };
}

export const __testing = { chiSquareQuantile, poissonInterval, calibrationInTheLarge, delongAuc };
