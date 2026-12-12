import { z } from 'zod';
import {
  RATIO_MEASURES, renderLatex, renderMarkdown, summariseOutcome
} from '../lib/grade.js';

export const name = 'grade_evidence_sof';
export const title = 'GRADE evidence certainty and summary-of-findings engine';

export const description = 'Build a GRADE summary-of-findings (SoF) table with absolute risks and Altman NNT/NNTH intervals. For OR, RR and HR outcomes it converts the effect and its 95% CI into assumed and corresponding risk per 1,000, absolute risk difference and an NNTB/NNTH confidence interval; for MD and SMD it reports the difference directly. Certainty starts at High for randomised trials and Low for observational studies, applies up to five GRADE downgrade domains and three upgrade domains, and renders Markdown or LaTeX. Research-methodology grading only, not a medical diagnostic tool or patient-level treatment recommendation.';

const zDomain = z.number().int().min(0).max(2).default(0);

const zOutcome = z.object({
  name: z.string().min(1).max(160),
  study_design: z.enum(['rct', 'observational']),
  measure: z.enum(['OR', 'RR', 'HR', 'MD', 'SMD']),
  effect: z.number().finite(),
  ci_low: z.number().finite(),
  ci_high: z.number().finite(),
  acr: z.number().gt(0).lt(1).optional()
    .describe('Assumed control risk (baseline risk) in (0, 1). Required for OR, RR and HR.'),
  downgrades: z.object({
    risk_of_bias: zDomain,
    inconsistency: zDomain,
    indirectness: zDomain,
    imprecision: zDomain,
    publication_bias: zDomain
  }).strict().optional(),
  upgrades: z.object({
    large_effect: z.number().int().min(0).max(2).default(0),
    dose_response: z.number().int().min(0).max(1).default(0),
    plausible_confounding: z.number().int().min(0).max(1).default(0)
  }).strict().optional()
}).strict().superRefine((outcome, ctx) => {
  if (!(outcome.ci_low < outcome.ci_high)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${outcome.name}: require ci_low < ci_high` });
  }
  if (RATIO_MEASURES.has(outcome.measure)) {
    if (!(outcome.acr > 0 && outcome.acr < 1)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${outcome.name}: acr is required for ${outcome.measure}` });
    }
    if (!(outcome.effect > 0 && outcome.ci_low > 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${outcome.name}: ratio effects and their lower bound must be > 0` });
    }
  } else if (!(outcome.ci_low <= outcome.effect && outcome.effect <= outcome.ci_high)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${outcome.name}: effect must lie inside the confidence interval` });
  }
});

export const inputSchema = z.object({
  outcomes: z.array(zOutcome).min(1).max(20),
  format: z.enum(['markdown', 'latex', 'both']).default('markdown')
}).strict();

export const LINKS = {
  grade_stats_zh: 'https://jikeyan.cn/stats/grade-evidence-certainty/',
  grade_stats_en: 'https://jikeyan.cn/en/stats/grade-evidence-certainty/',
  nnt_stats_zh: 'https://jikeyan.cn/stats/nnt-arr-clinical-significance/',
  nnt_tool_zh: 'https://jikeyan.cn/tools/nnt-arr-calculator/',
  nnt_tool_en: 'https://jikeyan.cn/en/tools/nnt-arr-calculator/',
  glossary: 'https://jikeyan.cn/glossary/grade-certainty/',
  github: 'https://github.com/871922384/clinical-evidence-grading-grade-cli'
};

export const COMPLIANCE = 'Research-methodology evidence grading only. This is not a medical diagnostic tool, not a patient-level treatment recommendation, and not a substitute for a qualified systematic-review team or GRADE methodologist. Do not include patient identifiers or protected health information.';

export function run(params) {
  const p = inputSchema.parse(params);
  const outcomes = p.outcomes.map(summariseOutcome);

  const certaintyCounts = outcomes.reduce((acc, row) => {
    acc[row.certainty.level] = (acc[row.certainty.level] ?? 0) + 1;
    return acc;
  }, {});

  const markdownBase = renderMarkdown(outcomes);
  const latex = p.format === 'markdown' ? null : renderLatex(outcomes);

  const data = {
    tool: name,
    format: p.format,
    outcome_count: outcomes.length,
    outcomes,
    certainty_counts: certaintyCounts,
    markdown: markdownBase,
    latex,
    compliance: COMPLIANCE,
    links: LINKS
  };

  const markdown = latex
    ? [markdownBase, '', '## LaTeX', '', '```latex', latex, '```', '', `Links: ${LINKS.grade_stats_zh} · ${LINKS.github}`].join('\n')
    : [markdownBase, '', `Links: ${LINKS.grade_stats_zh} · ${LINKS.nnt_tool_zh} · ${LINKS.github}`].join('\n');

  return { data, markdown };
}

export const __testing = { summariseOutcome };
