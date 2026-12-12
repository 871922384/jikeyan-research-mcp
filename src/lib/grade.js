/**
 * GRADE certainty grading and summary-of-findings (SoF) risk translation.
 *
 * Ratio effects are converted to absolute risks from a user-supplied assumed
 * control risk (ACR). OR uses the standard logistic identity, RR is a direct
 * multiplication, and HR uses the exponential-survival identity
 * 1 - (1 - p0)^HR. Absolute risk difference (ARD) and the Altman (1998)
 * NNT/NNTH confidence interval are derived from the same transformed bounds.
 */

export const RATIO_MEASURES = new Set(['OR', 'RR', 'HR']);
export const CERTAINTY_LEVELS = {
  4: { level: 'High', symbol: '⊕⊕⊕⊕' },
  3: { level: 'Moderate', symbol: '⊕⊕⊕◯' },
  2: { level: 'Low', symbol: '⊕⊕◯◯' },
  1: { level: 'Very Low', symbol: '⊕◯◯◯' }
};

export function correspondingRisk(measure, effect, baseline) {
  if (!(baseline > 0 && baseline < 1)) {
    throw new Error(`Assumed risk must be in (0, 1), got ${baseline}`);
  }
  if (measure === 'OR') {
    return (effect * baseline) / (1 - baseline + effect * baseline);
  }
  if (measure === 'RR') {
    return Math.min(1, effect * baseline);
  }
  if (measure === 'HR') {
    return 1 - Math.pow(1 - baseline, effect);
  }
  throw new Error(`No absolute-risk translation for measure ${measure}`);
}

function nntInterval(riskDifferenceLow, riskDifferenceHigh) {
  if (riskDifferenceLow > 0) {
    return {
      type: 'NNTH',
      low: 1 / riskDifferenceHigh,
      high: 1 / riskDifferenceLow,
      spans_null: false,
      text: `${formatNumber(1 / riskDifferenceHigh)} to ${formatNumber(1 / riskDifferenceLow)}`
    };
  }
  if (riskDifferenceHigh < 0) {
    return {
      type: 'NNTB',
      low: 1 / Math.abs(riskDifferenceLow),
      high: 1 / Math.abs(riskDifferenceHigh),
      spans_null: false,
      text: `${formatNumber(1 / Math.abs(riskDifferenceLow))} to ${formatNumber(1 / Math.abs(riskDifferenceHigh))}`
    };
  }
  return {
    type: 'crosses null',
    low: null,
    high: null,
    spans_null: true,
    text: `NNTB ${formatNumber(1 / Math.abs(riskDifferenceLow))} to ∞ to NNTH ${formatNumber(1 / riskDifferenceHigh)}`
  };
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return '∞';
  return Number(value.toFixed(2)).toString();
}

export function gradeCertainty(startingScore, downgrades = {}, upgrades = {}) {
  const downgradeTotal = Object.values(downgrades).reduce((sum, value) => sum + (value || 0), 0);
  const upgradeTotal = Object.values(upgrades).reduce((sum, value) => sum + (value || 0), 0);
  const score = Math.max(1, Math.min(4, startingScore - downgradeTotal + upgradeTotal));
  return {
    starting_score: startingScore,
    downgrade_total: downgradeTotal,
    upgrade_total: upgradeTotal,
    score,
    ...CERTAINTY_LEVELS[score]
  };
}

/**
 * Compute one summary-of-findings row.
 * @param {object} outcome validated outcome object
 */
