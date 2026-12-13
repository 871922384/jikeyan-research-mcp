import { z } from 'zod';
import { logGamma, normalTwoSidedP } from '../lib/biostats.js';
import { fisherExact2x2, median, roundDeep } from '../lib/clinicalstats.js';

export const name = 'run_nonparametric_clinical_test';
export const title = 'Nonparametric clinical tests: Mann-Whitney, Wilcoxon and Fisher';
export const description = 'Pure-mathematical nonparametric test engine for clinical research. "mann_whitney" returns the Mann-Whitney U and Wilcoxon W statistics, the tie-corrected normal z and two-sided p-value, the Hodges-Lehmann median shift with an asymptotic Moses 95% confidence interval, Cliff\'s delta and the Vargha-Delaney A measure of stochastic superiority. "wilcoxon_paired" returns the signed-rank V, tie-corrected z and p-value, the Hodges-Lehmann pseudomedian and the matched rank-biserial correlation. "fisher_2x2" returns the exact two-sided Fisher p-value and the conditional odds ratio for a 2x2 table. Research-methodology analysis only; it is not medical diagnosis or treatment advice.';

export const inputSchema = z.object({
  method: z.enum(['mann_whitney', 'wilcoxon_paired', 'fisher_2x2'])
    .describe('Test to run: "mann_whitney" (two independent samples), "wilcoxon_paired" (paired before/after) or "fisher_2x2" (exact 2x2 table).'),
  x: z.array(z.number().finite()).min(1).max(100000).optional()
    .describe('First sample for "mann_whitney".'),
  y: z.array(z.number().finite()).min(1).max(100000).optional()
    .describe('Second sample for "mann_whitney"; a positive shift means y tends to exceed x.'),
  before: z.array(z.number().finite()).min(2).max(100000).optional()
    .describe('Paired before values for "wilcoxon_paired".'),
  after: z.array(z.number().finite()).min(2).max(100000).optional()
    .describe('Paired after values for "wilcoxon_paired", aligned element-wise with before.'),
  table: z.array(z.number().int().min(0).max(1000000000)).length(4).optional()
    .describe('2x2 counts [a, b, c, d] for "fisher_2x2", interpreted as [[a, b], [c, d]].')
}).strict();

export const LINKS = {
  mann_whitney_zh: 'https://jikeyan.cn/tools/mann-whitney-u-calculator/',
  mann_whitney_en: 'https://global.jikeyan.cn/en/tools/mann-whitney-u-calculator/',
  wilcoxon_zh: 'https://jikeyan.cn/tools/wilcoxon-signed-rank-calculator/',
  wilcoxon_en: 'https://global.jikeyan.cn/en/tools/wilcoxon-signed-rank-calculator/',
  fisher_zh: 'https://jikeyan.cn/tools/fisher-exact-test-calculator/',
  fisher_en: 'https://global.jikeyan.cn/en/tools/fisher-exact-test-calculator/',
  github: 'https://github.com/871922384/jikeyan-research-mcp'
};

export const COMPLIANCE = '仅用于科研方法学中的非参数检验计算，不构成医疗诊断或治疗建议。Research-methodology nonparametric analysis only; it is not medical diagnosis or treatment advice.';

const Z = 1.959963984540054;

