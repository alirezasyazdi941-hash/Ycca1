/**
 * Stage 11+: Real NLC 50M Cortex Adapter (nlc-cog-adapter.js)
 *
 * Bridges the local NLC Hybrid-Plus neural model (from ycca-neural-db checkpoints
 * or explicit local instance) into the EmbeddingCortex, CognitiveWorkspace, APCARouter,
 * MetacognitiveSupervisor, and knowledge.rag.
 *
 * Upgrades:
 * - True IDF-weighted token pooling over NLCHybridModel.encodeSequence hidden states
 * - Per-token embedding extraction for K=8 multi-vector late interaction (MaxSim)
 * - Explicit `meta.nlc = 'loaded' | 'fallback'` tracking
 * - Strictly local & offline. Zero external network calls.
 * @module nlc-cog-adapter
 */

import { SPECIAL_IDS } from './nlc-constants.js';
import { NLCHybridModel } from './nlc-model.js';
import { loadLatestCheckpoint } from './nlc-storage.js';
import { AutogradTape } from './nlc-tensor.js';

function normalizeIdfTerm(tok) {
  return String(tok || '')
    .replace(/^\u2581/, '')
    .replace(/\u200c/g, '')
    .toLowerCase()
    .trim();
}

export class NLCCortexAdapter {
  constructor(model = null) {
    this.model = model;
    this.checkpointMeta = null;
    this.mode = model ? 'loaded' : 'deterministic_fallback';
    this._embedCache = new Map();
    this.maxCacheEntries = 512;
  }

  getStatus() {
    if (!this.model) {
      return {
        loaded: false,
        mode: 'deterministic_fallback',
        checkpointId: null,
        checkpointName: null,
        preset: null,
        epochsTrained: 0,
        params: 0,
      };
    }
    return {
      loaded: true,
      mode: 'loaded',
      checkpointId: this.checkpointMeta?.id || 'in-memory',
      checkpointName: this.checkpointMeta?.name || this.model.checkpointName || `nlc-${this.model.preset}`,
      preset: this.model.preset,
      epochsTrained: this.model.epochsTrained ?? 0,
      params: typeof this.model.parameterCount === 'function' ? this.model.parameterCount() : 0,
    };
  }

  attachModel(model, metadata = null) {
    this.model = model || null;
    this.checkpointMeta = metadata || (model ? { id: 'attached', name: model.checkpointName || model.preset } : null);
    this.mode = this.model ? 'loaded' : 'deterministic_fallback';
    this._embedCache.clear();
    this._publishGlobal();
    return this.getStatus();
  }

  /**
   * Probe ycca-neural-db for the latest saved NLC checkpoint.
   * Zero external network calls.
   */
  async loadFromIndexedDB({ fallbackInitPreset = null } = {}) {
    try {
      const rec = await loadLatestCheckpoint();
      if (rec && rec.modelState) {
        this.model = NLCHybridModel.fromSerialized(rec.modelState);
        this.checkpointMeta = rec.metadata || { id: 'ycca-neural-db', name: this.model.checkpointName };
        this.mode = 'loaded';
        this._embedCache.clear();
        this._publishGlobal();
        return this.getStatus();
      }
    } catch {
      // IndexedDB unavailable or empty; fall through
    }

    if (fallbackInitPreset) {
      this.model = new NLCHybridModel(fallbackInitPreset);
      this.model.checkpointName = `local-cortex-${fallbackInitPreset}`;
      this.checkpointMeta = { id: 'local-session', name: this.model.checkpointName };
      this.mode = 'loaded';
      this._embedCache.clear();
      this._publishGlobal();
      return this.getStatus();
    }

    // Check if an existing window.YCCA_NLC instance was already attached by nlc-app.js
    if (typeof globalThis !== 'undefined' && globalThis.YCCA_NLC && globalThis.YCCA_NLC !== this) {
      const ext = globalThis.YCCA_NLC;
      if (typeof ext.infer === 'function' && ext !== this) {
        if (ext.model && typeof ext.model.infer === 'function') {
          return this.attachModel(ext.model, ext.checkpointMeta || null);
        }
      }
    }

    this.mode = 'deterministic_fallback';
    return this.getStatus();
  }

