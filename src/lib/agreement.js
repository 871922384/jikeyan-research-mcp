/**
 * Zero-dependency agreement and reliability engines:
 *
 *   Cohen's kappa        unweighted, linear and quadratic weights
 *   Gwet's AC1           prevalence-robust agreement coefficient
 *   ICC(1,1)..ICC(3,k)   Shrout & Fleiss (1979) six forms from a two-way ANOVA
 *   Bland-Altman         bias, limits of agreement and their confidence intervals
 *   Lin's CCC            concordance correlation coefficient
 *   Cronbach's alpha     Feldt confidence interval and alpha-if-item-deleted
 *
 * Everything is deterministic. No third-party packages are imported.
 */

import { fQuantile, fSf, studentTQuantile, studentTTwoSidedP } from './biostats.js';
import { mean, sampleVariance } from './clinicalstats.js';
import { olsFit, transpose } from './clinicalmodels.js';

const orderedCategories = (a, b) => {
  const all = [...a, ...b];
  const numeric = all.every(v => typeof v === 'number' && Number.isFinite(v));
  if (numeric) return [...new Set(all)].sort((x, y) => x - y);
  return [...new Set(all)];
};

const asKey = value => String(value);

function confusion(a, b, categories) {
  const index = new Map(categories.map((c, i) => [asKey(c), i]));
  const k = categories.length;
  const matrix = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let i = 0; i < a.length; i++) {
    const r = index.get(asKey(a[i]));
    const c = index.get(asKey(b[i]));
    if (r === undefined || c === undefined) throw new Error('Unknown rating category');
    matrix[r][c] += 1;
  }
  return matrix;
}

function weightMatrix(k, weights) {
  if (weights === 'none') {
    return Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? 1 : 0)));
  }
  if (k < 2) return [[1]];
  return Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => {
    const delta = Math.abs(i - j) / (k - 1);
    return weights === 'linear' ? 1 - delta : 1 - delta * delta;
  }));
}

/** Cohen's kappa (optionally weighted) plus Gwet's AC1 and percent agreement. */
function kappaCore(a, b, weights) {
  const n = a.length;
  const categories = orderedCategories(a, b);
  const k = categories.length;
  if (k < 2) throw new Error('At least two distinct rating categories are required');
  const matrix = confusion(a, b, categories);
  const w = weightMatrix(k, weights);
  const row = matrix.map(r => r.reduce((s, v) => s + v, 0));
  const col = transpose(matrix).map(c => c.reduce((s, v) => s + v, 0));
  let observed = 0;
  let expected = 0;
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) {
      observed += w[i][j] * matrix[i][j];
      expected += w[i][j] * row[i] * col[j];
    }
  }
  const po = observed / n;
  const pe = expected / (n * n);
  const kappa = pe < 1 ? (po - pe) / (1 - pe) : 1;
  const percentAgreement = matrix.reduce((s, r, i) => s + r[i], 0) / n;
  const pi = categories.map((_, i) => (row[i] + col[i]) / (2 * n));
  const peAc1 = pi.reduce((s, p) => s + p * (1 - p), 0) / (k - 1);
  const ac1 = peAc1 < 1 ? (percentAgreement - peAc1) / (1 - peAc1) : 1;
  return { n, categories, k, po, pe, kappa, percentAgreement, ac1, matrix };
}

export function agreementKappa(a, b, weights = 'none') {
  if (a.length !== b.length) throw new Error('rater1 and rater2 must have the same length');
  const n = a.length;
  if (n < 2) throw new Error('At least two paired ratings are required');
  const core = kappaCore(a, b, weights);

  const jackknifeSe = estimator => {
    const values = [];
    for (let drop = 0; drop < n; drop++) {
      const aa = a.filter((_, i) => i !== drop);
      const bb = b.filter((_, i) => i !== drop);
      values.push(estimator(kappaCore(aa, bb, weights)));
    }
    const m = mean(values);
    const variance = values.reduce((s, v) => s + (v - m) ** 2, 0) * (n - 1) / n;
    return Math.sqrt(Math.max(variance, 0));
  };
  const se = jackknifeSe(c => c.kappa);
  const seAc1 = jackknifeSe(c => c.ac1);
  const z = 1.959963984540054;
  return {
    method: 'kappa',
    weights,
    n,
    categories: core.categories.map(String),
    category_count: core.k,
    observed_agreement: core.po,
    expected_agreement: core.pe,
    percent_agreement: core.percentAgreement,
    kappa: core.kappa,
    kappa_se: se,
    kappa_ci_low: core.kappa - z * se,
    kappa_ci_high: core.kappa + z * se,
    ac1: core.ac1,
    ac1_se: seAc1,
    ac1_ci_low: core.ac1 - z * seAc1,
    ac1_ci_high: core.ac1 + z * seAc1,
    se_method: 'jackknife (leave-one-pair-out)',
    confusion_matrix: core.matrix,
    interpretation: interpretKappa(core.kappa)
  };
}

