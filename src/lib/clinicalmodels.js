/**
 * Zero-dependency regression engines for publication-grade clinical "Table 2"
 * output. Every routine is deterministic and written against the definitions
 * used by R 4.6 / statsmodels so results can be cross-checked value-for-value:
 *
 *   OLS              beta = (X'X)^-1 X'y, sigma^2 = RSS/(n-p), t = beta/SE
 *   VIF              1 / (1 - R^2_j) from the auxiliary regression
 *   Logistic IRLS    Newton-Raphson on the binomial log-likelihood
 *   Modified Poisson Zou (2004) log-link Poisson with HC1 sandwich SE for RR
 *
 * No third-party packages are imported.
 */

import {
  chiSquareSf, fSf, invertMatrix, normalTwoSidedP, studentTQuantile, studentTTwoSidedP
} from './biostats.js';

export const mean = values => values.reduce((a, b) => a + b, 0) / values.length;

export function transpose(matrix) {
  return matrix[0].map((_, j) => matrix.map(row => row[j]));
}

export function multiply(a, b) {
  const bt = transpose(b);
  return a.map(row => bt.map(col => row.reduce((s, v, k) => s + v * col[k], 0)));
}

export function matVec(a, v) {
  return a.map(row => row.reduce((s, x, k) => s + x * v[k], 0));
}

export const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

export function xtwx(X, w) {
  const p = X[0].length;
  const out = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < X.length; i++) {
    const wi = w[i];
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < p; b++) out[a][b] += wi * X[i][a] * X[i][b];
    }
  }
  return out;
}

export function xtwv(X, w, v) {
  const p = X[0].length;
  const out = new Array(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let a = 0; a < p; a++) out[a] += w[i] * X[i][a] * v[i];
  }
  return out;
}

/** Build an intercept-first design matrix from tidy rows. */
export function buildDesign(rows, predictors) {
  const X = rows.map((row, index) => {
    const values = [1];
    for (const name of predictors) {
      const raw = row[name];
      const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
      if (raw === null || raw === undefined || raw === '' || !Number.isFinite(value)) {
        throw new Error(`Row ${index + 1} has a non-numeric value for "${name}"`);
      }
      values.push(value);
    }
    return values;
  });
  return X;
}

export function numericVector(rows, field, { binary = false } = {}) {
  return rows.map((row, index) => {
    const raw = row[field];
    const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (raw === null || raw === undefined || raw === '' || !Number.isFinite(value)) {
      throw new Error(`Row ${index + 1} has a non-numeric value for outcome "${field}"`);
    }
    if (binary && value !== 0 && value !== 1) {
      throw new Error(`Outcome "${field}" must be coded 0/1 for this model (row ${index + 1} is ${value})`);
    }
    return value;
  });
}

/** Ordinary least squares with classical (homoskedastic) standard errors. */
export function olsFit(X, y) {
  const n = X.length;
  const p = X[0].length;
  if (n <= p) throw new Error(`OLS needs more observations than parameters (n=${n}, p=${p})`);
  const Xt = transpose(X);
  const XtX = multiply(Xt, X);
  const inv = invertMatrix(XtX);
  const beta = matVec(inv, matVec(Xt, y));
  const fitted = X.map(row => dot(row, beta));
  const residual = y.map((v, i) => v - fitted[i]);
  const rss = residual.reduce((s, r) => s + r * r, 0);
  const ybar = mean(y);
  const tss = y.reduce((s, v) => s + (v - ybar) ** 2, 0);
  const df = n - p;
  const sigma2 = rss / df;
  const cov = inv.map(row => row.map(v => v * sigma2));
  const se = cov.map((row, i) => Math.sqrt(Math.max(row[i], 0)));
  const t = beta.map((b, i) => b / se[i]);
  const pValue = t.map(v => studentTTwoSidedP(v, df));
  const r2 = tss > 0 ? 1 - rss / tss : 0;
  const adjR2 = 1 - (1 - r2) * (n - 1) / df;
  const dfModel = p - 1;
  const f = dfModel > 0 && rss > 0 ? (r2 / dfModel) / ((1 - r2) / df) : null;
  return {
    beta, se, t, p_value: pValue, cov, residual, fitted, rss, tss, r2, adj_r2: adjR2,
    f, df_model: dfModel, df_residual: df, p_f: f === null ? null : fSf(f, dfModel, df),
    n, p, sigma2
  };
}

