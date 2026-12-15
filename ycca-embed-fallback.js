/**
 * لایهٔ Fallback مستقل برداری (Offline Vector Fallback Layer)
 * Deterministic, zero-network embeddings when NLC checkpoint is absent or paired in hybrid mode:
 *   - randomProjectionTFIDF (dim = 256) using SeededRNG
 *   - charNgramEmbed (dim = 384, 3-gram & 4-gram with IDF weights)
 *   - ppmiSvdEmbed (dim = 128, active when corpus >= 500 docs)
 *   - simHash (64-bit LSH fingerprint for near-duplicate detection)
 * @module ycca-embed-fallback
 */

import { SeededRNG } from './nlc-tensor.js';
import { normalize } from './ycca-mod-nader-lexicon.js';

const STOP_WORDS = new Set([
  'و', 'در', 'به', 'از', 'با', 'که', 'این', 'آن', 'یک', 'را', 'است', 'هست', 'برای', 'می', 'شد', 'شود', 'چیست', 'یا',
  'the', 'is', 'are', 'of', 'to', 'in', 'a', 'an', 'and', 'or', 'for', 'what', 'how', 'why', 'with',
]);

export function l2Normalize(vec) {
  let norm = 0;
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
  const inv = norm > 1e-12 ? 1 / Math.sqrt(norm) : 0;
  const out = new Float32Array(vec.length);
  if (inv > 0) {
    for (let i = 0; i < vec.length; i++) out[i] = vec[i] * inv;
  }
  return out;
}

