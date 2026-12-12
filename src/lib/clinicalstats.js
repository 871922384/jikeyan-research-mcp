/**
 * Pure-JavaScript clinical biostatistics primitives shared by the Table 1 and
 * propensity-score balance tools. Every routine is written against the same
 * definitions R 4.6 uses, so results can be cross-checked value-for-value:
 *
 *   quantile      Hyndman & Fan type 7, h = (n-1)p + 1
 *   mean / sd     sum/n, sqrt(sum((x-mean)^2)/(n-1))
 *   Welch t       Welch (1938) statistic and Satterthwaite df
 *   One-way ANOVA classical F with var.equal = TRUE
 *   Mann-Whitney  normal approximation with tie correction
 *   Kruskal-Wallis chi-square approximation with tie correction
 *   Pearson chi2  sum((O-E)^2/E), no continuity correction
 *   Fisher exact  2x2 two-sided, all tables with p <= p_obs
 *   SMD           tableone / Yang & Dalton conventions
 *   Kish ESS      (sum w)^2 / sum w^2
 *
 * No third-party packages are imported. Everything is deterministic.
 */

import {
  chiSquareSf, incompleteBeta, logGamma, studentTTwoSidedP, normalTwoSidedP
} from './biostats.js';

export const roundSig = (x, digits = 12) => {
  if (typeof x !== 'number' || !Number.isFinite(x)) return null;
  if (x === 0) return 0;
  return Number.parseFloat(x.toPrecision(digits));
};

/** Recursively quantize every finite number for deterministic JSON output. */
export function roundDeep(value, digits = 12) {
  if (typeof value === 'number') return roundSig(value, digits);
  if (Array.isArray(value)) return value.map(item => roundDeep(item, digits));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, roundDeep(v, digits)]));
  }
  return value;
}

export const mean = values => values.reduce((a, b) => a + b, 0) / values.length;

/** Unbiased sample variance (n-1 denominator), R `var`. */
export function sampleVariance(values) {
  const n = values.length;
  if (n < 2) return 0;
  const m = mean(values);
  return values.reduce((acc, v) => acc + (v - m) ** 2, 0) / (n - 1);
}

export const sampleSd = values => Math.sqrt(sampleVariance(values));

export function weightedMean(values, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) throw new Error('weights must sum to a positive value');
  return values.reduce((acc, v, i) => acc + v * weights[i], 0) / total;
}

/** Frequency-weighted variance with denominator sum(w), as in the PSM CLI. */
export function weightedVariance(values, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) throw new Error('weights must sum to a positive value');
  const m = weightedMean(values, weights);
  return values.reduce((acc, v, i) => acc + weights[i] * (v - m) ** 2, 0) / total;
}

/** Kish effective sample size (sum w)^2 / sum w^2. */
export function kishEss(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  const squares = weights.reduce((acc, w) => acc + w * w, 0);
  return squares <= 0 ? 0 : (total * total) / squares;
}

/** Hyndman & Fan type-7 quantile, identical to R `quantile(type = 7)`. */
export function quantileType7(values, p) {
  if (!(p >= 0 && p <= 1)) throw new Error('p must lie in [0, 1]');
  const data = [...values].sort((a, b) => a - b);
  const n = data.length;
  if (n === 0) throw new Error('empty sample');
  if (n === 1) return data[0];
  const h = (n - 1) * p + 1;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  if (lo < 1) return data[0];
  if (hi > n) return data[n - 1];
  if (lo === hi) return data[lo - 1];
  return data[lo - 1] + (h - lo) * (data[hi - 1] - data[lo - 1]);
}

export const median = values => quantileType7(values, 0.5);
export const iqr = values => [quantileType7(values, 0.25), quantileType7(values, 0.75)];

export function skewness(values) {
  const n = values.length;
  if (n < 3) return 0;
  const m = mean(values);
  const m2 = values.reduce((a, v) => a + (v - m) ** 2, 0) / n;
  if (m2 === 0) return 0;
  const m3 = values.reduce((a, v) => a + (v - m) ** 3, 0) / n;
  return m3 / m2 ** 1.5;
}

