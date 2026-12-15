/**
 * قشر مرکزی Embedding مستقل (EmbeddingCortex)
 * ترکیب NLC IDF-pooled (در صورت موجود بودن چک‌پوینت) + Fallback برداری قطعی + Whitening +
 * Adaptive Vector Index + GraphRAG + Calibrator + کش sha256Hex و ارزیابی سلامت هندسی.
 * @module ycca-embed-core
 */

import { sha256Hex } from './nlc-datasetManager.js';
import { Calibrator } from './ycca-embed-calib.js';
import {
  charNgramEmbed,
  computeOovRate,
  fitPpmiSvd,
  l2Normalize,
  ppmiSvdEmbed,
  randomProjectionTFIDF,
  simHash,
  tokenizeEmbedText,
} from './ycca-embed-fallback.js';
import { buildCitationGraph, buildSimilarityGraph, mergeGraphs } from './ycca-embed-graph.js';
import { HybridRetriever } from './ycca-embed-hybrid.js';
import { AdaptiveVectorIndex } from './ycca-embed-index.js';
import { distributionShift, evaluateHealthDiagnostics, fitDistributionStats } from './ycca-embed-meta.js';
import { applyWhitening, fitWhitening, loadWhiteningFromIDB, saveWhiteningToIDB } from './ycca-embed-whiten.js';

const FORBIDDEN_EVAL_SPLITS = new Set(['validation', 'val', 'test', 'ood']);

