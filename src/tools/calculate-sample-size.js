import { z } from 'zod';
import { inverseNormalCdf, zOneSided, zPower, zTwoSided } from '../lib/stats.js';

export const name = 'calculate_sample_size';
export const title = 'Analytic sample size / power calculator';
export const description = 'Pure-mathematical sample size calculator for clinical studies using closed-form normal (Z-test) formulas and Wichura AS241 normal quantiles. Methods: two_proportions, two_means, paired_means, survival_logrank (Schoenfeld events formula), single_proportion (test vs reference or precision-based), roc_auc (Hanley-McNeil binormal variance), non_inferiority_proportion (one-sided). Supports alpha, power, allocation ratio and dropout rate. Returns per-group and total sample sizes, the total after dropout inflation, an explicit echo of every used parameter, z-values and the exact formula. No fabricated reference data: all inputs are supplied by the caller or documented illustrative defaults.';

const positive = (max = Infinity) => z.number().finite().gt(0).max(max);
const proportion = z.number().finite().gt(0).lt(1);

export const inputSchema = z.object({
  method: z.enum([
    'two_proportions', 'two_means', 'paired_means', 'survival_logrank',
    'single_proportion', 'roc_auc', 'non_inferiority_proportion'
  ]).describe('Analytic sample size method to apply.'),
  alpha: z.number().finite().min(0.001).max(0.2).default(0.05)
    .describe('Type I error probability (two-sided by default; one-sided for non-inferiority).'),
  power: z.number().finite().min(0.5).max(0.99).default(0.8)
    .describe('Target power (1 - beta), e.g. 0.80 or 0.90.'),
  allocation_ratio: z.number().finite().min(0.2).max(5).default(1)
    .describe('Allocation ratio k = n2 / n1 (1 = equal allocation). Also used as the negative-to-positive ratio for roc_auc.'),
  dropout_rate: z.number().finite().min(0).max(0.5).default(0)
    .describe('Expected proportion lost to follow-up / dropout (0-0.5); total is inflated by 1 / (1 - dropout_rate).'),
  p1: proportion.default(0.4).describe('two_proportions: expected proportion in group 1 (intervention).'),
  p2: proportion.default(0.25).describe('two_proportions: expected proportion in group 2 (control).'),
  mean_difference: positive().default(5).describe('two_means / paired_means: clinically meaningful difference to detect (positive).'),
  sd: positive().default(10).describe('two_means: common within-group standard deviation.'),
  paired_sd: positive().default(10).describe('paired_means: standard deviation of the within-pair differences.'),
  hazard_ratio: z.number().finite().min(0.1).max(0.99).default(0.7)
    .describe('survival_logrank: assumed hazard ratio (treatment vs control, < 1).'),
  event_rate: proportion.default(0.8)
    .describe('survival_logrank: overall probability of observing the event by the end of follow-up (1 - censoring fraction).'),
  null_proportion: proportion.default(0.5).describe('single_proportion: reference/null proportion p0.'),
  expected_proportion: proportion.default(0.65)
    .describe('single_proportion: expected proportion p1 under the alternative (or the assumed proportion for precision mode).'),
  precision_mode: z.boolean().default(false)
    .describe('single_proportion: use the CI-precision formula n = z^2 p(1-p)/d^2 instead of the one-sample test formula.'),
  margin_of_error: z.number().finite().gt(0).lt(0.5).default(0.05)
    .describe('single_proportion precision mode: desired half-width of the 95%-equivalent confidence interval.'),
  auc: z.number().finite().gt(0.5).lt(1).default(0.75)
    .describe('roc_auc: expected area under the ROC curve under the alternative.'),
  auc_null: z.number().finite().gte(0.5).lt(1).default(0.5)
    .describe('roc_auc: null hypothesis AUC (usually 0.5).'),
  control_proportion: proportion.default(0.6)
    .describe('non_inferiority_proportion: expected event proportion in the control arm.'),
  experimental_proportion: proportion.default(0.6)
    .describe('non_inferiority_proportion: expected event proportion in the experimental arm.'),
  noninferiority_margin: z.number().finite().gt(0).lt(0.5).default(0.1)
    .describe('non_inferiority_proportion: prespecified non-inferiority margin (absolute risk scale, > 0).'),
  assumed_difference: z.number().finite().min(-0.5).max(0.5).default(0)
    .describe('non_inferiority_proportion: assumed true difference (experimental - control); 0 means true equivalence in event rates.')
}).strict();

