import { z } from 'zod';
import {
  P_ADJUST_METHODS, groupSequentialBoundaries, normalizeMethod, pAdjust
} from '../lib/multipletesting.js';

export const name = 'adjust_multiple_testing_fdr';
export const title = 'Multiple-testing correction and group-sequential alpha spending';

export const description = 'Adjust a vector of p-values with Bonferroni, Holm, Hochberg, Hommel, Šidák, Benjamini-Hochberg or Benjamini-Yekutieli, reproducing R stats::p.adjust() operation order and tie-breaking, or compute two-sided group-sequential efficacy boundaries from Lan-DeMets O\'Brien-Fleming, Pocock or Hwang-Shih-DeCani alpha-spending functions. Returns adjusted p-values with significance flags, or cumulative alpha spent, incremental alpha, Z boundaries and nominal two-sided p boundaries. Research-methodology statistics only, not a medical diagnostic tool or patient-level treatment recommendation.';

export const inputSchema = z.object({
  mode: z.enum(['adjust', 'spending']).default('adjust'),
  p_values: z.array(z.number().gt(0).lt(1)).min(1).max(500).optional(),
  labels: z.array(z.string().min(1).max(120)).max(500).optional(),
  methods: z.array(z.enum(P_ADJUST_METHODS)).min(1).default(P_ADJUST_METHODS),
  alpha: z.number().gt(0).lt(1).default(0.05),
  looks: z.array(z.number().gt(0).lte(1)).min(1).max(20).optional(),
  family: z.enum(['of', 'pocock', 'hsd']).default('of'),
  gamma: z.number().finite().default(-4)
}).strict();

export const LINKS = {
  fdr_zh: 'https://jikeyan.cn/glossary/benjamini-hochberg-fdr/',
  fdr_en: 'https://jikeyan.cn/en/glossary/benjamini-hochberg-fdr/',
  bonferroni_zh: 'https://jikeyan.cn/glossary/bonferroni-correction/',
  bonferroni_en: 'https://jikeyan.cn/en/glossary/bonferroni-correction/',
  interim_zh: 'https://jikeyan.cn/glossary/interim-analysis/',
  interim_en: 'https://jikeyan.cn/en/glossary/interim-analysis/',
  github: 'https://github.com/871922384/clinical-multiple-testing-fdr-cli'
};

export const COMPLIANCE = 'Research-methodology statistics only. This is not a medical diagnostic tool, not a patient-level treatment recommendation, and not a substitute for a qualified statistician or independent data-monitoring committee. Do not include patient identifiers or protected health information.';

export function run(params) {
  const p = inputSchema.parse(params);
  const data = {
    tool: name,
    mode: p.mode,
    alpha: p.alpha,
    compliance: COMPLIANCE,
    links: LINKS
  };
  const lines = ['# Multiple-testing and group-sequential boundaries'];

  if (p.mode === 'adjust') {
    if (!p.p_values) throw new Error('mode "adjust" requires p_values');
    if (p.labels && p.labels.length !== p.p_values.length) {
      throw new Error('labels must have the same length as p_values');
    }
    const labels = p.labels ?? p.p_values.map((_, index) => `H${index + 1}`);
    const methods = [...new Set(p.methods.map(normalizeMethod))];
    const results = methods.map(method => {
      const adjusted = pAdjust(p.p_values, method);
      const rows = adjusted.map((value, index) => ({
        index,
        label: labels[index],
        p: p.p_values[index],
        adjusted_p: value,
        reject: value <= p.alpha
      }));
      return {
        method,
        rows,
        rejected_count: rows.filter(row => row.reject).length
      };
    });

    data.adjustment = {
      n_tests: p.p_values.length,
      labels,
      methods: results,
      r_parity: 'stats::p.adjust() operation order and tie-breaking; sidak via -expm1(n * log1p(-p))'
    };

    lines.push('', `- **Tests**: ${p.p_values.length}`, `- **Alpha**: ${p.alpha}`, '', '| Test | p | ' +
      methods.map(method => `${method} (adj. p)`).join(' | ') + ' |');
    lines.push('| --- | --- | ' + methods.map(() => '---').join(' | ') + ' |');
    p.p_values.forEach((value, index) => {
      lines.push(`| ${labels[index]} | ${value} | ` +
        results.map(result => `${result.rows[index].adjusted_p.toPrecision(6)}${result.rows[index].reject ? ' *' : ''}`).join(' | ') + ' |');
    });
    lines.push('', '_`*` marks adjusted p <= alpha._');
  } else {
    if (!p.looks) throw new Error('mode "spending" requires looks');
    const looks = [...p.looks].sort((a, b) => a - b);
    if (new Set(looks).size !== looks.length) throw new Error('looks must be distinct');
    const table = groupSequentialBoundaries(looks, {
      family: p.family,
      alpha: p.alpha,
      gamma: p.gamma
    });
    data.spending = {
      family: p.family,
      gamma: p.family === 'hsd' ? p.gamma : null,
      alpha: p.alpha,
      looks: table,
      convention: p.family === 'of'
        ? 'Per-side alpha/2 budget: z_(1 - alpha/4) / sqrt(t), integrated with the Armitage-McPherson recursion.'
        : null
    };
    const familyLabel = p.family === 'of'
      ? "Lan-DeMets O'Brien-Fleming (OF)"
      : p.family === 'pocock'
        ? 'Lan-DeMets Pocock'
        : `Hwang-Shih-DeCani (HSD, gamma = ${p.gamma})`;

    lines.push(
      '',
      `- **Family**: ${familyLabel}`,
      `- **Alpha**: ${p.alpha}`,
      '',
      '| Look | Information fraction | Cumulative alpha spent | Incremental alpha | Z boundary | Two-sided p boundary |',
      '| --- | --- | --- | --- | --- | --- |',
      ...table.map(row =>
        `| ${row.information_fraction} | ${row.information_fraction.toFixed(4)} | ${row.alpha_spent_cumulative.toPrecision(6)} | ${row.delta_alpha.toPrecision(6)} | ${row.z_boundary.toFixed(4)} | ${row.p_boundary_two_sided.toPrecision(6)} |`)
    );
  }

  lines.push('', `Links: ${LINKS.fdr_zh} · ${LINKS.bonferroni_zh} · ${LINKS.interim_zh} · ${LINKS.github}`, '', `_${COMPLIANCE}_`);
  return { data, markdown: lines.join('\n') };
}

export const __testing = { pAdjust, groupSequentialBoundaries };
