/**
 * Frequentist graph-theoretical network meta-analysis (Rücker 2012).
 *
 * Every study contributes pairwise treatment contrasts. Multi-arm trials have
 * their edge variances adjusted with the exact Moore-Penrose pseudoinverse
 * rule of Rücker (2012), so a k-arm trial contributes k-1 independent
 * contrasts rather than k(k-1)/2. The network is fitted by weighted least
 * squares on the graph Laplacian; heterogeneity uses the generalised
 * DerSimonian-Laird estimator with the multi-arm correlation correction;
 * P-scores follow Rücker & Schwarzer (2015); node-splitting uses the netmeta
 * SIDE back-calculation.
 */

import {
  diag, dot, identity, incidence, matmul, matvec, pinvSymmetric, trace, transpose
} from './matrix.js';
import { chiSquareSf, normalCdf } from './biostats.js';
import { inverseNormalCdf } from './stats.js';

const Z975 = inverseNormalCdf(0.975);
const canonicalPairs = arms => {
  const out = [];
  for (let i = 0; i < arms.length; i++) {
    for (let j = i + 1; j < arms.length; j++) out.push([i, j]);
  }
  return out;
};

/**
 * Build a contrast-level evidence network.
 * @param {{study:string,treat1:string,treat2:string,effect:number,se:number}[]} contrasts
 * @param {string} [reference]
 */
export function buildNetwork(contrasts, reference) {
  if (!Array.isArray(contrasts) || contrasts.length === 0) throw new Error('no contrast rows');
  const groups = new Map();
  const order = [];
  for (const row of contrasts) {
    const study = String(row.study).trim();
    if (!study) throw new Error('empty study label');
    if (!groups.has(study)) { groups.set(study, []); order.push(study); }
    groups.get(study).push(row);
  }

  const blocks = [];
  for (const study of order) {
    const rows = groups.get(study);
    const arms = [...new Set(rows.flatMap(r => [String(r.treat1).trim(), String(r.treat2).trim()]))].sort();
    if (arms.some(a => !a)) throw new Error(`study "${study}": empty treatment label`);
    const k = arms.length;
    if (k < 2) throw new Error(`study "${study}": at least two arms are required`);
    const pairs = canonicalPairs(arms);
    if (rows.length !== pairs.length) {
      throw new Error(
        `study "${study}": a ${k}-arm trial must list every pairwise comparison ` +
        `(${pairs.length} rows for ${k} arms), found ${rows.length}; this keeps the ` +
        'multi-arm pseudoinverse adjustment exact'
      );
    }
    const byPair = new Map();
    for (const row of rows) {
      const t1 = String(row.treat1).trim();
      const t2 = String(row.treat2).trim();
      if (t1 === t2) throw new Error(`study "${study}": comparison ${t1} vs ${t2} has identical arms`);
      const effect = Number(row.effect);
      const se = Number(row.se);
      if (!Number.isFinite(effect)) throw new Error(`study "${study}": effect is not finite`);
      if (!Number.isFinite(se) || se <= 0) throw new Error(`study "${study}": standard error must be positive`);
      const key = t1 <= t2 ? `${t1}\u0000${t2}` : `${t2}\u0000${t1}`;
      if (byPair.has(key)) throw new Error(`study "${study}": duplicate comparison ${t1} vs ${t2}`);
      const sign = t1 <= t2 ? 1 : -1;
      byPair.set(key, { treat1: t1 <= t2 ? t1 : t2, treat2: t1 <= t2 ? t2 : t1, effect: sign * effect, se });
    }
    const missing = pairs
      .filter(([i, j]) => !byPair.has(`${arms[i]}\u0000${arms[j]}`))
      .map(([i, j]) => `${arms[i]}-${arms[j]}`);
    if (missing.length) throw new Error(`study "${study}": missing pairwise comparisons: ${missing.join(', ')}`);
    const blockContrasts = pairs.map(([i, j]) => byPair.get(`${arms[i]}\u0000${arms[j]}`));
    blocks.push({
      study,
      arms,
      k,
      contrasts: blockContrasts,
      variances: blockContrasts.map(c => c.se ** 2),
      design: arms.join(' + ')
    });
  }

  const treatments = [...new Set(blocks.flatMap(b => b.arms))].sort();
  if (treatments.length < 2) throw new Error('at least two treatments are required');
  const ref = reference ?? (treatments.includes('Placebo') ? 'Placebo' : treatments[0]);
  if (!treatments.includes(ref)) throw new Error(`reference treatment "${ref}" is not in the network`);
  const ordered = [ref, ...treatments.filter(t => t !== ref)];

  const edgeStudies = new Map();
  const multiArmStudies = [];
  for (const block of blocks) {
    for (const contrast of block.contrasts) {
      const key = contrast.treat1 <= contrast.treat2
        ? `${contrast.treat1}\u0000${contrast.treat2}`
        : `${contrast.treat2}\u0000${contrast.treat1}`;
      if (!edgeStudies.has(key)) edgeStudies.set(key, []);
      edgeStudies.get(key).push(block.study);
    }
    if (block.k > 2) multiArmStudies.push(block.study);
  }

  // Connectivity check on the undirected evidence graph.
  const adjacency = new Map(treatments.map(t => [t, new Set()]));
  for (const block of blocks) {
    for (let i = 0; i < block.k; i++) {
      for (let j = i + 1; j < block.k; j++) {
        adjacency.get(block.arms[i]).add(block.arms[j]);
        adjacency.get(block.arms[j]).add(block.arms[i]);
      }
    }
  }
  const seen = new Set([ref]);
  const stack = [ref];
  while (stack.length) {
    const node = stack.pop();
    for (const next of adjacency.get(node)) {
      if (!seen.has(next)) { seen.add(next); stack.push(next); }
    }
  }
  if (seen.size !== treatments.length) {
    const components = [];
    for (const start of treatments) {
      if (components.some(c => c.includes(start))) continue;
      const comp = [];
      const localSeen = new Set([start]);
      const localStack = [start];
      while (localStack.length) {
        const node = localStack.pop();
        comp.push(node);
        for (const next of adjacency.get(node)) {
          if (!localSeen.has(next)) { localSeen.add(next); localStack.push(next); }
        }
      }
      components.push(comp.sort());
    }
    throw new Error(
      'evidence network is disconnected; every treatment must be connected through direct ' +
      `comparisons. Components: ${components.map(c => `{${c.join(', ')}}`).join(' | ')}`
    );
  }

  return {
    treatments: ordered,
    reference: ref,
    blocks,
    treatmentsAll: treatments,
    edgeStudies,
    multiArmStudies,
    K: ordered.length,
    index: t => ordered.indexOf(t),
    pairKey: (a, b) => (a <= b ? `${a}\u0000${b}` : `${b}\u0000${a}`)
  };
}