const COMMON = ['alpha', 'power', 'allocation_ratio', 'dropout_rate'];
const PARAM_KEYS = {
  two_proportions: ['p1', 'p2'],
  two_means: ['mean_difference', 'sd'],
  paired_means: ['mean_difference', 'paired_sd'],
  survival_logrank: ['hazard_ratio', 'event_rate'],
  single_proportion: ['null_proportion', 'expected_proportion', 'precision_mode', 'margin_of_error'],
  roc_auc: ['auc', 'auc_null'],
  non_inferiority_proportion: ['control_proportion', 'experimental_proportion', 'noninferiority_margin', 'assumed_difference']
};

/**
 * @returns {{n1raw:number, unit:string, formula:string, details:string, extras:object}}
 */
function analyticSize(method, p, z) {
  const k = p.allocation_ratio;
  const { za2, za1, zb } = z;
  switch (method) {
    case 'two_proportions': {
      if (p.p1 === p.p2) throw new Error('p1 and p2 must differ for two_proportions');
      const delta = p.p1 - p.p2;
      const pbar = (p.p1 + k * p.p2) / (1 + k);
      const varH0 = pbar * (1 - pbar) * (1 + 1 / k);
      const varH1 = p.p1 * (1 - p.p1) + p.p2 * (1 - p.p2) / k;
      const n1 = (za2 * Math.sqrt(varH0) + zb * Math.sqrt(varH1)) ** 2 / delta ** 2;
      return {
        n1raw: n1, unit: 'participants in group 1 (group 2 = k * n1)',
        formula: 'n1 = [ z_(1-alpha/2) * sqrt(pbar(1-pbar)(1+1/k)) + z_(power) * sqrt(p1(1-p1) + p2(1-p2)/k) ]^2 / (p1-p2)^2, pbar = (p1 + k*p2)/(1+k)',
        details: `pooled pbar = ${pbar.toFixed(6)}, delta = ${delta.toFixed(6)}, Var(H0) coefficient = ${varH0.toFixed(6)}, Var(H1) coefficient = ${varH1.toFixed(6)}`,
        extras: { pooled_proportion: pbar, risk_difference: delta }
      };
    }
    case 'two_means': {
      const n1 = (1 + 1 / k) * (za2 + zb) ** 2 * p.sd ** 2 / p.mean_difference ** 2;
      return {
        n1raw: n1, unit: 'participants in group 1 (group 2 = k * n1)',
        formula: 'n1 = (1 + 1/k) * (z_(1-alpha/2) + z_(power))^2 * sigma^2 / delta^2 (equal variances assumed)',
        details: `sigma = ${p.sd}, delta = ${p.mean_difference}, standardized effect = ${(p.mean_difference / p.sd).toFixed(6)}`,
        extras: { standardized_effect_size: p.mean_difference / p.sd }
      };
    }
    case 'paired_means': {
      const n = (za2 + zb) ** 2 * p.paired_sd ** 2 / p.mean_difference ** 2;
      return {
        n1raw: n, unit: 'pairs (each pair contributes one observation under each condition)',
        formula: 'n_pairs = (z_(1-alpha/2) + z_(power))^2 * sigma_diff^2 / delta^2',
        details: `sigma_diff = ${p.paired_sd}, delta = ${p.mean_difference}`,
        extras: {}
      };
    }
    case 'survival_logrank': {
      const pa = 1 / (1 + k);
      const pb = k / (1 + k);
      const events = (za2 + zb) ** 2 / (pa * pb * Math.log(p.hazard_ratio) ** 2);
      const total = events / p.event_rate;
      return {
        n1raw: total / (1 + k), unit: 'participants in group 1 (group 2 = k * n1)',
        formula: 'events = (z_(1-alpha/2) + z_(power))^2 / [ pa*pb*ln(HR)^2 ]; n_total = events / event_rate; n1 = n_total/(1+k) (Schoenfeld logrank)',
        details: `pa = ${pa.toFixed(6)}, pb = ${pb.toFixed(6)}, ln(HR) = ${Math.log(p.hazard_ratio).toFixed(6)}, required events = ${events.toFixed(4)}, event rate = ${p.event_rate}`,
        extras: { required_events: Math.ceil(events), allocation_fractions: { pa, pb } }
      };
    }
    case 'single_proportion': {
      if (p.precision_mode) {
        const n = za2 ** 2 * p.expected_proportion * (1 - p.expected_proportion) / p.margin_of_error ** 2;
        return {
          n1raw: n, unit: 'participants (single group)',
          formula: 'n = z_(1-alpha/2)^2 * p(1-p) / d^2 (Wald CI precision; d = half-width)',
          details: `p = ${p.expected_proportion}, d = ${p.margin_of_error}`,
          extras: { precision_mode: true }
        };
      }
      if (p.null_proportion === p.expected_proportion) {
        throw new Error('null_proportion and expected_proportion must differ outside precision_mode');
      }
      const n = (za2 * Math.sqrt(p.null_proportion * (1 - p.null_proportion)) +
        zb * Math.sqrt(p.expected_proportion * (1 - p.expected_proportion))) ** 2 /
        (p.expected_proportion - p.null_proportion) ** 2;
      return {
        n1raw: n, unit: 'participants (single group)',
        formula: 'n = [ z_(1-alpha/2)*sqrt(p0(1-p0)) + z_(power)*sqrt(p1(1-p1)) ]^2 / (p1-p0)^2 (one-sample Z test vs reference p0)',
        details: `p0 = ${p.null_proportion}, p1 = ${p.expected_proportion}, delta = ${(p.expected_proportion - p.null_proportion).toFixed(6)}`,
        extras: { precision_mode: false }
      };
    }
    case 'roc_auc': {
      if (p.auc <= p.auc_null) throw new Error('auc must exceed auc_null');
      const A = p.auc;
      const Q1 = A / (2 - A);
      const Q2 = 2 * A ** 2 / (1 + A);
      // Hanley-McNeil variance of AUC for n_pos positives and k*n_pos negatives,
      // large-sample limit V(AUC) ~ [ (Q1-A^2)/k + (Q2-A^2) ] / n_pos.
      const unitVariance = (Q1 - A ** 2) / k + (Q2 - A ** 2);
      const nPos = (za2 + zb) ** 2 * unitVariance / (A - p.auc_null) ** 2;
      return {
        n1raw: nPos, unit: 'positive cases (negatives = k * positives)',
        formula: 'n_pos = (z_(1-alpha/2) + z_(power))^2 * [ (Q1-A^2)/k + (Q2-A^2) ] / (A-A0)^2, Q1 = A/(2-A), Q2 = 2A^2/(1+A) (Hanley-McNeil binormal variance)',
        details: `A = ${A}, A0 = ${p.auc_null}, Q1 = ${Q1.toFixed(6)}, Q2 = ${Q2.toFixed(6)}, unit variance = ${unitVariance.toFixed(6)}`,
        extras: { q1: Q1, q2: Q2, unit_variance: unitVariance }
      };
    }
    case 'non_inferiority_proportion': {
      const denominator = (p.assumed_difference + p.noninferiority_margin) ** 2;
      if (denominator === 0) throw new Error('assumed_difference + noninferiority_margin must not be zero');
      const variance = p.experimental_proportion * (1 - p.experimental_proportion) +
        p.control_proportion * (1 - p.control_proportion) / k;
      const n1 = (za1 + zb) ** 2 * variance / denominator;
      return {
        n1raw: n1, unit: 'participants in the experimental arm (control = k * n1)',
        formula: 'n_exp = (z_(1-alpha) + z_(power))^2 * [ p_exp(1-p_exp) + p_ctrl(1-p_ctrl)/k ] / (delta_assumed + margin)^2 (one-sided non-inferiority Z test)',
        details: `margin = ${p.noninferiority_margin}, assumed difference = ${p.assumed_difference}, variance coefficient = ${variance.toFixed(6)}`,
        extras: { one_sided_alpha: true }
      };
    }
    default:
      throw new Error(`Unsupported method: ${method}`);
  }
}