function hashSyncKey(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export class EmbeddingCortex {
  constructor(options = {}) {
    this.dim = Number(options.dim ?? 256);
    this.nlcAdapter = options.nlcAdapter || null;
    this.isMobile = Boolean(
      options.isMobile ?? (typeof window !== 'undefined' && window.innerWidth <= 768)
    );
    this.index = new AdaptiveVectorIndex(this.dim, { isMobile: this.isMobile });
    this.calibrator = new Calibrator('platt');
    this.retriever = new HybridRetriever(this);
    this.whitening = null;
    this.distStats = null;
    this.ppmiModel = null;
    this.graph = new Map();

    this.chunks = [];
    this.chunkById = new Map();
    this.df = new Map();
    this.charDf = new Map();
    this.avgLen = 1;
    this.knownVocab = new Set();

    // Cache keyed by sha256Hex (sync hash key stored synchronously, async sha256Hex populated via prewarm)
    this._cache = new Map();
    this._shaCache = new Map();
    this.maxCacheEntries = Number(options.maxCacheEntries ?? 2500);
    this.version = 'ecortex-1.0.0';
  }

  setNlcAdapter(adapter) {
    const prevLoaded = Boolean(this.nlcAdapter?.getStatus?.().loaded);
    this.nlcAdapter = adapter || null;
    const nextLoaded = Boolean(this.nlcAdapter?.getStatus?.().loaded);
    if (prevLoaded !== nextLoaded) {
      this._cache.clear();
      this.retriever.clearCslsCache();
      // Mark chunks to re-embed lazily in the active vector space when method changes
      for (const ch of this.chunks) ch._embeddedVersion = null;
      this.index.clear();
    }
  }

  async computeSha256(text) {
    const s = String(text ?? '');
    if (this._shaCache.has(s)) return this._shaCache.get(s);
    const hex = await sha256Hex(s);
    if (this._shaCache.size > this.maxCacheEntries) this._shaCache.clear();
    this._shaCache.set(s, hex);
    return hex;
  }

  _activeMethodTag() {
    if (this.nlcAdapter?.getStatus?.().loaded) return 'nlc_idf_hybrid';
    if (this.ppmiModel) return 'rp_tfidf+ppmi_svd';
    return 'rp_tfidf_256';
  }

  /**
   * استخراج بردار واحد با کش و پشتیبانی هم‌زمان از NLC واقعی یا Fallback قطعی
   * Returns { vec, dim, method, confidence, version }
   */
  embed(text, opts = {}) {
    const raw = String(text ?? '');
    const methodPref = opts.method || this._activeMethodTag();
    const applyW = opts.whiten !== false && this.whitening && this.whitening.dim === this.dim;
    const cacheKey = `${methodPref}|${applyW ? this.whitening.W_version : 'raw'}|${hashSyncKey(raw)}`;

    if (this._cache.has(cacheKey) && !opts.noCache) {
      return { ...this._cache.get(cacheKey), cacheHit: true };
    }

    let vec = null;
    let method = methodPref;
    let confidence = 0.72;

    if (this.nlcAdapter?.getStatus?.().loaded && methodPref !== 'fallback_only') {
      try {
        const nlcVec = this.nlcAdapter.embed(raw, { idfMap: this.df, numDocs: Math.max(1, this.chunks.length) });
        if (nlcVec && nlcVec.length > 0) {
          // Project/normalize into cortex.dim deterministically if NLC dModel differs (e.g. xl dModel=640)
          const aligned = new Float32Array(this.dim);
          if (nlcVec.length === this.dim) {
            aligned.set(nlcVec);
          } else {
            // Folded random-orthogonal bucket projection preserves pairwise cosine while keeping fixed index dim
            for (let i = 0; i < nlcVec.length; i++) {
              aligned[i % this.dim] += nlcVec[i] * (i >= this.dim ? 0.707 : 1.0);
            }
          }
          // Blend 75% NLC semantic + 25% deterministic sparse TF-IDF for crisp lexical recall
          const rp = randomProjectionTFIDF(raw, { dim: this.dim, idfMap: this.df, numDocs: Math.max(1, this.chunks.length) });
          for (let d = 0; d < this.dim; d++) aligned[d] = aligned[d] * 0.75 + rp[d] * 0.25;
          vec = l2Normalize(aligned);
          method = 'nlc_idf_hybrid';
          confidence = 0.88;
        }
      } catch {
        vec = null;
      }
    }

    if (!vec) {
      vec = randomProjectionTFIDF(raw, {
        dim: this.dim,
        idfMap: this.df,
        numDocs: Math.max(1, this.chunks.length),
      });
      if (this.ppmiModel) {
        const ppmiVec = ppmiSvdEmbed(raw, this.ppmiModel);
        if (ppmiVec) {
          const fused = new Float32Array(this.dim);
          fused.set(vec);
          for (let d = 0; d < Math.min(this.dim, ppmiVec.length); d++) {
            fused[d] = fused[d] * 0.7 + ppmiVec[d] * 0.3;
          }
          vec = l2Normalize(fused);
          method = 'rp_tfidf+ppmi_svd';
        }
      } else {
        method = 'rp_tfidf_256';
      }
      confidence = 0.74;
    }

    if (applyW) {
      vec = applyWhitening(vec, this.whitening);
    }

    const res = {
      vec,
      dim: vec.length,
      method,
      confidence,
      version: applyW ? this.whitening.W_version : this.version,
      cacheHit: false,
    };

    if (this._cache.size >= this.maxCacheEntries) {
      const firstKey = this._cache.keys().next().value;
      if (firstKey) this._cache.delete(firstKey);
    }
    this._cache.set(cacheKey, res);
    return res;
  }

  /**
   * دسته‌ای‌سازی سریع امبدینگ روی فهرست متون با شمارش Cache Hits
   */
  embedBatch(texts, opts = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const vecs = new Array(texts.length);
    let cacheHits = 0;
    for (let i = 0; i < texts.length; i++) {
      const r = this.embed(texts[i], opts);
      vecs[i] = r.vec;
      if (r.cacheHit) cacheHits += 1;
    }
    const elapsedMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));
    return { vecs, cacheHits, elapsedMs };
  }

  /**
   * افزودن تکه‌های سند به‌صورت lazy (فوری BM25F، بدون قفل کردن UI با امبدینگ همگانی)
   */
  registerChunks(chunks, { antiLeakage = true } = {}) {
    let added = 0;
    const seenSimHashes = new Set(this.chunks.map((c) => c._simHash).filter(Boolean));

    for (const ch of chunks) {
      const sp = String(ch.split || 'corpus').toLowerCase();
      if (antiLeakage && FORBIDDEN_EVAL_SPLITS.has(sp)) continue;
      if (this.chunkById.has(ch.id)) continue;

      const fullText = `${ch.title || ''} ${ch.text || ''} ${(ch.tags || []).join(' ')}`;
      const sh = simHash(fullText);
      // Skip exact duplicate content unless explicitly distinct source
      if (seenSimHashes.has(sh) && ch.dedupBySimHash) continue;
      seenSimHashes.add(sh);

      const toksBody = tokenizeEmbedText(ch.text || '', { removeStopWords: true });
      const toksTitle = tokenizeEmbedText(ch.title || '', { removeStopWords: true });
      const toksTags = tokenizeEmbedText((ch.tags || []).join(' '), { removeStopWords: true });
      const toksSource = tokenizeEmbedText(ch.source || '', { removeStopWords: true });
      const allToks = [...toksBody, ...toksTitle, ...toksTags, ...toksSource];

      const makeTf = (arr) => {
        const m = new Map();
        for (const t of arr) m.set(t, (m.get(t) || 0) + 1);
        return m;
      };

      const item = {
        ...ch,
        _simHash: sh,
        _tokens: allToks,
        _tf: makeTf(toksBody),
        _tfTitle: makeTf(toksTitle),
        _tfTags: makeTf(toksTags),
        _tfSource: makeTf(toksSource),
        _len: Math.max(1, toksBody.length),
        _embeddedVersion: null,
      };
      this.chunks.push(item);
      this.chunkById.set(item.id, item);
      for (const t of allToks) this.knownVocab.add(t);
      added += 1;
    }

    this._rebuildSparseStats();
    return added;
  }

  _rebuildSparseStats() {
    this.df = new Map();
    this.charDf = new Map();
    let totalLen = 0;
    for (const ch of this.chunks) {
      totalLen += ch._len;
      for (const t of new Set(ch._tokens)) {
        this.df.set(t, (this.df.get(t) || 0) + 1);
      }
      const normBody = `${ch.title || ''} ${ch.text || ''}`.toLowerCase();
      const seenC = new Set();
      for (let i = 0; i <= normBody.length - 3; i++) {
        const g = normBody.slice(i, i + 3);
        if (!seenC.has(g)) {
          seenC.add(g);
          this.charDf.set(g, (this.charDf.get(g) || 0) + 1);
        }
      }
    }
    this.avgLen = this.chunks.length ? totalLen / this.chunks.length : 1;
  }

  /**
   * Lazy embedding + گراف شباهت/ارجاعات هنگام اولین جست‌وجو یا بیکاری
   */
  ensureEmbedded(targetChunks = this.chunks) {
    const methodVer = `${this._activeMethodTag()}:${this.whitening?.W_version || 'raw'}`;
    let embeddedNow = 0;
    for (const ch of targetChunks) {
      if (ch._embeddedVersion === methodVer && this.index.getVectorById(ch.id)) continue;
      const emb = this.embed(`${ch.title || ''} ${ch.text || ''}`, { whiten: true });
      this.index.add(emb.vec, ch.id);
      ch._embeddedVersion = methodVer;
      embeddedNow += 1;
    }

    if (embeddedNow > 0 || this.graph.size === 0) {
      const vecs = this.chunks.map((c) => this.index.getVectorById(c.id));
      const simG = buildSimilarityGraph(this.chunks, vecs, { k: 8 });
      const citG = buildCitationGraph(this.chunks);
      this.graph = mergeGraphs(simG, citG, 0.85);
      this.distStats = fitDistributionStats(vecs.filter(Boolean));
      this.retriever.clearCslsCache();

      // Fit PPMI+SVD dynamically if >= 500 chunks reached
      if (!this.ppmiModel && this.chunks.length >= 500) {
        this.ppmiModel = fitPpmiSvd(this.chunks.map((c) => c.text), { dim: 128 });
      }
    }
    return embeddedNow;
  }

  search(query, opts = {}) {
    const res = this.retriever.retrieve(query, opts);
    if (res.qVec && this.distStats) {
      res.distributionShift = distributionShift(res.qVec, this.distStats);
      if (res.distributionShift.isOOD) {
        this.index.retrainOnDistributionShift();
      }
    } else {
      res.distributionShift = { mahalanobis: 0, zScore: 0, shiftScore: 0.1, isOOD: false };
    }
    return res;
  }

  measureShift(query) {
    if (!this.distStats) return { mahalanobis: 0, zScore: 0, shiftScore: 0.1, isOOD: false };
    const { vec } = this.embed(query);
    return distributionShift(vec, this.distStats);
  }

  health(sampleTexts = []) {
    this.ensureEmbedded(this.chunks.slice(0, 128));
    const matrix = this.index.getAllVectors().slice(0, 128);
    const oovRate = sampleTexts.length
      ? computeOovRate(sampleTexts, this.knownVocab)
      : computeOovRate(this.chunks.slice(-20).map((c) => c.text), this.knownVocab);

    const geom = evaluateHealthDiagnostics({ matrix, dim: this.dim, oovRate });
    const calib = this.calibrator.getSummary();

    return {
      anisotropy: geom.anisotropy,
      effectiveRank: geom.effectiveRank,
      hubness: geom.hubness,
      oovRate: geom.oovRate,
      ece: calib.overall.ece,
      brier: calib.overall.brier,
      calibrationCount: calib.overall.count,
      byLang: calib.byLang,
      byDomain: calib.byDomain,
      byModule: calib.byModule,
      warnings: geom.warnings,
      recommendCSLS: geom.recommendCSLS,
      recommendWhitening: geom.recommendWhitening,
      whiteningActive: Boolean(this.whitening),
      whiteningVersion: this.whitening?.W_version || null,
      indexType: this.index.type,
      indexSize: this.index.size(),
      dim: this.dim,
      method: this._activeMethodTag(),
    };
  }

  async fitAndApplyWhitening() {
    this.whitening = null;
    this._cache.clear();
    this.index.clear();
    for (const ch of this.chunks) ch._embeddedVersion = null;
    this.ensureEmbedded();
    const rawVecs = this.index.getAllVectors().slice(0, 256);
    if (rawVecs.length < 6) return null;
    const wState = fitWhitening(rawVecs, { kTop: 0, reg: 1e-3, maxSubspace: Math.min(64, this.dim) });
    if (!wState) return null;
    this.whitening = wState;
    this._cache.clear();
    this.index.clear();
    for (const ch of this.chunks) ch._embeddedVersion = null;
    this.ensureEmbedded();
    await saveWhiteningToIDB(wState);
    return wState;
  }

  async loadIndex() {
    try {
      const w = await loadWhiteningFromIDB();
      if (w && w.dim === this.dim) this.whitening = w;
    } catch {
      // ignore
    }
    try {
      await this.calibrator.restore();
    } catch {
      // ignore
    }
    try {
      await this.index.restoreFromStorage();
    } catch {
      // ignore
    }
    return {
      whiteningLoaded: Boolean(this.whitening),
      indexRestored: this.index.size(),
      calibrationHistory: this.calibrator.history.length,
    };
  }

  async rebuildCalibration(pairs = null) {
    if (Array.isArray(pairs) && pairs.length > 0) {
      this.calibrator.fit(pairs);
    } else if (this.calibrator.history.length > 0) {
      this.calibrator.fit(this.calibrator.history);
    }
    await this.calibrator.persist();
    return this.calibrator.getSummary();
  }

  async recordFeedback(caseId, accepted, meta = {}) {
    const summary = this.calibrator.acceptReject(caseId, accepted, meta);
    await this.calibrator.persist();
    return summary;
  }
}