/** Exact Rücker (2012) edge-variance adjustment for a k-arm study. */
export function adjustMultiarm(variances, k) {
  const m = variances.length;
  if (k <= 2 || m <= 1) return variances.slice();
  const pairs = canonicalPairs(Array.from({ length: k }, (_, i) => i));
  if (m !== pairs.length) throw new Error('multi-arm variance vector does not match the number of arms');
  if (variances.some(v => v <= 0)) throw new Error('multi-arm variances must be positive');
  const b = incidence(pairs, k);
  const bt = transpose(b);
  const weighted = matmul(bt, matmul(diag(variances), b));
  const diagVals = weighted.map((row, i) => row[i]);
  const r = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => (i === j ? diagVals[i] : 0) - weighted[i][j]));
  const bb = matmul(bt, b);
  const scale = -0.5 / (k * k);
  const lt = matmul(matmul(bb, r), bb).map(row => row.map(x => scale * x));
  const l = pinvSymmetric(lt);
  const w = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => (i === j ? l[i][i] : 0) - l[i][j]));
  const adjusted = pairs.map(([i, j]) => {
    const weight = w[i][j];
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new Error('multi-arm adjustment produced a non-positive edge weight');
    }
    return 1 / weight;
  });
  return adjusted;
}

function stack(net, variances) {
  const x = [];
  const y = [];
  const w = [];
  const slices = [];
  for (let bIdx = 0; bIdx < net.blocks.length; bIdx++) {
    const block = net.blocks[bIdx];
    const start = x.length;
    block.contrasts.forEach((contrast, cIdx) => {
      const vec = new Array(net.K).fill(0);
      vec[net.index(contrast.treat1)] = 1;
      vec[net.index(contrast.treat2)] = -1;
      x.push(vec);
      y.push(contrast.effect);
      w.push(1 / variances[bIdx][cIdx]);
    });
    slices.push({ start, end: x.length, block });
  }
  return { x, y, w, slices };
}

