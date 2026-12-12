import { z } from 'zod';
import { inverseNormalCdf } from '../lib/stats.js';
import {
  chiSquareSf, invertMatrix, normalTwoSidedP
} from '../lib/biostats.js';

export const name = 'calculate_survival_km_logrank';
export const title = 'Kaplan-Meier, log-rank and RMST survival engine';
export const description = 'Pure-mathematical survival analysis engine for research methodology: Kaplan-Meier survival curves with Greenwood variance and log-log 95% confidence intervals, median survival with Brookmeyer-Crowley 95% CI, survival at user-specified landmark times, the exact Mantel-Haenszel log-rank test (chi-square, df, p) for two or more groups, and restricted mean survival time (RMST) with standard error and, for two groups, delta-RMST, 95% CI and p-value. Research-methodology survival statistics only; it is not a clinical prognosis or medical diagnostic tool.';

const observation = z.object({
  time: z.number().finite().min(0).describe('Follow-up time (>= 0), any consistent unit.'),
  event: z.union([z.literal(0), z.literal(1)]).describe('1 = event observed, 0 = censored.'),
  group: z.string().min(1).max(80).optional().describe('Optional group label; observations without a label form group "all".')
}).strict();

export const inputSchema = z.object({
  observations: z.array(observation).min(2).max(20000)
    .describe('At least two valid observations, each {time >= 0, event 0|1, group?}.'),
  landmarks: z.array(z.number().finite().gt(0)).min(1).max(50).optional()
    .describe('Optional times at which to return Kaplan-Meier survival and Greenwood log-log 95% CI, e.g. [12, 24, 36].'),
  rmst_tau: z.number().finite().gt(0).optional()
    .describe('Optional truncation time tau > 0 for restricted mean survival time (RMST).')
}).strict();

const Z = inverseNormalCdf(0.975);

export const LINKS = {
  tool_zh: 'https://jikeyan.cn/tools/kaplan-meier-estimator/',
  tool_en: 'https://global.jikeyan.cn/en/tools/kaplan-meier-estimator/',
  calculator_zh: 'https://jikeyan.cn/calculators/survival-logrank/',
  calculator_en: 'https://global.jikeyan.cn/en/calculators/survival-logrank/',
  glossary_zh: 'https://jikeyan.cn/glossary/survival-median/',
  glossary_en: 'https://global.jikeyan.cn/en/glossary/survival-median/',
  phrases_zh: 'https://jikeyan.cn/phrases/survival-kaplan-meier-cox/',
  phrases_en: 'https://global.jikeyan.cn/en/phrases/survival-kaplan-meier-cox/',
  github: 'https://github.com/871922384/survival-analysis-km-logrank-cli'
};

export const COMPLIANCE = '仅用于科研方法学生存统计，不构成临床预后或医疗诊断建议。Research-methodology survival statistics only; this is not a clinical prognosis or medical diagnostic tool and must not guide patient-level prognosis, treatment or diagnosis.';

const clamp01 = x => Math.min(1, Math.max(0, x));

function groupObservations(observations) {
  const map = new Map();
  for (const obs of observations) {
    const key = obs.group ?? 'all';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ time: obs.time, event: obs.event });
  }
  return map;
}

function buildCounts(obs) {
  const byTime = new Map();
  for (const o of obs) {
    if (!byTime.has(o.time)) byTime.set(o.time, { events: 0, censored: 0 });
    const entry = byTime.get(o.time);
    if (o.event === 1) entry.events += 1;
    else entry.censored += 1;
  }
  const times = [...byTime.keys()].sort((a, b) => a - b);
  return { byTime, times };
}

function lowerBound(sorted, value) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

function kmCurve(obs) {
  const { byTime, times } = buildCounts(obs);
  let atRisk = obs.length;
  let survival = 1;
  let greenwood = 0;
  const steps = [];
  for (const time of times) {
    const { events, censored } = byTime.get(time);
    if (events > 0 && atRisk > 0) {
      survival *= 1 - events / atRisk;
      if (atRisk > events) greenwood += events / (atRisk * (atRisk - events));
      else greenwood = Infinity;
    }
    let ciLow = null;
    let ciHigh = null;
    if (survival > 0 && survival < 1 && Number.isFinite(greenwood)) {
      const seLogLog = Math.sqrt(greenwood) / Math.abs(Math.log(survival));
      const lower = Math.exp(-Math.exp(Math.log(-Math.log(survival)) + Z * seLogLog));
      const upper = Math.exp(-Math.exp(Math.log(-Math.log(survival)) - Z * seLogLog));
      ciLow = clamp01(lower);
      ciHigh = clamp01(upper);
    } else if (survival === 0) {
      ciLow = 0;
      ciHigh = 0;
    } else if (survival === 1) {
      ciLow = 1;
      ciHigh = 1;
    }
    steps.push({
      time,
      n_risk: atRisk,
      events,
      censored,
      survival,
      ci_low: ciLow,
      ci_high: ciHigh,
      greenwood_cumulative: Number.isFinite(greenwood) ? greenwood : null
    });
    atRisk -= events + censored;
  }
  return steps;
}