export function summariseOutcome(outcome) {
  const ratio = RATIO_MEASURES.has(outcome.measure);
  const starting = outcome.study_design === 'rct' ? 4 : 2;
  const certainty = gradeCertainty(starting, outcome.downgrades, outcome.upgrades);

  const row = {
    name: outcome.name,
    study_design: outcome.study_design,
    measure: outcome.measure,
    effect: outcome.effect,
    ci_low: outcome.ci_low,
    ci_high: outcome.ci_high,
    certainty,
    relative_effect_text: `${formatNumber(outcome.effect)} (95% CI ${formatNumber(outcome.ci_low)} to ${formatNumber(outcome.ci_high)})`
  };

  if (!ratio) {
    return {
      ...row,
      risk_applicable: false,
      assumed_risk_per_1000: null,
      corresponding_risk_per_1000: null,
      absolute_risk_difference_per_1000: null,
      nnt: null,
      note: 'MD/SMD effects are mean differences and are not translated into absolute risks or NNT.'
    };
  }

  if (!(outcome.acr > 0 && outcome.acr < 1)) {
    throw new Error(`${outcome.name}: acr (assumed control risk) is required in (0, 1) for ${outcome.measure}`);
  }

  const baseline = outcome.acr;
  const risk = correspondingRisk(outcome.measure, outcome.effect, baseline);
  const riskLow = correspondingRisk(outcome.measure, outcome.ci_low, baseline);
  const riskHigh = correspondingRisk(outcome.measure, outcome.ci_high, baseline);
  const difference = risk - baseline;
  const differenceLow = riskLow - baseline;
  const differenceHigh = riskHigh - baseline;

  const pointType = difference < 0 ? 'NNTB' : difference > 0 ? 'NNTH' : 'NNT';
  const nnt = difference === 0 ? null : 1 / Math.abs(difference);
  const interval = nntInterval(differenceLow, differenceHigh);

  return {
    ...row,
    risk_applicable: true,
    assumed_risk_per_1000: baseline * 1000,
    corresponding_risk_per_1000: risk * 1000,
    corresponding_risk_ci_per_1000: [riskLow * 1000, riskHigh * 1000],
    absolute_risk_difference_per_1000: difference * 1000,
    absolute_risk_difference_ci_per_1000: [differenceLow * 1000, differenceHigh * 1000],
    nnt: {
      type: pointType,
      value: nnt,
      ci: interval,
      altman_1998: true,
      text: difference === 0
        ? 'No absolute risk difference'
        : `${pointType} ${formatNumber(nnt)} (95% CI ${interval.text})`
    },
    note: outcome.measure === 'HR'
      ? 'HR risk translation uses the exponential-survival identity 1 - (1 - p0)^HR.'
      : outcome.measure === 'OR'
        ? 'OR risk translation uses p1 = OR*p0 / (1 - p0 + OR*p0).'
        : 'RR risk translation uses p1 = RR*p0.'
  };
}

export function renderingRows(rows) {
  return rows.map(row => ({
    ...row,
    assumption: row.assumed_risk_per_1000 === null ? '—' : `${formatNumber(row.assumed_risk_per_1000)} per 1,000`,
    corresponding: row.corresponding_risk_per_1000 === null ? '—' : `${formatNumber(row.corresponding_risk_per_1000)} per 1,000`,
    ard: row.absolute_risk_difference_per_1000 === null
      ? '—'
      : `${row.absolute_risk_difference_per_1000 > 0 ? '+' : ''}${formatNumber(row.absolute_risk_difference_per_1000)} per 1,000`,
    nntText: row.nnt ? row.nnt.text : '—'
  }));
}

export function renderMarkdown(rows) {
  const lines = [
    '# GRADE summary of findings',
    '',
    '| Outcome | Design | Assumed risk | Corresponding risk | Relative effect (95% CI) | ARD | NNT / NNTH (95% CI) | Certainty |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |'
  ];
  for (const row of renderingRows(rows)) {
    lines.push(`| ${row.name} | ${row.study_design} | ${row.assumption} | ${row.corresponding} | ${row.relative_effect_text} | ${row.ard} | ${row.nntText} | ${row.certainty.level} ${row.certainty.symbol} |`);
  }
  lines.push('');
  lines.push('_Certainty starts at High for randomised trials and Low for observational studies, then applies up to five GRADE downgrades and three upgrades._');
  return lines.join('\n');
}

const latexEscape = text => String(text).replace(/[%&_#]/g, character => `\\${character}`);

export function renderLatex(rows) {
  const lines = [
    '\\begin{table}[htbp]',
    '\\centering',
    '\\caption{GRADE summary of findings}',
    '\\begin{tabular}{llrrlll}',
    '\\toprule',
    'Outcome & Design & Assumed risk & Corresponding risk & Relative effect (95\\% CI) & Certainty & NNT / NNTH \\\\',
    '\\midrule'
  ];
  for (const row of renderingRows(rows)) {
    lines.push([
      latexEscape(row.name),
      row.study_design,
      row.assumption,
      row.corresponding,
      latexEscape(row.relative_effect_text),
      `${row.certainty.level} ${row.certainty.symbol}`,
      latexEscape(row.nntText)
    ].join(' & ') + ' \\\\');
  }
  lines.push('\\bottomrule', '\\end{tabular}', '\\end{table}');
  return lines.join('\n');
}
