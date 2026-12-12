/**
 * Aalen-Johansen cumulative incidence functions (CIF) and Gray's (1988)
 * K-sample test for competing-risks survival data.
 *
 * The CIF is estimated as
 *
 *   F_k(t) = sum_{t_j <= t} S(t_j^-) * d_kj / n_j
 *
 * with S the all-cause event-free survival. The standard error is the
 * infinitesimal-jackknife (Aalen 1978 influence-function) variance accumulated
 * subject by subject exactly as R's survival::survfit does for a multi-state
 * Surv object, so estimates agree with R 4.6.1 to ~1e-12. Confidence limits use
 * the complementary log-log transformation that survfit(conf.type = "log-log")
 * applies to state probabilities.
 *
 * Gray's test is a faithful port of the score and covariance recursion in
 * Robert Gray's crstm.f (the engine behind cmprsk::cuminc); with no competing
 * events it collapses to the exact Mantel-Haenszel log-rank test.
 */

import { chiSquareSf } from './biostats.js';
import { inverseNormalCdf } from './stats.js';

/** Right-continuous step-function value at t (0 before the first time). */
export function stepValue(times, values, t) {
  let value = 0;
  for (let i = 0; i < times.length; i++) {
    if (times[i] <= t) value = values[i];
    else break;
  }
  return value;
}

/** Complementary log-log interval, mirroring survfit's convention. */
export function loglogCi(p, se, z) {
  if (se <= 0) return { lower: p, upper: p };
  if (p <= 0) return { lower: 0, upper: null };
  if (p >= 1) return { lower: null, upper: 1 };
  const logp = Math.log(p);
  const se2 = (z * se) / (p * logp);
  const base = Math.log(-logp);
  return {
    lower: Math.exp(-Math.exp(base - se2)),
    upper: Math.exp(-Math.exp(base + se2))
  };
}

/**
 * Fit the Aalen-Johansen CIF for every cause in `status`.
 * status: 0 censored, 1 target cause, 2, 3, ... competing causes.
 */
