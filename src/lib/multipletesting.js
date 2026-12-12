/**
 * Multiple-testing corrections and group-sequential alpha spending.
 *
 * `pAdjust` reproduces R 4.6.1 `stats::p.adjust()` operation order and
 * tie-breaking exactly (ascending/descending stable order, cumulative
 * max/min, `(n + 1 - i) * p`, and Hommel's exact loop). `sidak` is not part
 * of R 4.6.1 `p.adjust.methods`, so it is computed through the numerically
 * stable identity `-expm1(n * log1p(-p))`.
 *
 * The group-sequential boundaries use the Armitage-McPherson recursion for
 * independent increments, Cov(Z_i, Z_j) = sqrt(t_i / t_j), with the
 * Lan-DeMets O'Brien-Fleming spend applied to the per-side alpha/2 budget,
 * i.e. z_(1 - alpha/4) / sqrt(t), which reproduces the published
 * 4.333 / 2.963 / 2.359 / 2.014 table at t = 0.25 / 0.50 / 0.75 / 1.00.
 */

import { normalCdf } from './biostats.js';
import { inverseNormalCdf } from './stats.js';

export const P_ADJUST_METHODS = [
  'bonferroni', 'holm', 'hochberg', 'hommel', 'sidak', 'bh', 'by'
];

const METHOD_ALIASES = { fdr: 'bh', 'fdr_bh': 'bh', 'fdr_by': 'by' };

export function normalizeMethod(method) {
  const key = String(method).toLowerCase();
  const resolved = METHOD_ALIASES[key] ?? key;
  if (!P_ADJUST_METHODS.includes(resolved)) {
    throw new Error(`Unknown p-value adjustment method: ${method}`);
  }
  return resolved;
}

function orderAscending(values) {
  return values
    .map((value, index) => [value, index])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(pair => pair[1]);
}

function orderDescending(values) {
  return values
    .map((value, index) => [value, index])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .map(pair => pair[1]);
}

/** R `order(p)` inverse: original index -> position in the sorted vector. */
function inverseOrder(order) {
  const inverse = new Array(order.length);
  order.forEach((original, sorted) => { inverse[original] = sorted; });
  return inverse;
}

const clampP = x => Math.min(1, x);

function adjustBonferroni(p) {
  const n = p.length;
  return p.map(value => clampP(n * value));
}

function adjustHolm(p) {
  const n = p.length;
  const order = orderAscending(p);
  const out = new Array(n);
  let running = 0;
  order.forEach((index, position) => {
    const factor = n - position; // R: n + 1 - i, i = position + 1
    running = Math.max(running, factor * p[index]);
    out[index] = clampP(running);
  });
  return out;
}

function adjustHochberg(p) {
  const n = p.length;
  const order = orderDescending(p);
  const out = new Array(n);
  let running = Infinity;
  order.forEach((index, position) => {
    const factor = position + 1; // R: n + 1 - i, i = n - position
    running = Math.min(running, factor * p[index]);
    out[index] = clampP(running);
  });
  return out;
}

function adjustBH(p) {
  const n = p.length;
  const order = orderDescending(p);
  const out = new Array(n);
  let running = Infinity;
  order.forEach((index, position) => {
    const factor = n / (n - position); // R: n / i, i = n - position
    running = Math.min(running, factor * p[index]);
    out[index] = clampP(running);
  });
  return out;
}

function adjustBY(p) {
  const n = p.length;
  const harmonic = Array.from({ length: n }, (_, i) => 1 / (i + 1))
    .reduce((sum, value) => sum + value, 0);
  const order = orderDescending(p);
  const out = new Array(n);
  let running = Infinity;
  order.forEach((index, position) => {
    const factor = harmonic * n / (n - position);
    running = Math.min(running, factor * p[index]);
    out[index] = clampP(running);
  });
  return out;
}

function adjustSidak(p) {
  const n = p.length;
  return p.map(value => clampP(-Math.expm1(n * Math.log1p(-value))));
}