function wls(x, y, w, k) {
  const xt = transpose(x);
  const wx = x.map((row, r) => row.map(value => w[r] * value));
  const laplacian = matmul(xt, wx);
  const rhs = matvec(xt, y.map((value, r) => w[r] * value));
  const cov = pinvSymmetric(laplacian);
  const theta = matvec(cov, rhs);
  const q = Math.max(0, y.reduce((sum, value, r) => sum + w[r] * value * value, 0) - dot(rhs, theta));
  return { theta, cov, laplacian, q, weights: w };
}

function tau2Estimate(net, x, y, w, fit, df) {
  const n = y.length;
  if (df <= 0 || n === 0) return 0;
  const g = matmul(matmul(x, fit.cov), transpose(x));
  const h = g.map((row, i) => row.map((value, j) => value * w[j]));
  const xx = matmul(x, transpose(x));
  const studies = net.blocks.flatMap(block => block.contrasts.map(() => block.study));
  const omega = xx.map((row, i) =>
    row.map((value, j) => (studies[i] === studies[j] ? 0.5 * value : 0)));
  const iMinusH = identity(n).map((row, i) => row.map((value, j) => value - h[i][j]));
  const denom = trace(matmul(iMinusH, matmul(omega, diag(w))));
  if (denom <= 0) return 0;
  return Math.max(0, (fit.q - df) / denom);
}

function qWithin(net, x, y, w, slices) {
  let totalQ = 0;
  let totalDf = 0;
  const designs = new Map();
  for (const block of net.blocks) {
    if (!designs.has(block.design)) designs.set(block.design, []);
    designs.get(block.design).push(block);
  }
  for (const [design, blocks] of designs) {
    const names = new Set(blocks.map(b => b.study));
    const rows = [];
    for (const slice of slices) {
      if (names.has(slice.block.study)) {
        for (let r = slice.start; r < slice.end; r++) rows.push(r);
      }
    }
    const xd = rows.map(r => x[r]);
    const yd = rows.map(r => y[r]);
    const wd = rows.map(r => w[r]);
    const xt = transpose(xd);
    const l = matmul(xt, xd.map((row, r) => row.map(value => wd[r] * value)));
    const rhs = matvec(xt, yd.map((value, r) => wd[r] * value));
    const theta = matvec(pinvSymmetric(l), rhs);
    const resid = yd.map((value, r) =>
      value - xd[r].reduce((sum, xv, c) => sum + xv * theta[c], 0));
    const q = Math.max(0, resid.reduce((sum, value, r) => sum + wd[r] * value * value, 0));
    const df = blocks.reduce((sum, b) => sum + (b.k - 1), 0) - (design.split(' + ').length - 1);
    totalQ += q;
    totalDf += Math.max(0, df);
  }
  return { q: totalQ, df: totalDf };
}

function pScores(net, theta, cov, smallValues) {
  const scores = {};
  for (let i = 0; i < net.K; i++) {
    let acc = 0;
    for (let j = 0; j < net.K; j++) {
      if (i === j) continue;
      const variance = cov[i][i] + cov[j][j] - 2 * cov[i][j];
      const se = Math.sqrt(Math.max(variance, 1e-300));
      const z = smallValues === 'good' ? (theta[j] - theta[i]) / se : (theta[i] - theta[j]) / se;
      acc += normalCdf(z);
    }
    scores[net.treatments[i]] = acc / (net.K - 1);
  }
  return scores;
}

function directEstimates(net) {
  const out = new Map();
  for (const block of net.blocks) {
    for (const contrast of block.contrasts) {
      const key = net.pairKey(contrast.treat1, contrast.treat2);
      const sign = contrast.treat1 === key.split('\u0000')[0] ? 1 : -1;
      const effect = sign * contrast.effect;
      const weight = 1 / (contrast.se * contrast.se);
      if (out.has(key)) {
        const old = out.get(key);
        const oldWeight = 1 / (old.se * old.se);
        const newEffect = (old.effect * oldWeight + effect * weight) / (oldWeight + weight);
        out.set(key, { effect: newEffect, se: Math.sqrt(1 / (oldWeight + weight)), count: old.count + 1 });
      } else {
        out.set(key, { effect, se: contrast.se, count: 1 });
      }
    }
  }
  return out;
}

function adjustedVariances(net, extra = 0) {
  return net.blocks.map(block => adjustMultiarm(block.variances.map(v => v + extra), block.k));
}

