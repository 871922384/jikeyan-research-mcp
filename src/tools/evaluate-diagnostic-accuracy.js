import { z } from 'zod';
import { inverseNormalCdf } from '../lib/stats.js';
import {
  clopperPearsonInterval, wilsonInterval
} from '../lib/biostats.js';

export const name = 'evaluate_diagnostic_accuracy';
export const title = 'Diagnostic test accuracy and decision-curve calculator';
export const description = 'Pure-mathematical diagnostic accuracy engine for research methodology: sensitivity, specificity, PPV, NPV, accuracy, F1, Youden J and Cohen kappa, each with Wilson and Clopper-Pearson exact 95% confidence intervals; likelihood ratios LR+ and LR- with Simel 1991 delta-method CIs; and the diagnostic odds ratio with a Woolf CI and Haldane +0.5 zero-cell correction. Optionally recalibrates PPV/NPV to a supplied prevalence and computes decision-curve analysis (net benefit versus treat-all and treat-none) at user-defined thresholds. Research-methodology evaluation only; it is not a medical diagnostic tool and does not constitute a diagnosis or screening decision.';

const count = z.number().int().min(0);

export const inputSchema = z.object({
  tp: count.describe('True positives (test positive, reference standard positive).'),
  fp: count.describe('False positives (test positive, reference standard negative).'),
  fn: count.describe('False negatives (test negative, reference standard positive).'),
  tn: count.describe('True negatives (test negative, reference standard negative).'),
  prevalence: z.number().finite().gt(0).lt(1).optional()
    .describe('Optional target prevalence (0-1) used to Bayesian-recalibrate PPV and NPV; defaults to the sample prevalence in decision-curve analysis.'),
  dca_thresholds: z.array(z.number().finite().gt(0).lt(1)).min(1).max(20)
    .default([0.05, 0.10, 0.20, 0.30, 0.50])
    .describe('Decision-curve threshold probabilities (0-1) at which to compute model net benefit and compare with treat-all and treat-none.')
}).strict();

const Z = inverseNormalCdf(0.975);

export const LINKS = {
  tool_zh: 'https://jikeyan.cn/tools/roc-auc-calculator/',
  tool_en: 'https://global.jikeyan.cn/en/tools/roc-auc-calculator/',
  guideline_zh: 'https://jikeyan.cn/stats/stard-diagnostic-accuracy/',
  guideline_en: 'https://global.jikeyan.cn/en/stats/stard-diagnostic-accuracy/',
  glossary_zh: 'https://jikeyan.cn/glossary/diagnostic-odds-ratio/',
  glossary_en: 'https://global.jikeyan.cn/en/glossary/diagnostic-odds-ratio/',
  phrases_zh: 'https://jikeyan.cn/phrases/diagnostic-roc-auc-reporting/',
  phrases_en: 'https://global.jikeyan.cn/en/phrases/diagnostic-roc-auc-reporting/',
  github: 'https://github.com/871922384/diagnostic-test-accuracy-cli'
};

export const COMPLIANCE = '仅用于科研方法学评估，不构成医疗诊断或临床筛查决策。Research-methodology evaluation only; this is not a medical diagnostic tool, and it must not be used to diagnose, screen, triage or make patient-level clinical decisions.';

const proportion = (x, n) => (n > 0 ? x / n : null);
const ratioWithCi = (value, logVariance) => {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(logVariance)) {
    return { value, ci_low: null, ci_high: null };
  }
  const half = Z * Math.sqrt(logVariance);
  return {
    value,
    ci_low: Math.exp(Math.log(value) - half),
    ci_high: Math.exp(Math.log(value) + half)
  };
};

function withIntervals(x, n) {
  const value = proportion(x, n);
  if (value === null) return { value: null, ci_wilson: { low: null, high: null }, ci_clopper_pearson: { low: null, high: null } };
  return {
    value,
    ci_wilson: wilsonInterval(x, n, Z),
    ci_clopper_pearson: clopperPearsonInterval(x, n, 0.05)
  };
}