export function excessKurtosis(values) {
  const n = values.length;
  if (n < 4) return 0;
  const m = mean(values);
  const m2 = values.reduce((a, v) => a + (v - m) ** 2, 0) / n;
  if (m2 === 0) return 0;
  const m4 = values.reduce((a, v) => a + (v - m) ** 4, 0) / n;
  return m4 / m2 ** 2 - 3;
}

/** Heuristic used only when the caller does not classify a numeric column. */
export const autoIsNormal = values =>
  values.length >= 8 && Math.abs(skewness(values)) <= 1 && Math.abs(excessKurtosis(values)) <= 3;

export function welchTTest(a, b) {
  const n1 = a.length;
  const n2 = b.length;
  if (n1 < 2 || n2 < 2) throw new Error('Welch t-test needs at least two observations per group');
  const m1 = mean(a);
  const m2 = mean(b);
  const v1 = sampleVariance(a);
  const v2 = sampleVariance(b);
  const se2 = v1 / n1 + v2 / n2;
  if (se2 === 0) {
    return {
      test: "Welch's t-test",
      statistic: m1 === m2 ? 0 : Infinity,
      df: n1 + n2 - 2,
      p_value: m1 === m2 ? 1 : 0,
      mean_diff: m1 - m2,
      se_diff: 0
    };
  }
  const t = (m1 - m2) / Math.sqrt(se2);
  const df = se2 ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1));
  return {
    test: "Welch's t-test",
    statistic: t,
    df,
    p_value: studentTTwoSidedP(t, df),
    mean_diff: m1 - m2,
    se_diff: Math.sqrt(se2)
  };
}

export function oneWayAnova(groups) {
  const k = groups.length;
  if (k < 2) throw new Error('ANOVA needs at least two groups');
  const sizes = groups.map(g => g.length);
  const n = sizes.reduce((a, b) => a + b, 0);
  if (sizes.some(s => s < 1) || n - k < 1) throw new Error('ANOVA needs at least one residual degree of freedom');
  const grand = mean(groups.flat());
  const ssBetween = groups.reduce((acc, g) => acc + g.length * (mean(g) - grand) ** 2, 0);
  const ssWithin = groups.reduce((acc, g) => {
    const m = mean(g);
    return acc + g.reduce((s, v) => s + (v - m) ** 2, 0);
  }, 0);
  const df1 = k - 1;
  const df2 = n - k;
  if (ssWithin === 0) {
    const f = ssBetween > 0 ? Infinity : NaN;
    return {
      test: 'One-way ANOVA',
      statistic: f,
      df: df1,
      df2,
      p_value: ssBetween > 0 ? 0 : NaN,
      eta_squared: ssBetween > 0 ? 1 : NaN
    };
  }
  const f = ssBetween / df1 / (ssWithin / df2);
  return {
    test: 'One-way ANOVA',
    statistic: f,
    df: df1,
    df2,
    p_value: fSf(f, df1, df2),
    eta_squared: ssBetween / (ssBetween + ssWithin)
  };
}

/** Upper-tail F probability via the regularized incomplete beta function. */
function fSf(f, df1, df2) {
  if (f <= 0) return 1;
  if (!(df1 > 0 && df2 > 0)) return NaN;
  return incompleteBeta(df2 / 2, df1 / 2, df2 / (df2 + df1 * f));
}

function averageRanks(values) {
  const order = values.map((v, i) => i).sort((i, j) => values[i] - values[j]);
  const ranks = new Array(values.length).fill(0);
  let i = 0;
  const n = values.length;
  while (i < n) {
    let j = i;
    while (j + 1 < n && values[order[j + 1]] === values[order[i]]) j++;
    const avg = (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k++) ranks[order[k]] = avg;
    i = j + 1;
  }
  return ranks;
}

function tieCounts(ranks) {
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  return [...counts.values()];
}