export function aalenJohansen(times, status, confLevel = 0.95) {
  const n = times.length;
  if (n !== status.length) throw new Error('times and status must have the same length');
  if (n === 0) throw new Error('empty input');
  if (times.some(t => t < 0)) throw new Error('times must be non-negative');

  const causes = [...new Set(status.filter(s => s !== 0))].sort((a, b) => a - b);
  if (causes.length === 0) throw new Error('no events found (all status are 0)');
  const states = [0, ...causes];
  const stateIndex = new Map(states.map((s, i) => [s, i]));
  const nstate = states.length;
  const eventTimes = [...new Set(times.filter((_, i) => status[i] !== 0))].sort((a, b) => a - b);
  const z = inverseNormalCdf(1 - (1 - confLevel) / 2);

  const U = Array.from({ length: n }, () => new Array(nstate).fill(0));
  const p = [1, ...new Array(nstate - 1).fill(0)];

  const rows = {
    survival: [], nAtRisk: [], nEvents: [],
    eventsByCause: new Map(causes.map(c => [c, []])),
    cif: new Map(causes.map(c => [c, []])),
    se: new Map(causes.map(c => [c, []])),
    lower: new Map(causes.map(c => [c, []])),
    upper: new Map(causes.map(c => [c, []]))
  };

  for (const t of eventTimes) {
    const atRisk = [];
    for (let i = 0; i < n; i++) if (times[i] >= t) atRisk.push(i);
    const events = [];
    for (let i = 0; i < n; i++) if (times[i] === t && status[i] !== 0) events.push([i, status[i]]);
    const Y = atRisk.length;
    const d = events.length;
    const dk = new Map(causes.map(c => [c, 0]));
    for (const [, c] of events) dk.set(c, dk.get(c) + 1);
    const p0 = p[0];

    // (1) Propagate the influence through the transition matrix (I + H).
    for (let i = 0; i < n; i++) {
      const u0 = U[i][0];
      U[i][0] = u0 * (1 - d / Y);
      for (const c of causes) U[i][stateIndex.get(c)] += (u0 * dk.get(c)) / Y;
    }

    // (2) Direct influence of the realised transitions.
    for (const [i, c] of events) {
      U[i][0] -= p0 / Y;
      U[i][stateIndex.get(c)] += p0 / Y;
    }

    // (3) Influence from estimating the at-risk denominator.
    for (const c of causes) {
      if (dk.get(c) > 0) {
        const htemp = dk.get(c) / (Y * Y);
        for (const i of atRisk) {
          U[i][0] += p0 * htemp;
          U[i][stateIndex.get(c)] -= p0 * htemp;
        }
      }
    }

    // (4) Update the state distribution in the same order as survfit.
    p[0] = p0 * (1 - d / Y);
    for (const c of causes) p[stateIndex.get(c)] += (p0 * dk.get(c)) / Y;

    rows.survival.push(p[0]);
    rows.nAtRisk.push(Y);
    rows.nEvents.push(d);

    for (const c of causes) {
      const j = stateIndex.get(c);
      const value = p[j];
      let variance = 0;
      for (let i = 0; i < n; i++) variance += U[i][j] * U[i][j];
      const se = variance > 0 ? Math.sqrt(variance) : 0;
      const { lower, upper } = loglogCi(value, se, z);
      rows.cif.get(c).push(value);
      rows.se.get(c).push(se);
      rows.lower.get(c).push(lower);
      rows.upper.get(c).push(upper);
      rows.eventsByCause.get(c).push(dk.get(c));
    }
  }

  // Naive 1 - KM per cause (competing events treated as censoring).
  const kmComplement = new Map();
  for (const c of causes) {
    let surv = 1;
    const out = [];
    for (let idx = 0; idx < eventTimes.length; idx++) {
      const dk = rows.eventsByCause.get(c)[idx];
      const Y = rows.nAtRisk[idx];
      if (dk > 0 && Y > 0) surv *= 1 - dk / Y;
      out.push(1 - surv);
    }
    kmComplement.set(c, out);
  }

  const curves = new Map(causes.map(c => [c, {
    times: eventTimes,
    cif: rows.cif.get(c),
    se: rows.se.get(c),
    lower: rows.lower.get(c),
    upper: rows.upper.get(c)
  }]));

  return {
    n,
    causes,
    eventTimes,
    survival: rows.survival,
    nAtRisk: rows.nAtRisk,
    nEvents: rows.nEvents,
    eventsByCause: rows.eventsByCause,
    curves,
    kmComplement,
    confLevel
  };
}

export const cifAt = (result, cause, t) =>
  stepValue(result.curves.get(cause).times, result.curves.get(cause).cif, t);

export const seAt = (result, cause, t) =>
  stepValue(result.curves.get(cause).times, result.curves.get(cause).se, t);

export const ciAt = (result, cause, t) => {
  const curve = result.curves.get(cause);
  return {
    lower: stepValue(curve.times, curve.lower, t),
    upper: stepValue(curve.times, curve.upper, t)
  };
};

/** Bias (1 - KM)(t) - CIF(t) of the naive complement at t. */
export const kmBiasAt = (result, cause, t) =>
  stepValue(result.eventTimes, result.kmComplement.get(cause), t) - cifAt(result, cause, t);

function tryInvert(matrix) {
  const m = matrix.length;
  const aug = matrix.map((row, i) => [...row, ...Array.from({ length: m }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < m; col++) {
    let pivot = col;
    for (let row = col + 1; row < m; row++) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[pivot][col])) pivot = row;
    }
    if (Math.abs(aug[pivot][col]) < 1e-12) return null;
    [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const inv = 1 / aug[col][col];
    aug[col] = aug[col].map(value => value * inv);
    for (let row = 0; row < m; row++) {
      if (row !== col && aug[row][col] !== 0) {
        const factor = aug[row][col];
        aug[row] = aug[row].map((value, j) => value - factor * aug[col][j]);
      }
    }
  }
  return aug.map(row => row.slice(m));
}

