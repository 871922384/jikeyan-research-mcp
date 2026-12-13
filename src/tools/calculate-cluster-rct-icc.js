import { z } from 'zod';
import {
  fQuantile, logGamma, normalCdf, studentTQuantile
} from '../lib/biostats.js';
import { zPower, zTwoSided } from '../lib/stats.js';
import { sampleSd, roundDeep } from '../lib/clinicalstats.js';

export const name = 'calculate_cluster_rct_icc';
export const title = 'Cluster-randomised trial ICC, design effect and power';
export const description = 'Cluster-randomised trial design engine. In "icc" mode it estimates the one-way random-effects intraclass correlation ICC(1) from cluster summaries or raw (cluster, outcome) rows using exact ANOVA mean squares, the Searle n0 for unequal cluster sizes, the Searle/Smith 95% confidence interval, the design effect (DEFF), the Eldridge unequal-cluster DEFF with the coefficient of variation of cluster sizes, and the effective sample size. In "power" and "sample_size" modes it computes achieved power or the required clusters per arm for a continuous mean difference or two binary proportions, inflating the individual-level sample size by the design effect and using the exact t critical value. Research-methodology planning only; it is not medical advice or a substitute for a trial statistician.';

const unit = z.number().finite().min(0).max(1);
const positive = z.number().finite().positive();

const clusterSummary = z.object({
  cluster: z.union([z.string(), z.number()]),
  n: z.number().int().min(1).max(1000000),
  mean: z.number().finite(),
  sd: z.number().finite().min(0)
}).strict();

const observation = z.object({
  cluster: z.union([z.string(), z.number()]),
  outcome: z.number().finite()
}).strict();

export const inputSchema = z.object({
  mode: z.enum(['icc', 'power', 'sample_size'])
    .describe('"icc" estimates ICC(1) and design effects from clustered data; "power" returns achieved power for a given number of clusters per arm; "sample_size" returns the required clusters per arm for a target power.'),
  clusters: z.array(clusterSummary).min(2).max(100000).optional()
    .describe('Cluster summaries (cluster id, n, mean, sd) for "icc" mode. Provide this or observations, not both.'),
  observations: z.array(observation).min(2).max(500000).optional()
    .describe('Raw observations (cluster id, numeric outcome) for "icc" mode; per-cluster mean and SD are derived before the ANOVA.'),
  outcome_type: z.enum(['continuous', 'binary']).default('continuous')
    .describe('Outcome type for "power" and "sample_size": a continuous mean difference or two binary proportions.'),
  mean_difference: positive.optional()
    .describe('Target mean difference between arms for continuous outcomes.'),
  sd: positive.optional()
    .describe('Common within-cluster standard deviation for continuous outcomes.'),
  p1: z.number().finite().gt(0).lt(1).optional()
    .describe('Event proportion in arm 1 for binary outcomes.'),
  p2: z.number().finite().gt(0).lt(1).optional()
    .describe('Event proportion in arm 2 for binary outcomes.'),
  icc: unit.optional()
    .describe('Assumed intraclass correlation for "power" and "sample_size" modes (0 to 1).'),
  cluster_size: z.number().int().min(1).max(1000000).optional()
    .describe('Planned number of participants per cluster.'),
  cv: z.number().finite().min(0).max(10).default(0)
    .describe('Coefficient of variation of cluster sizes for the Eldridge unequal-cluster design effect (0 = equal clusters).'),
  alpha: z.number().finite().gt(0).lt(1).default(0.05)
    .describe('Two-sided significance level.'),
  power: z.number().finite().gt(0).lt(1).default(0.80)
    .describe('Target power for "sample_size" mode.'),
  clusters_per_arm: z.number().int().min(2).max(1000000).optional()
    .describe('Number of clusters per arm for "power" mode.')
}).strict();

export const LINKS = {
  icc_zh: 'https://jikeyan.cn/stats/intraclass-correlation-cluster/',
  icc_en: 'https://global.jikeyan.cn/en/stats/intraclass-correlation-cluster/',
  cluster_zh: 'https://jikeyan.cn/tools/cluster-rct-sample-size/',
  cluster_en: 'https://global.jikeyan.cn/en/tools/cluster-rct-sample-size/',
  github: 'https://github.com/871922384/jikeyan-research-mcp'
};

