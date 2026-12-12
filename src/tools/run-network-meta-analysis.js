import { z } from 'zod';
import { buildNetwork, fitNetwork, leagueTable, nodeSplit } from '../lib/networkmeta.js';

export const name = 'run_network_meta_analysis';
export const title = 'Network meta-analysis (Rücker 2012 graph theory)';
export const description = 'Pure-mathematical frequentist network meta-analysis for research methodology, following the graph-theoretical electrical-network formulation of Rücker (2012): contrast-level data for two-arm and multi-arm trials, exact Moore-Penrose pseudoinverse down-weighting of multi-arm studies, connectivity validation, common-effect and generalised DerSimonian-Laird random-effects fitting (tau-squared, Q_total = Q_within + Q_between, I-squared), every treatment versus the reference with 95% confidence intervals, a full all-pairs league table (Markdown and matrix), Rücker & Schwarzer (2015) P-score ranking whose scores sum exactly to K/2, and back-calculation node-splitting for closed loops. Research-methodology systematic-review statistics only; it is not a medical diagnostic or drug-recommendation tool.';

const contrast = z.object({
  study: z.string().min(1).max(120).describe('Study label; repeat it for every row of a multi-arm trial.'),
  treat1: z.string().min(1).max(80).describe('First treatment; effect is treat1 versus treat2.'),
  treat2: z.string().min(1).max(80).describe('Second treatment.'),
  effect: z.number().finite()
    .describe('Contrast on the analysis (log) scale: log OR, log RR or log HR.'),
  se: z.number().finite().gt(0).describe('Standard error of the log-scale contrast (> 0).')
}).strict();

export const inputSchema = z.object({
  contrasts: z.array(contrast).min(1).max(500)
    .describe('Pairwise contrasts. A k-arm study must list all k(k-1)/2 pairwise rows so the multi-arm pseudoinverse adjustment stays exact.'),
  reference: z.string().min(1).max(80).optional()
    .describe('Reference treatment for the relative-effect table; defaults to "Placebo" when present, otherwise the lexicographically first treatment.'),
  model: z.enum(['re', 'fe']).default('re')
    .describe('re = generalised DerSimonian-Laird random effects (default); fe = common-effect inverse variance.'),
  small_values: z.enum(['good', 'bad']).default('good')
    .describe('Whether smaller outcome values are better for the P-score direction (default good).'),
  exp_scale: z.boolean().default(false)
    .describe('When true, also report exponentiated OR / RR / HR effects and confidence limits.')
}).strict();

export const LINKS = {
  glossary_zh: 'https://jikeyan.cn/glossary/network-meta-analysis/',
  glossary_en: 'https://global.jikeyan.cn/en/glossary/network-meta-analysis/',
  tool_zh: 'https://jikeyan.cn/tools/forest-plot-builder/',
  tool_en: 'https://global.jikeyan.cn/en/tools/forest-plot-builder/',
  phrases_zh: 'https://jikeyan.cn/phrases/meta-analysis-prisma-heterogeneity/',
  phrases_en: 'https://global.jikeyan.cn/en/phrases/meta-analysis-prisma-heterogeneity/',
  github: 'https://github.com/871922384/clinical-network-meta-analysis-cli'
};

export const COMPLIANCE = '仅用于系统综述方法学统计，不构成医疗诊断或药物推荐。Research-methodology systematic-review statistics only; this is not a medical diagnostic tool, not a drug or treatment recommendation, and must not guide patient-level care.';

const round = (value, digits = 12) => (value === null || value === undefined
  ? null
  : Number(value.toPrecision(digits)));

function packEstimate(estimate, expScale) {
  const packed = {
    log_effect: round(estimate.effect),
    se: round(estimate.se),
    log_ci_low: round(estimate.low),
    log_ci_high: round(estimate.high)
  };
  if (expScale) {
    packed.effect_exp = round(Math.exp(estimate.effect));
    packed.ci_low_exp = round(Math.exp(estimate.low));
    packed.ci_high_exp = round(Math.exp(estimate.high));
  }
  return packed;
}

