// Lanczos log-gamma and continued-fraction beta for deterministic Student-t inference.
function logGamma(z) {
  const p = [676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406, 12.507343278686905, -.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];
  if (z < .5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * z)) - logGamma(1 - z);
  z--;
  let x = .99999999999980993;
  for (let i = 0; i < p.length; i++) x += p[i] / (z + i + 1);
  const t = z + p.length - .5;
  return .5 * Math.log(2 * Math.PI) + (z + .5) * Math.log(t) - t + Math.log(x);
}
function betaFraction(a, b, x) {
  const tiny = 1e-30;
  let c = 1, d = 1 - (a + b) * x / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c; h *= delta;
    if (Math.abs(delta - 1) < 1e-12) return h;
  }
  throw new Error('Beta function failed to converge.');
}
function regularizedBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const factor = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  return x < (a + 1) / (a + b + 2) ? factor * betaFraction(a, b, x) / a : 1 - factor * betaFraction(b, a, 1 - x) / b;
}
function moments(xs) {
  const n = xs.length, mean = xs.reduce((a, b) => a + b, 0) / n;
  return { n, mean, variance: xs.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n - 1) };
}
export function studentTwoSided(t, df) {
  return Math.min(1, Math.max(0, regularizedBeta(df / (df + t * t), df / 2, .5)));
}
export function meanConfidence(values) {
  if (values.length < 2) return null;
  const { n, mean, variance } = moments(values);
  let lo = 0, hi = 1e6;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (studentTwoSided(mid, n - 1) > .05) lo = mid; else hi = mid; }
  const margin = hi * Math.sqrt(variance / n);
  return { low: mean - margin, high: mean + margin, level: .95, method: 'Student-t mean CI; assumes independent observations' };
}
export function welchTest(left, right) {
  if (left.length < 2 || right.length < 2) return null;
  const a = moments(left), b = moments(right), va = a.variance / a.n, vb = b.variance / b.n;
  if (va + vb === 0) return null;
  const t = (a.mean - b.mean) / Math.sqrt(va + vb);
  const df = (va + vb) ** 2 / (va ** 2 / (a.n - 1) + vb ** 2 / (b.n - 1));
  return { t, df, p: studentTwoSided(t, df), difference: a.mean - b.mean, nA: a.n, nB: b.n, method: 'Two-sided Welch t-test; independent samples; exploratory, no multiplicity correction' };
}
export function chiSquare(table) {
  if (table.length < 2 || table[0].length < 2) return null;
  const rows = table.map(r => r.reduce((a, b) => a + b, 0)), cols = table[0].map((_, j) => table.reduce((a, r) => a + r[j], 0));
  const total = rows.reduce((a, b) => a + b, 0);
  if (!total || rows.some(n => !n) || cols.some(n => !n)) return null;
  let statistic = 0, sparse = false;
  table.forEach((row, i) => row.forEach((value, j) => { const expected = rows[i] * cols[j] / total; if (expected < 5) sparse = true; statistic += (value - expected) ** 2 / expected; }));
  const df = (rows.length - 1) * (cols.length - 1), s = df / 2, x = statistic / 2;
  // Regularized lower gamma power series; complement is the upper tail probability.
  let p;
  if (!x) p = 1;
  else if (x < s + 1) {
    let term = 1 / s, series = term;
    for (let i = 1; i <= 10000; i++) { term *= x / (s + i); series += term; if (term < series * 1e-14) break; }
    p = 1 - series * Math.exp(-x + s * Math.log(x) - logGamma(s));
  } else {
    let b = x + 1 - s, c = 1e30, d = 1 / b, h = d;
    for (let i = 1; i <= 10000; i++) { const an = -i * (i - s); b += 2; d = an * d + b; if (Math.abs(d) < 1e-30) d = 1e-30; c = b + an / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; const delta = d * c; h *= delta; if (Math.abs(delta - 1) < 1e-14) break; }
    p = Math.exp(-x + s * Math.log(x) - logGamma(s)) * h;
  }
  return { statistic, df, p: Math.max(0, Math.min(1, p)), sparse, method: 'Pearson chi-square independence; asymptotic approximation; expected cells <5 flagged' };
}