export const COMPLIANCE = '仅用于科研方法学中的整群随机试验设计计算，不构成医疗建议，也不替代试验统计师或伦理委员会的审查。Research-methodology cluster-trial planning only; it is not medical advice and does not replace a trial statistician, ethics committee or institutional review.';

function summarizeClusters(clusters) {
  const k = clusters.length;
  const sizes = clusters.map(c => c.n);
  const total = sizes.reduce((a, b) => a + b, 0);
  const grand = clusters.reduce((s, c) => s + c.n * c.mean, 0) / total;
  const ssBetween = clusters.reduce((s, c) => s + c.n * (c.mean - grand) ** 2, 0);
  const ssWithin = clusters.reduce((s, c) => s + (c.n - 1) * c.sd ** 2, 0);
  return { k, sizes, total, grand, ssBetween, ssWithin };
}

function iccFromClusters(clusters, alpha) {
  const { k, sizes, total, ssBetween, ssWithin } = summarizeClusters(clusters);
  const dfBetween = k - 1;
  const dfWithin = total - k;
  if (dfBetween < 1) throw new Error('At least two clusters are required');
  if (dfWithin < 1) throw new Error('At least one cluster must contain more than one observation');
  const msb = ssBetween / dfBetween;
  const msw = ssWithin / dfWithin;
  if (msb === 0 && msw === 0) throw new Error('Zero variance across all clusters: ICC is undefined');
  const sumSq = sizes.reduce((s, n) => s + n * n, 0);
  const n0 = (total - sumSq / total) / dfBetween;
  const denom = msb + (n0 - 1) * msw;
  const icc = denom === 0 ? 0 : (msb - msw) / denom;
  const f = msw === 0 ? (msb > 0 ? Infinity : NaN) : msb / msw;
  const fLow = Number.isFinite(f) ? f / fQuantile(1 - alpha / 2, dfBetween, dfWithin) : Infinity;
  const fHigh = Number.isFinite(f) ? f * fQuantile(1 - alpha / 2, dfWithin, dfBetween) : Infinity;
  const finiteF = Number.isFinite(f);
  const ciLow = finiteF ? (fLow - 1) / (fLow + n0 - 1) : 1;
  const ciHigh = finiteF ? (fHigh - 1) / (fHigh + n0 - 1) : 1;
  const nbar = total / k;
  const sizeSd = sampleSd(sizes);
  const cv = nbar > 0 ? sizeSd / nbar : 0;
  const designEffect = 1 + (n0 - 1) * icc;
  const eldridge = 1 + ((cv ** 2 + 1) * nbar - 1) * icc;
  return {
    cluster_count: k,
    total_n: total,
    mean_cluster_size: nbar,
    min_cluster_size: Math.min(...sizes),
    max_cluster_size: Math.max(...sizes),
    balanced: new Set(sizes).size === 1,
    n0,
    ms_between: msb,
    ms_within: msw,
    df_between: dfBetween,
    df_within: dfWithin,
    f,
    icc,
    ci_low: Math.max(-1, ciLow),
    ci_high: Math.min(1, ciHigh),
    ci_method: 'Searle/Smith (1971) F-distribution 95% CI',
    cv,
    design_effect: designEffect,
    eldridge_design_effect: eldridge,
    effective_sample_size: designEffect > 0 ? total / designEffect : null,
    eldridge_effective_sample_size: eldridge > 0 ? total / eldridge : null
  };
}

function rawToClusters(observations) {
  const groups = new Map();
  for (const row of observations) {
    if (!groups.has(row.cluster)) groups.set(row.cluster, []);
    groups.get(row.cluster).push(row.outcome);
  }
  return [...groups.entries()].map(([cluster, values]) => ({
    cluster,
    n: values.length,
    mean: values.reduce((a, b) => a + b, 0) / values.length,
    sd: values.length > 1 ? sampleSd(values) : 0
  }));
}

function designEffectOf(icc, clusterSize, cv) {
  return 1 + ((cv ** 2 + 1) * clusterSize - 1) * icc;
}

/**
 * Upper-tail noncentral t probability P(T' > t) via Simpson integration over
 * the chi-square mixing density. Falls back to the normal approximation for
 * very large degrees of freedom.
 */