export function run(params) {
  const p = inputSchema.parse(params);
  const net = buildNetwork(p.contrasts, p.reference);
  const fit = fitNetwork(net, { model: p.model, smallValues: p.small_values });

  const referenceEstimates = net.treatments
    .filter(t => t !== net.reference)
    .map(treatment => ({
      treatment,
      reference: net.reference,
      ...packEstimate(fit.estimate(treatment, net.reference), p.exp_scale)
    }));

  const league = leagueTable(fit, { showDirect: true });
  const matrix = league.matrix.map(row => row.map(cell => {
    if (cell.kind === 'name') return cell;
    if (cell.kind === 'empty') return cell;
    return { ...cell, ...packEstimate(cell, p.exp_scale) };
  }));

  const ranking = Object.entries(fit.pscores)
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
    .map(([treatment, pScore], i) => ({ rank: i + 1, treatment, p_score: round(pScore) }));
  const pScoreSum = Object.values(fit.pscores).reduce((a, b) => a + b, 0);

  const split = nodeSplit(net, p.model).map(row => ({
    treat1: row.treat1,
    treat2: row.treat2,
    studies: row.studies,
    direct: round(row.direct),
    se_direct: round(row.seDirect),
    indirect: round(row.indirect),
    se_indirect: round(row.seIndirect),
    diff: round(row.diff),
    se_diff: round(row.seDiff),
    z: round(row.z),
    p_value: round(row.p)
  }));

  const data = {
    tool: name,
    model: p.model,
    small_values: p.small_values,
    exp_scale: p.exp_scale,
    network: {
      treatments: net.treatments,
      reference: net.reference,
      studies: net.blocks.length,
      comparisons: net.blocks.reduce((sum, b) => sum + b.contrasts.length, 0),
      edges: net.edgeStudies.size,
      multi_arm_studies: net.multiArmStudies,
      designs: [...new Set(net.blocks.map(b => b.design))].sort()
    },
    heterogeneity: {
      tau2: round(fit.tau2),
      tau2_method: 'generalised DerSimonian-Laird (multi-arm corrected)',
      Q_total: round(fit.Q),
      df_total: fit.df,
      p_total: round(fit.pQ),
      I2_total_percent: round(100 * fit.I2),
      Q_within: round(fit.QWithin),
      df_within: fit.dfWithin,
      p_within: round(fit.pWithin),
      I2_within_percent: round(100 * fit.I2Within),
      Q_between: round(fit.QBetween),
      df_between: fit.dfBetween,
      p_between: round(fit.pBetween),
      I2_between_percent: round(100 * fit.I2Between),
      identity: 'Q_total = Q_within + Q_between'
    },
    estimates_vs_reference: referenceEstimates,
    league_table: {
      orientation: 'lower triangle = network estimate; upper triangle = direct estimate; analysis (log) scale',
      markdown: league.markdown,
      matrix
    },
    p_scores: {
      method: 'Rücker & Schwarzer (2015) P-score',
      direction: p.small_values === 'good' ? 'smaller values are better' : 'larger values are better',
      scores: Object.fromEntries(Object.entries(fit.pscores).map(([k, v]) => [k, round(v)])),
      ranking,
      sum: round(pScoreSum),
      expected_sum: round(net.K / 2),
      sum_ok: Math.abs(pScoreSum - net.K / 2) < 1e-9
    },
    node_splitting: split.length
      ? { available: true, method: 'netmeta SIDE back-calculation', rows: split }
      : {
        available: false,
        reason: 'No edge has both direct and indirect evidence (the network has no closed loop), so local inconsistency cannot be estimated.'
      },
    compliance: COMPLIANCE,
    links: LINKS
  };

  const md = [
    `# Network meta-analysis (${p.model === 're' ? 'random effects' : 'common effect'})`,
    '',
    `- **Network**: ${net.blocks.length} studies, ${net.K} treatments, ${net.edgeStudies.size} edges${net.multiArmStudies.length ? `, multi-arm: ${net.multiArmStudies.join(', ')}` : ''}`,
    `- **Reference**: ${net.reference}`,
    `- **Heterogeneity**: tau² = ${fit.tau2.toPrecision(6)}, Q_total = ${fit.Q.toPrecision(6)} (df = ${fit.df}), I² = ${(100 * fit.I2).toFixed(1)}%; Q_within = ${fit.QWithin.toPrecision(6)} + Q_between = ${fit.QBetween.toPrecision(6)}`,
    '',
    '| Treatment | vs reference (log scale) | 95% CI | P-score |',
    '| --- | --- | --- | --- |',
    ...referenceEstimates.map(row => `| ${row.treatment} | ${row.log_effect.toPrecision(5)} | ${row.log_ci_low.toPrecision(5)}–${row.log_ci_high.toPrecision(5)} | ${fit.pscores[row.treatment].toFixed(4)} |`),
    '',
    '## League table',
    '',
    league.markdown,
    '',
    `P-score sum = ${pScoreSum.toFixed(6)} (expected ${(net.K / 2).toFixed(6)}).`,
    ...(split.length ? ['', `Node-splitting: ${split.length} edge(s) with direct and indirect evidence; see structured output for z and p.`] : []),
    '',
    `Links: ${LINKS.glossary_zh} · ${LINKS.glossary_en} · ${LINKS.github}`,
    '',
    `_${COMPLIANCE}_`
  ];

  return { data, markdown: md.join('\n') };
}

export const __testing = { packEstimate };
