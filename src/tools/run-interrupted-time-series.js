import { z } from 'zod';
import { invertMatrix, studentTTwoSidedP } from '../lib/biostats.js';
import { olsFit, transpose, multiply } from '../lib/clinicalmodels.js';
import { roundDeep } from '../lib/clinicalstats.js';

export const name = 'run_interrupted_time_series';
export const title = 'Interrupted time-series segmented regression with Newey-West errors';
export const description = 'Segmented interrupted time-series regression for research methodology. Fits Y_t = b0 + b1*t + b2*post + b3*time_after by ordinary least squares, reporting the pre-intervention level and trend, the immediate level change and the change in slope with classical and Newey-West HAC standard errors, t statistics, p-values and 95% confidence intervals, plus the Durbin-Watson autocorrelation statistic. Counterfactual predictions extrapolate the pre-intervention trend and report absolute and relative percentage effects at user horizons. Time is indexed from 0 and time_after is 0 before the intervention and 1, 2, 3 ... after it. Research-methodology analysis only; it does not establish causation and is not medical advice.';

export const inputSchema = z.object({
  outcomes: z.array(z.number().finite()).min(6).max(100000)
    .describe('Ordered outcome values, one per equally spaced time period.'),
  intervention_index: z.number().int().min(0).optional()
    .describe('0-based index of the first post-intervention period. Provide this or post, not both.'),
  post: z.array(z.boolean()).min(6).max(100000).optional()
    .describe('Boolean array marking post-intervention periods (false before, true after). Provide this or intervention_index, not both.'),
  max_lag: z.number().int().min(0).max(1000).optional()
    .describe('Newey-West truncation lag. Defaults to the Newey-West rule floor(4*(n/100)^(2/9)).'),
  horizons: z.array(z.number().int().min(1).max(100000)).min(1).max(100).optional()
    .describe('Post-intervention horizons (1 = first period after the intervention) at which to report counterfactual effects. Defaults to every post period up to 24.')
}).strict();

export const LINKS = {
  its_zh: 'https://jikeyan.cn/stats/interrupted-time-series/',
  its_en: 'https://global.jikeyan.cn/en/stats/interrupted-time-series/',
  quasiexperimental_zh: 'https://jikeyan.cn/stats/quasi-experimental-design/',
  quasiexperimental_en: 'https://global.jikeyan.cn/en/stats/quasi-experimental-design/',
  github: 'https://github.com/871922384/jikeyan-research-mcp'
};

export const COMPLIANCE = '仅用于科研方法学的时间序列分段回归分析，不构成因果结论或医疗建议。Research-methodology segmented regression only; it does not establish causation and is not medical advice.';

const Z = 1.959963984540054;
const TERMS = ['intercept', 'pre_trend', 'level_change', 'slope_change'];

function buildItsDesign(n, interventionIndex) {
  const X = [];
  for (let t = 0; t < n; t++) {
    const post = t >= interventionIndex ? 1 : 0;
    const timeAfter = post ? t - interventionIndex + 1 : 0;
    X.push([1, t, post, timeAfter]);
  }
  return X;
}

function neweyWestCov(X, residual, lag) {
  const n = X.length;
  const p = X[0].length;
  const Xt = transpose(X);
  const inv = invertMatrix(multiply(Xt, X));
  const meat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let t = 0; t < n; t++) {
    const e2 = residual[t] * residual[t];
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < p; b++) meat[a][b] += e2 * X[t][a] * X[t][b];
    }
  }
  for (let l = 1; l <= lag; l++) {
    const weight = 1 - l / (lag + 1);
    for (let t = l; t < n; t++) {
      const cross = weight * residual[t] * residual[t - l];
      for (let a = 0; a < p; a++) {
        for (let b = 0; b < p; b++) {
          meat[a][b] += cross * (X[t][a] * X[t - l][b] + X[t - l][a] * X[t][b]);
        }
      }
    }
  }
  return multiply(multiply(inv, meat), inv);
}

function coefficientTable(beta, cov, df) {
  return beta.map((estimate, i) => {
    const se = Math.sqrt(Math.max(cov[i][i], 0));
    const t = se === 0 ? (estimate === 0 ? 0 : Infinity) : estimate / se;
    return {
      term: TERMS[i],
      estimate,
      se,
      t,
      p_value: studentTTwoSidedP(t, df),
      ci_low: estimate - Z * se,
      ci_high: estimate + Z * se
    };
  });
}

