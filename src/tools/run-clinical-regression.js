import { z } from 'zod';
import { roundDeep } from '../lib/clinicalstats.js';
import { studentTQuantile } from '../lib/biostats.js';
import {
  buildDesign,
  logisticFit,
  modifiedPoissonFit,
  numericVector,
  olsFit,
  varianceInflation
} from '../lib/clinicalmodels.js';

export const name = 'run_clinical_regression';
export const title = 'Clinical Table 2 regression: OLS, logistic and modified Poisson';

export const description = 'Fit publication-grade clinical regression models and render a reviewer-ready Table 2. OLS reports univariate and multivariable beta coefficients with classical standard errors, 95% confidence intervals, t statistics, p-values, R-squared, adjusted R-squared, the overall F test and variance inflation factors. Logistic regression uses iteratively reweighted least squares and reports odds ratios with 95% confidence intervals, Wald z and p, AIC, the likelihood-ratio test, Nagelkerke R-squared and the rank-based AUC. Modified Poisson regression follows Zou (2004) with a log link and HC1 sandwich standard errors to report risk ratios. Output is Markdown, LaTeX booktabs or both, with a machine-readable JSON block. Research-methodology statistical modelling only; it is not medical diagnosis, treatment advice or a place to store real patient PHI.';

const cell = z.union([z.number(), z.string(), z.boolean(), z.null()]);

export const inputSchema = z.object({
  model: z.enum(['ols', 'logistic', 'modified_poisson'])
    .describe('Regression family: "ols" for a continuous outcome, "logistic" for a binary outcome (odds ratios), or "modified_poisson" for a binary outcome with Zou (2004) robust risk ratios.'),
  rows: z.array(z.record(cell)).min(3).max(20000)
    .describe('Observations, one object per participant, each carrying the outcome and every predictor as numeric values.'),
  outcome: z.string().min(1).max(80)
    .describe('Name of the outcome column. Logistic and modified Poisson models require it to be coded 0/1.'),
  predictors: z.array(z.string().min(1).max(80)).min(1).max(20)
    .describe('Predictor column names. Every predictor enters the multivariable model; each is also fitted alone in the univariate table.'),
  format: z.enum(['markdown', 'latex', 'both']).default('markdown')
    .describe('Rendered output: GitHub-flavoured Markdown, LaTeX booktabs, or both.')
}).strict();

export const LINKS = {
  regression_zh: 'https://jikeyan.cn/en/stats/linear-regression/',
  regression_en: 'https://global.jikeyan.cn/en/stats/linear-regression/',
  logistic_zh: 'https://jikeyan.cn/en/stats/logistic-regression/',
  logistic_en: 'https://global.jikeyan.cn/en/stats/logistic-regression/',
  poisson_zh: 'https://jikeyan.cn/en/glossary/poisson-regression/',
  poisson_en: 'https://global.jikeyan.cn/en/glossary/poisson-regression/',
  odds_ratio_zh: 'https://jikeyan.cn/en/tools/odds-ratio-calculator/',
  odds_ratio_en: 'https://global.jikeyan.cn/en/tools/odds-ratio-calculator/',
  tools_zh: 'https://jikeyan.cn/tools/',
  tools_en: 'https://global.jikeyan.cn/en/tools/',
  github: 'https://github.com/871922384/clinical-regression-models-cli'
};

export const COMPLIANCE = '仅用于科研统计建模与 Table 2 排版，不构成医疗诊断、治疗建议、临床用药决策或真实患者 PHI 存储。Research-methodology statistical modelling only; it is not medical diagnosis, treatment advice, a patient-level clinical decision or a place to store real patient PHI.';

const fmt = (value, digits = 3) => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a');
const fmtP = p => (!Number.isFinite(p) ? 'n/a' : p < 0.001 ? '<0.001' : p.toFixed(3));
const escapeLatex = text => String(text).replace(/[\\&%$#_{}~^]/g, ch => ({
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', '$': '\\$',
  '#': '\\#', '_': '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}'
}[ch]));

