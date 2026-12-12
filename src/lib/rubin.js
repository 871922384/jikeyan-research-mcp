/**
 * Rubin's Rules (1987) with the Barnard-Rubin (1999) small-sample degrees of
 * freedom, plus a binary-outcome tipping-point grid.
 *
 * Definitions follow R's `mice::pool()` / Barnard-Rubin:
 *   Qbar = mean(Q_i), Ubar = mean(U_i), B = var(Q_i)
 *   T = Ubar + (1 + 1/m) B
 *   RIV = (1 + 1/m) B / Ubar
 *   lambda = (1 + 1/m) B / T
 *   df_old = (m - 1) / lambda^2
 *   df_obs = (df_com + 1) / (df_com + 3) * df_com * (1 - lambda)
 *   df_adj = df_obs * df_old / (df_obs + df_old)
 *   FMI = lambda + 2 (1 - lambda) / (df_old + 3)
 */

import { normalTwoSidedP, studentTQuantile, studentTTwoSidedP } from './biostats.js';

export function poolRubin(imputations, options = {}) {
  const m = imputations.length;
  if (!(m >= 2)) throw new Error('Rubin pooling requires at least two imputations');

  const estimates = imputations.map(item => item.estimate);
  const variances = imputations.map(item => (item.variance !== undefined ? item.variance : item.se ** 2));
  for (let i = 0; i < m; i++) {
    if (!Number.isFinite(estimates[i])) throw new Error(`imputations[${i}].estimate must be finite`);
    if (!(variances[i] > 0)) throw new Error(`imputations[${i}] needs se > 0 or variance > 0`);
  }

  const qbar = estimates.reduce((sum, value) => sum + value, 0) / m;
  const ubar = variances.reduce((sum, value) => sum + value, 0) / m;
  const between = estimates.reduce((sum, value) => sum + (value - qbar) ** 2, 0) / (m - 1);
  const total = ubar + (1 + 1 / m) * between;
  const pooledSe = Math.sqrt(total);
  const riv = ((1 + 1 / m) * between) / ubar;
  const lambda = ((1 + 1 / m) * between) / total;
  const dfOld = lambda > 0 ? (m - 1) / (lambda * lambda) : Infinity;

  const dfCom = options.dfCom ?? 1e6;
  if (!(dfCom > 0)) throw new Error('df_com must be positive');
  const dfObs = lambda < 1
    ? ((dfCom + 1) / (dfCom + 3)) * dfCom * (1 - lambda)
    : 0;
  const dfAdj = dfObs + dfOld > 0
    ? (dfObs * dfOld) / (dfObs + dfOld)
    : dfCom;

  const alpha = options.alpha ?? 0.05;
  if (!(alpha > 0 && alpha < 1)) throw new Error('alpha must be in (0, 1)');
  const tCritical = studentTQuantile(1 - alpha / 2, dfAdj);
  const statistic = qbar / pooledSe;
  const pValue = studentTTwoSidedP(statistic, dfAdj);
  const fmi = lambda + (2 * (1 - lambda)) / (dfOld + 3);

  return {
    method: "Rubin's Rules (1987) with Barnard-Rubin (1999) degrees of freedom",
    m,
    estimates,
    variances,
    qbar,
    ubar,
    between,
    total,
    pooled_se: pooledSe,
    riv,
    lambda,
    fmi,
    fmi_simple: lambda,
    df_old: dfOld,
    df_obs: dfObs,
    df_adj: dfAdj,
    df_com: dfCom,
    alpha,
    level: 1 - alpha,
    t_critical: tCritical,
    ci_low: qbar - tCritical * pooledSe,
    ci_high: qbar + tCritical * pooledSe,
    t_statistic: statistic,
    p_value: pValue
  };
}

function oddsRatio(a, b, c, d) {
  const zero = a === 0 || b === 0 || c === 0 || d === 0;
  const aa = zero ? a + 0.5 : a;
  const bb = zero ? b + 0.5 : b;
  const cc = zero ? c + 0.5 : c;
  const dd = zero ? d + 0.5 : d;
  return (aa * dd) / (bb * cc);
}

