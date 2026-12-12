import { z } from 'zod';
import {
  aalenJohansen, cifAt, ciAt, grayTest, kmBiasAt, seAt, stepValue
} from '../lib/competingrisks.js';

export const name = 'analyze_competing_risks_cif';
export const title = 'Competing-risks Aalen-Johansen CIF and Gray test';
export const description = 'Pure-mathematical competing-risks engine for research methodology: per-group Aalen-Johansen cumulative incidence functions (CIF) for every cause with the Aalen (1978) influence-function standard error and log-log 95% confidence intervals, CIF and the naive 1 - KM over-estimate bias at user landmarks, the partition identity sum_k CIF_k + S_event_free = 1, and, when two or more groups are supplied, the exact Gray (1988) K-sample subdistribution-hazard test (chi-square, df, p) that collapses to the Mantel-Haenszel log-rank test when no competing events are present. Research-methodology competing-risks statistics only; it is not a medical diagnostic or clinical prognosis tool.';

const observation = z.object({
  time: z.number().finite().min(0).describe('Follow-up time (>= 0), any consistent unit.'),
  status: z.number().int().min(0).max(20)
    .describe('0 = censored, 1 = target cause, 2..20 = competing causes.'),
  group: z.string().min(1).max(80).optional()
    .describe('Optional group label; observations without a label form group "all".')
}).strict();

export const inputSchema = z.object({
  observations: z.array(observation).min(2).max(20000)
    .describe('At least two observations, each {time >= 0, status 0..20, group?}.'),
  cause: z.number().int().min(1).max(20).default(1)
    .describe('Target cause whose CIF and Gray test are reported (default 1).'),
  landmarks: z.array(z.number().finite().gt(0)).min(1).max(50).optional()
    .describe('Optional times at which to report CIF, SE, log-log 95% CI, 1 - KM and bias, e.g. [12, 24, 36].')
}).strict();

export const LINKS = {
  stats_zh: 'https://jikeyan.cn/stats/competing-risks-analysis/',
  stats_en: 'https://global.jikeyan.cn/en/stats/competing-risks-analysis/',
  glossary_zh: 'https://jikeyan.cn/glossary/fine-gray-competing-risks/',
  glossary_en: 'https://global.jikeyan.cn/en/glossary/fine-gray-competing-risks/',
  calculator_zh: 'https://jikeyan.cn/calculators/survival-logrank/',
  calculator_en: 'https://global.jikeyan.cn/en/calculators/survival-logrank/',
  github: 'https://github.com/871922384/clinical-competing-risks-cif-cli'
};

export const COMPLIANCE = '仅用于科研方法学竞争风险统计，不构成医疗诊断或临床预后评估。Research-methodology competing-risks statistics only; this is not a medical diagnostic tool, not a clinical prognosis or treatment recommendation, and must not guide patient-level care.';

const round = (value, digits = 12) => (value === null || value === undefined
  ? null
  : Number(value.toPrecision(digits)));

function groupObservations(observations) {
  const map = new Map();
  for (const obs of observations) {
    const key = obs.group ?? 'all';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(obs);
  }
  return map;
}

function summariseGroup(label, rows, cause, landmarks) {
  const times = rows.map(r => r.time);
  const status = rows.map(r => r.status);
  if (!status.includes(cause)) {
    throw new Error(`group "${label}": cause ${cause} has no events; choose a cause present in the data`);
  }
  const fit = aalenJohansen(times, status);

  let maxError = 0;
  for (let i = 0; i < fit.eventTimes.length; i++) {
    const total = fit.survival[i] + fit.causes.reduce((sum, c) => sum + fit.curves.get(c).cif[i], 0);
    maxError = Math.max(maxError, Math.abs(total - 1));
  }

  const curve = fit.curves.get(cause);
  const landmarkRows = (landmarks ?? []).map(time => {
    const km = stepValue(fit.eventTimes, fit.kmComplement.get(cause), time);
    const ci = ciAt(fit, cause, time);
    return {
      time,
      cif: round(cifAt(fit, cause, time)),
      se: round(seAt(fit, cause, time)),
      ci_low: round(ci.lower),
      ci_high: round(ci.upper),
      one_minus_km: round(km),
      bias: round(kmBiasAt(fit, cause, time)),
      n_at_risk: times.filter(t => t >= time).length
    };
  });

  return {
    group: label,
    n: fit.n,
    causes: fit.causes,
    event_count: fit.eventTimes.length,
    events_by_cause: Object.fromEntries(fit.causes.map(c =>
      [c, fit.eventsByCause.get(c).reduce((a, b) => a + b, 0)])),
    partition: { identity: 'sum_k CIF_k + S_event_free = 1', max_abs_error: round(maxError), ok: maxError < 1e-9 },
    landmarks: landmarkRows,
    curve: {
      times: fit.eventTimes,
      survival: fit.survival.map(v => round(v)),
      n_at_risk: fit.nAtRisk,
      n_events: fit.nEvents,
      cif: curve.cif.map(v => round(v)),
      se: curve.se.map(v => round(v)),
      ci_low: curve.lower.map(v => round(v)),
      ci_high: curve.upper.map(v => round(v)),
      one_minus_km: fit.kmComplement.get(cause).map(v => round(v)),
      bias: fit.kmComplement.get(cause).map((v, i) => round(v - curve.cif[i]))
    }
  };
}