/** One-stratum Gray score vector and covariance matrix (0-indexed groups). */
function scoreAndVariance(times, codes, groups, ng, rho) {
  const n = times.length;
  const ng1 = ng - 1;

  const rs = new Array(ng).fill(0);
  for (const g of groups) rs[g] += 1;

  const s = new Array(ng1).fill(0);
  const v = Array.from({ length: ng1 }, () => new Array(ng1).fill(0));

  const f1m = new Array(ng).fill(0);
  const f1 = new Array(ng).fill(0);
  const skmm = new Array(ng).fill(1);
  const skm = new Array(ng).fill(1);
  const v3 = new Array(ng).fill(0);
  const v2 = Array.from({ length: ng1 }, () => new Array(ng).fill(0));
  const c = Array.from({ length: ng }, () => new Array(ng).fill(0));

  let fm = 0;
  let f = 0;
  let ll = 0;

  while (ll < n) {
    let lu = ll;
    while (lu + 1 < n && times[lu + 1] === times[ll]) lu += 1;

    const d = Array.from({ length: 3 }, () => new Array(ng).fill(0));
    for (let i = ll; i <= lu; i++) d[codes[i]][groups[i]] += 1;
    const nd1 = d[1].reduce((a, b) => a + b, 0);
    const nd2 = d[2].reduce((a, b) => a + b, 0);

    if (nd1 !== 0 || nd2 !== 0) {
      let tr = 0;
      let tq = 0;
      for (let i = 0; i < ng; i++) {
        if (rs[i] <= 0) continue;
        const td = d[1][i] + d[2][i];
        skm[i] = (skmm[i] * (rs[i] - td)) / rs[i];
        f1[i] = f1m[i] + (skmm[i] * d[1][i]) / rs[i];
        tr += rs[i] / skmm[i];
        tq += (rs[i] * (1 - f1m[i])) / skmm[i];
      }
      f = fm + nd1 / tr;
      const fb = (1 - fm) ** rho;

      const a = Array.from({ length: ng }, () => new Array(ng).fill(0));
      for (let i = 0; i < ng; i++) {
        if (rs[i] <= 0) continue;
        const t1 = rs[i] / skmm[i];
        a[i][i] = fb * t1 * (1 - t1 / tr);
        if (a[i][i] !== 0) c[i][i] += (a[i][i] * nd1) / (tr * (1 - fm));
        for (let j = i + 1; j < ng; j++) {
          if (rs[j] <= 0) continue;
          a[i][j] = (-fb * t1 * rs[j]) / (skmm[j] * tr);
          if (a[i][j] !== 0) c[i][j] += (a[i][j] * nd1) / (tr * (1 - fm));
        }
      }

      for (let i = 1; i < ng; i++) {
        for (let j = 0; j < i; j++) {
          a[i][j] = a[j][i];
          c[i][j] = c[j][i];
        }
      }

      for (let i = 0; i < ng1; i++) {
        if (rs[i] <= 0) continue;
        s[i] += fb * (d[1][i] - (nd1 * rs[i] * (1 - f1m[i])) / (skmm[i] * tq));
      }

      if (nd1 > 0) {
        for (let k = 0; k < ng; k++) {
          if (rs[k] <= 0) continue;
          let t4 = 1;
          if (skm[k] > 0) t4 = 1 - (1 - f) / skm[k];
          let t5 = 1;
          if (nd1 > 1) {
            const denom = tr * skmm[k] - 1;
            if (denom !== 0) t5 = 1 - (nd1 - 1) / denom;
          }
          const t3 = (t5 * skmm[k] * nd1) / (tr * rs[k]);
          v3[k] += t4 * t4 * t3;
          for (let i = 0; i < ng1; i++) {
            const t1 = a[i][k] - t4 * c[i][k];
            v2[i][k] += t1 * t4 * t3;
            for (let j = 0; j <= i; j++) {
              const t2 = a[j][k] - t4 * c[j][k];
              v[i][j] += t1 * t2 * t3;
            }
          }
        }
      }

      if (nd2 > 0) {
        for (let k = 0; k < ng; k++) {
          if (skm[k] <= 0 || d[2][k] <= 0) continue;
          const t4 = (1 - f) / skm[k];
          let t5 = 1;
          if (d[2][k] > 1) t5 = 1 - (d[2][k] - 1) / (rs[k] - 1);
          const t6 = rs[k];
          const t3 = (t5 * skmm[k] ** 2 * d[2][k]) / (t6 ** 2);
          v3[k] += t4 * t4 * t3;
          for (let i = 0; i < ng1; i++) {
            const t1 = t4 * c[i][k];
            v2[i][k] -= t1 * t4 * t3;
            for (let j = 0; j <= i; j++) {
              const t2 = t4 * c[j][k];
              v[i][j] += t1 * t2 * t3;
            }
          }
        }
      }
    }

    if (lu >= n - 1) break;
    for (let i = ll; i <= lu; i++) rs[groups[i]] -= 1;
    fm = f;
    for (let i = 0; i < ng; i++) {
      f1m[i] = f1[i];
      skmm[i] = skm[i];
    }
    ll = lu + 1;
  }

  // Fold the c / v2 / v3 corrections into the covariance matrix.
  for (let i = 0; i < ng1; i++) {
    for (let j = 0; j <= i; j++) {
      for (let k = 0; k < ng; k++) {
        v[i][j] += c[i][k] * c[j][k] * v3[k];
        v[i][j] += c[i][k] * v2[j][k];
        v[i][j] += c[j][k] * v2[i][k];
      }
    }
  }
  for (let i = 0; i < ng1; i++) {
    for (let j = 0; j < i; j++) v[j][i] = v[i][j];
  }

  return { s, v };
}