function adjustHommel(p) {
  const n = p.length;
  if (n <= 1) return p.slice();
  if (n === 2) return adjustHochberg(p);

  const order = orderAscending(p);
  const sorted = order.map(index => p[index]);

  let initial = Infinity;
  for (let i = 0; i < n; i++) {
    initial = Math.min(initial, (n * sorted[i]) / (i + 1));
  }
  const q = new Array(n).fill(initial);
  const pa = new Array(n).fill(initial);

  for (let j = n - 1; j >= 2; j--) {
    const lastIj = n - j; // 0-based inclusive end of 1..(n-j+1)
    const firstI2 = n - j + 1; // 0-based start of (n-j+2)..n

    let q1 = Infinity;
    for (let k = 2; k <= j; k++) {
      const value = (j * sorted[firstI2 + (k - 2)]) / k;
      q1 = Math.min(q1, value);
    }

    for (let idx = 0; idx <= lastIj; idx++) {
      q[idx] = Math.min(j * sorted[idx], q1);
    }
    const carry = q[n - j];
    for (let idx = firstI2; idx < n; idx++) {
      q[idx] = carry;
    }
    for (let idx = 0; idx < n; idx++) {
      pa[idx] = Math.max(pa[idx], q[idx]);
    }
  }

  const out = new Array(n);
  order.forEach((original, position) => {
    out[original] = Math.max(pa[position], sorted[position]);
  });
  return out;
}

/**
 * Adjust a vector of p-values with one method.
 * @param {number[]} pValues
 * @param {string} method one of P_ADJUST_METHODS (aliases fdr -> bh)
 * @returns {number[]}
 */
export function pAdjust(pValues, method) {
  if (!Array.isArray(pValues) || pValues.length === 0) {
    throw new Error('pAdjust needs a non-empty array of p-values');
  }
  for (const value of pValues) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error(`pAdjust: every p-value must be finite and in [0, 1], got ${value}`);
    }
  }
  switch (normalizeMethod(method)) {
    case 'bonferroni': return adjustBonferroni(pValues);
    case 'holm': return adjustHolm(pValues);
    case 'hochberg': return adjustHochberg(pValues);
    case 'hommel': return adjustHommel(pValues);
    case 'sidak': return adjustSidak(pValues);
    case 'bh': return adjustBH(pValues);
    case 'by': return adjustBY(pValues);
    default: throw new Error(`Unhandled method ${method}`);
  }
}

/** Lan-DeMets / Hwang-Shih-DeCani cumulative alpha spent at information t. */
export function alphaSpent(t, family = 'of', alpha = 0.05, gamma = -4) {
  if (!(t > 0 && t <= 1)) throw new Error(`Information fraction must be in (0, 1], got ${t}`);
  if (!(alpha > 0 && alpha < 1)) throw new Error(`alpha must be in (0, 1), got ${alpha}`);
  if (family === 'of') {
    const z = inverseNormalCdf(1 - alpha / 4);
    return 4 * (1 - normalCdf(z / Math.sqrt(t)));
  }
  if (family === 'pocock') {
    return alpha * Math.log1p((Math.E - 1) * t);
  }
  if (family === 'hsd') {
    if (Math.abs(gamma) < 1e-12) return alpha * t;
    return alpha * (1 - Math.exp(-gamma * t)) / (1 - Math.exp(-gamma));
  }
  throw new Error(`Unknown alpha-spending family: ${family}`);
}

const normalPdf = z => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);

/** Gauss-Legendre nodes and weights on [-1, 1] (Newton iteration). */
function gaussLegendre(n) {
  const nodes = new Float64Array(n);
  const weights = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let x = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let derivative = 0;
    for (let iter = 0; iter < 20; iter++) {
      let p0 = 1;
      let p1 = x;
      for (let k = 2; k <= n; k++) {
        const p = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k;
        p0 = p1;
        p1 = p;
      }
      derivative = (n * (x * p1 - p0)) / (x * x - 1);
      const next = x - p1 / derivative;
      if (Math.abs(next - x) < 1e-15) { x = next; break; }
      x = next;
    }
    nodes[i] = x;
    weights[i] = 2 / ((1 - x * x) * derivative * derivative);
  }
  return { nodes, weights };
}

