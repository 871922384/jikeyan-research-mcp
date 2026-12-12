/**
 * Small dense linear algebra for the graph-theoretical network meta-analysis
 * engine, implemented in pure JavaScript so the server keeps only the MCP SDK
 * and zod as runtime dependencies.
 *
 * Symmetric eigendecomposition uses cyclic Jacobi rotations and the
 * Moore-Penrose pseudoinverse is built on top of it. Network meta-analysis
 * only needs tiny K x K graph Laplacians, so an auditable in-file
 * implementation is preferable to a compiled dependency.
 */

export const zeros = (n, m = n) => Array.from({ length: n }, () => new Array(m).fill(0));

export function identity(n) {
  const out = zeros(n);
  for (let i = 0; i < n; i++) out[i][i] = 1;
  return out;
}

export const transpose = a => a[0].map((_, c) => a.map(row => row[c]));

export function matmul(a, b) {
  const bt = transpose(b);
  return a.map(row => bt.map(col => row.reduce((sum, x, i) => sum + x * col[i], 0)));
}

export const matvec = (a, v) => a.map(row => row.reduce((sum, x, i) => sum + x * v[i], 0));

export const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

export const trace = a => a.reduce((sum, row, i) => sum + row[i], 0);

export function diag(values) {
  const out = zeros(values.length);
  values.forEach((value, i) => { out[i][i] = value; });
  return out;
}

/** Row incidence matrix: +1 at the first index, -1 at the second. */
export function incidence(pairs, k) {
  const out = zeros(pairs.length, k);
  pairs.forEach(([i, j], r) => {
    out[r][i] = 1;
    out[r][j] = -1;
  });
  return out;
}

/**
 * Eigenvalues (descending) and eigenvectors (columns) of a symmetric matrix
 * by cyclic Jacobi rotations.
 */
export function jacobiEigh(matrix, tol = 1e-15, maxSweeps = 100) {
  const n = matrix.length;
  if (n === 0) return { values: [], vectors: [] };
  const work = matrix.map(row => row.slice());
  const vecs = identity(n);
  const scale = Math.max(1, ...work.flat().map(Math.abs));

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let off = 0;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) off += work[p][q] * work[p][q];
    }
    if (Math.sqrt(off) <= tol * scale) break;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = work[p][q];
        if (Math.abs(apq) <= 1e-300) continue;
        const theta = (work[q][q] - work[p][p]) / (2 * apq);
        const t = theta >= 0
          ? 1 / (theta + Math.sqrt(1 + theta * theta))
          : -1 / (-theta + Math.sqrt(1 + theta * theta));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = work[k][p];
          const akq = work[k][q];
          work[k][p] = c * akp - s * akq;
          work[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = work[p][k];
          const aqk = work[q][k];
          work[p][k] = c * apk - s * aqk;
          work[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = vecs[k][p];
          const vkq = vecs[k][q];
          vecs[k][p] = c * vkp - s * vkq;
          vecs[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }

  const vals = work.map((row, i) => row[i]);
  const order = vals.map((v, i) => i).sort((i, j) => vals[j] - vals[i]);
  const values = order.map(i => vals[i]);
  const vectors = Array.from({ length: n }, (_, r) => order.map(i => vecs[r][i]));
  for (let j = 0; j < n; j++) {
    const col = vectors.map(row => row[j]);
    let pivot = 0;
    for (let i = 1; i < n; i++) if (Math.abs(col[i]) > Math.abs(col[pivot])) pivot = i;
    if (col[pivot] < 0) {
      for (let i = 0; i < n; i++) vectors[i][j] = -vectors[i][j];
    }
  }
  return { values, vectors };
}

/** Moore-Penrose pseudoinverse of a symmetric positive-semidefinite matrix. */
export function pinvSymmetric(matrix, rcond = 1e-12) {
  const n = matrix.length;
  if (n === 0) return [];
  const { values, vectors } = jacobiEigh(matrix);
  const vmax = values.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  const cutoff = vmax > 0 ? rcond * vmax : 0;
  const inv = values.map(v => (Math.abs(v) <= cutoff ? 0 : 1 / v));
  const out = zeros(n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let acc = 0;
      for (let k = 0; k < n; k++) acc += inv[k] * vectors[r][k] * vectors[c][k];
      out[r][c] = acc;
    }
  }
  for (let r = 0; r < n; r++) {
    for (let c = r + 1; c < n; c++) {
      const m = 0.5 * (out[r][c] + out[c][r]);
      out[r][c] = m;
      out[c][r] = m;
    }
  }
  return out;
}
