import { z } from 'zod';
import { inverseNormalCdf } from '../lib/stats.js';
import {
  chiSquareSf, normalTwoSidedP, studentTQuantile, studentTTwoSidedP
} from '../lib/biostats.js';

export const name = 'run_meta_analysis';
export const title = 'Meta-analysis engine (DerSimonian-Laird / fixed effect)';
export const description = 'Pure-mathematical meta-analysis engine for research methodology: binary (OR, RR, RD with Haldane +0.5 zero-cell correction), continuous (MD, Hedges g SMD) and generic inverse-variance (HR, OR, MD) studies. Pools studies with fixed-effect or DerSimonian-Laird random-effects models (or both), and reports per-study effects with 95% CIs, weights, pooled effect, z and two-sided p, Cochran Q, I-squared, tau-squared, a 95% prediction interval when k >= 3, and the Egger regression publication-bias test (k >= 3). Research methodology statistics only, not a medical diagnostic tool.';

const zStudy = z.object({
  name: z.string().min(1).max(160),
  e1: z.number().int().min(0).optional().describe('binary: events in group 1 (experimental).'),
  n1: z.number().int().min(1).optional().describe('binary / continuous: participants in group 1.'),
  e2: z.number().int().min(0).optional().describe('binary: events in group 2 (control).'),
  n2: z.number().int().min(1).optional().describe('binary / continuous: participants in group 2.'),
  m1: z.number().finite().optional().describe('continuous: mean in group 1.'),
  sd1: z.number().finite().gt(0).optional().describe('continuous: standard deviation in group 1 (> 0).'),
  m2: z.number().finite().optional().describe('continuous: mean in group 2.'),
  sd2: z.number().finite().gt(0).optional().describe('continuous: standard deviation in group 2 (> 0).'),
  effect: z.number().finite().optional().describe('generic: effect on the pooling scale. For HR/OR this is log(HR)/log(OR); for MD it is the mean difference.'),
  se: z.number().finite().gt(0).optional().describe('generic: standard error of `effect` on the pooling scale (for HR/OR, the SE of the log effect).'),
  estimate: z.number().finite().optional().describe('generic: natural-scale estimate (HR/OR ratio or MD). Alternative to effect + se.'),
  ci_low: z.number().finite().optional().describe('generic: lower 95% CI bound of `estimate`.'),
  ci_high: z.number().finite().optional().describe('generic: upper 95% CI bound of `estimate`.')
}).strict();

export const inputSchema = z.object({
  input_type: z.enum(['binary', 'continuous', 'generic'])
    .describe('Study data type: binary 2x2 counts, continuous means/SDs, or generic effect + standard error.'),
  measure: z.enum(['OR', 'RR', 'RD', 'MD', 'SMD', 'HR'])
    .optional()
    .describe('Effect measure. binary: OR (default), RR or RD. continuous: MD or SMD (Hedges g, default). generic: HR (default), OR or MD.'),
  model: z.enum(['dl', 'fe', 'both']).default('dl')
    .describe('dl = DerSimonian-Laird random effects (default); fe = fixed-effect inverse variance; both = report both.'),
  studies: z.array(zStudy).min(1).max(200)
    .describe('Study-level data. binary {name,e1,n1,e2,n2}; continuous {name,m1,sd1,n1,m2,sd2,n2}; generic {name,effect,se} or {name,estimate,ci_low,ci_high}.'),
  run_egger: z.boolean().default(true)
    .describe('Run the Egger regression test for small-study effects / publication bias when k >= 3 (default true).')
}).strict();

const DEFAULT_MEASURE = { binary: 'OR', continuous: 'SMD', generic: 'HR' };
const ALLOWED = {
  binary: ['OR', 'RR', 'RD'],
  continuous: ['MD', 'SMD'],
  generic: ['HR', 'OR', 'MD']
};
const Z = inverseNormalCdf(0.975);

export const LINKS = {
  tool_zh: 'https://jikeyan.cn/tools/forest-plot-builder/',
  tool_en: 'https://global.jikeyan.cn/en/tools/forest-plot-builder/',
  phrases_zh: 'https://jikeyan.cn/phrases/meta-analysis-prisma-heterogeneity/',
  phrases_en: 'https://global.jikeyan.cn/en/phrases/meta-analysis-prisma-heterogeneity/',
  calculator_zh: 'https://jikeyan.cn/tools/odds-ratio-calculator/',
  calculator_en: 'https://global.jikeyan.cn/en/tools/odds-ratio-calculator/',
  github: 'https://github.com/871922384/meta-analysis-calculator-cli'
};