function noncentralTSf(t, df, ncp) {
  if (df > 1e6) return 1 - normalCdf(t - ncp);
  const a = df / 2;
  const spread = 10 * Math.sqrt(a);
  const lo = Math.max(1e-12, a - spread);
  const hi = a + spread;
  const logConst = -logGamma(a);
  const g = u => {
    const density = Math.exp((a - 1) * Math.log(u) - u + logConst);
    return normalCdf(t * Math.sqrt((2 * u) / df) - ncp) * density;
  };
  const steps = 2000;
  const h = (hi - lo) / steps;
  let sum = g(lo) + g(hi);
  for (let i = 1; i < steps; i++) sum += (i % 2 === 0 ? 2 : 4) * g(lo + i * h);
  const cdf = (sum * h) / 3;
  return Math.max(0, Math.min(1, 1 - cdf));
}

function continuousPower(k, params) {
  const deff = designEffectOf(params.icc, params.cluster_size, params.cv);
  const ncp = (params.mean_difference * Math.sqrt(k * params.cluster_size)) /
    (Math.SQRT2 * params.sd * Math.sqrt(deff));
  const df = 2 * k - 2;
  const tCrit = studentTQuantile(1 - params.alpha / 2, df);
  return { power: noncentralTSf(tCrit, df, ncp), ncp, tCrit, df, deff };
}

function binaryPower(k, params) {
  const deff = designEffectOf(params.icc, params.cluster_size, params.cv);
  const effective = (k * params.cluster_size) / deff;
  const pbar = (params.p1 + params.p2) / 2;
  const zAlpha = zTwoSided(params.alpha);
  const delta = Math.abs(params.p1 - params.p2);
  const zBeta = (delta * Math.sqrt(effective) - zAlpha * Math.sqrt(2 * pbar * (1 - pbar))) /
    Math.sqrt(params.p1 * (1 - params.p1) + params.p2 * (1 - params.p2));
  return { power: normalCdf(zBeta), zBeta, zAlpha, effective, deff };
}

function validateDesign(p) {
  if (p.icc === undefined) throw new Error('icc is required for power and sample_size modes');
  if (p.cluster_size === undefined) throw new Error('cluster_size is required for power and sample_size modes');
  if (p.outcome_type === 'continuous') {
    if (!(p.mean_difference > 0)) throw new Error('mean_difference must be positive for continuous outcomes');
    if (!(p.sd > 0)) throw new Error('sd must be positive for continuous outcomes');
  } else {
    if (!(p.p1 > 0 && p.p1 < 1) || !(p.p2 > 0 && p.p2 < 1)) {
      throw new Error('p1 and p2 must both lie strictly between 0 and 1 for binary outcomes');
    }
    if (p.p1 === p.p2) throw new Error('p1 and p2 must differ for a binary outcome power calculation');
  }
}

