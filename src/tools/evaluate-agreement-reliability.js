import { z } from 'zod';
import { roundDeep } from '../lib/clinicalstats.js';
import {
  agreementBlandAltman,
  agreementCronbach,
  agreementIcc,
  agreementKappa
} from '../lib/agreement.js';

export const name = 'evaluate_agreement_reliability';
export const title = 'Agreement and reliability: kappa, AC1, ICC, Bland-Altman, Cronbach';

export const description = 'Evaluate inter-rater agreement and scale reliability with four validated methods. Cohen kappa supports no, linear or quadratic weights and also reports Gwet AC1, which is more stable when one category dominates. The ICC method returns all six Shrout-Fleiss forms ICC(1,1), ICC(1,k), ICC(2,1), ICC(2,k), ICC(3,1) and ICC(3,k) with the two-way ANOVA mean squares, F test, p-value and jackknife 95% confidence intervals. Bland-Altman analysis reports bias, 95% limits of agreement with confidence intervals, proportional bias from a regression of differences on means, and Lin concordance correlation. Cronbach alpha reports the Feldt confidence interval and alpha-if-item-deleted. Research-methodology measurement evaluation only; it is not a diagnostic instrument, does not provide clinical advice and must not receive real patient identifiers or PHI.';

const rating = z.union([z.number(), z.string()]);

export const inputSchema = z.object({
  method: z.enum(['kappa', 'icc', 'bland_altman', 'cronbach'])
    .describe('Agreement or reliability method to run.'),
  rater1: z.array(rating).min(2).max(5000).optional()
    .describe('kappa: first rater ratings, paired element-wise with rater2.'),
  rater2: z.array(rating).min(2).max(5000).optional()
    .describe('kappa: second rater ratings, same length as rater1.'),
  weights: z.enum(['none', 'linear', 'quadratic']).default('none')
    .describe('kappa: disagreement weights for ordinal categories (default none).'),
  ratings: z.array(z.array(z.number())).min(2).max(2000).optional()
    .describe('icc: n x k matrix of ratings, one row per subject and one column per rater.'),
  method1: z.array(z.number()).min(3).max(20000).optional()
    .describe('bland_altman: measurements from the first method.'),
  method2: z.array(z.number()).min(3).max(20000).optional()
    .describe('bland_altman: measurements from the second method, paired element-wise with method1.'),
  items: z.array(z.array(z.number())).min(2).max(2000).optional()
    .describe('cronbach: n x k matrix of item scores, one row per subject and one column per item.')
}).strict();

export const LINKS = {
  kappa_zh: 'https://jikeyan.cn/en/stats/cohens-kappa-icc/',
  kappa_en: 'https://global.jikeyan.cn/en/stats/cohens-kappa-icc/',
  bland_zh: 'https://jikeyan.cn/en/stats/bland-altman-agreement/',
  bland_en: 'https://global.jikeyan.cn/en/stats/bland-altman-agreement/',
  cronbach_zh: 'https://jikeyan.cn/en/stats/cronbachs-alpha-reliability/',
  cronbach_en: 'https://global.jikeyan.cn/en/stats/cronbachs-alpha-reliability/',
  kappa_glossary_zh: 'https://jikeyan.cn/en/glossary/kappa-statistic/',
  kappa_glossary_en: 'https://global.jikeyan.cn/en/glossary/kappa-statistic/',
  tools_zh: 'https://jikeyan.cn/tools/',
  tools_en: 'https://global.jikeyan.cn/en/tools/',
  github: 'https://github.com/871922384/clinical-agreement-reliability-cli'
};

export const COMPLIANCE = '仅用于科研测量学与一致性/信度评估，不构成医疗诊断、治疗建议或临床决策工具，也不得输入真实患者身份标识或 PHI。Research-methodology measurement evaluation only; it is not a diagnostic instrument, medical advice or a patient-level clinical decision tool and must not receive real patient identifiers or PHI.';