function termTable(fit, predictors, kind) {
  const zCrit = 1.959963984540054;
  const tCrit = kind === 'ols' ? studentTQuantile(0.975, fit.df_residual) : null;
  return predictors.map((variable, index) => {
    const j = index + 1;
    const beta = fit.beta[j];
    const se = fit.se[j];
    if (kind === 'ols') {
      return {
        variable,
        beta,
        se,
        ci_low: beta - tCrit * se,
        ci_high: beta + tCrit * se,
        statistic: fit.t[j],
        statistic_name: 't',
        p_value: fit.p_value[j],
        effect_measure: 'beta',
        effect: beta,
        effect_ci_low: beta - tCrit * se,
        effect_ci_high: beta + tCrit * se
      };
    }
    const effect = Math.exp(beta);
    return {
      variable,
      beta,
      se,
      ci_low: Math.exp(beta - zCrit * se),
      ci_high: Math.exp(beta + zCrit * se),
      statistic: fit.z[j],
      statistic_name: 'Wald z',
      p_value: fit.p_value[j],
      effect_measure: kind === 'logistic' ? 'OR' : 'RR',
      effect,
      effect_ci_low: Math.exp(beta - zCrit * se),
      effect_ci_high: Math.exp(beta + zCrit * se)
    };
  });
}

function modelFit(fit, kind, vif) {
  if (kind === 'ols') {
    return {
      r_squared: fit.r2,
      adjusted_r_squared: fit.adj_r2,
      f_statistic: fit.f,
      df1: fit.df_model,
      df2: fit.df_residual,
      p_value_f: fit.p_f,
      residual_standard_error: Math.sqrt(fit.sigma2),
      vif
    };
  }
  if (kind === 'logistic') {
    return {
      aic: fit.aic,
      log_likelihood: fit.logLik,
      lr_chi_square: fit.lr,
      lr_df: fit.lr_df,
      lr_p_value: fit.p_lr,
      nagelkerke_r_squared: fit.nagelkerke_r2,
      auc: fit.auc,
      events: fit.events
    };
  }
  return {
    quasi_aic: fit.aic,
    log_likelihood: fit.logLik,
    robust_se: 'HC1 sandwich',
    events: fit.events
  };
}

function tableMarkdown(kind, univariate, multivariate, fitStats) {
  const header = kind === 'ols'
    ? '| Variable | β (95% CI) | t | p |'
    : `| Variable | ${kind === 'logistic' ? 'OR' : 'RR'} (95% CI) | Wald z | p |`;
  const sep = '| --- | --- | --- | --- |';
  const row = term => (kind === 'ols'
    ? `| ${term.variable} | ${fmt(term.beta)} (${fmt(term.ci_low)}, ${fmt(term.ci_high)}) | ${fmt(term.statistic, 2)} | ${fmtP(term.p_value)} |`
    : `| ${term.variable} | ${fmt(term.effect)} (${fmt(term.effect_ci_low)}, ${fmt(term.effect_ci_high)}) | ${fmt(term.statistic, 2)} | ${fmtP(term.p_value)} |`);
  const lines = [
    `# Table 2. ${kind === 'ols' ? 'Linear' : kind === 'logistic' ? 'Logistic' : 'Modified Poisson'} regression`,
    '',
    '## Univariate models',
    '',
    header, sep, ...univariate.map(row),
    '',
    '## Multivariable model',
    '',
    header, sep, ...multivariate.map(row),
    ''
  ];
  if (kind === 'ols') {
    lines.push(`R² = ${fmt(fitStats.r_squared, 4)}; adjusted R² = ${fmt(fitStats.adjusted_r_squared, 4)}; F(${fitStats.df1}, ${fitStats.df2}) = ${fmt(fitStats.f_statistic, 3)}, p = ${fmtP(fitStats.p_value_f)}.`);
    lines.push(`VIF: ${fitStats.vif.map(v => `${v.variable} ${fmt(v.vif, 2)}`).join(', ')}.`);
  } else if (kind === 'logistic') {
    lines.push(`AIC = ${fmt(fitStats.aic, 2)}; likelihood-ratio χ²(${fitStats.lr_df}) = ${fmt(fitStats.lr_chi_square, 3)}, p = ${fmtP(fitStats.lr_p_value)}; Nagelkerke R² = ${fmt(fitStats.nagelkerke_r_squared, 4)}; AUC = ${fmt(fitStats.auc, 4)}.`);
  } else {
    lines.push(`Quasi-AIC = ${fmt(fitStats.quasi_aic, 2)}; HC1 sandwich standard errors; events = ${fitStats.events}.`);
  }
  return lines.join('\n');
}