function interpretKappa(value) {
  const abs = Math.abs(value);
  if (abs < 0.21) return 'slight';
  if (abs < 0.41) return 'fair';
  if (abs < 0.61) return 'moderate';
  if (abs < 0.81) return 'substantial';
  return 'almost perfect';
}

function twoWayAnova(ratings) {
  const n = ratings.length;
  const k = ratings[0].length;
  const grand = mean(ratings.flat());
  const subjectMeans = ratings.map(row => mean(row));
  const raterMeans = transpose(ratings).map(col => mean(col));
  const ssB = k * subjectMeans.reduce((s, m) => s + (m - grand) ** 2, 0);
  const ssJ = n * raterMeans.reduce((s, m) => s + (m - grand) ** 2, 0);
  const ssT = ratings.flat().reduce((s, v) => s + (v - grand) ** 2, 0);
  const ssE = ssT - ssB - ssJ;
  const dfB = n - 1;
  const dfJ = k - 1;
  const dfE = (n - 1) * (k - 1);
  return {
    n, k, grand,
    bms: ssB / dfB,
    jms: ssJ / dfJ,
    ems: ssE / dfE,
    dfB, dfJ, dfE
  };
}

function iccPoint(a, form) {
  const { bms, jms, ems, n, k } = a;
  if (form === 'ICC(1,1)' || form === 'ICC(3,1)') return (bms - ems) / (bms + (k - 1) * ems);
  if (form === 'ICC(1,k)' || form === 'ICC(3,k)') return (bms - ems) / bms;
  if (form === 'ICC(2,1)') return (bms - ems) / (bms + (k - 1) * ems + (k / n) * (jms - ems));
  return (bms - ems) / (bms + (jms - ems) / n);
}

/** All six Shrout-Fleiss ICC forms with F, p and jackknife confidence intervals. */
export function agreementIcc(ratings) {
  if (!Array.isArray(ratings) || ratings.length < 2) throw new Error('ratings must be an n x k matrix with n >= 2');
  const k = ratings[0].length;
  if (k < 2) throw new Error('ratings must have at least two raters (columns)');
  for (const row of ratings) {
    if (!Array.isArray(row) || row.length !== k) throw new Error('ratings must be rectangular');
    if (row.some(v => typeof v !== 'number' || !Number.isFinite(v))) throw new Error('ratings must contain finite numbers');
  }
  const a = twoWayAnova(ratings);
  const f = a.bms / a.ems;
  const p = fSf(f, a.dfB, a.dfE);
  const z = 1.959963984540054;
  const forms = ['ICC(1,1)', 'ICC(1,k)', 'ICC(2,1)', 'ICC(2,k)', 'ICC(3,1)', 'ICC(3,k)'];
  const jackknifeSe = form => {
    const values = [];
    for (let drop = 0; drop < a.n; drop++) {
      const subset = ratings.filter((_, i) => i !== drop);
      values.push(iccPoint(twoWayAnova(subset), form));
    }
    const m = mean(values);
    return Math.sqrt(Math.max(values.reduce((s, v) => s + (v - m) ** 2, 0) * (a.n - 1) / a.n, 0));
  };
  const results = forms.map(form => {
    const estimate = iccPoint(a, form);
    const se = jackknifeSe(form);
    return {
      form,
      icc: estimate,
      se,
      ci_low: Math.max(-1, estimate - z * se),
      ci_high: Math.min(1, estimate + z * se)
    };
  });
  return {
    method: 'icc',
    n: a.n,
    k: a.k,
    bms: a.bms,
    jms: a.jms,
    ems: a.ems,
    f,
    df1: a.dfB,
    df2: a.dfE,
    p_value: p,
    ci_method: 'jackknife (leave-one-subject-out)',
    forms: results,
    interpretation: interpretIcc(results[2].icc)
  };
}

function interpretIcc(value) {
  if (value < 0.5) return 'poor';
  if (value < 0.75) return 'moderate';
  if (value < 0.9) return 'good';
  return 'excellent';
}

