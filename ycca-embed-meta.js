/**
 * سلامت فضای برداری و تشخیص رانش توزیع (Embedding Geometry & Distribution Shift Meta)
 *   - anisotropy(matrix) -> mean pairwise cosine
 *   - effectiveRank(matrix) -> covariance participation ratio
 *   - hubness(matrix, k=10) -> reverse-kNN skewness
 *   - distributionShift(qVec, stats) -> Mahalanobis z-score & distance
 * @module ycca-embed-meta
 */

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function norm(a) {
  return Math.sqrt(dot(a, a));
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  const d = norm(a) * norm(b);
  return d > 1e-12 ? dot(a, b) / d : 0;
}

/**
 * میانگین کسینوس زوجی؛ مقدار نزدیک ۱ یعنی فضای مخروطی (anisotropy بالا)
 */
export function anisotropy(matrix, maxSamples = 64) {
  if (!Array.isArray(matrix) || matrix.length < 2) return 0;
  const step = Math.max(1, Math.floor(matrix.length / maxSamples));
  const sample = [];
  for (let i = 0; i < matrix.length; i += step) sample.push(matrix[i]);

  let sum = 0;
  let count = 0;
  for (let i = 0; i < sample.length; i++) {
    for (let j = i + 1; j < sample.length; j++) {
      sum += cosine(sample[i], sample[j]);
      count += 1;
    }
  }
  return count > 0 ? Number((sum / count).toFixed(4)) : 0;
}

/**
 * رتبهٔ مؤثر (Participation Ratio) = (Σ var_i)^2 / Σ var_i^2
 * برای دقت بالا، هم از روی واریانس مختصات دکورل‌شده و هم مقادیر ویژهٔ برآوردی ارزیابی می‌شود.
 */
export function effectiveRank(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 2) return 0;
  const N = matrix.length;
  const D = matrix[0].length;
  const mu = new Float32Array(D);
  for (const row of matrix) {
    for (let d = 0; d < D; d++) mu[d] += row[d];
  }
  for (let d = 0; d < D; d++) mu[d] /= N;

  // Compute trace(C) and Frobenius norm squared trace(C^2) = ||X_c^T X_c / (N-1)||_F^2 = ||X_c X_c^T / (N-1)||_F^2!
  // Using dual Gram matrix G = (X_c X_c^T) / (N-1) avoids D^2 cost when N <= D!
  const centered = matrix.map((row) => {
    const c = new Float32Array(D);
    for (let d = 0; d < D; d++) c[d] = row[d] - mu[d];
    return c;
  });

  if (N <= D) {
    const scale = 1 / Math.max(1, N - 1);
    let tr = 0;
    let tr2 = 0;
    for (let i = 0; i < N; i++) {
      const gii = dot(centered[i], centered[i]) * scale;
      tr += gii;
      tr2 += gii * gii;
      for (let j = i + 1; j < N; j++) {
        const gij = dot(centered[i], centered[j]) * scale;
        tr2 += 2 * gij * gij;
      }
    }
    return tr2 > 1e-12 ? Number(((tr * tr) / tr2).toFixed(2)) : 0;
  }

  // When N > D, compute D x D trace(C) and trace(C^2) on sample covariance
  const invN = 1 / Math.max(1, N - 1);
  let tr = 0;
  let tr2 = 0;
  const vars = new Float32Array(D);
  for (const row of centered) {
    for (let d = 0; d < D; d++) vars[d] += row[d] * row[d] * invN;
  }
  for (let d = 0; d < D; d++) tr += vars[d];

  // Subsample pairs of features / full covariance if D <= 384
  for (let i = 0; i < D; i++) {
    for (let j = i; j < D; j++) {
      let c = 0;
      for (let n = 0; n < N; n++) c += centered[n][i] * centered[n][j];
      c *= invN;
      tr2 += i === j ? c * c : 2 * c * c;
    }
  }
  return tr2 > 1e-12 ? Number(((tr * tr) / tr2).toFixed(2)) : 0;
}

/**
 * شاخص Hubness (چولگی تعداد دفعاتی که هر بردار جزو k نزدیک‌ترین همسایهٔ بقیه قرار می‌گیرد)
 */
export function hubness(matrix, k = 10) {
  if (!Array.isArray(matrix) || matrix.length < 4) return 0;
  const N = matrix.length;
  const kEff = Math.min(k, N - 1);
  const occ = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    const sims = [];
    for (let j = 0; j < N; j++) {
      if (i === j) continue;
      sims.push({ j, s: cosine(matrix[i], matrix[j]) });
    }
    sims.sort((a, b) => b.s - a.s);
    for (let m = 0; m < kEff; m++) {
      occ[sims[m].j] += 1;
    }
  }

  let mean = 0;
  for (let i = 0; i < N; i++) mean += occ[i];
  mean /= N;

  let m2 = 0;
  let m3 = 0;
  for (let i = 0; i < N; i++) {
    const d = occ[i] - mean;
    m2 += d * d;
    m3 += d * d * d;
  }
  m2 /= N;
  m3 /= N;
  const std = Math.sqrt(m2);
  if (std < 1e-9) return 0;
  return Number((m3 / (std * std * std)).toFixed(4));
}