function survivalAt(steps, time) {
  if (time < steps[0]?.time) return { survival: 1, ci_low: 1, ci_high: 1, time: 0 };
  let chosen = null;
  for (const step of steps) {
    if (step.time <= time) chosen = step;
    else break;
  }
  return chosen
    ? { survival: chosen.survival, ci_low: chosen.ci_low, ci_high: chosen.ci_high, time: chosen.time }
    : { survival: 1, ci_low: 1, ci_high: 1, time: 0 };
}

function medianSurvival(steps) {
  const first = threshold => steps.find(step => step.survival <= threshold);
  const crossingLow = steps.find(step => step.ci_low !== null && step.ci_low <= 0.5);
  const crossingHigh = steps.find(step => step.ci_high !== null && step.ci_high <= 0.5);
  const median = first(0.5);
  return {
    median: median ? median.time : null,
    ci_low: crossingLow ? crossingLow.time : null,
    ci_high: crossingHigh ? crossingHigh.time : null,
    reached: Boolean(median),
    method: 'Kaplan-Meier point estimate; Brookmeyer-Crowley 95% CI from log-log confidence bands'
  };
}

function rmstForGroup(obs, steps, tau) {
  const { byTime, times } = buildCounts(obs);
  const sortedTimes = obs.map(o => o.time).sort((a, b) => a - b);
  const survivalByTime = new Map(steps.map(s => [s.time, s.survival]));
  const grid = [...new Set([0, ...times.filter(t => t < tau), tau])].sort((a, b) => a - b);
  const segments = [];
  for (let i = 0; i < grid.length - 1; i++) {
    const left = grid[i];
    const right = grid[i + 1];
    const survival = left === 0 ? 1 : (survivalByTime.get(left) ?? 1);
    segments.push({ left, width: right - left, survival });
  }
  const area = segments.reduce((sum, seg) => sum + seg.survival * seg.width, 0);
  let variance = 0;
  let tail = 0;
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    tail += seg.survival * seg.width;
    const atRisk = obs.length - lowerBound(sortedTimes, seg.left);
    const events = byTime.get(seg.left)?.events ?? 0;
    if (events > 0 && atRisk > events) variance += tail * tail * (events / (atRisk * (atRisk - events)));
  }
  return {
    tau,
    rmst: area,
    se: Math.sqrt(variance),
    ci_low: area - Z * Math.sqrt(variance),
    ci_high: area + Z * Math.sqrt(variance),
    method: 'Area under the Kaplan-Meier curve from 0 to tau; Greenwood-based variance'
  };
}

function logRank(observations, groupNames) {
  if (groupNames.length < 2) {
    return { available: false, reason: 'Log-rank test requires at least two groups.' };
  }
  const G = groupNames.length;
  const observed = Array(G).fill(0);
  const expected = Array(G).fill(0);
  const variance = Array.from({ length: G }, () => Array(G).fill(0));
  const stats = groupNames.map(groupName => {
    const groupObs = observations.filter(o => o.group === groupName);
    const { byTime } = buildCounts(groupObs);
    const sortedTimes = groupObs.map(o => o.time).sort((a, b) => a - b);
    return { byTime, sortedTimes };
  });
  const eventTimes = [...new Set(observations.filter(o => o.event === 1).map(o => o.time))].sort((a, b) => a - b);
  for (const time of eventTimes) {
    const atRisk = stats.map(s => s.sortedTimes.length - lowerBound(s.sortedTimes, time));
    const events = stats.map(s => s.byTime.get(time)?.events ?? 0);
    const n = atRisk.reduce((a, b) => a + b, 0);
    const d = events.reduce((a, b) => a + b, 0);
    if (d === 0 || n < 2) continue;
    const factor = (d * (n - d)) / (n - 1);
    for (let i = 0; i < G; i++) {
      observed[i] += events[i];
      expected[i] += (d * atRisk[i]) / n;
      for (let j = 0; j < G; j++) {
        variance[i][j] += factor * (atRisk[i] / n) * ((i === j ? 1 : 0) - atRisk[j] / n);
      }
    }
  }
  const reduced = variance.slice(0, G - 1).map(row => row.slice(0, G - 1));
  const diff = observed.slice(0, G - 1).map((o, i) => o - expected[i]);
  let chiSquare;
  try {
    const inverse = invertMatrix(reduced);
    chiSquare = diff.reduce((sum, di, i) =>
      sum + di * inverse[i].reduce((s, vij, j) => s + vij * diff[j], 0), 0);
  } catch {
    return { available: false, reason: 'The log-rank covariance matrix is singular (too few events or empty groups).' };
  }
  const df = G - 1;
  const pValue = chiSquareSf(chiSquare, df);
  return {
    available: true,
    method: 'Mantel-Haenszel log-rank test',
    chi_square: chiSquare,
    df,
    p_value: pValue,
    observed,
    expected,
    groups: groupNames
  };
}