/** Fit a common-effect (`fe`) or random-effects (`re`) network model. */
export function fitNetwork(net, { model = 're', smallValues = 'good' } = {}) {
  if (!['fe', 're'].includes(model)) throw new Error("model must be 'fe' or 're'");
  if (!['good', 'bad'].includes(smallValues)) throw new Error("small_values must be 'good' or 'bad'");

  const vFe = adjustedVariances(net, 0);
  const stacked = stack(net, vFe);
  const fe = wls(stacked.x, stacked.y, stacked.w, net.K);
  const dfTotal = net.blocks.reduce((sum, b) => sum + (b.k - 1), 0) - (net.K - 1);
  const tau2 = tau2Estimate(net, stacked.x, stacked.y, stacked.w, fe, dfTotal);
  const q = fe.q;
  const within = qWithin(net, stacked.x, stacked.y, stacked.w, stacked.slices);

  let fit = fe;
  let vUsed = vFe;
  if (model === 're') {
    vUsed = adjustedVariances(net, tau2);
    const reStacked = stack(net, vUsed);
    fit = wls(reStacked.x, reStacked.y, reStacked.w, net.K);
  }

  const pQ = dfTotal > 0 ? chiSquareSf(q, dfTotal) : NaN;
  const i2 = q > 0 && dfTotal > 0 ? Math.max(0, (q - dfTotal) / q) : 0;
  const qBetween = Math.max(0, q - within.q);
  const dfBetween = Math.max(0, dfTotal - within.df);
  const pWithin = within.df > 0 ? chiSquareSf(within.q, within.df) : NaN;
  const pBetween = dfBetween > 0 ? chiSquareSf(qBetween, dfBetween) : NaN;
  const i2Within = within.q > 0 && within.df > 0 ? Math.max(0, (within.q - within.df) / within.q) : 0;
  const i2Between = qBetween > 0 && dfBetween > 0 ? Math.max(0, (qBetween - dfBetween) / qBetween) : 0;

  const theta = {};
  net.treatments.forEach((name, i) => { theta[name] = fit.theta[i]; });

  const fitResult = {
    net,
    model,
    smallValues,
    treatments: net.treatments.slice(),
    theta,
    cov: fit.cov,
    Q: q,
    df: dfTotal,
    pQ,
    I2: i2,
    tau2,
    QWithin: within.q,
    dfWithin: within.df,
    QBetween: qBetween,
    dfBetween,
    pWithin,
    pBetween,
    I2Within: i2Within,
    I2Between: i2Between,
    pscores: pScores(net, fit.theta, fit.cov, smallValues),
    adjustedVariances: Object.fromEntries(net.blocks.map((b, i) => [b.study, vUsed[i]])),
    direct: directEstimates(net),
    weights: fit.weights
  };

  fitResult.estimate = (a, b) => {
    const i = net.treatments.indexOf(a);
    const j = net.treatments.indexOf(b);
    const effect = fit.theta[i] - fit.theta[j];
    const se = Math.sqrt(Math.max(fit.cov[i][i] + fit.cov[j][j] - 2 * fit.cov[i][j], 0));
    return { effect, se, low: effect - Z975 * se, high: effect + Z975 * se };
  };
  return fitResult;
}

function directTau2(net, a, b) {
  const rows = [];
  for (const block of net.blocks) {
    for (const contrast of block.contrasts) {
      if (net.pairKey(contrast.treat1, contrast.treat2) !== net.pairKey(a, b)) continue;
      const effect = contrast.treat1 === a ? contrast.effect : -contrast.effect;
      rows.push([effect, contrast.se]);
    }
  }
  if (rows.length < 2) return 0;
  const w = rows.map(([, se]) => 1 / se ** 2);
  const pooled = rows.reduce((sum, [yi], i) => sum + w[i] * yi, 0) / w.reduce((a2, b2) => a2 + b2, 0);
  const q = rows.reduce((sum, [yi], i) => sum + w[i] * (yi - pooled) ** 2, 0);
  const sumW = w.reduce((a2, b2) => a2 + b2, 0);
  const denom = sumW - w.reduce((a2, b2) => a2 + b2 * b2, 0) / sumW;
  if (denom <= 0) return 0;
  return Math.max(0, (q - (rows.length - 1)) / denom);
}

