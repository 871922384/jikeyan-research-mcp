import { z } from 'zod';
import {
  kishEss,
  mean,
  roundSig,
  sampleVariance,
  smdBinary,
  smdContinuous,
  weightedMean,
  weightedVariance
} from '../lib/clinicalstats.js';

export const name = 'evaluate_covariate_balance_psm';
export const title = 'Propensity-score covariate balance and Kish ESS evaluator';

export const description = 'Evaluate pre-treatment covariate balance for propensity-score matching or inverse-probability weighting. For each covariate it auto-detects binary (0/1) versus continuous coding and reports the treated and control means and standard deviations, the signed standardized mean difference (SMD), the variance ratio, and whether |SMD| is below the balance threshold. When an optional weight column is supplied it also reports the Kish effective sample size (ESS) and the weighted (post-matching / post-IPTW) SMD and variance ratio next to the unweighted values, which is the reviewer-facing balance check for observational comparative-effectiveness studies. Research-methodology diagnostics only; it is not a treatment-effect estimator and must not be used to make patient-level treatment decisions.';

const cell = z.union([z.number(), z.string(), z.boolean(), z.null()]);

export const inputSchema = z.object({
  rows: z.array(z.record(cell)).min(2).max(20000)
    .describe('Observations, one object per unit, each carrying the binary treatment indicator, the covariate values and optionally a weight.'),
  treatment_field: z.string().min(1).max(80).default('treatment')
    .describe('Name of the binary treatment column coded 0 (control) or 1 (treated).'),
  covariates: z.array(z.string().min(1).max(80)).min(1).max(100)
    .describe('Covariate column names to check for balance; binary 0/1 and continuous columns are detected automatically.'),
  weight_field: z.string().min(1).max(80).optional()
    .describe('Optional non-negative weight column (matching weight or IPTW). When supplied, weighted balance and Kish ESS are reported.'),
  smd_threshold: z.number().finite().gt(0).lt(1).default(0.1)
    .describe('Absolute SMD below which a covariate is considered balanced (default 0.1).')
}).strict();

export const LINKS = {
  stats_zh: 'https://jikeyan.cn/stats/propensity-score-matching/',
  stats_en: 'https://global.jikeyan.cn/en/stats/propensity-score-matching/',
  glossary_zh: 'https://jikeyan.cn/glossary/propensity-score-matching/',
  glossary_en: 'https://global.jikeyan.cn/en/glossary/propensity-score-matching/',
  smd_zh: 'https://jikeyan.cn/glossary/smd-hedges-g/',
  smd_en: 'https://global.jikeyan.cn/en/glossary/smd-hedges-g/',
  tools_zh: 'https://jikeyan.cn/tools/',
  tools_en: 'https://global.jikeyan.cn/en/tools/',
  github: 'https://github.com/871922384/propensity-score-matching-cli'
};

export const COMPLIANCE = '仅用于观察性研究的协变量平衡诊断（PSM / IPTW 复核），不构成疗效估计、医疗诊断或个体化治疗决策。Research-methodology balance diagnostics only; it is not a causal treatment-effect estimator, medical diagnosis or patient-level treatment recommendation.';

const isMissing = value => value === null || value === undefined ||
  (typeof value === 'string' && ['', 'na', 'n/a', 'nan', 'null', 'none', '.'].includes(value.trim().toLowerCase()));

const asNumber = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const n = Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
};