/** Cubic (Catmull-Rom) interpolation over a uniform grid, zero outside |u| < bound. */
function makeGridInterpolator(values, lower, dz, bound) {
  const n = values.length;
  return u => {
    if (!(Math.abs(u) < bound)) return 0;
    if (!(u > lower && u < lower + (n - 1) * dz)) return 0;
    const position = (u - lower) / dz;
    const i = Math.floor(position);
    if (i < 0 || i >= n - 1) return 0;
    const t = position - i;
    const y0 = values[i];
    const y1 = values[i + 1];
    const ym = i > 0 ? values[i - 1] : 0;
    const y2 = i + 2 < n ? values[i + 2] : 0;
    const m0 = 0.5 * (y1 - ym);
    const m1 = 0.5 * (y2 - y0);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 +
      (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * m1;
  };
}

/**
 * Sequential two-sided boundaries for a set of information fractions.
 * @param {number[]} looks strictly increasing information fractions in (0, 1]
 * @param {{family?: 'of'|'pocock'|'hsd', alpha?: number, gamma?: number, grid?: number}} [options]
 */
export function groupSequentialBoundaries(looks, options = {}) {
  const family = options.family ?? 'of';
  const alpha = options.alpha ?? 0.05;
  const gamma = options.gamma ?? -4;
  if (!Array.isArray(looks) || looks.length === 0) {
    throw new Error('At least one information fraction is required');
  }
  looks.forEach((t, i) => {
    if (!(t > 0 && t <= 1)) throw new Error(`looks[${i}] must be in (0, 1]`);
    if (i > 0 && !(t > looks[i - 1])) throw new Error('looks must be strictly increasing');
  });

  const spent = looks.map(t => alphaSpent(t, family, alpha, gamma));
  const gridSize = options.grid ?? 2001;
  const lower = -10;
  const upper = 10;
  const dz = (upper - lower) / (gridSize - 1);
  const zGrid = new Float64Array(gridSize);
  for (let i = 0; i < gridSize; i++) zGrid[i] = lower + i * dz;

  // 64-node Gauss-Legendre on [-8, 8] for the standard-normal expectation
  // and on [b, 12] for the tail probability.
  const nodes = gaussLegendre(64);

  const first = inverseNormalCdf(1 - spent[0] / 2);
  const boundaries = [first];
  let density = new Float64Array(gridSize);
  for (let i = 0; i < gridSize; i++) {
    density[i] = normalPdf(zGrid[i]);
  }

  for (let k = 1; k < looks.length; k++) {
    const previousT = looks[k - 1];
    const currentT = looks[k];
    const rho = Math.sqrt(previousT / currentT);
    const scale = Math.sqrt(1 - previousT / currentT);
    const previousBound = boundaries[k - 1];

    const previousDensity = makeGridInterpolator(density, lower, dz, previousBound);
    const densityAt = z => {
      // Integrate over the exact support u in [-b, b]; the corresponding v
      // interval is finite, so no discontinuous indicator enters the quadrature.
      const vLowRaw = (z - rho * previousBound) / scale;
      const vHighRaw = (z + rho * previousBound) / scale;
      const vLow = Math.max(-8, vLowRaw);
      const vHigh = Math.min(8, vHighRaw);
      if (vHigh <= vLow) return 0;
      const half = (vHigh - vLow) / 2;
      const mid = (vHigh + vLow) / 2;
      let acc = 0;
      for (let q = 0; q < nodes.nodes.length; q++) {
        const v = mid + half * nodes.nodes[q];
        const u = (z - scale * v) / rho;
        acc += nodes.weights[q] * normalPdf(v) * previousDensity(u);
      }
      return (half * acc) / rho;
    };

    // Rebuild the sub-density on the grid.
    const next = new Float64Array(gridSize);
    for (let i = 0; i < gridSize; i++) {
      next[i] = Math.abs(zGrid[i]) < 12 ? densityAt(zGrid[i]) : 0;
    }

    // Tail probability P(Z_k > b and no earlier crossing) by quadrature.
    const tailAt = b => {
      let acc = 0;
      for (let q = 0; q < nodes.nodes.length; q++) {
        const z = (b + 12) / 2 + ((12 - b) / 2) * nodes.nodes[q];
        acc += nodes.weights[q] * densityAt(z);
      }
      return ((12 - b) / 2) * acc;
    };

    const target = (spent[k] - spent[k - 1]) / 2;
    let low = 0;
    let high = 12;
    for (let iter = 0; iter < 60; iter++) {
      const mid = 0.5 * (low + high);
      if (tailAt(mid) > target) low = mid;
      else high = mid;
    }
    const bound = 0.5 * (low + high);

    boundaries.push(bound);
    density = next;
  }

  return looks.map((t, i) => {
    const delta = i === 0 ? spent[0] : spent[i] - spent[i - 1];
    return {
      information_fraction: t,
      alpha_spent_cumulative: spent[i],
      delta_alpha: delta,
      z_boundary: boundaries[i],
      p_boundary_two_sided: 2 * (1 - normalCdf(boundaries[i]))
    };
  });
}

export const __testing = {
  adjustHommel, adjustHochberg, adjustHolm, adjustBH, adjustBY, adjustSidak,
  normalPdf
};
