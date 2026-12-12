import test from 'node:test';
import assert from 'node:assert/strict';
import * as randomization from '../../src/tools/generate-rct-randomization.js';
import { canonicalCsv, generateAllocation, mulberry32, sha256 } from '../../src/lib/randomization.js';

test('simple randomization: deterministic, ratio-weighted and fully auditable', () => {
  const first = randomization.run({
    method: 'simple', arms: ['Treatment', 'Control'], ratio: [1, 1], n: 60, seed: 20270101
  }).data;
  const second = randomization.run({
    method: 'simple', arms: ['Treatment', 'Control'], ratio: [1, 1], n: 60, seed: 20270101
  }).data;
  assert.equal(first.allocation.length, 60);
  assert.equal(first.allocation_sha256, second.allocation_sha256);
  assert.equal(first.canonical_csv, second.canonical_csv);
  assert.equal(first.allocation_sha256, sha256(first.canonical_csv));
  assert.match(first.allocation_sha256, /^[0-9a-f]{64}$/);
  assert.equal(first.allocation[0].subject_id, 'S001');
  assert.ok(first.balance.arm_counts.Treatment > 0 && first.balance.arm_counts.Control > 0);
  assert.equal(first.balance.arm_counts.Treatment + first.balance.arm_counts.Control, 60);
});

test('block randomization: permuted blocks respect the ratio and change with the seed', () => {
  const plan = randomization.run({
    method: 'block', arms: ['A', 'B'], ratio: [2, 1], n: 36, block_sizes: [6, 9], seed: 7
  }).data;
  assert.equal(plan.allocation.length, 36);
  assert.equal(plan.balance.arm_counts.A + plan.balance.arm_counts.B, 36);
  for (const size of Object.keys(plan.balance.block_size_counts).map(Number)) {
    assert.ok(size % 3 === 0, `block size ${size} is not a multiple of the ratio sum`);
  }
  assert.ok(plan.balance.block_size_counts[6] || plan.balance.block_size_counts[9]);
  const other = randomization.run({
    method: 'block', arms: ['A', 'B'], ratio: [2, 1], n: 36, block_sizes: [6, 9], seed: 8
  }).data;
  assert.notEqual(plan.allocation_sha256, other.allocation_sha256);
});

test('stratified randomization: every stratum is balanced and the digest is stable', () => {
  const params = {
    method: 'stratified',
    arms: ['Treatment', 'Control'],
    ratio: [1, 1],
    n: 24,
    block_sizes: [4, 6],
    strata: { center: ['C1', 'C2'], risk: ['low', 'high'] },
    seed: 20270101
  };
  const plan = randomization.run(params).data;
  assert.equal(plan.allocation.length, 24);
  assert.equal(plan.strata.combination_count, 4);
  assert.deepEqual(Object.keys(plan.balance.by_stratum).sort(), [
    'center=C1;risk=high', 'center=C1;risk=low', 'center=C2;risk=high', 'center=C2;risk=low'
  ]);
  for (const counts of Object.values(plan.balance.by_stratum)) {
    assert.equal(counts.Treatment, 3);
    assert.equal(counts.Control, 3);
  }
  assert.equal(plan.allocation_sha256, randomization.run(params).data.allocation_sha256);
  assert.match(plan.consort_methods_draft, /permuted blocks/i);
  assert.match(plan.compliance, /GCP/);
  assert.equal(plan.links.github, 'https://github.com/871922384/clinical-trial-randomization-cli');
});

test('randomization validates bounds and block arithmetic', () => {
  assert.throws(() => randomization.run({
    method: 'block', arms: ['A', 'B'], ratio: [1, 1], n: 20, block_sizes: [5]
  }), /multiple of the sum/);
  assert.throws(() => randomization.run({
    method: 'stratified', arms: ['A', 'B'], ratio: [1, 1], n: 10
  }), /strata object/);
  assert.throws(() => randomization.run({
    method: 'simple', arms: ['A', 'B'], ratio: [1], n: 10
  }), /at least 2|same length|one positive integer/);
  assert.throws(() => randomization.run({
    method: 'simple', arms: ['A', 'B'], ratio: [1, 1], n: 2001
  }), /2000/);
});

test('PRNG and CSV helpers are platform-stable', () => {
  const rng = mulberry32(42);
  const values = Array.from({ length: 5 }, () => rng());
  assert.deepEqual(values, [0.6011037519201636, 0.44829055899754167, 0.8524657934904099, 0.6697340414393693, 0.17481389874592423]);
  assert.equal(canonicalCsv([{ subject_id: 'S1', stratum: 'a,b', block: 'B1', arm: 'A"x' }]),
    'subject_id,stratum,block,arm\nS1,"a,b",B1,"A""x"\n');
  const plan = generateAllocation({ method: 'simple', arms: ['A', 'B'], ratio: [1, 1], n: 4, seed: 1 });
  assert.equal(plan.allocation.length, 4);
});