  _publishGlobal() {
    if (typeof globalThis === 'undefined') return;
    globalThis.YCCA_NLC = {
      adapter: this,
      model: this.model,
      getStatus: () => this.getStatus(),
      analyze: (text, opts) => this.analyze(text, opts),
      embed: (text, opts) => this.embed(text, opts),
      encodeTokens: (text) => this.encodeTokens(text),
      reason: (text) => this.reason(text),
      generate: (prompt, opts) => this.generate(prompt, opts),
      classifyUncertainty: (text) => this.classifyUncertainty(text),
      infer: (text, reload, opts) => this.analyze(text, { reload, ...(opts || {}) }),
      continual: this.model?.continual || null,
    };
  }

  analyze(text, opts = {}) {
    if (!this.model || typeof this.model.infer !== 'function') {
      return {
        meta: { nlc: 'fallback' },
        vector: null,
        reasoning: null,
        uncertainty: null,
      };
    }
    const out = this.model.infer(String(text || ''), Boolean(opts.reload), {
      generate: Boolean(opts.generate),
      maxNewTokens: opts.maxNewTokens ?? 14,
    });
    return {
      ...out,
      meta: { ...(out?.meta || {}), nlc: 'loaded' },
    };
  }

  /**
   * استخراج بردار جمله با وزن‌دهی IDF روی توکن‌های کدشدهٔ NLC:
   * emb(doc) = normalize(Σ idf(t_i) · h_i / Σ idf(t_i))
   * Returns JS Array<number> for backward compatibility with all tests & consumers.
   */
  embed(text, opts = {}) {
    if (!this.model) return null;
    const raw = String(text || '');
    const idfMap = opts?.idfMap || null;
    const numDocs = Math.max(1, Number(opts?.numDocs ?? 1));
    const useCache = !idfMap && !opts?.noCache;

    if (useCache && this._embedCache.has(raw)) {
      return this._embedCache.get(raw);
    }

    if (typeof this.model.encodeSequence === 'function' && this.model.tokenizer) {
      try {
        const tape = new AutogradTape();
        tape.evalMode = true;
        const ids = this.model.tokenizer.encode(raw, {
          addBos: true,
          addEos: true,
          addLangTag: true,
          maxLen: this.model.maxSeqLen,
        });
        const encHidden = this.model.encodeSequence(tape, ids, { useAdapter: true });
        const T = Math.min(ids.length, this.model.maxSeqLen);
        const D = this.model.dModel;
        const skipIds = new Set([SPECIAL_IDS.PAD, SPECIAL_IDS.BOS, SPECIAL_IDS.EOS, SPECIAL_IDS.EN, SPECIAL_IDS.FA, SPECIAL_IDS.ZWNJ]);

        const pooled = new Float32Array(D);
        let weightSum = 0;

        for (let t = 0; t < T; t++) {
          const tid = ids[t];
          if (skipIds.has(tid) && T > 2) continue;
          let w = 1.0;
          if (idfMap) {
            const tokStr = normalizeIdfTerm(this.model.tokenizer.idToToken[tid]);
            if (tokStr) {
              const df = idfMap.get(tokStr) || 0;
              w = Math.log(1 + (numDocs - df + 0.5) / (df + 0.5));
            }
          }
          const off = t * D;
          for (let d = 0; d < D; d++) {
            pooled[d] += w * encHidden.data[off + d];
          }
          weightSum += w;
        }

        if (weightSum <= 0) {
          const fallbackOut = this.analyze(raw, { generate: false });
          return fallbackOut?.vector || null;
        }

        for (let d = 0; d < D; d++) pooled[d] /= weightSum;

        // Project through semantic projection layer semProj when available, then L2 normalize
        const proj = new Float32Array(D);
        if (this.model.semProj?.W?.data && this.model.semProj?.b?.data) {
          const W = this.model.semProj.W.data;
          const b = this.model.semProj.b.data;
          for (let outD = 0; outD < D; outD++) {
            let acc = b[outD] || 0;
            for (let inD = 0; inD < D; inD++) {
              acc += pooled[inD] * W[inD * D + outD];
            }
            proj[outD] = acc;
          }
        } else {
          proj.set(pooled);
        }

        let norm = 0;
        for (let d = 0; d < D; d++) norm += proj[d] * proj[d];
        norm = Math.sqrt(norm) || 1;
        const vecArr = new Array(D);
        for (let d = 0; d < D; d++) vecArr[d] = Number((proj[d] / norm).toFixed(6));

        if (useCache) {
          if (this._embedCache.size >= this.maxCacheEntries) {
            this._embedCache.clear();
          }
          this._embedCache.set(raw, vecArr);
        }
        return vecArr;
      } catch {
        // fallback below
      }
    }

    const out = this.analyze(raw, { generate: false });
    return out?.vector || null;
  }

