/**
 * لایهٔ سفیدسازی و ایزوتروپی‌سازی فضا (Whitening & All-But-The-Top)
 *   - fitWhitening(matrix) -> { mu, W, topComponents, version }
 *   - applyWhitening(vec, state)
 *   - allButTheTop(matrix, k = 2..5)
 *   - Persistent storage in IndexedDB "ycca-cog-rag-db" ("whitening_state") with W_version
 * @module ycca-embed-whiten
 */

import { l2Normalize } from './ycca-embed-fallback.js';

const RAG_DB_NAME = 'ycca-cog-rag-db';
const RAG_DB_VERSION = 2;

let memoryWhiteningState = null;

function openWhiteningDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(RAG_DB_NAME, RAG_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('whitening_state')) db.createObjectStore('whitening_state', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('calibration_state')) db.createObjectStore('calibration_state', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('index_meta')) db.createObjectStore('index_meta', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function topEigenvector(cov, D, seedIdx = 0, iters = 24) {
  const v = new Float32Array(D);
  for (let i = 0; i < D; i++) {
    v[i] = Math.sin((i + 1) * (seedIdx + 1.37)) + 0.5;
  }
  let nv = l2Normalize(v);
  let lambda = 0;

  const next = new Float32Array(D);
  for (let it = 0; it < iters; it++) {
    next.fill(0);
    for (let i = 0; i < D; i++) {
      const row = i * D;
      let acc = 0;
      for (let j = 0; j < D; j++) acc += cov[row + j] * nv[j];
      next[i] = acc;
    }
    lambda = 0;
    for (let i = 0; i < D; i++) lambda += nv[i] * next[i];
    nv = l2Normalize(next);
  }
  return { vec: nv, val: Math.max(0, lambda) };
}

/**
 * حذف k مؤلفهٔ اصلی غالب (All-But-The-Top, k=2..5) برای رفع ناهمسان‌گردی (anisotropy)
 */
export function allButTheTop(matrix, k = 3) {
  if (!Array.isArray(matrix) || matrix.length < 3) {
    return { vectors: matrix || [], mu: null, components: [] };
  }
  const N = matrix.length;
  const D = matrix[0].length;
  const kClamped = Math.max(1, Math.min(5, k, D - 1));

  // Mean centering
  const mu = new Float32Array(D);
  for (const row of matrix) {
    for (let d = 0; d < D; d++) mu[d] += row[d];
  }
  for (let d = 0; d < D; d++) mu[d] /= N;

  const centered = matrix.map((row) => {
    const c = new Float32Array(D);
    for (let d = 0; d < D; d++) c[d] = row[d] - mu[d];
    return c;
  });

  // Sample covariance D x D
  const cov = new Float32Array(D * D);
  const invN = 1 / Math.max(1, N - 1);
  for (const row of centered) {
    for (let i = 0; i < D; i++) {
      const ri = row[i];
      if (ri === 0) continue;
      const off = i * D;
      for (let j = i; j < D; j++) {
        cov[off + j] += ri * row[j] * invN;
      }
    }
  }
  for (let i = 0; i < D; i++) {
    for (let j = 0; j < i; j++) cov[i * D + j] = cov[j * D + i];
  }

  // Extract top-k eigenvectors via Hotelling deflation
  const covWork = new Float32Array(cov);
  const components = [];
  for (let c = 0; c < kClamped; c++) {
    const { vec, val } = topEigenvector(covWork, D, c, 20);
    if (val <= 1e-8) break;
    components.push(vec);
    for (let i = 0; i < D; i++) {
      const off = i * D;
      for (let j = 0; j < D; j++) covWork[off + j] -= val * vec[i] * vec[j];
    }
  }

  const vectors = centered.map((row) => {
    const cleaned = new Float32Array(row);
    for (const u of components) {
      let dot = 0;
      for (let d = 0; d < D; d++) dot += cleaned[d] * u[d];
      for (let d = 0; d < D; d++) cleaned[d] -= dot * u[d];
    }
    return l2Normalize(cleaned);
  });

  return { vectors, mu, components };
}

/**
 * محاسبهٔ تبدیل سفیدسازی (Whitening: μ و W = Σ^{-1/2}) با منظم‌سازی پایدار روی زیرفضای غالب
 */
export function fitWhitening(matrix, { kTop = 0, reg = 1e-3, maxSubspace = 48, version = null } = {}) {
  if (!Array.isArray(matrix) || matrix.length < 4) return null;
  const N = matrix.length;
  const D = matrix[0].length;

  const mu = new Float32Array(D);
  for (const row of matrix) {
    for (let d = 0; d < D; d++) mu[d] += row[d];
  }
  for (let d = 0; d < D; d++) mu[d] /= N;

  const topComponents = kTop > 0 ? allButTheTop(matrix, kTop).components : [];

  // Covariance after centering
  const cov = new Float32Array(D * D);
  const invN = 1 / Math.max(1, N - 1);
  for (const row of matrix) {
    for (let i = 0; i < D; i++) {
      const ci = row[i] - mu[i];
      const off = i * D;
      for (let j = i; j < D; j++) {
        cov[off + j] += ci * (row[j] - mu[j]) * invN;
      }
    }
  }
  for (let i = 0; i < D; i++) {
    for (let j = 0; j < i; j++) cov[i * D + j] = cov[j * D + i];
  }

  // Extract top R eigenpairs for inverse-sqrt covariance whitening W
  const R = Math.min(maxSubspace, D, N - 1);
  const covWork = new Float32Array(cov);
  const eigVecs = [];
  const eigVals = [];
  for (let r = 0; r < R; r++) {
    const { vec, val } = topEigenvector(covWork, D, r + 7, 22);
    if (val <= 1e-8) break;
    eigVecs.push(vec);
    eigVals.push(val);
    for (let i = 0; i < D; i++) {
      const off = i * D;
      for (let j = 0; j < D; j++) covWork[off + j] -= val * vec[i] * vec[j];
    }
  }

  const tailScale = eigVals.length > 0 ? 1 / Math.sqrt(eigVals[eigVals.length - 1] * 0.5 + reg) : 1;
  const W = new Float32Array(D * D);
  for (let i = 0; i < D; i++) W[i * D + i] = tailScale;

  for (let r = 0; r < eigVecs.length; r++) {
    const u = eigVecs[r];
    const targetScale = 1 / Math.sqrt(eigVals[r] + reg);
    const delta = targetScale - tailScale;
    for (let i = 0; i < D; i++) {
      const off = i * D;
      const du = delta * u[i];
      for (let j = 0; j < D; j++) {
        W[off + j] += du * u[j];
      }
    }
  }

  return {
    id: 'active_whitening',
    W_version: version || `W_v${Date.now()}_${N}x${D}`,
    dim: D,
    sampleCount: N,
    mu,
    W,
    topComponents,
    fittedAt: new Date().toISOString(),
  };
}

/**
 * اعمال سفیدسازی روی بردار منفرد و نرمال‌سازی L2
 */
export function applyWhitening(vec, state) {
  if (!state || !state.mu || !state.W || vec.length !== state.dim) {
    return vec instanceof Float32Array ? l2Normalize(vec) : l2Normalize(new Float32Array(vec));
  }
  const D = state.dim;
  const centered = new Float32Array(D);
  for (let i = 0; i < D; i++) centered[i] = vec[i] - state.mu[i];

  if (Array.isArray(state.topComponents)) {
    for (const u of state.topComponents) {
      let dot = 0;
      for (let i = 0; i < D; i++) dot += centered[i] * u[i];
      for (let i = 0; i < D; i++) centered[i] -= dot * u[i];
    }
  }

  const out = new Float32Array(D);
  for (let i = 0; i < D; i++) {
    const off = i * D;
    let acc = 0;
    for (let j = 0; j < D; j++) acc += state.W[off + j] * centered[j];
    out[i] = acc;
  }
  return l2Normalize(out);
}

export async function saveWhiteningToIDB(state) {
  if (!state) return false;
  const serializable = {
    id: state.id || 'active_whitening',
    W_version: state.W_version,
    dim: state.dim,
    sampleCount: state.sampleCount,
    mu: Array.from(state.mu),
    W: Array.from(state.W),
    topComponents: (state.topComponents || []).map((c) => Array.from(c)),
    fittedAt: state.fittedAt,
  };
  memoryWhiteningState = serializable;
  const db = await openWhiteningDB();
  if (!db) return true;
  await new Promise((resolve, reject) => {
    const tx = db.transaction('whitening_state', 'readwrite');
    tx.objectStore('whitening_state').put(serializable);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return true;
}

export async function loadWhiteningFromIDB() {
  const db = await openWhiteningDB();
  let raw = null;
  if (!db) {
    raw = memoryWhiteningState;
  } else {
    raw = await new Promise((resolve, reject) => {
      const tx = db.transaction('whitening_state', 'readonly');
      const req = tx.objectStore('whitening_state').get('active_whitening');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }
  if (!raw) return null;
  return {
    id: raw.id,
    W_version: raw.W_version,
    dim: raw.dim,
    sampleCount: raw.sampleCount,
    mu: new Float32Array(raw.mu),
    W: new Float32Array(raw.W),
    topComponents: (raw.topComponents || []).map((c) => new Float32Array(c)),
    fittedAt: raw.fittedAt,
  };
}