/** Bland-Altman agreement, proportional bias and Lin's concordance correlation. */
export function agreementBlandAltman(method1, method2) {
  if (method1.length !== method2.length) throw new Error('method1 and method2 must have the same length');
  const n = method1.length;
  if (n < 3) throw new Error('Bland-Altman analysis needs at least three paired measurements');
  if (method1.some(v => typeof v !== 'number' || !Number.isFinite(v)) ||
      method2.some(v => typeof v !== 'number' || !Number.isFinite(v))) {
    throw new Error('method1 and method2 must contain finite numbers');
  }
  const diffs = method1.map((v, i) => v - method2[i]);
  const means = method1.map((v, i) => (v + method2[i]) / 2);
  const bias = mean(diffs);
  const sd = Math.sqrt(sampleVariance(diffs));
  const loaLow = bias - 1.96 * sd;
  const loaHigh = bias + 1.96 * sd;
  const tCrit = studentTQuantile(0.975, n - 1);
  const seBias = sd / Math.sqrt(n);
  const seLoa = Math.sqrt(3 * sd * sd / n);
  const design = means.map(m => [1, m]);
  const proportional = olsFit(design, diffs);
  const m1 = mean(method1);
  const m2 = mean(method2);
  const v1 = sampleVariance(method1);
  const v2 = sampleVariance(method2);
  const cov = method1.reduce((s, v, i) => s + (v - m1) * (method2[i] - m2), 0) / (n - 1);
  const ccc = (2 * cov) / (v1 + v2 + (m1 - m2) ** 2);
  const r = cov / Math.sqrt(v1 * v2);
  return {
    method: 'bland_altman',
    n,
    bias,
    sd_diff: sd,
    bias_ci_low: bias - tCrit * seBias,
    bias_ci_high: bias + tCrit * seBias,
    loa_low: loaLow,
    loa_high: loaHigh,
    loa_low_ci_low: loaLow - tCrit * seLoa,
    loa_low_ci_high: loaLow + tCrit * seLoa,
    loa_high_ci_low: loaHigh - tCrit * seLoa,
    loa_high_ci_high: loaHigh + tCrit * seLoa,
    proportional_bias: {
      slope: proportional.beta[1],
      se: proportional.se[1],
      t: proportional.t[1],
      p_value: proportional.p_value[1]
    },
    ccc,
    pearson_r: r,
    interpretation: Math.abs(bias) <= 1.96 * sd ? 'bias within limits of agreement' : 'systematic bias present'
  };
}

/** Cronbach's alpha with Feldt CI and alpha-if-item-deleted. */
export function agreementCronbach(items) {
  if (!Array.isArray(items) || items.length < 2) throw new Error('items must be an n x k matrix with n >= 2');
  const k = items[0].length;
  if (k < 2) throw new Error('Cronbach alpha needs at least two items (columns)');
  for (const row of items) {
    if (!Array.isArray(row) || row.length !== k) throw new Error('items must be rectangular');
    if (row.some(v => typeof v !== 'number' || !Number.isFinite(v))) throw new Error('items must contain finite numbers');
  }
  const n = items.length;
  const itemVariances = transpose(items).map(col => sampleVariance(col));
  const totals = items.map(row => row.reduce((s, v) => s + v, 0));
  const totalVariance = sampleVariance(totals);
  if (totalVariance <= 0) throw new Error('Total score variance is zero');
  const alphaOf = matrix => {
    const kk = matrix[0].length;
    if (kk < 2) return null;
    const variances = transpose(matrix).map(col => sampleVariance(col));
    const sums = matrix.map(row => row.reduce((s, v) => s + v, 0));
    const tv = sampleVariance(sums);
    if (tv <= 0) return null;
    return (kk / (kk - 1)) * (1 - variances.reduce((s, v) => s + v, 0) / tv);
  };
  const alpha = alphaOf(items);
  const df1 = n - 1;
  const df2 = (n - 1) * (k - 1);
  const lower = 1 - (1 - alpha) * fQuantile(0.975, df1, df2);
  const upper = 1 - (1 - alpha) * fQuantile(0.025, df1, df2);
  const alphaIfDeleted = Array.from({ length: k }, (_, drop) => {
    const reduced = items.map(row => row.filter((_, j) => j !== drop));
    return { item: drop + 1, alpha: alphaOf(reduced) };
  });
  return {
    method: 'cronbach',
    n,
    k,
    alpha,
    ci_low: lower,
    ci_high: upper,
    ci_method: 'Feldt (1965)',
    df1,
    df2,
    item_variances: itemVariances,
    total_variance: totalVariance,
    alpha_if_deleted: alphaIfDeleted,
    interpretation: alpha >= 0.9 ? 'excellent' : alpha >= 0.8 ? 'good' : alpha >= 0.7 ? 'acceptable' : 'questionable'
  };
}

/** Two-sided p-value helper re-exported for callers that build their own tests. */
export const tTwoSidedP = studentTTwoSidedP;