export function run(params) {
  const p = inputSchema.parse(params);
  const data = { tool: name, mode: p.mode, compliance: COMPLIANCE, links: LINKS };

  if (p.mode === 'icc') {
    if (p.clusters && p.observations) throw new Error('Provide clusters or observations, not both');
    if (!p.clusters && !p.observations) throw new Error('icc mode requires clusters or observations');
    const clusters = p.clusters ?? rawToClusters(p.observations);
    if (clusters.length < 2) throw new Error('At least two clusters are required');
    data.icc_analysis = iccFromClusters(clusters, p.alpha);
  } else {
    validateDesign(p);
    const deff = designEffectOf(p.icc, p.cluster_size, p.cv);
    const design = {
      outcome_type: p.outcome_type,
      icc: p.icc,
      cluster_size: p.cluster_size,
      cv: p.cv,
      alpha: p.alpha,
      design_effect: deff,
      eldridge_design_effect: deff
    };
    if (p.outcome_type === 'continuous') {
      design.mean_difference = p.mean_difference;
      design.sd = p.sd;
    } else {
      design.p1 = p.p1;
      design.p2 = p.p2;
    }
    data.design = design;

    if (p.mode === 'power') {
      if (!p.clusters_per_arm) throw new Error('clusters_per_arm is required for power mode');
      const result = p.outcome_type === 'continuous'
        ? continuousPower(p.clusters_per_arm, p)
        : binaryPower(p.clusters_per_arm, p);
      data.power = {
        clusters_per_arm: p.clusters_per_arm,
        total_clusters: 2 * p.clusters_per_arm,
        total_n: 2 * p.clusters_per_arm * p.cluster_size,
        achieved_power: result.power,
        ...(p.outcome_type === 'continuous'
          ? { noncentrality: result.ncp, t_critical: result.tCrit, df: result.df }
          : { z_beta: result.zBeta, z_alpha: result.zAlpha, effective_n_per_arm: result.effective })
      };
    } else {
      if (p.outcome_type === 'continuous') {
        let k = 2;
        let result = continuousPower(k, p);
        while (result.power < p.power && k < 1000000) {
          k += 1;
          result = continuousPower(k, p);
        }
        if (result.power < p.power) throw new Error('Target power cannot be reached with the supplied design');
        data.sample_size = {
          clusters_per_arm: k,
          total_clusters: 2 * k,
          total_n: 2 * k * p.cluster_size,
          achieved_power: result.power,
          target_power: p.power,
          noncentrality: result.ncp,
          t_critical: result.tCrit,
          df: result.df
        };
      } else {
        const zAlpha = zTwoSided(p.alpha);
        const zBeta = zPower(p.power);
        const pbar = (p.p1 + p.p2) / 2;
        const nInd = ((zAlpha * Math.sqrt(2 * pbar * (1 - pbar)) +
          zBeta * Math.sqrt(p.p1 * (1 - p.p1) + p.p2 * (1 - p.p2))) ** 2) / ((p1Diff(p)) ** 2);
        const k = Math.max(2, Math.ceil((nInd * deff) / p.cluster_size));
        const result = binaryPower(k, p);
        data.sample_size = {
          clusters_per_arm: k,
          total_clusters: 2 * k,
          total_n: 2 * k * p.cluster_size,
          achieved_power: result.power,
          target_power: p.power,
          individual_n_per_arm: nInd,
          inflated_n_per_arm: nInd * deff,
          z_alpha: zAlpha,
          z_beta: zBeta
        };
      }
    }
  }

  const analysis = data.icc_analysis;
  const powerBlock = data.power ?? data.sample_size;
  const md = [
    '# Cluster-randomised trial design',
    '',
    analysis
      ? [
        `- **ICC(1)**: ${fmt(analysis.icc)} (95% CI ${fmt(analysis.ci_low)}–${fmt(analysis.ci_high)})`,
        `- **Clusters / N**: ${analysis.cluster_count} / ${analysis.total_n} (mean size ${fmt(analysis.mean_cluster_size, 2)}, n0 ${fmt(analysis.n0, 3)})`,
        `- **ANOVA**: MSB ${fmt(analysis.ms_between, 3)}, MSW ${fmt(analysis.ms_within, 3)}, F ${fmt(analysis.f, 3)}`,
        `- **Design effect**: ${fmt(analysis.design_effect, 3)} (Eldridge with CV ${fmt(analysis.cv, 3)}: ${fmt(analysis.eldridge_design_effect, 3)})`,
        `- **Effective sample size**: ${fmt(analysis.effective_sample_size, 1)}`
      ].join('\n')
      : [
        `- **Design effect**: ${fmt(data.design.design_effect, 3)} (ICC ${fmt(p.icc, 3)}, cluster size ${p.cluster_size}, CV ${fmt(p.cv, 3)})`,
        `- **Clusters per arm / total N**: ${powerBlock.clusters_per_arm} / ${powerBlock.total_n}`,
        `- **Achieved power**: ${fmt(powerBlock.achieved_power, 4)}`
      ].join('\n'),
    '',
    `Links: ${LINKS.icc_zh} · ${LINKS.cluster_zh}`,
    '',
    `_${COMPLIANCE}_`
  ];
  return { data: roundDeep(data), markdown: md.join('\n') };
}

const p1Diff = p => Math.abs(p.p1 - p.p2);
const fmt = (v, d = 4) => (v === null || v === undefined || !Number.isFinite(v) ? 'n/a' : v.toFixed(d));

export const __testing = { iccFromClusters, designEffectOf, continuousPower, binaryPower };