export function run(params) {
  const p = inputSchema.parse(params);
  const { outcomes } = p;
  const n = outcomes.length;
  if (p.intervention_index !== undefined && p.post !== undefined) {
    throw new Error('Provide intervention_index or post, not both');
  }
  let interventionIndex;
  if (p.intervention_index !== undefined) {
    interventionIndex = p.intervention_index;
  } else if (p.post !== undefined) {
    if (p.post.length !== n) throw new Error(`post (${p.post.length}) and outcomes (${n}) must have the same length`);
    const firstPost = p.post.findIndex(v => v === true);
    if (firstPost < 0) throw new Error('post contains no true value: no post-intervention periods');
    if (p.post.slice(firstPost).some(v => v === false)) {
      throw new Error('post must be contiguous: all periods before the intervention false and all periods after it true');
    }
    interventionIndex = firstPost;
  } else {
    throw new Error('Provide intervention_index or post');
  }
  if (interventionIndex < 2) throw new Error('At least two pre-intervention periods are required');
  if (interventionIndex >= n - 1) throw new Error('At least two post-intervention periods are required');

  const prePeriods = interventionIndex;
  const postPeriods = n - interventionIndex;
  const X = buildItsDesign(n, interventionIndex);
  const fit = olsFit(X, outcomes);
  const df = n - 4;
  const lag = p.max_lag ?? Math.max(0, Math.floor(4 * (n / 100) ** (2 / 9)));
  const hacCov = neweyWestCov(X, fit.residual, Math.min(lag, n - 1));

  let durbin = 0;
  let denom = 0;
  for (let t = 0; t < n; t++) {
    denom += fit.residual[t] ** 2;
    if (t > 0) durbin += (fit.residual[t] - fit.residual[t - 1]) ** 2;
  }
  const durbinWatson = denom > 0 ? durbin / denom : null;

  const available = postPeriods;
  const horizonList = p.horizons ?? Array.from({ length: Math.min(available, 24) }, (_, i) => i + 1);
  for (const h of horizonList) {
    if (h > available) throw new Error(`horizon ${h} exceeds the ${available} available post-intervention periods`);
  }
  const [b0, b1, b2, b3] = fit.beta;
  const rows = horizonList.map(h => {
    const timeIndex = interventionIndex + h - 1;
    const counterfactual = b0 + b1 * timeIndex;
    const predicted = b0 + b1 * timeIndex + b2 + b3 * h;
    const absolute = predicted - counterfactual;
    return {
      horizon: h,
      time_index: timeIndex,
      observed: outcomes[timeIndex],
      predicted,
      counterfactual,
      absolute_effect: absolute,
      relative_percent: counterfactual !== 0 ? (absolute / counterfactual) * 100 : null
    };
  });

  const data = {
    tool: name,
    n,
    intervention_index: interventionIndex,
    pre_periods: prePeriods,
    post_periods: postPeriods,
    design: {
      model: 'Y_t = b0 + b1*t + b2*post + b3*time_after',
      time_origin: 't = 0 at the first observation, incrementing by 1 each period',
      time_after_definition: '0 before the intervention; 1, 2, 3 ... in the periods after it',
      hac_lag: Math.min(lag, n - 1),
      hac_kernel: 'Bartlett with weight 1 - l/(L+1)'
    },
    ols: {
      coefficients: coefficientTable(fit.beta, fit.cov, df),
      r_squared: fit.r2,
      adjusted_r_squared: fit.adj_r2,
      residual_standard_error: Math.sqrt(fit.sigma2),
      df,
      method: 'Ordinary least squares with classical standard errors'
    },
    newey_west: {
      coefficients: coefficientTable(fit.beta, hacCov, df),
      lag: Math.min(lag, n - 1),
      method: 'Newey-West heteroskedasticity- and autocorrelation-consistent (HAC) standard errors'
    },
    durbin_watson: durbinWatson,
    counterfactual: {
      definition: 'Counterfactual continues the pre-intervention level and trend with no level or slope change',
      rows
    },
    compliance: COMPLIANCE,
    links: LINKS
  };

  const fmt = (v, d = 4) => (v === null || v === undefined || !Number.isFinite(v) ? 'n/a' : v.toFixed(d));
  const fmtP = v => (!Number.isFinite(v) ? 'n/a' : v < 0.001 ? '<0.001' : v.toFixed(4));
  const md = [
    '# Interrupted time-series segmented regression',
    '',
    `- **Periods**: ${prePeriods} pre, ${postPeriods} post (N = ${n}); intervention at 0-based index ${interventionIndex}`,
    `- **Pre-intervention level (b0)**: ${fmt(b0)}`,
    `- **Pre-intervention trend (b1)**: ${fmt(b1)} per period`,
    `- **Immediate level change (b2)**: ${fmt(b2)} (HAC p = ${fmtP(data.newey_west.coefficients[2].p_value)})`,
    `- **Slope change (b3)**: ${fmt(b3)} per period (HAC p = ${fmtP(data.newey_west.coefficients[3].p_value)})`,
    `- **Durbin-Watson**: ${fmt(durbinWatson, 3)}`,
    `- **Newey-West lag**: ${data.design.hac_lag}`,
    '',
    '| Horizon | Observed | Predicted | Counterfactual | Absolute effect | Relative % |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map(r => `| ${r.horizon} | ${fmt(r.observed, 3)} | ${fmt(r.predicted, 3)} | ${fmt(r.counterfactual, 3)} | ${fmt(r.absolute_effect, 3)} | ${r.relative_percent === null ? 'n/a' : fmt(r.relative_percent, 2)} |`),
    '',
    `Links: ${LINKS.its_zh} · ${LINKS.its_en}`,
    '',
    `_${COMPLIANCE}_`
  ];
  return { data: roundDeep(data), markdown: md.join('\n') };
}

export const __testing = { buildItsDesign, neweyWestCov };