/** Average (mid) ranks with ties handled by the mean of the occupied ranks. */
function averageRanks(values) {
  const order = values.map((_, i) => i).sort((i, j) => values[i] - values[j]);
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

function tieTerm(ranks) {
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  let sum = 0;
  for (const t of counts.values()) sum += t ** 3 - t;
  return sum;
}

function mannWhitney(x, y) {
  const n1 = x.length;
  const n2 = y.length;
  const combined = [...x, ...y];
  const ranks = averageRanks(combined);
  const n = n1 + n2;
  const w = ranks.slice(0, n1).reduce((s, r) => s + r, 0);
  const u = w - (n1 * (n1 + 1)) / 2;
  const uOther = n1 * n2 - u;
  const tieSum = tieTerm(ranks);
  const variance = (n1 * n2 / 12) * ((n + 1) - tieSum / (n * (n - 1)));
  const z = variance > 0 ? (u - (n1 * n2) / 2) / Math.sqrt(variance) : 0;
  const pValue = variance > 0 ? normalTwoSidedP(z) : 1;

  const diffs = [];
  let greater = 0;
  let less = 0;
  let ties = 0;
  for (const yi of y) {
    for (const xi of x) {
      diffs.push(yi - xi);
      if (yi > xi) greater += 1;
      else if (yi < xi) less += 1;
      else ties += 1;
    }
  }
  diffs.sort((a, b) => a - b);
  const shift = median(diffs);
  const kCrit = Math.max(0, Math.min(Math.floor(diffs.length / 2), Math.round(diffs.length / 2 - Z * Math.sqrt(variance))));
  const ciLow = diffs[kCrit];
  const ciHigh = diffs[diffs.length - 1 - kCrit];

  const cliff = (greater - less) / (n1 * n2);
  const dominance = (greater + 0.5 * ties) / (n1 * n2);

  return {
    method: 'mann_whitney',
    n1,
    n2,
    statistic: u,
    u,
    u_other: uOther,
    wilcoxon_w: w,
    z,
    p_value: pValue,
    ties_corrected: true,
    hodges_lehmann_shift: shift,
    shift_ci_low: ciLow,
    shift_ci_high: ciHigh,
    ci_method: 'Asymptotic Moses interval from the sorted pairwise differences',
    cliffs_delta: cliff,
    vargha_delaney_a: dominance,
    median_x: median(x),
    median_y: median(y)
  };
}

function wilcoxonPaired(before, after) {
  if (before.length !== after.length) {
    throw new Error(`before (${before.length}) and after (${after.length}) must have the same length`);
  }
  const raw = before.map((b, i) => after[i] - b);
  const diffs = raw.filter(d => d !== 0);
  const n = diffs.length;
  if (n < 1) throw new Error('All paired differences are zero: the signed-rank test is undefined');
  const absRanks = averageRanks(diffs.map(Math.abs));
  let wPlus = 0;
  let wMinus = 0;
  let sumRankSq = 0;
  for (let i = 0; i < n; i++) {
    sumRankSq += absRanks[i] ** 2;
    if (diffs[i] > 0) wPlus += absRanks[i];
    else wMinus += absRanks[i];
  }
  const meanW = (n * (n + 1)) / 4;
  const variance = 0.25 * sumRankSq;
  const diffFromMean = wPlus - meanW;
  const corrected = diffFromMean - 0.5 * Math.sign(diffFromMean);
  const z = variance > 0 ? corrected / Math.sqrt(variance) : 0;
  const pValue = variance > 0 ? normalTwoSidedP(z) : 1;

  const walsh = [];
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) walsh.push((diffs[i] + diffs[j]) / 2);
  }
  const pseudomedian = median(walsh);
  const totalRank = (n * (n + 1)) / 2;
  const rankBiserial = totalRank > 0 ? (wPlus - wMinus) / totalRank : 0;

  return {
    method: 'wilcoxon_paired',
    pairs: before.length,
    non_zero_pairs: n,
    zeros_dropped: before.length - n,
    statistic: wPlus,
    v: wPlus,
    w_plus: wPlus,
    w_minus: wMinus,
    z,
    p_value: pValue,
    ties_corrected: true,
    hodges_lehmann_pseudomedian: pseudomedian,
    matched_rank_biserial: rankBiserial,
    median_before: median(before),
    median_after: median(after)
  };
}