export function run(params) {
  const p = inputSchema.parse(params);
  const grouped = groupObservations(p.observations);
  const groupNames = [...grouped.keys()];
  const observations = p.observations.map(o => ({ time: o.time, event: o.event, group: o.group ?? 'all' }));

  const groups = groupNames.map(group => {
    const obs = grouped.get(group);
    const steps = kmCurve(obs);
    const median = medianSurvival(steps);
    const landmarks = p.landmarks ? p.landmarks.map(time => ({ time, ...survivalAt(steps, time) })) : [];
    const rmst = p.rmst_tau ? rmstForGroup(obs, steps, p.rmst_tau) : null;
    return {
      group,
      n: obs.length,
      events: obs.filter(o => o.event === 1).length,
      censored: obs.filter(o => o.event === 0).length,
      median_survival: median,
      km_steps: steps,
      landmarks,
      rmst
    };
  });

  const logRankResult = logRank(observations, groupNames);
  let rmstComparison = null;
  if (p.rmst_tau && groups.length === 2) {
    const [g1, g2] = groups;
    const delta = g1.rmst.rmst - g2.rmst.rmst;
    const se = Math.sqrt(g1.rmst.se ** 2 + g2.rmst.se ** 2);
    const z = se > 0 ? delta / se : null;
    rmstComparison = {
      group_1: g1.group,
      group_2: g2.group,
      delta_rmst: delta,
      se,
      ci_low: delta - Z * se,
      ci_high: delta + Z * se,
      z,
      p_value: z === null ? null : normalTwoSidedP(z),
      method: 'Difference in RMST (group 1 - group 2), normal approximation'
    };
  } else if (p.rmst_tau) {
    rmstComparison = {
      available: false,
      reason: 'Delta-RMST is reported only when there are exactly two groups.'
    };
  }

  const data = {
    tool: name,
    group_count: groups.length,
    groups,
    log_rank: logRankResult,
    rmst_comparison: rmstComparison,
    compliance: COMPLIANCE,
    links: LINKS
  };

  const md = [
    '# Survival analysis: Kaplan-Meier' + (groups.length > 1 ? ' + log-rank' : ''),
    '',
    ...groups.flatMap(g => [
      `## Group: ${g.group}`,
      '',
      `- **N**: ${g.n}; **events**: ${g.events}; **censored**: ${g.censored}`,
      `- **Median survival**: ${g.median_survival.reached ? `${g.median_survival.median} (95% CI ${g.median_survival.ci_low ?? 'not reached'}–${g.median_survival.ci_high ?? 'not reached'})` : 'not reached'}`,
      ...(g.landmarks.length ? ['- **Landmark survival**: ' + g.landmarks.map(l => `t=${l.time}: ${(l.survival * 100).toFixed(1)}% (${l.ci_low !== null ? (l.ci_low * 100).toFixed(1) : 'n/a'}–${l.ci_high !== null ? (l.ci_high * 100).toFixed(1) : 'n/a'}%)`).join('; ')] : []),
      ...(g.rmst ? [`- **RMST (tau = ${g.rmst.tau})**: ${g.rmst.rmst.toFixed(4)} (SE ${g.rmst.se.toFixed(4)})`] : [])
    ]),
    '',
    ...(logRankResult.available
      ? [`**Log-rank**: chi-square = ${logRankResult.chi_square.toFixed(4)}, df = ${logRankResult.df}, p = ${logRankResult.p_value.toPrecision(4)}`]
      : [`**Log-rank**: not available (${logRankResult.reason})`]),
    ...(rmstComparison && rmstComparison.delta_rmst !== undefined
      ? [`**Delta-RMST**: ${rmstComparison.delta_rmst.toFixed(4)} (95% CI ${rmstComparison.ci_low.toFixed(4)} to ${rmstComparison.ci_high.toFixed(4)}), p = ${rmstComparison.p_value.toPrecision(4)}`]
      : []),
    '',
    `Links: ${LINKS.tool_zh} · ${LINKS.tool_en} · ${LINKS.github}`,
    '',
    `_${COMPLIANCE}_`
  ];
  return { data, markdown: md.join('\n') };
}

export const __testing = { kmCurve, logRank, rmstForGroup, medianSurvival };
