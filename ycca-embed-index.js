/**
 * لایهٔ ایندکس برداری تطبیقی (Flat / IVF / PQ) با ذخیرهٔ Float16 در OPFS و Float32 در حافظه
 *   - FlatIndex (< 5,000 chunks)
 *   - IVFIndex (5,000 – 50,000 chunks, k-means + nprobe=8)
 *   - PQIndex (> 50,000 chunks یا حالت موبایل کم‌حافظه, m=16, nbits=8)
 *   - افزودن افزایشی (incremental add) بدون rebuild کامل و بازآموزی codebook فقط در رانش توزیع
 * @module ycca-embed-index
 */

import { SeededRNG } from './nlc-tensor.js';

const RAG_DB_NAME = 'ycca-cog-rag-db';
const RAG_DB_VERSION = 2;

let memIndexMeta = null;

// --- IEEE-754 Float16 <-> Float32 fast converters ---
const _f32Buf = new Float32Array(1);
const _u32View = new Uint32Array(_f32Buf.buffer);

export function float32ToFloat16(val) {
  _f32Buf[0] = val;
  const x = _u32View[0];
  const sign = (x >> 16) & 0x8000;
  let mant = x & 0x007fffff;
  let exp = (x >> 23) & 0xff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 1 : 0);
  if (exp === 0) return sign;
  exp = exp - 127 + 15;
  if (exp >= 0x1f) return sign | 0x7c00;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x00800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

export function float16ToFloat32(h) {
  const s = (h & 0x8000) << 16;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x03ff;
  let out;
  if (e === 0) {
    if (m === 0) out = s;
    else {
      let exp = 127 - 14;
      let mant = m;
      while ((mant & 0x0400) === 0) {
        mant <<= 1;
        exp -= 1;
      }
      out = s | (exp << 23) | ((mant & 0x03ff) << 13);
    }
  } else if (e === 0x1f) {
    out = s | 0x7f800000 | (m << 13);
  } else {
    out = s | ((e - 15 + 127) << 23) | (m << 13);
  }
  _u32View[0] = out >>> 0;
  return _f32Buf[0];
}

export function packFloat32ToFloat16Array(vectors, dim) {
  const n = vectors.length;
  const out = new Uint16Array(n * dim);
  for (let i = 0; i < n; i++) {
    const v = vectors[i];
    const off = i * dim;
    for (let d = 0; d < dim; d++) out[off + d] = float32ToFloat16(v[d]);
  }
  return out;
}

export function unpackFloat16Array(f16Arr, count, dim) {
  const vecs = new Array(count);
  for (let i = 0; i < count; i++) {
    const v = new Float32Array(dim);
    const off = i * dim;
    for (let d = 0; d < dim; d++) v[d] = float16ToFloat32(f16Arr[off + d]);
    vecs[i] = v;
  }
  return vecs;
}

/**
 * ضرب داخلی بلاک‌بندی‌شده (۴× unrolled) برای سرعت بالا روی CPU و WASM-friendly layout
 */
export function blockedDot(a, b) {
  const n = a.length;
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let i = 0;
  const limit = n - 3;
  for (; i < limit; i += 4) {
    s0 += a[i] * b[i];
    s1 += a[i + 1] * b[i + 1];
    s2 += a[i + 2] * b[i + 2];
    s3 += a[i + 3] * b[i + 3];
  }
  let sum = s0 + s1 + s2 + s3;
  for (; i < n; i++) sum += a[i] * b[i];
  return sum;
}

function l2DistSq(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return s;
}

function runKMeans(vectors, k, maxIters = 10, seed = 4242) {
  const N = vectors.length;
  if (N === 0) return [];
  const D = vectors[0].length;
  const kEff = Math.max(1, Math.min(k, N));
  const rng = new SeededRNG(seed);
  const chosen = new Set();
  const centroids = [];
  while (centroids.length < kEff) {
    const idx = rng.int(N);
    if (!chosen.has(idx)) {
      chosen.add(idx);
      centroids.push(new Float32Array(vectors[idx]));
    }
  }

  const assigns = new Int32Array(N);
  const counts = new Int32Array(kEff);
  for (let it = 0; it < maxIters; it++) {
    counts.fill(0);
    for (let i = 0; i < N; i++) {
      let bestC = 0;
      let bestDist = Infinity;
      for (let c = 0; c < kEff; c++) {
        const d = l2DistSq(vectors[i], centroids[c]);
        if (d < bestDist) {
          bestDist = d;
          bestC = c;
        }
      }
      assigns[i] = bestC;
      counts[bestC] += 1;
    }

    for (let c = 0; c < kEff; c++) centroids[c].fill(0);
    for (let i = 0; i < N; i++) {
      const cent = centroids[assigns[i]];
      const v = vectors[i];
      for (let d = 0; d < D; d++) cent[d] += v[d];
    }
    for (let c = 0; c < kEff; c++) {
      const cnt = counts[c];
      if (cnt > 0) {
        const cent = centroids[c];
        for (let d = 0; d < D; d++) cent[d] /= cnt;
      } else {
        centroids[c].set(vectors[rng.int(N)]);
      }
    }
  }
  return centroids;
}

