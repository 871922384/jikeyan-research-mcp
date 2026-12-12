/**
 * Special functions and probability distributions used by the clinical
 * biostatistics engines. Implemented with pure JavaScript (no dependencies)
 * so the MCP server stays zero-dependency beyond the SDK and zod.
 *
 * Accuracy targets: regularized incomplete gamma/beta via Lentz continued
 * fractions (relative error near machine precision), Lanczos log-gamma,
 * bisection inversion for Student-t and Beta quantiles.
 */

const EPS = 1e-15;
const FPMIN = 1e-300;
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028,
  771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7
];

/** Natural log of the Gamma function (Lanczos g=7, n=9). */
export function logGamma(x) {
  if (!Number.isFinite(x) || x <= 0) throw new Error(`logGamma: invalid x=${x}`);
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  x -= 1;
  let a = LANCZOS[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularized lower incomplete gamma P(a, x). */
export function gammaP(a, x) {
  if (x < 0 || a <= 0) throw new Error('gammaP: invalid arguments');
  if (x === 0) return 0;
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 0; n < 1000; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * EPS) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
  }
  return 1 - gammaQcf(a, x);
}

/** Regularized upper incomplete gamma Q(a, x) via Lentz continued fraction. */
function gammaQcf(a, x) {
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
}

/** Regularized upper incomplete gamma Q(a, x). */
export function gammaQ(a, x) {
  if (x < 0 || a <= 0) throw new Error('gammaQ: invalid arguments');
  if (x === 0) return 1;
  if (x < a + 1) return 1 - gammaP(a, x);
  return gammaQcf(a, x);
}

/** Chi-square CDF P(X <= x) with df degrees of freedom. */
export const chiSquareCdf = (x, df) => (x <= 0 ? 0 : gammaP(df / 2, x / 2));
/** Chi-square upper-tail survival function P(X > x). */
export const chiSquareSf = (x, df) => (x <= 0 ? 1 : gammaQ(df / 2, x / 2));

/** Continued fraction for the regularized incomplete beta function. */
function betaContinuedFraction(a, b, x) {
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 1000; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b). */
export function incompleteBeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lnFront = logGamma(a + b) - logGamma(a) - logGamma(b) +
    a * Math.log(x) + b * Math.log(1 - x);
  const front = Math.exp(lnFront);
  if (x < (a + 1) / (a + b + 2)) {
    return (front * betaContinuedFraction(a, b, x)) / a;
  }
  return 1 - (front * betaContinuedFraction(b, a, 1 - x)) / b;
}

/** Two-sided p-value for a Student-t statistic. */
export const studentTTwoSidedP = (t, df) => {
  if (!Number.isFinite(t)) return 0;
  return incompleteBeta(df / 2, 0.5, df / (df + t * t));
};

/** Student-t CDF. */
export function studentTCdf(t, df) {
  const tail = 0.5 * studentTTwoSidedP(t, df);
  return t >= 0 ? 1 - tail : tail;
}

/** Student-t quantile by bisection on the CDF. */
export function studentTQuantile(p, df) {
  if (!(p > 0 && p < 1)) throw new Error(`studentTQuantile: p must be in (0,1), got ${p}`);
  if (p === 0.5) return 0;
  let low = -1e3;
  let high = 1e3;
  for (let i = 0; i < 200; i++) {
    const mid = 0.5 * (low + high);
    if (studentTCdf(mid, df) < p) low = mid;
    else high = mid;
  }
  return 0.5 * (low + high);
}

/** Beta quantile by bisection on the regularized incomplete beta. */
export function betaQuantile(p, a, b) {
  if (!(p >= 0 && p <= 1)) throw new Error(`betaQuantile: p must be in [0,1], got ${p}`);
  if (p === 0) return 0;
  if (p === 1) return 1;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 200; i++) {
    const mid = 0.5 * (low + high);
    if (incompleteBeta(a, b, mid) < p) low = mid;
    else high = mid;
  }
  return 0.5 * (low + high);
}

/** Standard normal CDF via the incomplete gamma representation. */
export function normalCdf(z) {
  if (!Number.isFinite(z)) throw new Error(`normalCdf: z must be finite, got ${z}`);
  if (z === 0) return 0.5;
  if (z > 0) return 0.5 * (1 + gammaP(0.5, (z * z) / 2));
  return 0.5 * gammaQ(0.5, (z * z) / 2);
}

/** Two-sided normal p-value. */
export const normalTwoSidedP = z => 2 * (1 - normalCdf(Math.abs(z)));

/** Upper-tail F probability P(F > f) for df1, df2. */
export function fSf(f, df1, df2) {
  if (!(df1 > 0 && df2 > 0)) return NaN;
  if (f <= 0) return 1;
  return incompleteBeta(df2 / 2, df1 / 2, df2 / (df2 + df1 * f));
}

/** F quantile via inversion of the regularized incomplete beta. */
export function fQuantile(p, df1, df2) {
  if (!(p > 0 && p < 1)) throw new Error(`fQuantile: p must be in (0,1), got ${p}`);
  const x = betaQuantile(p, df1 / 2, df2 / 2);
  return (df2 * x) / (df1 * (1 - x));
}

/** Two-sided p-value for a standard normal statistic (alias of normalTwoSidedP). */
export const zTwoSidedP = normalTwoSidedP;

export const clamp01 = x => Math.min(1, Math.max(0, x));

/** Invert a square matrix with Gauss-Jordan elimination. */
export function invertMatrix(matrix) {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
  ]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row][col]) > Math.abs(aug[pivot][col])) pivot = row;
    }
    if (Math.abs(aug[pivot][col]) < 1e-12) throw new Error('Matrix is singular');
    if (pivot !== col) [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
    const divisor = aug[col][col];
    for (let j = col; j < 2 * n; j++) aug[col][j] /= divisor;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = aug[row][col];
      if (factor === 0) continue;
      for (let j = col; j < 2 * n; j++) aug[row][j] -= factor * aug[col][j];
    }
  }
  return aug.map(row => row.slice(n));
}

/** Wilson score interval for a binomial proportion. */
export function wilsonInterval(x, n, z) {
  if (n === 0) return { low: null, high: null };
  const p = x / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { low: clamp01(center - half), high: clamp01(center + half) };
}

/** Clopper-Pearson exact interval for a binomial proportion. */
export function clopperPearsonInterval(x, n, alpha = 0.05) {
  if (n === 0) return { low: null, high: null };
  const low = x === 0 ? 0 : betaQuantile(alpha / 2, x, n - x + 1);
  const high = x === n ? 1 : betaQuantile(1 - alpha / 2, x + 1, n - x);
  return { low: clamp01(low), high: clamp01(high) };
}