export function tokenizeEmbedText(text, { removeStopWords = false } = {}) {
  const normZ = normalize(text, { stripZwnj: false, lower: true });
  const normPlain = normalize(text, { stripZwnj: true, lower: true });
  const raw = normZ.split(/[\s،,.;:!?؟()«»"'/\\|\-_+=]+/u).filter(Boolean);
  const plainToks = normPlain.split(/[\s،,.;:!?؟()«»"'/\\|\-_+=]+/u).filter(Boolean);
  const merged = [];
  const seen = new Set();
  for (const t of [...raw, ...plainToks]) {
    if (t.length < 2) continue;
    if (removeStopWords && STOP_WORDS.has(t)) continue;
    if (!seen.has(t)) {
      seen.add(t);
      merged.push(t);
    } else {
      merged.push(t);
    }
  }
  return merged;
}

function fnv1a32(str, seedOffset = 0) {
  let h = (0x811c9dc5 ^ seedOffset) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Random Projection TF-IDF با ابعاد ثابت 256 و تولید تصادفی قطعی (SeededRNG)
 */
export function randomProjectionTFIDF(text, { dim = 256, idfMap = null, numDocs = 100 } = {}) {
  const tokens = tokenizeEmbedText(text, { removeStopWords: false });
  const vec = new Float32Array(dim);
  if (tokens.length === 0) return vec;

  const tf = new Map();
  for (const tok of tokens) tf.set(tok, (tf.get(tok) || 0) + 1);

  const kPerToken = 4;
  for (const [tok, count] of tf.entries()) {
    const tfWeight = 1 + Math.log(count);
    const df = idfMap?.get(tok) ?? 0;
    const idfWeight = idfMap ? Math.log(1 + (numDocs - df + 0.5) / (df + 0.5)) : 1.0 + Math.min(1.5, tok.length * 0.12);
    const weight = tfWeight * idfWeight;

    const rng = new SeededRNG(fnv1a32(tok, 17));
    for (let k = 0; k < kPerToken; k++) {
      const idx = rng.int(dim);
      const sign = rng.next() >= 0.5 ? 1 : -1;
      vec[idx] += sign * weight;
    }
  }
  return l2Normalize(vec);
}

/**
 * بردار char n-gram (3-gram و 4-gram) با وزن IDF و ابعاد 384 (مناسب فارسی/انگلیسی و ZWNJ)
 */
export function charNgramEmbed(text, { dim = 384, charIdfMap = null, numDocs = 100 } = {}) {
  const norm = normalize(text, { stripZwnj: false, lower: true });
  const vec = new Float32Array(dim);
  if (!norm) return vec;

  const padded = `^${norm}$`;
  const counts = new Map();
  for (const n of [3, 4]) {
    if (padded.length < n) continue;
    for (let i = 0; i <= padded.length - n; i++) {
      const gram = padded.slice(i, i + n);
      counts.set(gram, (counts.get(gram) || 0) + 1);
    }
  }
  if (counts.size === 0) counts.set(padded, 1);

  for (const [gram, count] of counts.entries()) {
    const tfW = 1 + Math.log(count);
    const df = charIdfMap?.get(gram) ?? 0;
    const idfW = charIdfMap ? Math.log(1 + (numDocs - df + 0.5) / (df + 0.5)) : (gram.length === 4 ? 1.15 : 1.0);
    const h1 = fnv1a32(gram, 101);
    const h2 = fnv1a32(gram, 733);
    const idx1 = h1 % dim;
    const idx2 = h2 % dim;
    const s1 = (h1 & 1) === 0 ? 1 : -1;
    const s2 = (h2 & 1) === 0 ? 1 : -1;
    vec[idx1] += s1 * tfW * idfW;
    vec[idx2] += s2 * tfW * idfW * 0.7;
  }
  return l2Normalize(vec);
}

/**
 * آموزش و استخراج بردارهای PPMI + SVD با ابعاد 128 (فعال‌سازی خودکار وقتی corpus >= 500 سند)
 */
export function fitPpmiSvd(corpusTexts, { dim = 128, minFreq = 2, windowSize = 4, maxVocab = 1200 } = {}) {
  if (!Array.isArray(corpusTexts) || corpusTexts.length < 500) {
    return null;
  }

  const df = new Map();
  const tokenizedDocs = corpusTexts.map((txt) => {
    const toks = tokenizeEmbedText(txt, { removeStopWords: true });
    for (const t of new Set(toks)) df.set(t, (df.get(t) || 0) + 1);
    return toks;
  });

  const vocab = Array.from(df.entries())
    .filter(([, f]) => f >= minFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxVocab)
    .map(([w]) => w);

  const V = vocab.length;
  if (V < 8) return null;

  const wordToIdx = new Map(vocab.map((w, i) => [w, i]));
  const cooc = new Float32Array(V * V);
  const wordFreq = new Float32Array(V);
  let totalPairs = 0;

  for (const toks of tokenizedDocs) {
    for (let i = 0; i < toks.length; i++) {
      const wi = wordToIdx.get(toks[i]);
      if (wi === undefined) continue;
      wordFreq[wi] += 1;
      const end = Math.min(toks.length, i + windowSize + 1);
      for (let j = i + 1; j < end; j++) {
        const wj = wordToIdx.get(toks[j]);
        if (wj === undefined || wi === wj) continue;
        cooc[wi * V + wj] += 1;
        cooc[wj * V + wi] += 1;
        totalPairs += 2;
      }
    }
  }

  if (totalPairs === 0) return null;

  // Build PPMI row vectors in sparse/dense and compute random-projection SVD (k = min(dim, V))
  const outDim = Math.min(dim, V);
  const rng = new SeededRNG(90210);
  const omega = new Float32Array(V * outDim);
  const invSqrt = 1 / Math.sqrt(outDim);
  for (let i = 0; i < omega.length; i++) omega[i] = rng.normal(0, invSqrt);

  const wordVectors = new Map();
  const totalToks = Math.max(1, wordFreq.reduce((s, x) => s + x, 0));

  for (let i = 0; i < V; i++) {
    const proj = new Float32Array(dim);
    const pWi = wordFreq[i] / totalToks;
    const rowOff = i * V;
    for (let j = 0; j < V; j++) {
      const c = cooc[rowOff + j];
      if (c <= 0) continue;
      const pPair = c / totalPairs;
      const pWj = wordFreq[j] / totalToks;
      const pmi = Math.log2(pPair / Math.max(1e-12, pWi * pWj));
      if (pmi <= 0) continue;
      const colOff = j * outDim;
      for (let d = 0; d < outDim; d++) {
        proj[d] += pmi * omega[colOff + d];
      }
    }
    wordVectors.set(vocab[i], l2Normalize(proj));
  }

  return { dim, vocabCount: V, wordVectors, df, numDocs: corpusTexts.length };
}

export function ppmiSvdEmbed(text, ppmiModel, { dim = 128 } = {}) {
  if (!ppmiModel || !ppmiModel.wordVectors) return null;
  const toks = tokenizeEmbedText(text, { removeStopWords: true });
  const vec = new Float32Array(ppmiModel.dim || dim);
  let hits = 0;
  for (const tok of toks) {
    const wv = ppmiModel.wordVectors.get(tok);
    if (!wv) continue;
    const df = ppmiModel.df?.get(tok) || 1;
    const idf = Math.log(1 + ppmiModel.numDocs / df);
    for (let d = 0; d < vec.length; d++) vec[d] += wv[d] * idf;
    hits += 1;
  }
  return hits > 0 ? l2Normalize(vec) : new Float32Array(vec.length);
}

/**
 * محاسبهٔ SimHash ۶۴ بیتی (رشتهٔ هگز ۱۶ کاراکتری) برای تشخیص سریع اسناد تکراری
 */
export function simHash(text) {
  const tokens = tokenizeEmbedText(text, { removeStopWords: false });
  const accum = new Float32Array(64);
  for (const tok of tokens) {
    const hLo = fnv1a32(tok, 11);
    const hHi = fnv1a32(tok, 53);
    for (let b = 0; b < 32; b++) {
      accum[b] += (hLo & (1 << b)) !== 0 ? 1 : -1;
      accum[32 + b] += (hHi & (1 << b)) !== 0 ? 1 : -1;
    }
  }
  let hi = 0;
  let lo = 0;
  for (let b = 0; b < 32; b++) {
    if (accum[b] >= 0) lo |= 1 << b;
    if (accum[32 + b] >= 0) hi |= 1 << b;
  }
  return ((hi >>> 0).toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0'));
}

export function simHashSimilarity(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== 16 || hexB.length !== 16) return 0;
  const hiA = parseInt(hexA.slice(0, 8), 16) >>> 0;
  const loA = parseInt(hexA.slice(8, 16), 16) >>> 0;
  const hiB = parseInt(hexB.slice(0, 8), 16) >>> 0;
  const loB = parseInt(hexB.slice(8, 16), 16) >>> 0;
  const popcnt = (x) => {
    let v = x >>> 0;
    let c = 0;
    while (v) {
      v &= v - 1;
      c += 1;
    }
    return c;
  };
  const dist = popcnt(hiA ^ hiB) + popcnt(loA ^ loB);
  return Number((1 - dist / 64).toFixed(4));
}

export function computeOovRate(texts, knownVocabSet) {
  if (!knownVocabSet || knownVocabSet.size === 0) return 0;
  let total = 0;
  let oov = 0;
  for (const txt of texts) {
    for (const tok of tokenizeEmbedText(txt, { removeStopWords: true })) {
      total += 1;
      if (!knownVocabSet.has(tok)) oov += 1;
    }
  }
  return total > 0 ? Number((oov / total).toFixed(4)) : 0;
}