export function run(params) {
  const p = inputSchema.parse(params);
  const grouped = groupObservations(p.observations);
  const groups = [...grouped.entries()].map(([label, rows]) =>
    summariseGroup(label, rows, p.cause, p.landmarks));

  const labels = [...grouped.keys()];
  let gray;
  if (labels.length >= 2) {
    const times = p.observations.map(r => r.time);
    const status = p.observations.map(r => r.status);
    const group = p.observations.map(r => r.group ?? 'all');
    const result = grayTest(times, status, group, p.cause);
    gray = {
      available: true,
      method: 'Gray (1988) K-sample subdistribution-hazard test',
      groups: result.groups,
      statistic: round(result.statistic),
      df: result.df,
      p_value: round(result.pValue),
      scores: result.scores.map(v => round(v)),
      note: status.includes(p.cause) && !status.some(s => s !== 0 && s !== p.cause)
        ? 'No competing events: Gray test reduces exactly to the Mantel-Haenszel log-rank test.'
        : 'Competing events present: faithful Gray covariance recursion (cmprsk::cuminc).'
    };
  } else {
    gray = {
      available: false,
      reason: 'Gray test requires at least two groups; supply a group label to compare CIFs.'
    };
  }

  const data = {
    tool: name,
    cause: p.cause,
    group_count: groups.length,
    groups,
    gray_test: gray,
    compliance: COMPLIANCE,
    links: LINKS
  };

  const md = [
    `# Competing-risks CIF (cause ${p.cause})`,
    '',
    `- **Groups**: ${groups.length}`,
    `- **Partition check**: ${groups.every(g => g.partition.ok) ? 'sum_k CIF_k + S_event_free = 1 at every event time' : 'partition error detected'}`,
    ...(gray.available
      ? [`- **Gray test**: chi-square = ${gray.statistic.toPrecision(6)}, df = ${gray.df}, p = ${gray.p_value.toPrecision(4)}`]
      : [`- **Gray test**: not available (${gray.reason})`]),
    '',
    '| Group | n | Target events | CIF at landmarks |',
    '| --- | --- | --- | --- |',
    ...groups.map(g => {
      const lm = g.landmarks.length
        ? g.landmarks.map(x => `t=${x.time}: ${x.cif.toPrecision(4)} (${x.ci_low === null ? 'NA' : x.ci_low.toPrecision(4)}–${x.ci_high === null ? 'NA' : x.ci_high.toPrecision(4)}), 1-KM ${x.one_minus_km.toPrecision(4)}, bias ${x.bias.toPrecision(3)}`).join('; ')
        : '—';
      return `| ${g.group} | ${g.n} | ${g.events_by_cause[p.cause] ?? 0} | ${lm} |`;
    }),
    '',
    ...(groups.some(g => g.landmarks.length)
      ? ['The naive 1 - KM curve treats competing events as censoring and over-estimates the CIF; bias = (1 - KM) - CIF.', '']
      : []),
    `Links: ${LINKS.stats_zh} · ${LINKS.stats_en} · ${LINKS.github}`,
    '',
    `_${COMPLIANCE}_`
  ];

  return { data, markdown: md.join('\n') };
}

export const __testing = { summariseGroup, groupObservations };