function logChoose(n, k) {
  if (k < 0 || k > n) return -Infinity;
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

/** Conditional maximum-likelihood odds ratio of a 2x2 table (as in R fisher.test). */
function conditionalMleOddsRatio(a, b, c, d) {
  if (b === 0 || c === 0) return a * d > 0 ? Infinity : null;
  const row1 = a + b;
  const row2 = c + d;
  const col1 = a + c;
  const lo = Math.max(0, col1 - row2);
  const hi = Math.min(row1, col1);
  const logSupport = [];
  for (let x = lo; x <= hi; x++) logSupport.push(logChoose(row1, x) + logChoose(row2, col1 - x));
  const logLik = theta => {
    let maxTerm = -Infinity;
    const terms = logSupport.map((base, i) => base + (lo + i) * theta);
    for (const term of terms) if (term > maxTerm) maxTerm = term;
    let sum = 0;
    for (const term of terms) sum += Math.exp(term - maxTerm);
    return a * theta - (maxTerm + Math.log(sum));
  };
  let left = -25;
  let right = 25;
  const phi = (Math.sqrt(5) - 1) / 2;
  let x1 = right - phi * (right - left);
  let x2 = left + phi * (right - left);
  let f1 = logLik(x1);
  let f2 = logLik(x2);
  for (let i = 0; i < 300; i++) {
    if (f1 < f2) {
      left = x1;
      x1 = x2;
      f1 = f2;
      x2 = left + phi * (right - left);
      f2 = logLik(x2);
    } else {
      right = x2;
      x2 = x1;
      f2 = f1;
      x1 = right - phi * (right - left);
      f1 = logLik(x1);
    }
  }
  return Math.exp((left + right) / 2);
}

function fisher2x2(counts) {
  const [a, b, c, d] = counts;
  if (a + b + c + d === 0) throw new Error('The 2x2 table is empty: at least one count must be positive');
  const exact = fisherExact2x2([[a, b], [c, d]]);
  const sampleOr = b === 0 || c === 0 ? (a * d > 0 ? Infinity : NaN) : (a * d) / (b * c);
  const conditionalOr = conditionalMleOddsRatio(a, b, c, d);
  return {
    method: 'fisher_2x2',
    table: [[a, b], [c, d]],
    n: a + b + c + d,
    p_value: exact.p_value,
    p_observed: exact.p_observed,
    odds_ratio: sampleOr,
    conditional_odds_ratio: conditionalOr
  };
}

export function run(params) {
  const p = inputSchema.parse(params);
  let result;
  if (p.method === 'mann_whitney') {
    if (!p.x || !p.y) throw new Error('mann_whitney requires both x and y');
    if (p.x.length < 2 || p.y.length < 2) throw new Error('mann_whitney needs at least two observations per group');
    result = mannWhitney(p.x, p.y);
  } else if (p.method === 'wilcoxon_paired') {
    if (!p.before || !p.after) throw new Error('wilcoxon_paired requires both before and after');
    result = wilcoxonPaired(p.before, p.after);
  } else {
    if (!p.table) throw new Error('fisher_2x2 requires a table of four counts [a, b, c, d]');
    result = fisher2x2(p.table);
  }

  const data = { tool: name, ...result, compliance: COMPLIANCE, links: LINKS };
  const fmt = (v, d = 4) => (v === null || v === undefined || !Number.isFinite(v) ? (v === Infinity ? 'Infinity' : 'n/a') : v.toFixed(d));
  const fmtP = v => (!Number.isFinite(v) ? 'n/a' : v < 0.001 ? '<0.001' : v.toFixed(4));
  let md;
  if (result.method === 'mann_whitney') {
    md = [
      '# Mann-Whitney U test',
      '',
      `- **Samples**: n1 = ${result.n1}, n2 = ${result.n2}`,
      `- **U / W**: ${fmt(result.u, 3)} / ${fmt(result.wilcoxon_w, 3)}`,
      `- **Tie-corrected z**: ${fmt(result.z, 4)} (two-sided p = ${fmtP(result.p_value)})`,
      `- **Hodges-Lehmann shift**: ${fmt(result.hodges_lehmann_shift)} (95% CI ${fmt(result.shift_ci_low)}–${fmt(result.shift_ci_high)})`,
      `- **Cliff's delta / Vargha-Delaney A**: ${fmt(result.cliffs_delta)} / ${fmt(result.vargha_delaney_a)}`
    ].join('\n');
  } else if (result.method === 'wilcoxon_paired') {
    md = [
      '# Wilcoxon signed-rank test',
      '',
      `- **Pairs**: ${result.pairs} (${result.non_zero_pairs} non-zero, ${result.zeros_dropped} dropped)`,
      `- **V (W+) / W-**: ${fmt(result.v, 3)} / ${fmt(result.w_minus, 3)}`,
      `- **Tie-corrected z**: ${fmt(result.z, 4)} (two-sided p = ${fmtP(result.p_value)})`,
      `- **Hodges-Lehmann pseudomedian**: ${fmt(result.hodges_lehmann_pseudomedian)}`,
      `- **Matched rank-biserial r**: ${fmt(result.matched_rank_biserial)}`
    ].join('\n');
  } else {
    md = [
      '# Fisher exact test (2x2)',
      '',
      `- **Table**: [[${result.table[0].join(', ')}], [${result.table[1].join(', ')}]] (N = ${result.n})`,
      `- **Exact two-sided p**: ${fmtP(result.p_value)}`,
      `- **Conditional odds ratio**: ${fmt(result.odds_ratio)}`
    ].join('\n');
  }
  return {
    data: roundDeep(data),
    markdown: `${md}\n\nLinks: ${LINKS.mann_whitney_zh} · ${LINKS.fisher_en}\n\n_${COMPLIANCE}_`
  };
}

export const __testing = { averageRanks, mannWhitney, wilcoxonPaired, fisher2x2 };
