import { z } from 'zod';
import { poolRubin, tippingBinary } from '../lib/rubin.js';

export const name = 'pool_multiple_imputation_rubin';
export const title = 'Multiple-imputation pooling with Rubin and Barnard-Rubin rules';

export const description = "Pool multiply imputed estimates with Rubin's Rules (1987): pooled estimate, within- and between-imputation variance, total variance, pooled standard error, relative increase in variance, fraction of missing information, old and Barnard-Rubin adjusted degrees of freedom, a t-based 95% confidence interval and a two-sided p-value. Optionally run a binary tipping-point analysis with MAR, best-case and worst-case anchors plus a 5x5 grid of extra events in each arm and a significance/direction flip summary. Research-methodology statistics only, not a medical diagnostic tool, and never a place to enter patient identifiers or protected health information.";

const zImputation = z.object({
  estimate: z.number().finite(),
  se: z.number().finite().gt(0).optional(),
  variance: z.number().finite().gt(0).optional()
}).strict().superRefine((item, ctx) => {
  const hasSe = item.se !== undefined;
  const hasVariance = item.variance !== undefined;
  if (hasSe === hasVariance) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Each imputation needs exactly one of se or variance' });
  }
});

const zTipping = z.object({
  e1: z.number().int().min(0),
  n1_obs: z.number().int().min(1),
  n1_miss: z.number().int().min(0),
  e0: z.number().int().min(0),
  n0_obs: z.number().int().min(1),
  n0_miss: z.number().int().min(0),
  alpha: z.number().gt(0).lt(1).default(0.05)
}).strict().superRefine((value, ctx) => {
  if (value.e1 > value.n1_obs) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'e1 must be <= n1_obs' });
  }
  if (value.e0 > value.n0_obs) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'e0 must be <= n0_obs' });
  }
});

export const inputSchema = z.object({
  imputations: z.array(zImputation).min(2).max(1000).optional(),
  df_com: z.number().positive().default(1e6)
    .describe('Complete-data degrees of freedom for the Barnard-Rubin adjustment (default 1e6, i.e. effectively large-sample).'),
  alpha: z.number().gt(0).lt(1).default(0.05),
  tipping_binary: zTipping.optional()
}).strict();

export const LINKS = {
  imputation_zh: 'https://jikeyan.cn/glossary/multiple-imputation/',
  imputation_en: 'https://jikeyan.cn/en/glossary/multiple-imputation/',
  mar_zh: 'https://jikeyan.cn/glossary/missing-at-random/',
  mar_en: 'https://jikeyan.cn/en/glossary/missing-at-random/',
  github: 'https://github.com/871922384/missing-data-rubins-rules-cli'
};

export const COMPLIANCE = 'Research-methodology statistics only. This is not a medical diagnostic tool or a patient-level clinical decision, and it does not replace a qualified statistician. Never enter real patient identifiers or protected health information; use de-identified analysis data.';

const n = value => (Number.isFinite(value) ? Number(value.toPrecision(6)) : value);

export function run(params) {
  const p = inputSchema.parse(params);
  if (!p.imputations && !p.tipping_binary) {
    throw new Error('Provide imputations and/or tipping_binary');
  }
  const data = {
    tool: name,
    alpha: p.alpha,
    imputation_pooling: null,
    tipping_analysis: null,
    compliance: COMPLIANCE,
    links: LINKS
  };
  const lines = ['# Multiple-imputation pooling'];

  if (p.imputations) {
    const pooled = poolRubin(p.imputations, { dfCom: p.df_com, alpha: p.alpha });
    data.imputation_pooling = pooled;
    lines.push(
      '',
      `- **Imputations (m)**: ${pooled.m}`,
      `- **Pooled estimate**: ${n(pooled.qbar)} (95% CI ${n(pooled.ci_low)} to ${n(pooled.ci_high)})`,
      `- **Pooled SE**: ${n(pooled.pooled_se)}; **t**: ${n(pooled.t_statistic)}; **two-sided p**: ${pooled.p_value.toPrecision(4)}`,
      `- **Variance**: Ū = ${n(pooled.ubar)}, B = ${n(pooled.between)}, T = ${n(pooled.total)}`,
      `- **RIV**: ${n(pooled.riv)}; **λ**: ${n(pooled.lambda)}; **FMI**: ${n(pooled.fmi)}`,
      `- **df**: old = ${n(pooled.df_old)}, Barnard-Rubin adjusted = ${n(pooled.df_adj)} (complete-data df = ${n(pooled.df_com)})`
    );
  }

  if (p.tipping_binary) {
    const tipping = tippingBinary(p.tipping_binary);
    data.tipping_analysis = tipping;
    lines.push(
      '',
      '## Binary tipping-point analysis',
      '',
      `- **MAR anchor**: risk ${n(tipping.mar.risk_1)} vs ${n(tipping.mar.risk_0)}, RD = ${n(tipping.mar.risk_difference)}, p = ${tipping.mar.p_value.toPrecision(4)}`,
      `- **Best case for group 1**: RD = ${n(tipping.best_case.risk_difference)}, p = ${tipping.best_case.p_value.toPrecision(4)}`,
      `- **Worst case for group 1**: RD = ${n(tipping.worst_case.risk_difference)}, p = ${tipping.worst_case.p_value.toPrecision(4)}`,
      `- **5×5 flip summary**: ${tipping.flip_summary.flipped_cells}/${tipping.flip_summary.total_cells} cells change significance or direction`,
      '',
      '| Extra events group 1 | Extra events group 0 | Risk 1 | Risk 0 | RD | p | Significant |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...tipping.grid.map(cell =>
        `| ${cell.extra_events_1} | ${cell.extra_events_0} | ${n(cell.risk_1)} | ${n(cell.risk_0)} | ${n(cell.risk_difference)} | ${cell.p_value.toPrecision(4)} | ${cell.significant} |`)
    );
  }

  lines.push('', `Links: ${LINKS.imputation_zh} · ${LINKS.mar_zh} · ${LINKS.github}`, '', `_${COMPLIANCE}_`);
  return { data, markdown: lines.join('\n') };
}

export const __testing = { poolRubin, tippingBinary };