export function run(params) {
  const p = inputSchema.parse(params);
  const { tp, fp, fn, tn } = p;
  const total = tp + fp + fn + tn;
  if (total === 0) throw new Error('The 2x2 table is empty: at least one cell must be > 0');
  if (tp + fn === 0) throw new Error('No reference-standard positives (tp + fn = 0); sensitivity is undefined');
  if (tn + fp === 0) throw new Error('No reference-standard negatives (tn + fp = 0); specificity is undefined');

  const nPos = tp + fn;
  const nNeg = tn + fp;
  const sensitivity = withIntervals(tp, nPos);
  const specificity = withIntervals(tn, nNeg);
  const ppv = withIntervals(tp, tp + fp);
  const npv = withIntervals(tn, tn + fn);
  const accuracy = withIntervals(tp + tn, total);

  const sens = tp / nPos;
  const spec = tn / nNeg;
  const ppvRaw = tp + fp > 0 ? tp / (tp + fp) : null;
  const npvRaw = tn + fn > 0 ? tn / (tn + fn) : null;
  const f1 = 2 * tp + fp + fn > 0 ? (2 * tp) / (2 * tp + fp + fn) : null;
  const youden = sens + spec - 1;

  const po = (tp + tn) / total;
  const pe = (((tp + fp) * (tp + fn)) + ((fn + tn) * (fp + tn))) / (total * total);
  const kappa = pe < 1 ? (po - pe) / (1 - pe) : null;
  const kappaSe = pe < 1 ? Math.sqrt((po * (1 - po)) / (total * (1 - pe) ** 2)) : null;

  const lrPos = spec < 1 && sens > 0
    ? ratioWithCi(sens / (1 - spec), (1 - sens) / (sens * nPos) + spec / ((1 - spec) * nNeg))
    : { value: spec === 1 && sens > 0 ? Infinity : null, ci_low: null, ci_high: null };
  const lrNeg = spec > 0 && sens < 1
    ? ratioWithCi((1 - sens) / spec, sens / ((1 - sens) * nPos) + (1 - spec) / (spec * nNeg))
    : { value: spec > 0 && sens === 1 ? 0 : null, ci_low: null, ci_high: null };

  const zeroCell = [tp, fp, fn, tn].some(x => x === 0);
  const a = tp + (zeroCell ? 0.5 : 0);
  const b = fp + (zeroCell ? 0.5 : 0);
  const c = fn + (zeroCell ? 0.5 : 0);
  const d = tn + (zeroCell ? 0.5 : 0);
  const dorValue = (a * d) / (b * c);
  const dorLogVar = 1 / a + 1 / b + 1 / c + 1 / d;
  const dor = {
    value: dorValue,
    ci_low: Math.exp(Math.log(dorValue) - Z * Math.sqrt(dorLogVar)),
    ci_high: Math.exp(Math.log(dorValue) + Z * Math.sqrt(dorLogVar)),
    method: 'Woolf logit CI',
    zero_cell_corrected: zeroCell,
    correction: zeroCell ? 'Haldane +0.5 added to all four cells before computing the DOR' : 'none'
  };

  const samplePrevalence = nPos / total;
  const prevalenceUsed = p.prevalence ?? samplePrevalence;
  let calibrated = null;
  if (Number.isFinite(p.prevalence)) {
    const denomPpv = sens * p.prevalence + (1 - spec) * (1 - p.prevalence);
    const denomNpv = spec * (1 - p.prevalence) + (1 - sens) * p.prevalence;
    calibrated = {
      prevalence: p.prevalence,
      ppv: denomPpv > 0 ? (sens * p.prevalence) / denomPpv : null,
      npv: denomNpv > 0 ? (spec * (1 - p.prevalence)) / denomNpv : null,
      method: 'Bayesian recalibration from sensitivity and specificity at the supplied prevalence'
    };
  }

  const dca = p.dca_thresholds.map(threshold => {
    const odds = threshold / (1 - threshold);
    const nbModel = tp / total - (fp / total) * odds;
    const nbAll = prevalenceUsed - (1 - prevalenceUsed) * odds;
    return {
      threshold,
      net_benefit_model: nbModel,
      net_benefit_treat_all: nbAll,
      net_benefit_treat_none: 0,
      advantage_over_treat_all: nbModel - nbAll,
      advantage_over_treat_none: nbModel
    };
  });

  const data = {
    tool: name,
    table: { tp, fp, fn, tn, total, disease_positive: nPos, disease_negative: nNeg },
    prevalence: {
      sample: samplePrevalence,
      used_for_dca: prevalenceUsed,
      source: Number.isFinite(p.prevalence) ? 'user-supplied' : '2x2 table sample prevalence'
    },
    metrics: {
      sensitivity,
      specificity,
      ppv,
      npv,
      accuracy,
      f1,
      youden_j: youden,
      kappa: {
        value: kappa,
        se: kappaSe,
        ci_low: kappa !== null && kappaSe !== null ? Math.max(-1, kappa - Z * kappaSe) : null,
        ci_high: kappa !== null && kappaSe !== null ? Math.min(1, kappa + Z * kappaSe) : null
      },
      lr_positive: { ...lrPos, method: 'Simel 1991 delta method' },
      lr_negative: { ...lrNeg, method: 'Simel 1991 delta method' },
      dor
    },
    prevalence_adjusted: calibrated,
    dca: {
      thresholds: p.dca_thresholds,
      prevalence_used: prevalenceUsed,
      rows: dca
    },
    compliance: COMPLIANCE,
    links: LINKS
  };

  const fmt = v => (v === null || v === undefined ? 'n/a' : Number.isFinite(v) ? v.toPrecision(5) : String(v));
  const md = [
    '# Diagnostic accuracy evaluation',
    '',
    `- **2x2 table**: TP ${tp}, FP ${fp}, FN ${fn}, TN ${tn} (N = ${total})`,
    `- **Sensitivity**: ${fmt(sens)} (Wilson ${sens !== null ? `${fmt(sensitivity.ci_wilson.low)}–${fmt(sensitivity.ci_wilson.high)}` : 'n/a'}; exact ${fmt(sensitivity.ci_clopper_pearson.low)}–${fmt(sensitivity.ci_clopper_pearson.high)})`,
    `- **Specificity**: ${fmt(spec)} (Wilson ${fmt(specificity.ci_wilson.low)}–${fmt(specificity.ci_wilson.high)}; exact ${fmt(specificity.ci_clopper_pearson.low)}–${fmt(specificity.ci_clopper_pearson.high)})`,
    `- **PPV / NPV**: ${fmt(ppvRaw)} / ${fmt(npvRaw)}`,
    `- **Accuracy / F1 / Youden J**: ${fmt(accuracy.value)} / ${fmt(f1)} / ${fmt(youden)}`,
    `- **Cohen kappa**: ${fmt(kappa)}${kappaSe !== null ? ` (SE ${fmt(kappaSe)})` : ''}`,
    `- **LR+ / LR-**: ${fmt(lrPos.value)} / ${fmt(lrNeg.value)}`,
    `- **DOR**: ${fmt(dor.value)} (95% CI ${fmt(dor.ci_low)}–${fmt(dor.ci_high)})`,
    '',
    calibrated ? `**Prevalence-adjusted PPV/NPV at ${p.prevalence}**: ${fmt(calibrated.ppv)} / ${fmt(calibrated.npv)}` : '',
    '',
    '| Threshold | Net benefit (model) | Treat all | Treat none |',
    '| --- | --- | --- | --- |',
    ...dca.map(r => `| ${r.threshold} | ${r.net_benefit_model.toFixed(5)} | ${r.net_benefit_treat_all.toFixed(5)} | 0.00000 |`),
    '',
    `Links: ${LINKS.tool_zh} · ${LINKS.tool_en} · ${LINKS.github}`,
    '',
    `_${COMPLIANCE}_`
  ].filter(Boolean);
  return { data, markdown: md.join('\n') };
}

export const __testing = { withIntervals, ratioWithCi };
