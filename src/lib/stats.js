/**
 * Inverse standard normal CDF (probit / z-quantile).
 *
 * Wichura's AS241 rational approximation (the algorithm behind R's qnorm),
 * accurate to roughly machine precision over the whole open interval.
 * Reference: Wichura M.J. (1988) Algorithm AS241: The Percentage Points of
 * the Normal Distribution. Applied Statistics, 37(3), 477-484.
 *
 * @param {number} p probability, strictly between 0 and 1
 * @returns {number} z such that Phi(z) = p
 */
export function inverseNormalCdf(p) {
  if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0 || p >= 1) {
    throw new Error(`inverseNormalCdf: p must be in (0, 1), received ${p}`);
  }

  const A = [3.3871328727963666080e+0, 1.3314166789178437745e+2,
    1.9715909503065514427e+3, 1.3731693765509461125e+4,
    4.5921953931549871457e+4, 6.7265770927008700853e+4,
    3.3430575583588128105e+4, 2.5090809287301226727e+3];
  const B = [1.0e+0, 4.2313330701600911252e+1, 6.8718700749205790830e+2,
    5.3941960214247511077e+3, 2.1213794301586595867e+4,
    3.9307895800092710610e+4, 2.8729085735721942674e+4,
    5.2264952788528545610e+3];
  const C = [1.42343711074968357734e+0, 4.63033784615654529590e+0,
    5.76949722146069140550e+0, 3.64784832476320460504e+0,
    1.27045825245236838258e+0, 2.41780725177450611770e-1,
    2.27238449892691845833e-2, 7.74545014278341407640e-4];
  const D = [1.0e+0, 2.05319162663775882187e+0, 1.67638483018380384940e+0,
    6.89767334985100004550e-1, 1.48103976427480074590e-1,
    1.51986665636164571966e-2, 5.47593808499534494600e-4,
    1.05075007164441684324e-9];
  const E = [6.65790464350110377720e+0, 5.46378491116411436990e+0,
    1.78482653991729133580e+0, 2.96560571828504891230e-1,
    2.65321895265761230930e-2, 1.24266094738807843860e-3,
    2.71155556874348757815e-5, 2.01033439929228813265e-7];
  const F = [1.0e+0, 5.99832206555887937690e-1, 1.36929880922735805310e-1,
    1.48753612908506148525e-2, 7.86869131145613259100e-4,
    1.84631831751005468180e-5, 1.42151175831644588870e-7,
    2.04426310338993978564e-15];

  // Horner evaluation with coefficients ordered from the constant term.
  const poly = (coeffs, x) => coeffs.reduceRight((acc, coef) => acc * x + coef, 0);

  const q = p - 0.5;
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    return q * poly(A, r) / poly(B, r);
  }
  let r = q < 0 ? p : 1 - p;
  r = Math.sqrt(-Math.log(r));
  let value;
  if (r <= 5) {
    r -= 1.6;
    value = poly(C, r) / poly(D, r);
  } else {
    r -= 5;
    value = poly(E, r) / poly(F, r);
  }
  return q < 0 ? -value : value;
}

/** Two-sided critical value z_(1-alpha/2). */
export const zTwoSided = alpha => inverseNormalCdf(1 - alpha / 2);
/** One-sided critical value z_(1-alpha). */
export const zOneSided = alpha => inverseNormalCdf(1 - alpha);
/** z_(power), the normal quantile used for the type II error term. */
export const zPower = power => inverseNormalCdf(power);
