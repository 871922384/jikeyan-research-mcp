import test from 'node:test';
import assert from 'node:assert/strict';
import * as grade from '../../src/tools/grade-evidence-sof.js';
import { correspondingRisk, gradeCertainty } from '../../src/lib/grade.js';

test('GRADE: OR, RR and HR translate to absolute risks and Altman NNT intervals', () => {
  const or = grade.run({
    outcomes: [{
      name: 'Mortality', study_design: 'rct', measure: 'OR',
      effect: 2, ci_low: 1.2, ci_high: 3.4, acr: 0.2
    }]
  }).data.outcomes[0];
  assert.ok(Math.abs(or.corresponding_risk_per_1000 - 1000 / 3) < 1e-9);
  assert.ok(Math.abs(or.absolute_risk_difference_per_1000 - 1000 / 7.5) < 1e-9);
  assert.ok(Math.abs(or.nnt.value - 7.5) < 1e-9);
  assert.equal(or.nnt.type, 'NNTH');
  assert.equal(or.nnt.ci.type, 'NNTH');
  assert.ok(Math.abs(or.nnt.ci.low - 1 / 0.259459459459459) < 1e-9);
  assert.ok(Math.abs(or.nnt.ci.high - 1 / 0.0307692307692307) < 1e-9);

  const rr = grade.run({
    outcomes: [{
      name: 'Pain', study_design: 'rct', measure: 'RR',
      effect: 0.5, ci_low: 0.35, ci_high: 0.72, acr: 0.2
    }]
  }).data.outcomes[0];
  assert.ok(Math.abs(rr.corresponding_risk_per_1000 - 100) < 1e-9);
  assert.ok(Math.abs(rr.absolute_risk_difference_per_1000 + 100) < 1e-9);
  assert.equal(rr.nnt.type, 'NNTB');
  assert.ok(Math.abs(rr.nnt.value - 10) < 1e-9);
  assert.ok(Math.abs(rr.nnt.ci.low - 1 / 0.13) < 1e-9);
  assert.ok(Math.abs(rr.nnt.ci.high - 1 / 0.056) < 1e-9);

  const expectedHr = 1 - Math.pow(0.8, 0.5);
  const hr = grade.run({
    outcomes: [{
      name: 'Event-free survival', study_design: 'rct', measure: 'HR',
      effect: 0.5, ci_low: 0.35, ci_high: 0.72, acr: 0.2
    }]
  }).data.outcomes[0];
  assert.ok(Math.abs(hr.corresponding_risk_per_1000 - expectedHr * 1000) < 1e-9);
  assert.ok(Math.abs(hr.nnt.value - 1 / (0.2 - expectedHr)) < 1e-9);
});

test('GRADE: confidence intervals that cross the null produce an infinity-spanning NNT', () => {
  const row = grade.run({
    outcomes: [{
      name: 'Mortality', study_design: 'rct', measure: 'RR',
      effect: 0.8, ci_low: 0.5, ci_high: 1.3, acr: 0.2
    }]
  }).data.outcomes[0];
  assert.equal(row.nnt.ci.spans_null, true);
  assert.match(row.nnt.ci.text, /NNTB .* to ∞ to NNTH/);
});

test('GRADE: certainty starts at High/Low and applies downgrades and upgrades with clamping', () => {
  assert.deepEqual(gradeCertainty(4, { risk_of_bias: 1 }, {}), {
    starting_score: 4, downgrade_total: 1, upgrade_total: 0, score: 3, level: 'Moderate', symbol: '⊕⊕⊕◯'
  });
  const upgraded = gradeCertainty(2, { risk_of_bias: 1 }, { large_effect: 2 });
  assert.equal(upgraded.score, 3);
  assert.equal(upgraded.level, 'Moderate');
  const floor = gradeCertainty(2, { risk_of_bias: 2, inconsistency: 2, indirectness: 2, imprecision: 2, publication_bias: 2 }, {});
  assert.equal(floor.score, 1);
  assert.equal(floor.symbol, '⊕◯◯◯');
});

test('GRADE: MD/SMD rows stay on the difference scale and ratio rows require acr', () => {
  const md = grade.run({
    outcomes: [{ name: 'Score', study_design: 'observational', measure: 'MD', effect: -1.2, ci_low: -2, ci_high: -0.4 }]
  }).data.outcomes[0];
  assert.equal(md.risk_applicable, false);
  assert.equal(md.absolute_risk_difference_per_1000, null);
  assert.equal(md.nnt, null);
  assert.throws(() => grade.run({
    outcomes: [{ name: 'OR', study_design: 'rct', measure: 'OR', effect: 1.5, ci_low: 1.1, ci_high: 2, acr: undefined }]
  }), /acr|Invalid/);
});

test('GRADE: Markdown and LaTeX SoF renderers agree on rows', () => {
  const { data, markdown } = grade.run({
    outcomes: [{
      name: 'Mortality', study_design: 'rct', measure: 'OR',
      effect: 2, ci_low: 1.2, ci_high: 3.4, acr: 0.2,
      downgrades: { risk_of_bias: 1 }
    }],
    format: 'both'
  });
  assert.match(markdown, /# GRADE summary of findings/);
  assert.match(markdown, /Mortality/);
  assert.match(markdown, /NNTH 7\.5/);
  assert.match(data.latex, /\\toprule/);
  assert.match(data.latex, /NNTH/);
  assert.match(data.compliance, /not a medical diagnostic tool/);
  assert.equal(data.links.grade_stats_zh, 'https://jikeyan.cn/stats/grade-evidence-certainty/');
  assert.equal(data.links.github, 'https://github.com/871922384/clinical-evidence-grading-grade-cli');
});

test('GRADE: correspondingRisk rejects an out-of-range baseline', () => {
  assert.throws(() => correspondingRisk('OR', 1.2, 0), /Assumed risk/);
  assert.throws(() => correspondingRisk('OR', 1.2, 1), /Assumed risk/);
});