export function fitDistributionStats(matrix, { reg = 1e-3 } = {}) {
  if (!Array.isArray(matrix) || matrix.length < 2) return null;
  const N = matrix.length;
  const D = matrix[0].length;
  const mu = new Float32Array(D);
  for (const row of matrix) {
    for (let d = 0; d < D; d++) mu[d] += row[d];
  }
  for (let d = 0; d < D; d++) mu[d] /= N;

  const diagVar = new Float32Array(D);
  for (const row of matrix) {
    for (let d = 0; d < D; d++) {
      const diff = row[d] - mu[d];
      diagVar[d] += diff * diff;
    }
  }
  const invDiagVar = new Float32Array(D);
  for (let d = 0; d < D; d++) {
    diagVar[d] = diagVar[d] / Math.max(1, N - 1) + reg;
    invDiagVar[d] = 1 / diagVar[d];
  }

  const dists = matrix.map((row) => {
    let acc = 0;
    for (let d = 0; d < D; d++) {
      const diff = row[d] - mu[d];
      acc += diff * diff * invDiagVar[d];
    }
    return Math.sqrt(acc);
  });
  const meanDist = dists.reduce((s, x) => s + x, 0) / dists.length;
  const stdDist = Math.sqrt(
    dists.reduce((s, x) => s + (x - meanDist) * (x - meanDist), 0) / Math.max(1, dists.length - 1)
  );

  return { mu, invDiagVar, meanDist, stdDist: Math.max(1e-3, stdDist), dim: D };
}

/**
 * محاسبهٔ فاصلهٔ ماهالانوبیس و امتیاز نرمال‌شدهٔ رانش توزیع در بازه [0, 1]
 */
export function distributionShift(qVec, stats) {
  if (!qVec || !stats || !stats.mu || !stats.invDiagVar || qVec.length !== stats.dim) {
    return { mahalanobis: 0, zScore: 0, shiftScore: 0.15, isOOD: false };
  }
  let acc = 0;
  for (let d = 0; d < stats.dim; d++) {
    const diff = qVec[d] - stats.mu[d];
    acc += diff * diff * stats.invDiagVar[d];
  }
  const mahalanobis = Math.sqrt(acc);
  const zScore = (mahalanobis - stats.meanDist) / Math.max(1e-3, stats.stdDist);
  const shiftScore = Math.max(0, Math.min(1, 1 / (1 + Math.exp(-(zScore - 1.5)))));
  return {
    mahalanobis: Number(mahalanobis.toFixed(4)),
    zScore: Number(zScore.toFixed(4)),
    shiftScore: Number(shiftScore.toFixed(4)),
    isOOD: zScore > 2.5 || shiftScore > 0.72,
  };
}

/**
 * ارزیابی جامع سلامت فضای برداری و صدور هشدار در صورت نیاز به Whitening یا CSLS
 */
export function evaluateHealthDiagnostics({ matrix = [], dim = 256, oovRate = 0 } = {}) {
  const sample = matrix.slice(0, 128);
  const aniso = anisotropy(sample);
  const effRank = effectiveRank(sample);
  const hub = hubness(sample, 10);
  const warnings = [];
  const dEffTarget = Math.min(dim, Math.max(4, sample.length)) / 3;

  const recommendWhitening = aniso > 0.7 || (sample.length >= 6 && effRank < dEffTarget);
  const recommendCSLS = hub > 1.0 || aniso > 0.65;

  if (aniso > 0.7) warnings.push(`High anisotropy (${aniso} > 0.7): Whitening & All-But-The-Top activated.`);
  if (sample.length >= 6 && effRank < dEffTarget) {
    warnings.push(`Low effectiveRank (${effRank} < ${dEffTarget.toFixed(1)}): Dimensional collapse risk.`);
  }
  if (hub > 1.0) warnings.push(`High hubness (${hub} > 1.0): CSLS anti-hubness rerank activated.`);
  if (oovRate > 0.1) warnings.push(`Elevated OOV rate (${(oovRate * 100).toFixed(1)}%): Char n-gram channel weighted.`);

  return {
    anisotropy: aniso,
    effectiveRank: effRank,
    hubness: hub,
    oovRate,
    warnings,
    recommendWhitening,
    recommendCSLS,
    sampleCount: sample.length,
    dim,
  };
}
