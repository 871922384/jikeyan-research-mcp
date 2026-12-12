import test from 'node:test';
import assert from 'node:assert/strict';
import * as regression from '../../src/tools/run-clinical-regression.js';
import { aucScore, logisticFit, modifiedPoissonFit, olsFit, varianceInflation } from '../../src/lib/clinicalmodels.js';

const close = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Number.isFinite(actual), `expected a finite number, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
};

// Reference values were produced with R 4.6.1: lm(), glm(binomial), glm(poisson)
// with sandwich::vcovHC(type = "HC1"), and pROC::auc().
const OLS_ROWS = [30, 34, 38, 42, 46, 50, 54, 58, 62, 66, 70, 74].map((age, i) => ({
  age,
  sex: [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1][i],
  bmi: [22, 24, 23, 27, 25, 29, 28, 31, 30, 33, 32, 35][i],
  y: [120, 125, 132, 138, 140, 148, 155, 162, 168, 176, 182, 190][i]
}));

const LOGIT_ROWS = [41, 45, 48, 52, 55, 58, 61, 64, 67, 70, 43, 47, 50, 53, 56, 59, 62, 65, 68, 71]
  .map((age, i) => ({
    age,
    trt: i < 10 ? 1 : 0,
    event: [1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1][i]
  }));

test('run_clinical_regression OLS: coefficients, SE, CI, t, p, R2, adjusted R2, F and VIF match R', () => {
  const { data, markdown } = regression.run({
    model: 'ols', rows: OLS_ROWS, outcome: 'y', predictors: ['age', 'sex', 'bmi'], format: 'both'
  });
  const terms = Object.fromEntries(data.multivariable.terms.map(t => [t.variable, t]));
  close(terms.age.beta, 1.462878423834694, 1e-9);
  close(terms.age.se, 0.130780636070272, 1e-9);
  close(terms.age.ci_low, 1.161297736252016, 1e-9);
  close(terms.age.ci_high, 1.76445911141737, 1e-9);
  close(terms.age.statistic, 11.185741771806738, 1e-8);
  close(terms.age.p_value, 3.65552923516660e-06, 1e-12);
  close(terms.sex.beta, 1.093224411340692, 1e-9);
  close(terms.bmi.beta, 0.401729937530034, 1e-9);

  const fit = data.multivariable.fit;
  close(fit.r_squared, 0.995900050048444, 1e-10);
  close(fit.adjusted_r_squared, 0.994362568816611, 1e-10);
  close(fit.f_statistic, 647.747776966933, 1e-8);
  assert.equal(fit.df1, 3);
  assert.equal(fit.df2, 8);
  close(fit.p_value_f, 6.94226801135072e-10, 1e-14);
  close(fit.vif.find(v => v.variable === 'age').vif, 13.2061508889957, 1e-9);
  close(fit.vif.find(v => v.variable === 'sex').vif, 1.09221964964396, 1e-9);
  close(fit.vif.find(v => v.variable === 'bmi').vif, 13.0650910838321, 1e-9);

  assert.equal(data.univariate.length, 3);
  close(data.univariate[0].model_r_squared, 0.994948151121868, 1e-10);
  assert.match(markdown, /Table 2/);
  assert.match(data.latex, /\\toprule/);
  assert.equal(data.links.github, 'https://github.com/871922384/clinical-regression-models-cli');
  assert.match(data.compliance, /不构成医疗诊断/);
});

test('run_clinical_regression logistic: OR, CI, Wald z/p, AIC, LRT, Nagelkerke R2 and AUC match R', () => {
  const { data } = regression.run({
    model: 'logistic', rows: LOGIT_ROWS, outcome: 'event', predictors: ['age', 'trt'], format: 'markdown'
  });
  const terms = Object.fromEntries(data.multivariable.terms.map(t => [t.variable, t]));
  close(terms.age.beta, 0.02144130305488, 1e-9);
  close(terms.age.se, 0.0530334934142533, 1e-7);
  close(terms.age.statistic, 0.404297391601163, 1e-6);
  close(terms.age.p_value, 0.685994043357663, 1e-6);
  close(terms.age.effect, 1.0216728195, 1e-6);
  close(terms.trt.beta, 1.29183942653840, 1e-9);
  close(terms.trt.effect, 3.63947494928, 1e-6);
  close(terms.trt.effect_ci_low, Math.exp(1.29183942653840 - 1.959963984540054 * 0.9569127230565816), 1e-6);

  const fit = data.multivariable.fit;
  close(fit.aic, 31.5128129488121, 1e-8);
  close(fit.log_likelihood, -12.7564064744061, 1e-8);
  close(fit.lr_chi_square, 2.01273959973141, 1e-8);
  close(fit.lr_p_value, 0.365543570169901, 1e-8);
  close(fit.nagelkerke_r_squared, 0.128081484067884, 1e-9);
  close(fit.auc, 0.676767676767677, 1e-9);
  assert.equal(fit.events, 11);
  assert.equal(data.effect_measure, 'OR');
});

test('run_clinical_regression modified Poisson: Zou HC1 robust SE and RR match R sandwich', () => {
  const { data } = regression.run({
    model: 'modified_poisson', rows: LOGIT_ROWS, outcome: 'event', predictors: ['age', 'trt'], format: 'markdown'
  });
  const terms = Object.fromEntries(data.multivariable.terms.map(t => [t.variable, t]));
  close(terms.age.beta, 0.00865313491405229, 1e-9);
  close(terms.age.se, 0.0231579123536034, 1e-6);
  close(terms.age.statistic, 0.373657814310963, 1e-5);
  close(terms.age.p_value, 0.708658914773780, 1e-5);
  close(terms.trt.beta, 0.57062112695592937, 1e-9);
  close(terms.trt.se, 0.4740980490960137, 1e-6);
  close(terms.trt.effect, 1.76936571093286, 1e-9);
  close(terms.trt.statistic, 1.203593071188462, 1e-5);
  close(terms.trt.p_value, 0.228746898846297, 1e-5);
  assert.equal(data.multivariable.fit.robust_se, 'HC1 sandwich');
  assert.equal(data.effect_measure, 'RR');
});

test('regression engines reject invalid input and separation', () => {
  assert.throws(() => regression.run({
    model: 'logistic', rows: LOGIT_ROWS.map(r => ({ ...r, event: 1 })), outcome: 'event', predictors: ['age']
  }), /0\/1|converge|separation|singular/i);
  assert.throws(() => regression.run({
    model: 'ols', rows: [{ y: 1, x: 'a' }, { y: 2, x: 'b' }, { y: 3, x: 'c' }], outcome: 'y', predictors: ['x']
  }), /non-numeric/i);
  assert.throws(() => regression.run({
    model: 'ols', rows: OLS_ROWS, outcome: 'y', predictors: ['age', 'age']
  }), /unique/i);
});

test('low-level engines: OLS inverse, VIF and AUC tie handling are deterministic', () => {
  const X = [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5]];
  const y = [2, 4, 6, 8, 10];
  const fit = olsFit(X, y);
  close(fit.beta[0], 0, 1e-12);
  close(fit.beta[1], 2, 1e-12);
  close(fit.r2, 1, 1e-12);
  assert.equal(varianceInflation(X, ['x'])[0].vif, 1);
  assert.equal(aucScore([0, 1, 0, 1], [0.5, 0.5, 0.5, 0.5]), 0.5);
  const logistic = logisticFit([[1, 0], [1, 1], [1, 2], [1, 3]], [0, 1, 0, 1]);
  assert.equal(logistic.converged, true);
  const poisson = modifiedPoissonFit([[1, 0], [1, 1], [1, 2], [1, 3]], [0, 1, 0, 1]);
  assert.ok(poisson.se[1] > 0);
});