export class FlatIndex {
  constructor(dim) {
    this.type = 'flat';
    this.dim = dim;
    this.ids = [];
    this.vectors = [];
    this.idToPos = new Map();
  }

  size() {
    return this.ids.length;
  }

  add(vec, id) {
    const v = vec instanceof Float32Array ? vec : new Float32Array(vec);
    if (this.idToPos.has(id)) {
      this.vectors[this.idToPos.get(id)] = v;
      return;
    }
    this.idToPos.set(id, this.ids.length);
    this.ids.push(id);
    this.vectors.push(v);
  }

  search(qVec, k = 10) {
    const q = qVec instanceof Float32Array ? qVec : new Float32Array(qVec);
    const hits = [];
    for (let i = 0; i < this.ids.length; i++) {
      const score = blockedDot(q, this.vectors[i]);
      hits.push({ id: this.ids[i], score });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, k);
  }
}

export class IVFIndex {
  constructor(dim, { nlist = 64, nprobe = 8 } = {}) {
    this.type = 'ivf';
    this.dim = dim;
    this.nlist = nlist;
    this.nprobe = nprobe;
    this.centroids = [];
    this.lists = [];
    this.ids = [];
    this.vectors = [];
    this.idToPos = new Map();
  }

  size() {
    return this.ids.length;
  }

  trainCodebook() {
    if (this.vectors.length < 4) return;
    const k = Math.max(2, Math.min(this.nlist, Math.floor(Math.sqrt(this.vectors.length) * 1.5)));
    this.centroids = runKMeans(this.vectors, k, 8, 2026);
    this.lists = Array.from({ length: this.centroids.length }, () => []);
    for (let i = 0; i < this.vectors.length; i++) {
      const cIdx = this._nearestCentroid(this.vectors[i]);
      this.lists[cIdx].push(i);
    }
  }

  _nearestCentroid(vec) {
    let bestC = 0;
    let bestDot = -Infinity;
    for (let c = 0; c < this.centroids.length; c++) {
      const s = blockedDot(vec, this.centroids[c]);
      if (s > bestDot) {
        bestDot = s;
        bestC = c;
      }
    }
    return bestC;
  }

  /**
   * افزودن افزایشی بدون بازسازی کل کتاب کد
   */
  add(vec, id) {
    const v = vec instanceof Float32Array ? vec : new Float32Array(vec);
    if (this.idToPos.has(id)) {
      this.vectors[this.idToPos.get(id)] = v;
      return;
    }
    const pos = this.ids.length;
    this.idToPos.set(id, pos);
    this.ids.push(id);
    this.vectors.push(v);

    if (this.centroids.length === 0 && this.vectors.length >= 16) {
      this.trainCodebook();
    } else if (this.centroids.length > 0) {
      const cIdx = this._nearestCentroid(v);
      this.lists[cIdx].push(pos);
    }
  }