export const COMPLIANCE = '仅用于科研方法学统计，非医疗诊断。Research-methodology statistics only; this is not a medical diagnostic tool, not a substitute for a qualified statistician, and must not be used for patient-level clinical decisions.';

const isRatio = measure => measure === 'OR' || measure === 'RR' || measure === 'HR';

function validateStudy(study, inputType, measure, index) {
  const label = `studies[${index}] "${study.name}"`;
  if (inputType === 'binary') {
    for (const key of ['e1', 'n1', 'e2', 'n2']) {
      if (!Number.isInteger(study[key])) throw new Error(`${label}: binary studies require integer ${key}`);
    }
    if (study.e1 > study.n1) throw new Error(`${label}: e1 must be <= n1`);
    if (study.e2 > study.n2) throw new Error(`${label}: e2 must be <= n2`);
    return;
  }
  if (inputType === 'continuous') {
    for (const key of ['m1', 'sd1', 'n1', 'm2', 'sd2', 'n2']) {
      if (!Number.isFinite(study[key])) throw new Error(`${label}: continuous studies require numeric ${key}`);
    }
    if (study.n1 < 2 || study.n2 < 2) throw new Error(`${label}: continuous studies need n1 >= 2 and n2 >= 2`);
    if (study.sd1 <= 0 || study.sd2 <= 0) throw new Error(`${label}: standard deviations must be > 0`);
    return;
  }
  const hasSe = Number.isFinite(study.effect) && Number.isFinite(study.se);
  const hasCi = Number.isFinite(study.estimate) && Number.isFinite(study.ci_low) && Number.isFinite(study.ci_high);
  if (!hasSe && !hasCi) {
    throw new Error(`${label}: generic studies require effect + se, or estimate + ci_low + ci_high`);
  }
  if (hasCi) {
    if (!(study.ci_low > 0 && study.ci_low < study.ci_high)) throw new Error(`${label}: require 0 < ci_low < ci_high`);
    if (isRatio(measure) && study.estimate <= 0) throw new Error(`${label}: ratio estimates must be > 0`);
  }
}

function computeEffect(study, inputType, measure) {
  if (inputType === 'binary') {
    let e1 = study.e1;
    let n1 = study.n1;
    let e2 = study.e2;
    let n2 = study.n2;
    const zeroCell = e1 === 0 || e2 === 0 || e1 === n1 || e2 === n2;
    if (measure !== 'RD' && zeroCell) {
      e1 += 0.5; e2 += 0.5; n1 += 1; n2 += 1;
    }
    if (measure === 'OR') {
      const a = e1, b = n1 - e1, c = e2, d = n2 - e2;
      const y = Math.log((a * d) / (b * c));
      const se = Math.sqrt(1 / a + 1 / b + 1 / c + 1 / d);
      return { y, se, zero_cell_corrected: zeroCell };
    }
    if (measure === 'RR') {
      const y = Math.log((e1 / n1) / (e2 / n2));
      const se = Math.sqrt(1 / e1 - 1 / n1 + 1 / e2 - 1 / n2);
      return { y, se, zero_cell_corrected: zeroCell };
    }
    const p1 = study.e1 / study.n1;
    const p2 = study.e2 / study.n2;
    return {
      y: p1 - p2,
      se: Math.sqrt((p1 * (1 - p1)) / study.n1 + (p2 * (1 - p2)) / study.n2),
      zero_cell_corrected: false
    };
  }
  if (inputType === 'continuous') {
    if (measure === 'MD') {
      return {
        y: study.m1 - study.m2,
        se: Math.sqrt(study.sd1 ** 2 / study.n1 + study.sd2 ** 2 / study.n2),
        zero_cell_corrected: false
      };
    }
    const sp2 = ((study.n1 - 1) * study.sd1 ** 2 + (study.n2 - 1) * study.sd2 ** 2) /
      (study.n1 + study.n2 - 2);
    const d = (study.m1 - study.m2) / Math.sqrt(sp2);
    const j = 1 - 3 / (4 * (study.n1 + study.n2) - 9);
    const g = j * d;
    return {
      y: g,
      se: Math.sqrt((study.n1 + study.n2) / (study.n1 * study.n2) + (g * g) / (2 * (study.n1 + study.n2))),
      zero_cell_corrected: false,
      hedges_correction: j
    };
  }
  if (Number.isFinite(study.estimate)) {
    const ratio = isRatio(measure);
    if (ratio) {
      return {
        y: Math.log(study.estimate),
        se: (Math.log(study.ci_high) - Math.log(study.ci_low)) / (2 * Z),
        zero_cell_corrected: false
      };
    }
    return {
      y: study.estimate,
      se: (study.ci_high - study.ci_low) / (2 * Z),
      zero_cell_corrected: false
    };
  }
  return { y: study.effect, se: study.se, zero_cell_corrected: false };
}

