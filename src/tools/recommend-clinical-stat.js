import { z } from 'zod';
import { loadDecisionTree } from '../lib/data.js';

export const name = 'recommend_clinical_stat';
export const title = 'Clinical biostatistics method recommender';
export const description = 'Select an appropriate statistical test for a clinical research question. Covers continuous, binary, survival (time-to-event), ordinal and count outcomes; 1, 2 or 3+ groups; independent or paired/repeated designs; normal vs non-normal distributions; and the need for covariate / confounding control. Returns the primary test, a nonparametric or robust alternative, effect size measures, assumptions, and reproducible R and Python code snippets. Educational decision support only, not a diagnostic tool.';

export const inputSchema = z.object({
  outcome_type: z.enum(['continuous', 'binary', 'survival', 'ordinal', 'count'])
    .describe('Type of outcome/endpoint: continuous (e.g. blood pressure), binary (e.g. response yes/no), survival (time-to-event with censoring), ordinal (ordered categories) or count (events per person-time).'),
  groups: z.union([z.literal(1), z.literal(2), z.literal(3)])
    .describe('Number of comparison groups: 1 (single sample), 2, or 3 for three-or-more groups / repeated timepoints.'),
  design: z.enum(['independent', 'paired']).default('independent')
    .describe('independent = separate participants per group; paired = matched, crossover or repeated measurements on the same subject.'),
  distribution: z.enum(['normal', 'non_normal', 'unknown']).default('unknown')
    .describe('Distribution of the outcome (or of within-pair differences for paired designs). Use unknown when not assessed; a robust fallback is then recommended.'),
  covariates: z.boolean().default(false)
    .describe('Whether adjustment for prespecified covariates / confounder control is required (e.g. age, baseline value, centre, propensity or regression adjustment).')
}).strict();

/** Resolve the first rule whose `when` conditions all match (absent keys are wildcards). */
export function matchRule(rules, input) {
  return rules.find(rule => Object.entries(rule.when).every(([key, value]) => input[key] === value)) ?? null;
}

export function run(params) {
  const tree = loadDecisionTree();
  const rule = matchRule(tree.rules, params);
  if (!rule) throw new Error('No decision rule matched the supplied inputs');

  const data = {
    tool: name,
    inputs: { ...params },
    decision_path: Object.entries(rule.when),
    matched_rule_id: rule.id,
    primary_test: rule.primary_test,
    nonparametric_alternative: rule.nonparametric_alternative,
    effect_size: rule.effect_size,
    assumptions: rule.assumptions,
    r_code: rule.r_code,
    python_code: rule.python_code,
    notes: rule.notes,
    decision_tree: { name: tree.name, version: tree.version, rule_count: tree.rule_count, license: tree.license },
    links: {
      tools_cn: 'https://jikeyan.cn/tools/',
      tools_en: 'https://global.jikeyan.cn/en/tools/'
    },
    compliance: tree.citation_note
  };

  const markdown = [
    `# Clinical statistics recommendation`,
    '',
    `- **Scenario**: ${params.outcome_type} outcome, ${params.groups === 3 ? '3+ groups' : `${params.groups} group(s)`}, ${params.design}, ${params.distribution} distribution, covariate adjustment ${params.covariates ? 'required' : 'not required'}.`,
    `- **Primary test**: ${rule.primary_test}`,
    `- **Nonparametric / robust alternative**: ${rule.nonparametric_alternative}`,
    `- **Effect size**: ${rule.effect_size}`,
    `- **Rule**: ${rule.id} (v${tree.version} decision tree)`,
    '',
    '**Key assumptions**: ' + rule.assumptions.map(a => `\n- ${a}`).join(''),
    '',
    `**R**: \`${rule.r_code}\``,
    '',
    `**Python**: \`${rule.python_code}\``,
    '',
    `Note: ${rule.notes}`,
    '',
    `Tools: ${data.links.tools_cn} · ${data.links.tools_en}`,
    '',
    `_${tree.citation_note}_`
  ].join('\n');

  return { data, markdown };
}