  search(qVec, k = 10) {
    const q = qVec instanceof Float32Array ? qVec : new Float32Array(qVec);
    if (this.centroids.length === 0) {
      const hits = this.ids.map((id, i) => ({ id, score: blockedDot(q, this.vectors[i]) }));
      hits.sort((a, b) => b.score - a.score);
      return hits.slice(0, k);
    }

    const centSims = this.centroids.map((c, idx) => ({ idx, s: blockedDot(q, c) }));
    centSims.sort((a, b) => b.s - a.s);
    const probeCount = Math.min(this.nprobe, centSims.length);
    const candidates = [];
    for (let p = 0; p < probeCount; p++) {
      const bucket = this.lists[centSims[p].idx] || [];
      for (const pos of bucket) {
        candidates.push({ id: this.ids[pos], score: blockedDot(q, this.vectors[pos]) });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates.slice(0, k);
  }
}

export class PQIndex {
  constructor(dim, { m = 16, nbits = 8 } = {}) {
    this.type = 'pq';
    this.dim = dim;
    this.m = Math.max(1, Math.min(m, dim));
    while (dim % this.m !== 0 && this.m > 1) this.m -= 1;
    this.subDim = Math.floor(dim / this.m);
    this.kSub = Math.min(1 << nbits, 64); // bounded 64 centroids for fast browser quantization
    this.codebooks = null; // [m][kSub][subDim]
    this.codes = [];       // Uint8Array(m) per vector
    this.ids = [];
    this.vectors = [];     // kept only if RAM allows or lazily quantized
    this.idToPos = new Map();
  }

  size() {
    return this.ids.length;
  }

  trainCodebook(sampleVectors = this.vectors) {
    if (sampleVectors.length < 4) return;
    this.codebooks = new Array(this.m);
    for (let s = 0; s < this.m; s++) {
      const start = s * this.subDim;
      const subVecs = sampleVectors.map((v) => v.subarray(start, start + this.subDim));
      this.codebooks[s] = runKMeans(subVecs, Math.min(this.kSub, subVecs.length), 6, 700 + s);
    }
    // Encode existing
    this.codes = this.vectors.map((v) => this._encodeVector(v));
  }

  _encodeVector(vec) {
    const code = new Uint8Array(this.m);
    for (let s = 0; s < this.m; s++) {
      const start = s * this.subDim;
      const sub = vec.subarray(start, start + this.subDim);
      const cents = this.codebooks[s];
      let bestC = 0;
      let bestDist = Infinity;
      for (let c = 0; c < cents.length; c++) {
        const d = l2DistSq(sub, cents[c]);
        if (d < bestDist) {
          bestDist = d;
          bestC = c;
        }
      }
      code[s] = bestC;
    }
    return code;
  }

  add(vec, id) {
    const v = vec instanceof Float32Array ? vec : new Float32Array(vec);
    if (this.idToPos.has(id)) {
      const pos = this.idToPos.get(id);
      this.vectors[pos] = v;
      if (this.codebooks) this.codes[pos] = this._encodeVector(v);
      return;
    }
    this.idToPos.set(id, this.ids.length);
    this.ids.push(id);
    this.vectors.push(v);
    if (!this.codebooks && this.vectors.length >= 32) {
      this.trainCodebook();
    } else if (this.codebooks) {
      this.codes.push(this._encodeVector(v));
    }
  }

  search(qVec, k = 10) {
    const q = qVec instanceof Float32Array ? qVec : new Float32Array(qVec);
    if (!this.codebooks) {
      const hits = this.ids.map((id, i) => ({ id, score: blockedDot(q, this.vectors[i]) }));
      hits.sort((a, b) => b.score - a.score);
      return hits.slice(0, k);
    }

    // Asymmetric Distance / Inner-Product Lookup Table
    const lut = new Float32Array(this.m * this.kSub);
    for (let s = 0; s < this.m; s++) {
      const qSub = q.subarray(s * this.subDim, (s + 1) * this.subDim);
      const cents = this.codebooks[s];
      const off = s * this.kSub;
      for (let c = 0; c < cents.length; c++) {
        lut[off + c] = blockedDot(qSub, cents[c]);
      }
    }

    const hits = new Array(this.ids.length);
    for (let i = 0; i < this.ids.length; i++) {
      const code = this.codes[i];
      let score = 0;
      for (let s = 0; s < this.m; s++) {
        score += lut[s * this.kSub + code[s]];
      }
      hits[i] = { id: this.ids[i], score };
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, k);
  }
}

export class AdaptiveVectorIndex {
  constructor(dim = 256, { mode = 'auto', isMobile = false } = {}) {
    this.dim = dim;
    this.mode = mode;
    this.isMobile = Boolean(isMobile);
    this._index = this._createBackend(0);
  }

  _createBackend(expectedCount) {
    if (this.mode === 'pq' || expectedCount > 50000 || (this.isMobile && expectedCount > 10000)) {
      return new PQIndex(this.dim, { m: 16, nbits: 8 });
    }
    if (this.mode === 'ivf' || expectedCount >= 5000) {
      return new IVFIndex(this.dim, { nlist: 64, nprobe: 8 });
    }
    return new FlatIndex(this.dim);
  }

  get type() {
    return this._index.type;
  }

  size() {
    return this._index.size();
  }

  getVectorById(id) {
    const pos = this._index.idToPos.get(id);
    return pos !== undefined ? this._index.vectors[pos] : null;
  }

  getAllVectors() {
    return this._index.vectors;
  }

  getAllIds() {
    return this._index.ids;
  }

  add(vec, id) {
    if (vec.length !== this.dim) {
      this.dim = vec.length;
      this.clear();
    }
    this._index.add(vec, id);

    // Promote seamlessly without losing entries if crossing threshold
    const n = this._index.size();
    if (this.mode === 'auto') {
      if (this._index.type === 'flat' && n >= 5000) {
        this._migrateTo('ivf');
      } else if (this._index.type === 'ivf' && (n > 50000 || (this.isMobile && n > 10000))) {
        this._migrateTo('pq');
      }
    }
  }

  _migrateTo(targetType) {
    const oldIds = this._index.ids;
    const oldVecs = this._index.vectors;
    const next = targetType === 'pq' ? new PQIndex(this.dim) : new IVFIndex(this.dim);
    for (let i = 0; i < oldIds.length; i++) next.add(oldVecs[i], oldIds[i]);
    if (typeof next.trainCodebook === 'function') next.trainCodebook();
    this._index = next;
  }

  retrainOnDistributionShift() {
    if (typeof this._index.trainCodebook === 'function') {
      this._index.trainCodebook();
      return true;
    }
    return false;
  }

  search(qVec, k = 10) {
    return this._index.search(qVec, k);
  }

  clear() {
    this._index = this._createBackend(0);
  }

  /**
   * ذخیرهٔ Float16 در OPFS (`embeddings.f16.bin` و `index.bin`) + متادیتای نسخه در IndexedDB
   */
  async persistToStorage(versionTag = 'v1') {
    const ids = this._index.ids;
    const vectors = this._index.vectors;
    const f16 = packFloat32ToFloat16Array(vectors, this.dim);
    const meta = {
      id: 'active_vector_index',
      version: versionTag,
      type: this._index.type,
      dim: this.dim,
      count: ids.length,
      ids,
      updatedAt: new Date().toISOString(),
    };
    memIndexMeta = { meta, f16 };

    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      try {
        const root = await navigator.storage.getDirectory();
        const embFile = await root.getFileHandle('embeddings.f16.bin', { create: true });
        if (typeof embFile.createWritable === 'function') {
          const w1 = await embFile.createWritable();
          await w1.write(f16.buffer);
          await w1.close();
        }
        const idxFile = await root.getFileHandle('index.bin', { create: true });
        if (typeof idxFile.createWritable === 'function') {
          const w2 = await idxFile.createWritable();
          await w2.write(JSON.stringify({ ids, type: this._index.type, dim: this.dim, version: versionTag }));
          await w2.close();
        }
      } catch {
        // OPFS fallback
      }
    }

    if (typeof indexedDB !== 'undefined') {
      await new Promise((resolve, reject) => {
        const req = indexedDB.open(RAG_DB_NAME, RAG_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('whitening_state')) db.createObjectStore('whitening_state', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('calibration_state')) db.createObjectStore('calibration_state', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('index_meta')) db.createObjectStore('index_meta', { keyPath: 'id' });
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('index_meta', 'readwrite');
          tx.objectStore('index_meta').put(meta);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    }
    return { count: ids.length, type: this._index.type, bytesF16: f16.byteLength };
  }

  async restoreFromStorage() {
    if (memIndexMeta?.f16 && memIndexMeta?.meta) {
      const { meta, f16 } = memIndexMeta;
      this.dim = meta.dim;
      this._index = this._createBackend(meta.count);
      const vecs = unpackFloat16Array(f16, meta.count, meta.dim);
      for (let i = 0; i < meta.ids.length; i++) this.add(vecs[i], meta.ids[i]);
      return true;
    }
    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      try {
        const root = await navigator.storage.getDirectory();
        const idxH = await root.getFileHandle('index.bin');
        const embH = await root.getFileHandle('embeddings.f16.bin');
        const idxJson = JSON.parse(await (await idxH.getFile()).text());
        const f16Buf = await (await embH.getFile()).arrayBuffer();
        const f16 = new Uint16Array(f16Buf);
        const vecs = unpackFloat16Array(f16, idxJson.ids.length, idxJson.dim);
        this.dim = idxJson.dim;
        this._index = this._createBackend(idxJson.ids.length);
        for (let i = 0; i < idxJson.ids.length; i++) this.add(vecs[i], idxJson.ids[i]);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}