const f = (value, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a');
const pct = value => (Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : 'n/a');

function kappaMarkdown(r) {
  return [
    '# Agreement analysis — Cohen kappa and Gwet AC1',
    '',
    `- Paired ratings: **${r.n}**`,
    `- Categories: ${r.categories.join(', ')} (k = ${r.category_count})`,
    `- Weights: **${r.weights}**`,
    '',
    '| Statistic | Estimate | SE | 95% CI |',
    '| --- | ---: | ---: | --- |',
    `| Cohen kappa | ${f(r.kappa)} | ${f(r.kappa_se)} | ${f(r.kappa_ci_low)}, ${f(r.kappa_ci_high)} |`,
    `| Gwet AC1 | ${f(r.ac1)} | ${f(r.ac1_se)} | ${f(r.ac1_ci_low)}, ${f(r.ac1_ci_high)} |`,
    `| Percent agreement | ${pct(r.percent_agreement)} | — | — |`,
    '',
    `Observed weighted agreement = ${f(r.observed_agreement, 4)}; expected = ${f(r.expected_agreement, 4)}.`,
    `Interpretation: **${r.interpretation}** agreement.`,
    ''
  ].join('\n');
}

function iccMarkdown(r) {
  return [
    '# Reliability analysis — intraclass correlation',
    '',
    `- Subjects: **${r.n}**; raters: **${r.k}**`,
    `- Two-way ANOVA: BMS = ${f(r.bms, 3)}, JMS = ${f(r.jms, 3)}, EMS = ${f(r.ems, 3)}`,
    `- F(${r.df1}, ${r.df2}) = ${f(r.f, 3)}, p = ${r.p_value < 0.001 ? '<0.001' : f(r.p_value)}`,
    '',
    '| Form | ICC | SE | 95% CI |',
    '| --- | ---: | ---: | --- |',
    ...r.forms.map(row => `| ${row.form} | ${f(row.icc)} | ${f(row.se)} | ${f(row.ci_low)}, ${f(row.ci_high)} |`),
    '',
    `Confidence intervals: ${r.ci_method}. Interpretation of ICC(2,1): **${r.interpretation}**.`,
    ''
  ].join('\n');
}

function blandMarkdown(r) {
  return [
    '# Agreement analysis — Bland-Altman',
    '',
    `- Paired measurements: **${r.n}**`,
    `- Bias: **${f(r.bias)}** (95% CI ${f(r.bias_ci_low)}, ${f(r.bias_ci_high)})`,
    `- SD of differences: ${f(r.sd_diff)}`,
    `- Limits of agreement: **${f(r.loa_low)} to ${f(r.loa_high)}**`,
    `- LoA 95% CI: lower ${f(r.loa_low_ci_low)}, ${f(r.loa_low_ci_high)}; upper ${f(r.loa_high_ci_low)}, ${f(r.loa_high_ci_high)}`,
    `- Proportional bias slope: ${f(r.proportional_bias.slope, 4)} (t = ${f(r.proportional_bias.t, 2)}, p = ${r.proportional_bias.p_value < 0.001 ? '<0.001' : f(r.proportional_bias.p_value)})`,
    `- Lin's CCC: **${f(r.ccc, 4)}**; Pearson r = ${f(r.pearson_r, 4)}`,
    '',
    `Interpretation: ${r.interpretation}.`,
    ''
  ].join('\n');
}

function cronbachMarkdown(r) {
  return [
    '# Reliability analysis — Cronbach alpha',
    '',
    `- Subjects: **${r.n}**; items: **${r.k}**`,
    `- Cronbach alpha: **${f(r.alpha, 4)}** (95% CI ${f(r.ci_low, 4)}, ${f(r.ci_high, 4)}; ${r.ci_method})`,
    `- Interpretation: **${r.interpretation}**`,
    '',
    '| Item | Alpha if deleted |',
    '| --- | ---: |',
    ...r.alpha_if_deleted.map(row => `| ${row.item} | ${f(row.alpha, 4)} |`),
    ''
  ].join('\n');
}

export function run(params) {
  const p = inputSchema.parse(params);
  let result;
  let markdown;
  if (p.method === 'kappa') {
    if (!p.rater1 || !p.rater2) throw new Error('kappa requires rater1 and rater2 arrays');
    if (p.rater1.length !== p.rater2.length) throw new Error('rater1 and rater2 must have the same length');
    result = agreementKappa(p.rater1, p.rater2, p.weights);
    markdown = kappaMarkdown(result);
  } else if (p.method === 'icc') {
    if (!p.ratings) throw new Error('icc requires a ratings matrix');
    result = agreementIcc(p.ratings);
    markdown = iccMarkdown(result);
  } else if (p.method === 'bland_altman') {
    if (!p.method1 || !p.method2) throw new Error('bland_altman requires method1 and method2 arrays');
    result = agreementBlandAltman(p.method1, p.method2);
    markdown = blandMarkdown(result);
  } else {
    if (!p.items) throw new Error('cronbach requires an items matrix');
    result = agreementCronbach(p.items);
    markdown = cronbachMarkdown(result);
  }
  const data = { ...result, compliance: COMPLIANCE, links: LINKS };
  return { data: roundDeep(data), markdown };
}