export function mannWhitneyU(a, b) {
  const n1 = a.length;
  const n2 = b.length;
  if (n1 < 1 || n2 < 1) throw new Error('Mann-Whitney needs at least one observation per group');
  const combined = [...a, ...b];
  const ranks = averageRanks(combined);
  const w = ranks.slice(0, n1).reduce((s, r) => s + r, 0) - (n1 * (n1 + 1)) / 2;
  const n = n1 + n2;
  const tieSum = tieCounts(ranks).reduce((s, t) => s + (t ** 3 - t), 0);
  const variance = (n1 * n2 / 12) * ((n + 1) - tieSum / (n * (n - 1)));
  let z = 0;
  let p = 1;
  if (variance > 0) {
    z = (w - (n1 * n2) / 2) / Math.sqrt(variance);
    p = normalTwoSidedP(z);
  }
  return {
    test: 'Mann-Whitney U',
    statistic: w,
    u: w,
    z,
    p_value: p,
    df: null,
    n1,
    n2,
    ties_corrected: true
  };
}

export function kruskalWallis(groups) {
  const k = groups.length;
  if (k < 2) throw new Error('Kruskal-Wallis needs at least two groups');
  const combined = groups.flat();
  const n = combined.length;
  const ranks = averageRanks(combined);
  let h = 0;
  let pos = 0;
  for (const g of groups) {
    const r = ranks.slice(pos, pos + g.length);
    pos += g.length;
    h += g.length * (r.reduce((s, x) => s + x, 0) / g.length) ** 2;
  }
  h = (12 / (n * (n + 1))) * h - 3 * (n + 1);
  const tieSum = tieCounts(ranks).reduce((s, t) => s + (t ** 3 - t), 0);
  const correction = n > 1 ? 1 - tieSum / (n ** 3 - n) : 1;
  if (correction > 0) h /= correction;
  const df = k - 1;
  return {
    test: 'Kruskal-Wallis H',
    statistic: h,
    df,
    p_value: chiSquareSf(h, df),
    n,
    ties_corrected: true
  };
}

export function pearsonChi2(table) {
  const rows = table.length;
  const cols = rows ? table[0].length : 0;
  if (rows < 2 || cols < 2) throw new Error('chi-square needs a table of at least 2x2');
  if (table.some(r => r.length !== cols)) throw new Error('ragged contingency table');
  const rowTot = table.map(r => r.reduce((a, b) => a + b, 0));
  const colTot = Array.from({ length: cols }, (_, j) => table.reduce((s, r) => s + r[j], 0));
  const n = rowTot.reduce((a, b) => a + b, 0);
  const expected = rowTot.map(rt => colTot.map(ct => (rt * ct) / n));
  const df = (rows - 1) * (cols - 1);
  if (expected.some(r => r.some(e => e === 0))) {
    return { test: 'Pearson chi-square', statistic: NaN, df, p_value: NaN, expected, min_expected: 0, n };
  }
  const stat = table.reduce(
    (acc, row, i) => acc + row.reduce((s, o, j) => s + (o - expected[i][j]) ** 2 / expected[i][j], 0),
    0
  );
  return {
    test: 'Pearson chi-square',
    statistic: stat,
    df,
    p_value: chiSquareSf(stat, df),
    expected,
    min_expected: Math.min(...expected.flat()),
    n
  };
}