/** Variance inflation factors from the auxiliary regressions. */
export function varianceInflation(X, predictorNames) {
  const p = predictorNames.length;
  if (p < 2) return predictorNames.map(name => ({ variable: name, vif: 1 }));
  return predictorNames.map((name, j) => {
    const others = predictorNames.filter((_, k) => k !== j);
    const aux = olsFit(buildDesignFromMatrix(X, others.map(n => predictorNames.indexOf(n) + 1)), column(X, j + 1));
    const vif = aux.r2 >= 1 ? Infinity : 1 / (1 - aux.r2);
    return { variable: name, vif };
  });
}

function column(matrix, j) {
  return matrix.map(row => row[j]);
}

function buildDesignFromMatrix(X, columnIndexes) {
  return X.map(row => [1, ...columnIndexes.map(j => row[j])]);
}

/** IRLS fit shared by the logistic and log-link Poisson models. */
function irls(X, y, { link, maxIter = 200, tol = 1e-10 }) {
  const n = X.length;
  const p = X[0].length;
  let beta = new Array(p).fill(0);
  if (link === 'logit') {
    const ybar = Math.min(1 - 1e-6, Math.max(1e-6, mean(y)));
    beta[0] = Math.log(ybar / (1 - ybar));
  } else {
    const ybar = Math.max(1e-6, mean(y));
    beta[0] = Math.log(ybar);
  }
  let converged = false;
  let iterations = 0;
  let mu = new Array(n).fill(0);
  let w = new Array(n).fill(0);
  for (let iter = 0; iter < maxIter; iter++) {
    iterations = iter + 1;
    const eta = X.map(row => dot(row, beta));
    mu = eta.map(e => (link === 'logit'
      ? 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, e))))
      : Math.exp(Math.max(-35, Math.min(35, e)))));
    w = mu.map(m => (link === 'logit' ? Math.max(m * (1 - m), 1e-12) : Math.max(m, 1e-12)));
    const z = eta.map((e, i) => e + (y[i] - mu[i]) / w[i]);
    const XtWX = xtwx(X, w);
    const inv = invertMatrix(XtWX);
    const next = matVec(inv, xtwv(X, w, z));
    let maxDelta = 0;
    for (let j = 0; j < p; j++) maxDelta = Math.max(maxDelta, Math.abs(next[j] - beta[j]));
    beta = next;
    if (maxDelta < tol) {
      converged = true;
      break;
    }
  }
  // Recompute at the final coefficients so the covariance matches beta.
  const eta = X.map(row => dot(row, beta));
  mu = eta.map(e => (link === 'logit'
    ? 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, e))))
    : Math.exp(Math.max(-35, Math.min(35, e)))));
  w = mu.map(m => (link === 'logit' ? Math.max(m * (1 - m), 1e-12) : Math.max(m, 1e-12)));
  const XtWX = xtwx(X, w);
  const cov = invertMatrix(XtWX);
  return { beta, cov, mu, w, iterations, converged };
}