  /**
   * استخراج ماتریس بردارهای توکن (برای تعامل دیرهنگام چندبرداری K=8 MaxSim)
   */
  encodeTokens(text) {
    if (!this.model || typeof this.model.encodeSequence !== 'function' || !this.model.tokenizer) {
      return null;
    }
    try {
      const tape = new AutogradTape();
      tape.evalMode = true;
      const ids = this.model.tokenizer.encode(String(text || ''), {
        addBos: true,
        addEos: true,
        addLangTag: true,
        maxLen: this.model.maxSeqLen,
      });
      const encHidden = this.model.encodeSequence(tape, ids, { useAdapter: true });
      const T = Math.min(ids.length, this.model.maxSeqLen);
      const D = this.model.dModel;
      const skipIds = new Set([SPECIAL_IDS.PAD, SPECIAL_IDS.BOS, SPECIAL_IDS.EOS, SPECIAL_IDS.EN, SPECIAL_IDS.FA]);
      const vectors = [];
      for (let t = 0; t < T; t++) {
        if (skipIds.has(ids[t]) && T > 2) continue;
        const slice = new Float32Array(D);
        const off = t * D;
        let sq = 0;
        for (let d = 0; d < D; d++) {
          const val = encHidden.data[off + d];
          slice[d] = val;
          sq += val * val;
        }
        const n = Math.sqrt(sq) || 1;
        for (let d = 0; d < D; d++) slice[d] /= n;
        vectors.push(slice);
      }
      return { vectors, dModel: D, nlc: 'loaded' };
    } catch {
      return null;
    }
  }

  reason(text) {
    if (!this.model) return null;
    const out = this.analyze(text, { generate: false });
    return out?.reasoning || null;
  }

  generate(prompt, opts = {}) {
    if (!this.model || typeof this.model.generate !== 'function') return null;
    return this.model.generate(String(prompt || ''), {
      maxNewTokens: opts.maxNewTokens ?? 16,
      temperature: opts.temperature ?? 0.0,
      topK: opts.topK ?? 6,
    });
  }

  classifyUncertainty(text) {
    if (!this.model) return null;
    const out = this.analyze(text, { generate: false });
    return out?.uncertainty || null;
  }

  /**
   * بازنویسی محدود و وفادارانه فقط زمانی که چک‌پوینت آموزش‌دیده باشد؛
   * در غیر این صورت متن مستند اولیه را بدون تغییر برمی‌گرداند.
   */
  faithfulRewrite(baseSynthesis, claims = [], { lang = 'fa' } = {}) {
    if (!this.model || (this.model.epochsTrained ?? 0) < 1 || !claims.length) {
      return { text: baseSynthesis, rewrittenByNlc: false, meta: { nlc: this.mode } };
    }
    try {
      const hintPrompt =
        lang === 'en'
          ? `Summarize strictly: ${claims[0].textEn || claims[0].text}`
          : `خلاصهٔ دقیق: ${claims[0].text}`;
      const gen = this.generate(hintPrompt, { maxNewTokens: 12, temperature: 0.0 });
      const genTxt = String(gen?.generatedText || '').trim();
      if (genTxt && !genTxt.includes('<unk>') && genTxt.length >= 6) {
        return {
          text: `${baseSynthesis}\n\n[NLC-50M Note]: ${genTxt}`,
          rewrittenByNlc: true,
          meta: { nlc: 'loaded' },
        };
      }
    } catch {
      // Safe fallback
    }
    return { text: baseSynthesis, rewrittenByNlc: false, meta: { nlc: this.mode } };
  }
}

export async function initializeNlcCortexAdapter(options = {}) {
  const adapter = new NLCCortexAdapter();
  await adapter.loadFromIndexedDB(options);
  return adapter;
}