function logChoose(n, k) {
  if (k < 0 || k > n) return -Infinity;
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

export function fisherExact2x2(table) {
  if (table.length !== 2 || table.some(r => r.length !== 2)) {
    throw new Error('Fisher exact test here requires a 2x2 table');
  }
  const [[a, b], [c, d]] = table.map(r => r.map(Number));
  if (Math.min(a, b, c, d) < 0) throw new Error('counts must be non-negative');
  const row1 = a + b;
  const row2 = c + d;
  const col1 = a + c;
  const n = row1 + row2;
  const lo = Math.max(0, col1 - row2);
  const hi = Math.min(row1, col1);
  const denom = logChoose(n, col1);
  const probs = new Map();
  for (let x = lo; x <= hi; x++) {
    probs.set(x, Math.exp(logChoose(row1, x) + logChoose(row2, col1 - x) - denom));
  }
  const pObs = probs.get(a);
  const cutoff = pObs * (1 + 1e-7);
  let pTwo = 0;
  for (const v of probs.values()) if (v <= cutoff) pTwo += v;
  const odds = b === 0 || c === 0 ? (a * d > 0 ? Infinity : NaN) : (a * d) / (b * c);
  return {
    test: 'Fisher exact test',
    statistic: odds,
    odds_ratio: odds,
    df: null,
    p_value: Math.min(1, pTwo),
    p_observed: pObs,
    n
  };
}

// ---------------------------------------------------------------------------
// Standardized mean differences
// ---------------------------------------------------------------------------

export function smdContinuous(mean1, sd1, mean2, sd2) {
  const pooled = Math.sqrt((sd1 ** 2 + sd2 ** 2) / 2);
  if (pooled === 0) return mean1 === mean2 ? 0 : Infinity;
  return (mean1 - mean2) / pooled;
}

export function smdBinary(p1, p2) {
  const pooled = Math.sqrt((p1 * (1 - p1) + p2 * (1 - p2)) / 2);
  if (pooled === 0) return p1 === p2 ? 0 : Infinity;
  return (p1 - p2) / pooled;
}

function jacobiEigen(matrix, tol = 1e-14, maxSweeps = 100) {
  const n = matrix.length;
  const m = matrix.map(r => [...r]);
  const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += m[i][j] * m[i][j];
    if (Math.sqrt(off) < tol) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(m[p][q]) < 1e-300) continue;
        const theta = (m[q][q] - m[p][p]) / (2 * m[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const mkp = m[k][p];
          const mkq = m[k][q];
          m[k][p] = c * mkp - s * mkq;
          m[k][q] = s * mkp + c * mkq;
        }
        for (let k = 0; k < n; k++) {
          const mpk = m[p][k];
          const mqk = m[q][k];
          m[p][k] = c * mpk - s * mqk;
          m[q][k] = s * mpk + c * mqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  return { values: m.map((row, i) => row[i]), vectors: v };
}

function pinvSym(matrix, relTol = 1e-10) {
  const n = matrix.length;
  const { values, vectors } = jacobiEigen(matrix);
  const vmax = Math.max(...values.map(Math.abs), 0);
  const invValues = values.map(x => (x > vmax * relTol ? 1 / x : 0));
  const out = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      out[i][j] = invValues.reduce((s, inv, k) => s + vectors[i][k] * inv * vectors[j][k], 0);
    }
  }
  return out;
}

/** SMD for a nominal variable with k > 2 levels (Yang & Dalton, 2012). */
export function smdMulticategory(counts1, counts2) {
  const k = counts1.length;
  const n1 = counts1.reduce((a, b) => a + b, 0);
  const n2 = counts2.reduce((a, b) => a + b, 0);
  if (n1 === 0 || n2 === 0) return NaN;
  const p1 = counts1.map(c => c / n1);
  const p2 = counts2.map(c => c / n2);
  const d = p1.map((x, i) => x - p2[i]);
  const cov = p => Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => (i === j ? p[i] : 0) - p[i] * p[j]));
  const c1 = cov(p1);
  const c2 = cov(p2);
  const s = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => (c1[i][j] + c2[i][j]) / 2));
  const inv = pinvSym(s);
  let quad = 0;
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) quad += d[i] * inv[i][j] * d[j];
  return Math.sqrt(Math.max(0, quad));
}

/** Maximum pairwise SMD across groups (reference-free balance summary). */
export function maxPairwiseSmd(kind, groups) {
  if (groups.length < 2) return null;
  let best = 0;
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const g1 = groups[i];
      const g2 = groups[j];
      let d;
      if (kind === 'continuous') d = smdContinuous(g1.mean, g1.sd, g2.mean, g2.sd);
      else if (kind === 'binary') d = smdBinary(g1.p, g2.p);
      else if (kind === 'multicategory') d = smdMulticategory(g1.counts, g2.counts);
      else throw new Error(`unknown SMD kind: ${kind}`);
      if (Math.abs(d) > Math.abs(best)) best = d;
    }
  }
  return best;
}