function directEvidence(net, a, b, tau2) {
  let weightedSum = 0;
  let totalWeight = 0;
  let count = 0;
  for (const block of net.blocks) {
    for (const contrast of block.contrasts) {
      if (net.pairKey(contrast.treat1, contrast.treat2) !== net.pairKey(a, b)) continue;
      const effect = contrast.treat1 === a ? contrast.effect : -contrast.effect;
      const weight = 1 / (contrast.se * contrast.se + tau2);
      weightedSum += weight * effect;
      totalWeight += weight;
      count += 1;
    }
  }
  if (totalWeight <= 0) throw new Error(`no direct evidence for ${a} vs ${b}`);
  return { effect: weightedSum / totalWeight, se: Math.sqrt(1 / totalWeight), count };
}

/** Back-calculation node-splitting (netmeta SIDE method). */
export function nodeSplit(net, model = 're') {
  const fit = fitNetwork(net, { model, smallValues: 'good' });
  const rows = [];
  const keys = [...fit.direct.keys()].sort();
  for (const key of keys) {
    const [a, b] = key.split('\u0000');
    const tauDirect = model === 're' ? directTau2(net, a, b) : 0;
    const direct = directEvidence(net, a, b, tauDirect);
    const overall = fit.estimate(a, b);
    const proportion = (overall.se * overall.se) / (direct.se * direct.se);
    if (!Number.isFinite(proportion) || proportion <= 1e-10 || proportion >= 1 - 1e-10) continue;
    const indirectEffect = (overall.effect - proportion * direct.effect) / (1 - proportion);
    const indirectSe = overall.se / Math.sqrt(1 - proportion);
    const diff = direct.effect - indirectEffect;
    const seDiff = Math.sqrt(direct.se * direct.se + indirectSe * indirectSe);
    const z = seDiff > 0 ? diff / seDiff : 0;
    rows.push({
      treat1: a,
      treat2: b,
      studies: direct.count,
      direct: direct.effect,
      seDirect: direct.se,
      indirect: indirectEffect,
      seIndirect: indirectSe,
      diff,
      seDiff,
      z,
      p: 2 * normalCdf(-Math.abs(z))
    });
  }
  return rows;
}

/** Full all-pairs league table as a structured matrix plus Markdown. */
export function leagueTable(fit, { showDirect = true } = {}) {
  const net = fit.net;
  const matrix = [];
  for (let i = 0; i < net.K; i++) {
    const row = [];
    for (let j = 0; j < net.K; j++) {
      const a = net.treatments[i];
      const b = net.treatments[j];
      if (i === j) {
        row.push({ kind: 'name', name: a });
      } else if (i > j) {
        row.push({ kind: 'nma', treat1: a, treat2: b, ...fit.estimate(a, b) });
      } else {
        const direct = fit.direct.get(net.pairKey(a, b));
        if (showDirect && direct) {
          const sign = net.pairKey(a, b).split('\u0000')[0] === a ? 1 : -1;
          const effect = sign * direct.effect;
          row.push({
            kind: 'direct', treat1: a, treat2: b, effect, se: direct.se,
            low: effect - Z975 * direct.se, high: effect + Z975 * direct.se, studies: direct.count
          });
        } else {
          row.push({ kind: 'empty' });
        }
      }
    }
    matrix.push(row);
  }

  const fmt = x => (x === null || x === undefined ? 'NA' : x.toFixed(3));
  const header = `| Treatment | ${net.treatments.map(t => t.replace(/\|/g, '\\|')).join(' | ')} |`;
  const divider = `| --- | ${net.treatments.map(() => '---').join(' | ')} |`;
  const lines = net.treatments.map((a, i) => {
    const cells = matrix[i].map(cell => {
      if (cell.kind === 'name') return `**${cell.name}**`;
      if (cell.kind === 'nma') return `${fmt(cell.effect)} (${fmt(cell.low)}, ${fmt(cell.high)})`;
      if (cell.kind === 'direct') return `${fmt(cell.effect)} (${fmt(cell.low)}, ${fmt(cell.high)})`;
      return '—';
    });
    return `| ${a.replace(/\|/g, '\\|')} | ${cells.join(' | ')} |`;
  });
  const markdown = [
    'Lower triangle: network estimate (log scale, 95% CI). Upper triangle: direct estimate (log scale, 95% CI).',
    '', header, divider, ...lines
  ].join('\n');

  return { matrix, markdown, treatments: net.treatments.slice(), reference: net.reference };
}