function packPooled(y, se, method) {
  const z = y / se;
  return {
    method,
    estimate: y,
    se,
    ci_low: y - Z * se,
    ci_high: y + Z * se,
    z,
    p_value: normalTwoSidedP(z)
  };
}

function onScale(value, measure, ratio) {
  return ratio ? Math.exp(value) : value;
}

export function run(params) {
  const p = inputSchema.parse(params);
  const measure = p.measure ?? DEFAULT_MEASURE[p.input_type];
  if (!ALLOWED[p.input_type].includes(measure)) {
    throw new Error(`measure ${measure} is not valid for input_type ${p.input_type}; allowed: ${ALLOWED[p.input_type].join(', ')}`);
  }
  p.studies.forEach((study, i) => validateStudy(study, p.input_type, measure, i));

  const ratio = isRatio(measure);
  const rows = p.studies.map(study => ({ study, ...computeEffect(study, p.input_type, measure) }));
  const k = rows.length;
  const v = rows.map(r => r.se ** 2);
  const wFixed = v.map(x => 1 / x);
  const sumW = wFixed.reduce((a, b) => a + b, 0);
  const yFixed = rows.reduce((a, r, i) => a + wFixed[i] * r.y, 0) / sumW;
  const seFixed = Math.sqrt(1 / sumW);
  const Q = rows.reduce((a, r, i) => a + wFixed[i] * (r.y - yFixed) ** 2, 0);
  const df = k - 1;
  const sumW2 = wFixed.reduce((a, b) => a + b * b, 0);
  const tau2 = df > 0 ? Math.max(0, (Q - df) / (sumW - sumW2 / sumW)) : 0;
  const wRandom = v.map(x => 1 / (x + tau2));
  const sumWR = wRandom.reduce((a, b) => a + b, 0);
  const yRandom = rows.reduce((a, r, i) => a + wRandom[i] * r.y, 0) / sumWR;
  const seRandom = Math.sqrt(1 / sumWR);
  const I2 = Q > 0 ? Math.max(0, ((Q - df) / Q) * 100) : 0;

  const fixedPacked = packPooled(yFixed, seFixed, 'Fixed-effect inverse variance');
  const randomPacked = packPooled(yRandom, seRandom, 'DerSimonian-Laird random effects');
  const primary = p.model === 'fe' ? fixedPacked : randomPacked;

  let prediction = { available: false, reason: 'Prediction interval requires k >= 3 studies.' };
  if (k >= 3 && df >= 1) {
    const tCrit = studentTQuantile(0.975, df);
    const halfWidth = tCrit * Math.sqrt(tau2 + seRandom ** 2);
    prediction = {
      available: true,
      level: 0.95,
      method: 'Higgins 2009: pooled random-effects estimate +/- t_(k-2,0.975) * sqrt(tau2 + SE^2)',
      low: yRandom - halfWidth,
      high: yRandom + halfWidth,
      t_critical: tCrit,
      df
    };
  }

  let egger = { available: false, reason: 'Egger test requires k >= 3 and run_egger=true.' };
  if (p.run_egger && k >= 3 && df >= 1) {
    const xs = rows.map(r => 1 / r.se);
    const ys = rows.map(r => r.y / r.se);
    const mx = xs.reduce((a, b) => a + b, 0) / k;
    const my = ys.reduce((a, b) => a + b, 0) / k;
    const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    const sxy = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
    if (sxx <= 0) {
      egger = { available: false, reason: 'All studies have identical precision; Egger regression is undefined.' };
    } else {
      const slope = sxy / sxx;
      const intercept = my - slope * mx;
      const residual = ys.reduce((a, y, i) => a + (y - intercept - slope * xs[i]) ** 2, 0);
      const sigma2 = residual / (k - 2);
      const seIntercept = Math.sqrt(sigma2 * (1 / k + (mx * mx) / sxx));
      const t = intercept / seIntercept;
      egger = {
        available: true,
        method: 'Egger 1997 regression of standardized effect (y/se) on precision (1/se)',
        intercept,
        intercept_se: seIntercept,
        slope,
        t,
        df: k - 2,
        p_value: studentTTwoSidedP(t, k - 2),
        interpretation: 'A non-zero intercept (p < 0.05) suggests small-study effects; interpret with caution when k is small.'
      };
    }
  }

  const display = value => onScale(value, measure, ratio);
  const studies = rows.map((r, i) => ({
    name: r.study.name,
    effect: display(r.y),
    effect_scale: ratio ? 'ratio' : 'difference',
    log_effect: ratio ? r.y : null,
    ci_low: display(r.y - Z * r.se),
    ci_high: display(r.y + Z * r.se),
    se: r.se,
    variance: v[i],
    zero_cell_corrected: r.zero_cell_corrected,
    weight_fixed_percent: (wFixed[i] / sumW) * 100,
    weight_random_percent: (wRandom[i] / sumWR) * 100,
    ...(r.hedges_correction ? { hedges_correction: r.hedges_correction } : {})
  }));

  const formatPooled = packed => ({
    ...packed,
    estimate: display(packed.estimate),
    ci_low: display(packed.ci_low),
    ci_high: display(packed.ci_high),
    log_estimate: ratio ? (packed === fixedPacked ? yFixed : yRandom) : null
  });

  const data = {
    tool: name,
    input_type: p.input_type,
    measure,
    effect_scale: ratio ? 'ratio (pooled and displayed on the natural scale; modelled on the log scale)' : 'difference',
    model: p.model,
    primary_model: p.model === 'fe' ? 'fe' : 'dl',
    k,
    studies,
    pooled: formatPooled(primary),
    ...(p.model !== 'dl' ? { fixed_effect: formatPooled(fixedPacked) } : {}),
    ...(p.model !== 'fe' ? { random_effect: formatPooled(randomPacked) } : {}),
    heterogeneity: {
      Q,
      df,
      p_Q: df > 0 ? chiSquareSf(Q, df) : null,
      I2_percent: df > 0 ? I2 : null,
      tau2,
      tau2_method: 'DerSimonian-Laird',
      H2: df > 0 && Q > 0 ? Q / df : null
    },
    prediction_interval: {
      ...prediction,
      ...(prediction.available ? { low: display(prediction.low), high: display(prediction.high) } : {})
    },
    egger,
    compliance: COMPLIANCE,
    links: LINKS
  };

  const mdLines = [
    `# Meta-analysis (${measure}, ${p.model === 'fe' ? 'fixed effect' : p.model === 'dl' ? 'DerSimonian-Laird random effects' : 'fixed + random effects'})`,
    '',
    `- **Studies (k)**: ${k}`,
    `- **Pooled ${measure}**: ${display(primary.estimate).toPrecision(6)} (95% CI ${display(primary.ci_low).toPrecision(6)} to ${display(primary.ci_high).toPrecision(6)})`,
    `- **z**: ${primary.z.toFixed(4)}; **two-sided p**: ${primary.p_value.toPrecision(4)}`,
    `- **Heterogeneity**: Q = ${Q.toFixed(4)} (df = ${df}), p_Q = ${df > 0 ? chiSquareSf(Q, df).toPrecision(4) : 'n/a'}, I² = ${df > 0 ? I2.toFixed(1) : 'n/a'}%, τ² = ${tau2.toFixed(6)}`,
    ...(prediction.available ? [`- **95% prediction interval**: ${display(prediction.low).toPrecision(6)} to ${display(prediction.high).toPrecision(6)}`] : []),
    ...(egger.available ? [`- **Egger test**: intercept = ${egger.intercept.toFixed(4)}, t = ${egger.t.toFixed(4)}, df = ${egger.df}, p = ${egger.p_value.toPrecision(4)}`] : []),
    '',
    '| Study | Effect | 95% CI | Weight (random) |',
    '| --- | --- | --- | --- |',
    ...studies.map(s => `| ${s.name} | ${s.effect.toPrecision(5)} | ${s.ci_low.toPrecision(5)}–${s.ci_high.toPrecision(5)} | ${s.weight_random_percent.toFixed(1)}% |`),
    '',
    `Links: ${LINKS.tool_zh} · ${LINKS.tool_en} · ${LINKS.github}`,
    '',
    `_${COMPLIANCE}_`
  ];
  return { data, markdown: mdLines.join('\n') };
}

export const __testing = { computeEffect, validateStudy, packPooled };
