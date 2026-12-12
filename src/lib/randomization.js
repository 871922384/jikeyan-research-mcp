/**
 * Deterministic allocation-sequence generator for randomised controlled trials.
 *
 * The PRNG is mulberry32: a 32-bit state function whose output is identical on
 * every platform, so a seed and a specification always reproduce the same
 * sequence and the same SHA-256 audit digest.
 *
 * Supported methods:
 *   simple       independent ratio-weighted draws
 *   block        permuted blocks with block sizes that are multiples of the ratio
 *   stratified   permuted blocks inside every combination of strata
 */

import { createHash } from 'node:crypto';

/** mulberry32 PRNG returning floats in [0, 1). */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(array, rng) {
  const out = [...array];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function csvEscape(value) {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function canonicalCsv(rows) {
  const header = ['subject_id', 'stratum', 'block', 'arm'];
  const lines = [header.join(',')];
  for (const row of rows) {
    lines.push([row.subject_id, row.stratum, row.block, row.arm].map(csvEscape).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function validateArms(arms, ratio) {
  if (!Array.isArray(arms) || arms.length < 2 || arms.length > 6) {
    throw new Error('arms must contain between 2 and 6 arm labels');
  }
  if (new Set(arms).size !== arms.length) throw new Error('arm labels must be unique');
  if (!Array.isArray(ratio) || ratio.length !== arms.length) {
    throw new Error('ratio must have one positive integer per arm');
  }
  if (ratio.some(v => !Number.isInteger(v) || v < 1 || v > 10)) {
    throw new Error('ratio entries must be integers between 1 and 10');
  }
}

function blockPool(blockSizes, ratioSum) {
  const pool = blockSizes && blockSizes.length ? blockSizes : [2 * ratioSum, 4 * ratioSum];
  for (const size of pool) {
    if (!Number.isInteger(size) || size < ratioSum) {
      throw new Error('each block size must be an integer at least as large as the sum of the ratio');
    }
    if (size % ratioSum !== 0) {
      throw new Error('each block size must be a multiple of the sum of the ratio');
    }
  }
  return pool;
}

function blockTemplate(blockSize, arms, ratio) {
  const template = [];
  for (let i = 0; i < arms.length; i++) {
    for (let j = 0; j < (blockSize / ratio.reduce((a, b) => a + b, 0)) * ratio[i]; j++) {
      template.push(arms[i]);
    }
  }
  return template;
}

function permutedBlocks(count, arms, ratio, pool, rng, prefix, stratumLabel) {
  const rows = [];
  let block = 0;
  while (rows.length < count) {
    const size = pool[Math.floor(rng() * pool.length)];
    const sequence = shuffle(blockTemplate(size, arms, ratio), rng);
    block += 1;
    for (const arm of sequence) {
      if (rows.length >= count) break;
      rows.push({
        subject_id: `${prefix}${String(rows.length + 1).padStart(3, '0')}`,
        stratum: stratumLabel,
        block: `${prefix}B${block}`,
        arm
      });
    }
  }
  return rows;
}

/**
 * @param {object} spec
 * @param {'simple'|'block'|'stratified'} spec.method
 * @param {string[]} spec.arms
 * @param {number[]} spec.ratio
 * @param {number} spec.n
 * @param {number[]} [spec.block_sizes]
 * @param {Record<string, (string|number)[]>} [spec.strata]
 * @param {number} [spec.seed]
 */
export function generateAllocation(spec) {
  const { method, arms, ratio, n, block_sizes: blockSizes, strata, seed = 20270101 } = spec;
  validateArms(arms, ratio);
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
    throw new Error('seed must be an integer between 0 and 4294967295');
  }
  if (!Number.isInteger(n) || n < 2 || n > 2000) throw new Error('n must be an integer between 2 and 2000');
  const rng = mulberry32(seed);
  const ratioSum = ratio.reduce((a, b) => a + b, 0);
  const pool = blockPool(blockSizes, ratioSum);

  let rows = [];
  let stratumSpec = null;
  if (method === 'simple') {
    for (let i = 0; i < n; i++) {
      let draw = rng() * ratioSum;
      let armIndex = 0;
      while (armIndex < arms.length - 1 && draw >= ratio[armIndex]) {
        draw -= ratio[armIndex];
        armIndex += 1;
      }
      rows.push({ subject_id: `S${String(i + 1).padStart(3, '0')}`, stratum: 'all', block: 'none', arm: arms[armIndex] });
    }
  } else if (method === 'block') {
    rows = permutedBlocks(n, arms, ratio, pool, rng, 'S', 'all');
  } else if (method === 'stratified') {
    if (!strata || typeof strata !== 'object' || !Object.keys(strata).length) {
      throw new Error('stratified randomization requires a strata object');
    }
    const keys = Object.keys(strata);
    const values = keys.map(key => {
      const list = strata[key];
      if (!Array.isArray(list) || list.length < 1) throw new Error(`stratum "${key}" needs at least one level`);
      return list.map(String);
    });
    const combinations = values.reduce((acc, list) => acc.flatMap(prefix => list.map(v => [...prefix, v])), [[]]);
    if (combinations.length * ratioSum > n) {
      throw new Error('n is too small for the requested strata and allocation ratio');
    }
    stratumSpec = { keys, levels: values, combination_count: combinations.length };
    const base = Math.floor(n / combinations.length);
    const remainder = n % combinations.length;
    combinations.forEach((combination, index) => {
      const count = base + (index < remainder ? 1 : 0);
      const label = keys.map((key, k) => `${key}=${combination[k]}`).join(';');
      const prefix = `S${index + 1}-`;
      rows.push(...permutedBlocks(count, arms, ratio, pool, rng, prefix, label));
    });
  } else {
    throw new Error(`Unsupported method: ${method}`);
  }

  const csv = canonicalCsv(rows);
  const armCounts = Object.fromEntries(arms.map(arm => [arm, 0]));
  for (const row of rows) armCounts[row.arm] += 1;
  const counts = Object.values(armCounts);
  const byStratum = {};
  for (const row of rows) {
    byStratum[row.stratum] ??= Object.fromEntries(arms.map(arm => [arm, 0]));
    byStratum[row.stratum][row.arm] += 1;
  }
  const blocks = [...new Set(rows.map(row => row.block))];
  const blockSizesActual = blocks.map(block => rows.filter(row => row.block === block).length);
  return {
    method,
    seed,
    n,
    arms,
    ratio,
    block_sizes: method === 'simple' ? [] : pool,
    strata: stratumSpec,
    allocation: rows,
    allocation_sha256: sha256(csv),
    canonical_csv: csv,
    balance: {
      arm_counts: armCounts,
      arm_percent: Object.fromEntries(arms.map(arm => [arm, armCounts[arm] / n])),
      max_minus_min: Math.max(...counts) - Math.min(...counts),
      by_stratum: byStratum,
      block_count: method === 'simple' ? 0 : blocks.length,
      block_size_counts: blockSizesActual.reduce((acc, size) => {
        acc[size] = (acc[size] ?? 0) + 1;
        return acc;
      }, {})
    }
  };
}

/** CONSORT-style methods paragraph draft. */
export function consortDescription(result) {
  const { method, arms, ratio, n, seed, strata } = result;
  const armText = arms.join(', ');
  const ratioText = ratio.join(':');
  if (method === 'simple') {
    return `Participants were randomly assigned to ${armText} in a ${ratioText} ratio using simple randomization. The allocation sequence was generated by a deterministic pseudo-random number generator (mulberry32) with seed ${seed} and was not revealed before assignment.`;
  }
  if (method === 'block') {
    return `Participants were randomly assigned to ${armText} in a ${ratioText} ratio using permuted blocks of sizes ${result.block_sizes.join(', ')}. The allocation sequence was generated by a deterministic pseudo-random number generator (mulberry32) with seed ${seed}; block sizes were concealed until the block was complete.`;
  }
  const keys = strata ? strata.keys.join(' × ') : 'the predefined strata';
  return `Participants were randomly assigned to ${armText} in a ${ratioText} ratio using permuted blocks of sizes ${result.block_sizes.join(', ')} within strata defined by ${keys}. The allocation sequence was generated by a deterministic pseudo-random number generator (mulberry32) with seed ${seed}; block sizes were concealed until each stratum block was complete.`;
}