function binaryScenario(events1, total1, events0, total0, alpha) {
  const risk1 = events1 / total1;
  const risk0 = events0 / total0;
  const riskDifference = risk1 - risk0;
  const riskRatio = risk0 === 0 ? (risk1 === 0 ? 1 : Infinity) : risk1 / risk0;
  const or = oddsRatio(events1, total1 - events1, events0, total0 - events0);
  const pooled = (events1 + events0) / (total1 + total0);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / total1 + 1 / total0));
  const z = se > 0 ? riskDifference / se : 0;
  const pValue = se > 0 ? normalTwoSidedP(z) : 1;

  return {
    events_1: events1,
    total_1: total1,
    risk_1: risk1,
    events_0: events0,
    total_0: total0,
    risk_0: risk0,
    risk_difference: riskDifference,
    risk_ratio: Number.isFinite(riskRatio) ? riskRatio : null,
    odds_ratio: or,
    z,
    p_value: pValue,
    significant: pValue < alpha
  };
}

export function tippingBinary(input) {
  const { e1, n1_obs, n1_miss, e0, n0_obs, n0_miss } = input;
  const alpha = input.alpha ?? 0.05;
  for (const [name, value] of Object.entries({ e1, n1_obs, n1_miss, e0, n0_obs, n0_miss })) {
    if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a non-negative integer`);
  }
  if (n1_obs < 1 || n0_obs < 1) throw new Error('Observed group sizes must be at least 1');
  if (e1 > n1_obs) throw new Error('e1 must be <= n1_obs');
  if (e0 > n0_obs) throw new Error('e0 must be <= n0_obs');

  const total1 = n1_obs + n1_miss;
  const total0 = n0_obs + n0_miss;
  // MAR anchor: the observed complete-case risk in each arm.
  const mar = binaryScenario(e1, n1_obs, e0, n0_obs, alpha);

  // Group 1 is treated as the intervention: lower event risk is favourable.
  const best = binaryScenario(e1, total1, e0 + n0_miss, total0, alpha);
  const worst = binaryScenario(e1 + n1_miss, total1, e0, total0, alpha);

  const levels = Array.from({ length: 5 }, (_, k) => Math.round((k * n1_miss) / 4));
  const levels0 = Array.from({ length: 5 }, (_, k) => Math.round((k * n0_miss) / 4));
  const grid = [];
  for (const extra1 of levels) {
    for (const extra0 of levels0) {
      grid.push({
        extra_events_1: extra1,
        extra_events_0: extra0,
        ...binaryScenario(e1 + extra1, total1, e0 + extra0, total0, alpha)
      });
    }
  }

  const sign = value => (Math.abs(value) < 1e-12 ? 0 : Math.sign(value));
  const flips = grid.filter(cell =>
    cell.significant !== mar.significant ||
    sign(cell.risk_difference) !== sign(mar.risk_difference)
  );

  const baselineRow = grid.filter(cell => cell.extra_events_0 === 0);
  const firstSignificanceFlip = baselineRow.find(cell => cell.significant !== mar.significant) ?? null;
  const firstDirectionFlip = baselineRow.find(cell => sign(cell.risk_difference) !== sign(mar.risk_difference)) ?? null;

  return {
    assumption: 'Group 1 is the intervention and a lower event risk is favourable; missing group-1 events are varied from 0 to all missing.',
    alpha,
    mar: { label: 'MAR complete-case anchor', ...mar },
    best_case: { label: 'Best case for group 1 (no missing events in group 1, all missing events in group 0)', ...best },
    worst_case: { label: 'Worst case for group 1 (all missing events in group 1, no missing events in group 0)', ...worst },
    grid,
    flip_summary: {
      total_cells: grid.length,
      flipped_cells: flips.length,
      first_significance_flip_extra_events_1: firstSignificanceFlip
        ? firstSignificanceFlip.extra_events_1
        : null,
      first_direction_flip_extra_events_1: firstDirectionFlip
        ? firstDirectionFlip.extra_events_1
        : null,
      cells: flips.map(cell => ({
        extra_events_1: cell.extra_events_1,
        extra_events_0: cell.extra_events_0,
        risk_difference: cell.risk_difference,
        p_value: cell.p_value,
        significant: cell.significant
      }))
    }
  };
}