/** Logistic regression via IRLS with Wald, LRT, Nagelkerke R2 and AUC. */
export function logisticFit(X, y) {
  const n = X.length;
  const p = X[0].length;
  if (n <= p) throw new Error(`Logistic regression needs more observations than parameters (n=${n}, p=${p})`);
  const fit = irls(X, y, { link: 'logit' });
  if (!fit.converged) throw new Error('Logistic regression did not converge; check for separation or collinearity');
  const { beta, cov, mu } = fit;
  const se = cov.map((row, i) => Math.sqrt(Math.max(row[i], 0)));
  const z = beta.map((b, i) => b / se[i]);
  const pValue = z.map(v => normalTwoSidedP(v));
  const logLik = y.reduce((s, yi, i) => {
    const m = Math.min(1 - 1e-15, Math.max(1e-15, mu[i]));
    return s + yi * Math.log(m) + (1 - yi) * Math.log(1 - m);
  }, 0);
  const nullMu = mean(y);
  const nullLogLik = y.reduce((s, yi) =>
    s + yi * Math.log(nullMu) + (1 - yi) * Math.log(1 - nullMu), 0);
  const aic = -2 * logLik + 2 * p;
  const lr = 2 * (logLik - nullLogLik);
  const lrDf = p - 1;
  const coxSnell = 1 - Math.exp((2 / n) * (nullLogLik - logLik));
  const maxCoxSnell = 1 - Math.exp((2 / n) * nullLogLik);
  const nagelkerke = maxCoxSnell > 0 ? coxSnell / maxCoxSnell : 0;
  return {
    beta, se, z, p_value: pValue, cov, mu, logLik, nullLogLik, aic,
    lr, lr_df: lrDf, p_lr: lrDf > 0 ? chiSquareSf(lr, lrDf) : null,
    nagelkerke_r2: nagelkerke, auc: aucScore(y, mu), n, p,
    events: y.reduce((a, b) => a + b, 0), converged: fit.converged, iterations: fit.iterations
  };
}

/** Zou (2004) modified Poisson with HC1 sandwich standard errors. */
export function modifiedPoissonFit(X, y) {
  const n = X.length;
  const p = X[0].length;
  if (n <= p) throw new Error(`Modified Poisson needs more observations than parameters (n=${n}, p=${p})`);
  const fit = irls(X, y, { link: 'log' });
  if (!fit.converged) throw new Error('Modified Poisson regression did not converge; check for collinearity');
  const { beta, cov: naiveCov, mu } = fit;
  const bread = naiveCov;
  const meat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < n; i++) {
    const r = y[i] - mu[i];
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < p; b++) meat[a][b] += X[i][a] * X[i][b] * r * r;
    }
  }
  const sandwich = multiply(multiply(bread, meat), bread);
  const hc1 = sandwich.map(row => row.map(v => v * n / (n - p)));
  const se = hc1.map((row, i) => Math.sqrt(Math.max(row[i], 0)));
  const seNaive = naiveCov.map((row, i) => Math.sqrt(Math.max(row[i], 0)));
  const z = beta.map((b, i) => b / se[i]);
  const pValue = z.map(v => normalTwoSidedP(v));
  const logLik = y.reduce((s, yi, i) => s + yi * Math.log(Math.max(mu[i], 1e-15)) - mu[i], 0);
  return {
    beta, se, se_naive: seNaive, z, p_value: pValue, cov: hc1, mu,
    logLik, aic: -2 * logLik + 2 * p, n, p,
    events: y.reduce((a, b) => a + b, 0), converged: fit.converged, iterations: fit.iterations
  };
}

/** Rank-based (Mann-Whitney) AUC with average ranks for ties. */
export function aucScore(y, score) {
  const n = y.length;
  const order = score.map((_, i) => i).sort((a, b) => score[a] - score[b]);
  const ranks = new Array(n).fill(0);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && score[order[j + 1]] === score[order[i]]) j++;
    const avg = (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k++) ranks[order[k]] = avg;
    i = j + 1;
  }
  const positives = y.filter(v => v === 1).length;
  const negatives = n - positives;
  if (positives === 0 || negatives === 0) return null;
  const rankSum = y.reduce((s, v, idx) => s + (v === 1 ? ranks[idx] : 0), 0);
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}

/** Two-sided critical value for a t distribution (convenience re-export). */
export const tQuantile = studentTQuantile;