const fmt = (value, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a');

function moments(values, weights) {
  if (values.length === 0) return { n: 0, mean: null, variance: null, sd: null };
  const m = weights ? weightedMean(values, weights) : mean(values);
  const variance = weights ? weightedVariance(values, weights) : sampleVariance(values);
  return { n: values.length, mean: m, variance, sd: Math.sqrt(variance) };
}

function balanceBlock(treated, control, binary, weightsTreated, weightsControl) {
  const t = moments(treated, weightsTreated);
  const c = moments(control, weightsControl);
  let smd;
  if (binary) smd = smdBinary(t.mean, c.mean);
  else smd = smdContinuous(t.mean, t.sd, c.mean, c.sd);
  const varianceRatio = c.variance > 0 ? t.variance / c.variance : null;
  return {
    n_treated: t.n,
    n_control: c.n,
    mean_treated: t.mean,
    mean_control: c.mean,
    sd_treated: t.sd,
    sd_control: c.sd,
    variance_treated: t.variance,
    variance_control: c.variance,
    smd,
    abs_smd: Number.isFinite(smd) ? Math.abs(smd) : null,
    variance_ratio: varianceRatio,
    balanced: Number.isFinite(smd) && Math.abs(smd) < 0.1
  };
}

export function run(params) {
  const p = inputSchema.parse(params);
  const { rows, treatment_field: treatmentField, covariates, weight_field: weightField } = p;

  const treatment = rows.map(r => {
    if (isMissing(r[treatmentField])) return null;
    const value = asNumber(r[treatmentField]);
    if (value !== 0 && value !== 1) {
      throw new Error(`Treatment column "${treatmentField}" must be coded 0/1 (found ${JSON.stringify(r[treatmentField])})`);
    }
    return value;
  });
  const treatedIdx = [];
  const controlIdx = [];
  treatment.forEach((t, i) => {
    if (t === 1) treatedIdx.push(i);
    else if (t === 0) controlIdx.push(i);
  });
  if (treatedIdx.length === 0 || controlIdx.length === 0) {
    throw new Error('Both treatment groups are required: at least one row coded 1 and one coded 0');
  }

  let weights = null;
  if (weightField) {
    weights = rows.map(r => {
      if (isMissing(r[weightField])) return null;
      const value = asNumber(r[weightField]);
      if (value === null || value < 0) throw new Error(`Weight column "${weightField}" must be non-negative`);
      return value;
    });
    if (weights.some(w => w === null)) throw new Error(`Weight column "${weightField}" contains missing or non-numeric values`);
  }

  const rowsOut = [];
  for (const covariate of covariates) {
    const all = rows.map(r => r[covariate]);
    if (!all.some(v => !isMissing(v))) throw new Error(`Covariate "${covariate}" is missing in every row`);
    const present = all.filter(v => !isMissing(v)).map(asNumber);
    if (present.some(v => v === null)) {
      throw new Error(`Covariate "${covariate}" contains non-numeric values; balance diagnostics require numeric coding`);
    }
    const binary = present.every(v => v === 0 || v === 1);

    const treated = treatedIdx.map(i => asNumber(rows[i][covariate])).filter(v => v !== null);
    const control = controlIdx.map(i => asNumber(rows[i][covariate])).filter(v => v !== null);

    const before = balanceBlock(treated, control, binary);
    before.balanced = before.abs_smd !== null && before.abs_smd < p.smd_threshold;

    let after = null;
    let ess = null;
    if (weights) {
      const wTreated = treatedIdx.map(i => weights[i]);
      const wControl = controlIdx.map(i => weights[i]);
      after = balanceBlock(treated, control, binary, wTreated, wControl);
      after.balanced = after.abs_smd !== null && after.abs_smd < p.smd_threshold;
      const essTreated = kishEss(wTreated);
      const essControl = kishEss(wControl);
      const essTotal = kishEss(weights);
      ess = {
        treated: essTreated,
        control: essControl,
        total: essTotal,
        actual_total: rows.length,
        effective_sample_pct: rows.length > 0 ? (100 * essTotal) / rows.length : null
      };
    }

    rowsOut.push({
      covariate,
      type: binary ? 'binary' : 'continuous',
      before,
      after,
      ess,
      smd: after ? after.smd : before.smd,
      abs_smd: after ? after.abs_smd : before.abs_smd,
      variance_ratio: after ? after.variance_ratio : before.variance_ratio,
      balanced: after ? after.balanced : before.balanced
    });
  }

  const absBefore = rowsOut.map(r => r.before.abs_smd).filter(Number.isFinite);
  const absAfter = rowsOut.map(r => r.after?.abs_smd).filter(Number.isFinite);
  const data = {
    tool: name,
    treatment_field: treatmentField,
    weight_field: weightField ?? null,
    smd_threshold: p.smd_threshold,
    n_total: rows.length,
    n_treated: treatedIdx.length,
    n_control: controlIdx.length,
    covariates: rowsOut.map(r => ({
      ...r,
      before: roundBlock(r.before),
      after: r.after ? roundBlock(r.after) : null,
      ess: r.ess ? {
        treated: roundSig(r.ess.treated),
        control: roundSig(r.ess.control),
        total: roundSig(r.ess.total),
        actual_total: r.ess.actual_total,
        effective_sample_pct: roundSig(r.ess.effective_sample_pct)
      } : null,
      smd: roundSig(r.smd),
      abs_smd: roundSig(r.abs_smd),
      variance_ratio: roundSig(r.variance_ratio)
    })),
    summary: {
      max_abs_smd_before: absBefore.length ? roundSig(Math.max(...absBefore)) : null,
      max_abs_smd_after: absAfter.length ? roundSig(Math.max(...absAfter)) : null,
      all_balanced_before: rowsOut.every(r => r.before.balanced),
      all_balanced_after: weights ? rowsOut.every(r => r.after.balanced) : null,
      covariates_balanced_before: rowsOut.filter(r => r.before.balanced).length,
      covariates_balanced_after: weights ? rowsOut.filter(r => r.after.balanced).length : null
    },
    links: LINKS,
    compliance: COMPLIANCE
  };

  const header = ['Covariate', 'Type', 'Treated mean (SD)', 'Control mean (SD)'];
  if (weights) header.push('SMD before', 'SMD after', 'VR after', 'Balanced after');
  else header.push('SMD', 'Variance ratio', 'Balanced');
  const lines = [
    `# Covariate balance (${weights ? 'weighted vs unweighted' : 'unweighted'}; SMD threshold ${p.smd_threshold})`,
    '',
    `| ${header.join(' | ')} |`,
    `|${header.map((_, i) => (i <= 1 ? '---' : '---:')).join('|')}|`
  ];
  for (const r of data.covariates) {
    const b = r.before;
    const cells = [
      r.covariate,
      r.type,
      `${fmt(b.mean_treated)} (${fmt(b.sd_treated)})`,
      `${fmt(b.mean_control)} (${fmt(b.sd_control)})`
    ];
    if (weights) {
      const a = r.after;
      cells.push(fmt(b.smd), fmt(a.smd), fmt(a.variance_ratio, 2), a.balanced ? 'yes' : 'no');
    } else {
      cells.push(fmt(b.smd), fmt(b.variance_ratio, 2), b.balanced ? 'yes' : 'no');
    }
    lines.push(`| ${cells.join(' | ')} |`);
  }
  lines.push('');
  if (weights) {
    const essRow = data.covariates[0].ess;
    lines.push(`Kish ESS: treated ${fmt(essRow.treated, 2)}, control ${fmt(essRow.control, 2)}, total ${fmt(essRow.total, 2)} of ${essRow.actual_total} (${fmt(essRow.effective_sample_pct, 1)}%).`);
  }
  lines.push(`Max |SMD| before: ${fmt(data.summary.max_abs_smd_before)}${weights ? `; after: ${fmt(data.summary.max_abs_smd_after)}` : ''}.`);
  lines.push('');
  lines.push(`Links: ${LINKS.stats_zh} · ${LINKS.stats_en} · ${LINKS.github}`);
  lines.push('');
  lines.push(`_${COMPLIANCE}_`);

  return { data, markdown: lines.join('\n') };
}

function roundBlock(block) {
  return {
    n_treated: block.n_treated,
    n_control: block.n_control,
    mean_treated: roundSig(block.mean_treated),
    mean_control: roundSig(block.mean_control),
    sd_treated: roundSig(block.sd_treated),
    sd_control: roundSig(block.sd_control),
    variance_treated: roundSig(block.variance_treated),
    variance_control: roundSig(block.variance_control),
    smd: roundSig(block.smd),
    abs_smd: roundSig(block.abs_smd),
    variance_ratio: roundSig(block.variance_ratio),
    balanced: block.balanced
  };
}

export const __testing = { moments, balanceBlock };
