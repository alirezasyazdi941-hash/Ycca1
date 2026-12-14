/**
 * Stage 11: Real NLC 50M Cortex Adapter (nlc-cog-adapter.js)
 *
 * Bridges the local NLC Hybrid-Plus neural model (from ycca-neural-db checkpoints
 * or explicit local instance) into the YCCA Cognitive Workspace, APCARouter,
 * MetacognitiveSupervisor, and knowledge.rag.
 *
 * Strictly local & offline. Zero external network calls.
 * When no checkpoint is present, signals deterministic_fallback cleanly.
 * @module nlc-cog-adapter
 */

import { NLCHybridModel } from './nlc-model.js';
import { loadLatestCheckpoint } from './nlc-storage.js';

export class NLCCortexAdapter {
  constructor(model = null) {
    this.model = model;
    this.checkpointMeta = null;
    this.mode = model ? 'loaded' : 'deterministic_fallback';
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
    this._publishGlobal();
    return this.getStatus();
  }

  /**
   * Probe ycca-neural-db for the latest saved NLC checkpoint.
   * If none exists and `fallbackInitPreset` is explicitly provided (e.g. 'small'),
   * initializes a local untrained/starter NLC cortex in memory.
   */
  async loadFromIndexedDB({ fallbackInitPreset = null } = {}) {
    try {
      const rec = await loadLatestCheckpoint();
      if (rec && rec.modelState) {
        this.model = NLCHybridModel.fromSerialized(rec.modelState);
        this.checkpointMeta = rec.metadata || { id: 'ycca-neural-db', name: this.model.checkpointName };
        this.mode = 'loaded';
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
      this._publishGlobal();
      return this.getStatus();
    }

    // Check if an existing window.YCCA_NLC instance was already attached by nlc-app.js
    if (typeof globalThis !== 'undefined' && globalThis.YCCA_NLC && globalThis.YCCA_NLC !== this) {
      const ext = globalThis.YCCA_NLC;
      if (typeof ext.infer === 'function') {
        return this.attachModel(ext, { id: 'window.YCCA_NLC', name: ext.checkpointName || ext.preset });
      }
      if (ext.model && typeof ext.model.infer === 'function') {
        return this.attachModel(ext.model, ext.checkpointMeta || null);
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
      embed: (text) => this.embed(text),
      reason: (text) => this.reason(text),
      generate: (prompt, opts) => this.generate(prompt, opts),
      classifyUncertainty: (text) => this.classifyUncertainty(text),
      infer: (text, reload, opts) => this.analyze(text, { reload, ...(opts || {}) }),
      continual: this.model?.continual || null,
    };
  }

  analyze(text, opts = {}) {
    if (!this.model || typeof this.model.infer !== 'function') {
      return null;
    }
    return this.model.infer(String(text || ''), Boolean(opts.reload), {
      generate: Boolean(opts.generate),
      maxNewTokens: opts.maxNewTokens ?? 14,
    });
  }

  embed(text) {
    const out = this.analyze(text, { generate: false });
    return out?.vector || null;
  }

  reason(text) {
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
    const out = this.analyze(text, { generate: false });
    return out?.uncertainty || null;
  }

  /**
   * Constrained, strictly faithful rewrite helper:
   * Only activates if the NLC model has been trained (epochsTrained > 0).
   * Never introduces unsupported claims; returns deterministic structured text otherwise.
   */
  faithfulRewrite(baseSynthesis, claims = [], { lang = 'fa' } = {}) {
    if (!this.model || (this.model.epochsTrained ?? 0) < 1 || !claims.length) {
      return { text: baseSynthesis, rewrittenByNlc: false };
    }
    try {
      const hintPrompt =
        lang === 'en'
          ? `Summarize strictly: ${claims[0].textEn || claims[0].text}`
          : `خلاصهٔ دقیق: ${claims[0].text}`;
      const gen = this.generate(hintPrompt, { maxNewTokens: 12, temperature: 0.0 });
      const genTxt = String(gen?.generatedText || '').trim();
      // Only attach NLC phrasing note if non-empty and clean (no <unk> spam)
      if (genTxt && !genTxt.includes('<unk>') && genTxt.length >= 6) {
        return {
          text: `${baseSynthesis}\n\n[NLC-50M Note]: ${genTxt}`,
          rewrittenByNlc: true,
        };
      }
    } catch {
      // Safe fallback
    }
    return { text: baseSynthesis, rewrittenByNlc: false };
  }
}

export async function initializeNlcCortexAdapter(options = {}) {
  const adapter = new NLCCortexAdapter();
  await adapter.loadFromIndexedDB(options);
  return adapter;
}