function tableLatex(kind, univariate, multivariate) {
  const effectHeader = kind === 'ols' ? '$\\beta$ (95\\% CI)' : `${kind === 'logistic' ? 'OR' : 'RR'} (95\\% CI)`;
  const statHeader = kind === 'ols' ? '$t$' : 'Wald $z$';
  const body = terms => terms.map(term => {
    const effect = kind === 'ols'
      ? `${fmt(term.beta)} (${fmt(term.ci_low)}, ${fmt(term.ci_high)})`
      : `${fmt(term.effect)} (${fmt(term.effect_ci_low)}, ${fmt(term.effect_ci_high)})`;
    return `${escapeLatex(term.variable)} & ${effect} & ${fmt(term.statistic, 2)} & ${fmtP(term.p_value)} \\\\`;
  }).join('\n');
  return [
    '\\begin{table}[htbp]',
    '\\centering',
    `\\caption{${kind === 'ols' ? 'Linear' : kind === 'logistic' ? 'Logistic' : 'Modified Poisson'} regression (Table 2)}`,
    '\\begin{tabular}{lccc}',
    '\\toprule',
    `Variable & ${effectHeader} & ${statHeader} & $p$ \\\\`,
    '\\midrule',
    '\\multicolumn{4}{l}{\\textit{Univariate models}} \\\\',
    body(univariate),
    '\\midrule',
    '\\multicolumn{4}{l}{\\textit{Multivariable model}} \\\\',
    body(multivariate),
    '\\bottomrule',
    '\\end{tabular}',
    '\\end{table}'
  ].join('\n');
}

export function run(params) {
  const p = inputSchema.parse(params);
  const { rows, outcome, predictors, model, format } = p;
  if (new Set(predictors).size !== predictors.length) throw new Error('predictor names must be unique');
  if (predictors.includes(outcome)) throw new Error('outcome must not also be a predictor');
  const binary = model !== 'ols';
  const y = numericVector(rows, outcome, { binary });
  const X = buildDesign(rows, predictors);
  const n = rows.length;
  if (n <= predictors.length + 1) {
    throw new Error(`Not enough observations for ${predictors.length} predictors (n=${n}); at least ${predictors.length + 2} are required`);
  }

  const univariate = [];
  for (const variable of predictors) {
    const design = buildDesign(rows, [variable]);
    const fit = model === 'ols' ? olsFit(design, y) : model === 'logistic' ? logisticFit(design, y) : modifiedPoissonFit(design, y);
    const term = termTable(fit, [variable], model)[0];
    if (model === 'ols') {
      term.model_r_squared = fit.r2;
      term.model_adjusted_r_squared = fit.adj_r2;
      term.model_p_value_f = fit.p_f;
    }
    univariate.push(term);
  }

  const fit = model === 'ols' ? olsFit(X, y) : model === 'logistic' ? logisticFit(X, y) : modifiedPoissonFit(X, y);
  const multivariate = termTable(fit, predictors, model);
  let vif = [];
  if (model === 'ols' && predictors.length > 1) {
    vif = varianceInflation(X, predictors).map(entry => ({
      variable: entry.variable,
      vif: entry.vif
    }));
  }
  const fitStats = modelFit(fit, model, vif);
  const markdown = tableMarkdown(model, univariate, multivariate, fitStats);
  const latex = tableLatex(model, univariate, multivariate);

  const data = {
    model,
    outcome,
    predictors,
    n,
    effect_measure: model === 'ols' ? 'beta' : model === 'logistic' ? 'OR' : 'RR',
    univariate,
    multivariable: {
      terms: multivariate,
      fit: fitStats
    },
    notes: [
      'Univariate models contain one predictor plus an intercept; the multivariable model contains every predictor.',
      model === 'ols'
        ? 'Classical homoskedastic standard errors; check residual diagnostics before reporting.'
        : model === 'logistic'
          ? 'Wald z and likelihood-ratio tests are reported; AUC is rank-based and handles ties with average ranks.'
          : 'HC1 sandwich standard errors follow Zou (2004); risk ratios are exponentiated log-link coefficients.'
    ],
    compliance: COMPLIANCE,
    links: LINKS
  };
  if (format !== 'latex') data.markdown = markdown;
  if (format !== 'markdown') data.latex = latex;
  return { data: roundDeep(data), markdown: `# Table 2 — ${model} regression\n\n${markdown}` };
}