/** Exact Mantel-Haenszel log-rank score and hypergeometric covariance. */
function logrankIdentity(times, status, groups, ng) {
  const ng1 = ng - 1;
  const score = new Array(ng1).fill(0);
  const cov = Array.from({ length: ng1 }, () => new Array(ng1).fill(0));
  const eventTimes = [...new Set(times.filter((_, i) => status[i] === 1))].sort((a, b) => a - b);
  for (const t of eventTimes) {
    const n = times.filter(tt => tt >= t).length;
    if (n <= 1) continue;
    const d = times.filter((tt, i) => tt === t && status[i] === 1).length;
    const nG = new Array(ng).fill(0);
    const dG = new Array(ng).fill(0);
    for (let i = 0; i < times.length; i++) {
      if (times[i] >= t) nG[groups[i]] += 1;
      if (times[i] === t && status[i] === 1) dG[groups[i]] += 1;
    }
    for (let g = 0; g < ng1; g++) score[g] += dG[g] - (d * nG[g]) / n;
    const factor = (d * (n - d)) / (n - 1);
    const prop = nG.map(x => x / n);
    for (let a = 0; a < ng1; a++) {
      for (let b = 0; b < ng1; b++) {
        cov[a][b] += factor * ((a === b ? prop[a] : 0) - prop[a] * prop[b]);
      }
    }
  }
  return { s: score, v: cov };
}

/**
 * Gray's (1988) K-sample test comparing the cause-`cause` CIF across groups.
 * `group` is one label per subject. Returns statistic, df, p and scores.
 */
export function grayTest(times, status, group, cause = 1, rho = 0) {
  if (!(times.length === status.length && status.length === group.length)) {
    throw new Error('times, status and group must have the same length');
  }
  const labels = [...new Set(group)].sort();
  const ng = labels.length;
  if (ng < 2) throw new Error('need at least two groups');

  // Gray's three-level coding: 0 censored, 1 cause of interest, 2 competing.
  const codes = status.map(s => (s === 0 ? 0 : s === cause ? 1 : 2));
  const labelIndex = new Map(labels.map((label, i) => [label, i]));
  const gindex = group.map(g => labelIndex.get(g));

  const order = times.map((_, i) => i).sort((a, b) => times[a] - times[b]);
  const ys = order.map(i => times[i]);
  const ms = order.map(i => codes[i]);
  const gs = order.map(i => gindex[i]);

  let s;
  let v;
  if (!codes.includes(2)) {
    ({ s, v } = logrankIdentity(ys, ms, gs, ng));
  } else {
    ({ s, v } = scoreAndVariance(ys, ms, gs, ng, rho));
  }

  const inverse = tryInvert(v);
  let statistic = NaN;
  if (inverse) {
    statistic = 0;
    for (let i = 0; i < ng - 1; i++) {
      for (let j = 0; j < ng - 1; j++) statistic += s[i] * inverse[i][j] * s[j];
    }
  }
  const df = ng - 1;
  const pValue = Number.isNaN(statistic) ? NaN : chiSquareSf(statistic, df);
  return { cause, groups: labels, statistic, df, pValue, scores: s, covariance: v };
}
