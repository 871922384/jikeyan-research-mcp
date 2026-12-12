import test from 'node:test';
import assert from 'node:assert/strict';
import * as tool from '../../src/tools/adjust-multiple-testing-fdr.js';
import {
  P_ADJUST_METHODS, alphaSpent, groupSequentialBoundaries, pAdjust
} from '../../src/lib/multipletesting.js';

const P = [0.01, 0.04, 0.03, 0.005, 0.2];

test('p.adjust parity: seven methods match R 4.6.1 reference vectors', () => {
  const expected = {
    bonferroni: [0.05, 0.2, 0.15, 0.025, 1],
    holm: [0.04, 0.09, 0.09, 0.025, 0.2],
    hochberg: [0.04, 0.08, 0.08, 0.025, 0.2],
    hommel: [0.04, 0.08, 0.06, 0.025, 0.2],
    sidak: [0.0490099501, 0.1846273024, 0.1412659743, 0.024751246878125, 0.67232],
    bh: [0.025, 0.05, 0.05, 0.025, 0.2],
    by: [0.0570833333333333, 0.114166666666667, 0.114166666666667, 0.0570833333333333, 0.456666666666667]
  };
  for (const method of P_ADJUST_METHODS) {
    const actual = pAdjust(P, method);
    actual.forEach((value, index) => {
      assert.ok(Math.abs(value - expected[method][index]) < 1e-12, `${method}[${index}] = ${value}`);
    });
  }
});

test('p.adjust parity: hommel n = 2 falls back to hochberg and aliases fdr to bh', () => {
  const two = [0.01, 0.04];
  assert.deepEqual(pAdjust(two, 'hommel'), pAdjust(two, 'hochberg'));
  assert.deepEqual(pAdjust(P, 'fdr'), pAdjust(P, 'bh'));
  assert.deepEqual(pAdjust([0.01], 'bonferroni'), [0.01]);
});

test('p.adjust rejects invalid p-values and unknown methods', () => {
  assert.throws(() => pAdjust([0.1, 1.1], 'holm'), /\[0, 1\]/);
  assert.throws(() => pAdjust([0.1, NaN], 'holm'), /finite/);
  assert.throws(() => pAdjust([0.1], 'nope'), /Unknown/);
});

test('O\'Brien-Fleming boundaries reproduce the classical 4.333 / 2.963 / 2.359 / 2.014 table', () => {
  const table = groupSequentialBoundaries([0.25, 0.5, 0.75, 1], { family: 'of', alpha: 0.05 });
  const z = table.map(row => row.z_boundary);
  const expected = [4.332633646, 2.963131598, 2.359044335, 2.014090923];
  z.forEach((value, index) => {
    assert.ok(Math.abs(value - expected[index]) < 1e-6, `look ${index + 1}: ${value}`);
  });
  assert.ok(Math.abs(table[3].alpha_spent_cumulative - 0.05) < 1e-15);
  assert.ok(Math.abs(table[0].delta_alpha - 1.473361687e-5) < 1e-12);
  assert.ok(Math.abs(table[3].p_boundary_two_sided - 0.0440001) < 1e-6);
});

test('Pocock and HSD boundaries match gsDesign reference values', () => {
  const pocock = groupSequentialBoundaries([0.25, 0.5, 0.75, 1], { family: 'pocock' }).map(r => r.z_boundary);
  [2.3683277, 2.3675240, 2.3581682, 2.3500360].forEach((value, index) => {
    assert.ok(Math.abs(pocock[index] - value) < 1e-5, `pocock ${index}: ${pocock[index]}`);
  });
  const hsd = groupSequentialBoundaries([0.25, 0.5, 0.75, 1], { family: 'hsd', gamma: -4 }).map(r => r.z_boundary);
  [3.1553730, 2.8183471, 2.4391318, 2.0136470].forEach((value, index) => {
    assert.ok(Math.abs(hsd[index] - value) < 1e-5, `hsd ${index}: ${hsd[index]}`);
  });
});

test('alpha spending functions are monotone, zero at zero and alpha at one', () => {
  for (const family of ['of', 'pocock', 'hsd']) {
    let previous = 0;
    for (const t of [0.1, 0.25, 0.5, 0.75, 1]) {
      const value = alphaSpent(t, family, 0.05);
      assert.ok(value >= previous - 1e-15, `${family} not monotone at ${t}`);
      previous = value;
    }
    assert.ok(Math.abs(alphaSpent(1, family, 0.05) - 0.05) < 1e-12);
  }
  assert.throws(() => alphaSpent(0, 'of'), /Information fraction/);
});

test('tool adjust mode returns per-method tables with labels and reject flags', () => {
  const { data, markdown } = tool.run({
    mode: 'adjust', p_values: P, labels: ['A', 'B', 'C', 'D', 'E'], alpha: 0.05
  });
  assert.equal(data.adjustment.methods.length, 7);
  assert.deepEqual(data.adjustment.labels, ['A', 'B', 'C', 'D', 'E']);
  const holm = data.adjustment.methods.find(method => method.method === 'holm');
  assert.equal(holm.rejected_count, 2);
  assert.equal(holm.rows[0].reject, true);
  assert.match(markdown, /\| A \| 0.01 \|/);
  assert.equal(data.links.github, 'https://github.com/871922384/clinical-multiple-testing-fdr-cli');
});

test('tool spending mode accepts unsorted looks and rejects duplicates', () => {
  const { data, markdown } = tool.run({ mode: 'spending', looks: [1, 0.25, 0.75, 0.5] });
  assert.deepEqual(data.spending.looks.map(row => row.information_fraction), [0.25, 0.5, 0.75, 1]);
  assert.match(markdown, /O'Brien-Fleming|obrien/i);
  assert.throws(() => tool.run({ mode: 'spending', looks: [0.5, 0.5, 1] }), /distinct/);
  assert.throws(() => tool.run({ mode: 'adjust' }), /p_values/);
  assert.throws(() => tool.run({ mode: 'adjust', p_values: P, labels: ['only-one'] }), /same length/);
});