export function run(params) {
  const p = inputSchema.parse(params);
  const z = {
    za2: zTwoSided(p.alpha),
    za1: zOneSided(p.alpha),
    zb: zPower(p.power)
  };
  const result = analyticSize(p.method, p, z);
  if (!Number.isFinite(result.n1raw) || result.n1raw <= 0) {
    throw new Error('Computed sample size is not finite/positive; check the input assumptions');
  }

  const singleArm = p.method === 'paired_means' || p.method === 'single_proportion';
  const group1 = Math.ceil(result.n1raw);
  const group2 = singleArm ? 0 : Math.ceil(result.n1raw * p.allocation_ratio);
  const total = group1 + group2;
  const totalWithDropout = Math.ceil(total / (1 - p.dropout_rate));
  const relevant = Object.fromEntries(
    [...COMMON, ...PARAM_KEYS[p.method]].map(key => [key, p[key]])
  );

  const data = {
    tool: name,
    method: p.method,
    parameters: relevant,
    z_values: {
      z_alpha_two_sided: z.za2,
      z_alpha_one_sided: z.za1,
      z_power: z.zb,
      quantile_method: 'Wichura AS241 inverse normal CDF'
    },
    per_group_n: group1,
    per_group_n_by_arm: { group1, group2 },
    unit: result.unit,
    total_n: total,
    total_n_with_dropout: totalWithDropout,
    dropout_inflation_factor: 1 / (1 - p.dropout_rate),
    unrounded_reference_n: result.n1raw,
    formula: result.formula,
    formula_details: result.details,
    extra: result.extras,
    notes: [
      'Ceiling is applied per arm, then the total is inflated by 1/(1 - dropout_rate).',
      'Analytic normal approximation; no continuity correction unless stated in the formula.',
      'Educational planning tool: verify assumptions with a statistician and the local ethics committee.',
      'Defaults for method-specific inputs are illustrative, not literature-derived estimates; supply your own values.'
    ]
  };

  const markdown = [
    `# Sample size: ${p.method}`,
    '',
    `- **Per arm**: group 1 = ${group1}${group2 ? `, group 2 = ${group2}` : ''} (${result.unit})`,
    `- **Total**: ${total}; **after ${(p.dropout_rate * 100).toFixed(1)}% dropout**: ${totalWithDropout}`,
    `- **Settings**: alpha=${p.alpha}, power=${p.power}, allocation ratio k=${p.allocation_ratio}`,
    `- **z values**: z_(1-a/2)=${z.za2.toFixed(6)}, z_(power)=${z.zb.toFixed(6)}`,
    '',
    `**Formula**: ${result.formula}`,
    '',
    `**Details**: ${result.details}`,
    '',
    `Parameters: \`${JSON.stringify(relevant)}\``,
    '',
    '_Analytic Z-test formulas only; no simulated or fabricated reference data._'
  ].join('\n');

  return { data, markdown };
}

export const __testing = { analyticSize, inverseNormalCdf };
