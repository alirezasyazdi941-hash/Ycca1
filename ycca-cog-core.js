/**
 * Unified Cognitive Architecture Orchestrator (YCCA Cognitive Core · EmbeddingCortex Edition).
 *
 * Connects:
 *   EmbeddingCortex + ModuleRegistry + 36 Composite Capabilities + Tool RAG +
 *   APCA 16-Feature Router + PlanExecutor + CognitiveWorkspace +
 *   Hybrid MetacognitiveSupervisor + CognitiveMemoryStore (Dual ECE/Brier) +
 *   LocalKnowledgeIndex + NLCCortexAdapter + Dedicated Web Worker Isolation.
 *
 * Strictly local, offline, and backward-compatible. Zero external network calls.
 * @module ycca-cog-core
 */

import { initializeNlcCortexAdapter, NLCCortexAdapter } from './nlc-cog-adapter.js';
import { APCARouter } from './ycca-apca-router.js';
import { CognitiveMemoryStore } from './ycca-cog-memory.js';
import { EmbeddingCortex } from './ycca-embed-core.js';
import { MetacognitiveSupervisor, PlanExecutor } from './ycca-executor.js';
import { loadLocalCorpusExtensions, registerCoreModules } from './ycca-modules.js';
import { ModuleRegistry } from './ycca-registry.js';
import { CognitiveWorkspace } from './ycca-workspace.js';

export class CognitiveOrchestrator {
  constructor(options = {}) {
    this.registry = options.registry || new ModuleRegistry();
    this.memory = options.memory || new CognitiveMemoryStore();
    this.nlcAdapter = options.nlcAdapter || new NLCCortexAdapter(options.nlcProvider || null);
    this.nlcProvider = options.nlcProvider || this.nlcAdapter;
    this.embeddingCortex = options.embeddingCortex || new EmbeddingCortex({ nlcAdapter: this.nlcAdapter });
    this.router = new APCARouter(this.registry, {
      nlcProvider: this.nlcAdapter,
      embeddingCortex: this.embeddingCortex,
    });
    this.executor = new PlanExecutor(this.registry);
    this.supervisor = new MetacognitiveSupervisor();
    this.knowledgeIndex = null;
    this.naderStore = null;
    this._initialized = false;
    this._worker = null;
    this._workerSeq = 0;
    this._workerWaiters = new Map();
  }

  async init({ hydrateCorpora = true, hydrateMemoryStats = true, autoProbeNlc = true, fallbackInitPreset = null } = {}) {
    if (this._initialized) return this;

    if (autoProbeNlc && !this.nlcAdapter.getStatus().loaded) {
      await this.nlcAdapter.loadFromIndexedDB({ fallbackInitPreset });
    }
    if (this.nlcAdapter.getStatus().loaded) {
      this.memory.attachNlcModel(this.nlcAdapter.model);
      this.embeddingCortex.setNlcAdapter(this.nlcAdapter);
    }

    const extraDocs = hydrateCorpora ? await loadLocalCorpusExtensions() : [];
    const { knowledgeIndex, naderStore } = registerCoreModules(this.registry, extraDocs, {
      nlcAdapter: this.nlcAdapter,
      embeddingCortex: this.embeddingCortex,
    });
    this.knowledgeIndex = knowledgeIndex;
    this.naderStore = naderStore || null;
    this.embeddingCortex = knowledgeIndex.cortex;
    this.memory.attachEmbeddingCortex(this.embeddingCortex);
    this.router.setEmbeddingCortex(this.embeddingCortex);

    try {
      await this.knowledgeIndex.loadFromStorage();
    } catch {
      // Non-fatal on fresh profile
    }

    if (hydrateMemoryStats) {
      try {
        const savedStats = await this.memory.loadModuleStats();
        this.registry.importStats(savedStats);
      } catch {
        // Ignore storage read errors during boot
      }
    }
    this._initialized = true;
    return this;
  }

  setNlcProvider(provider, metadata = null) {
    if (provider instanceof NLCCortexAdapter) {
      this.nlcAdapter = provider;
    } else {
      this.nlcAdapter.attachModel(provider, metadata);
    }
    this.nlcProvider = this.nlcAdapter;
    this.router.nlcProvider = this.nlcAdapter;
    this.memory.attachNlcModel(this.nlcAdapter.model);
    if (this.knowledgeIndex) this.knowledgeIndex.setNlcAdapter(this.nlcAdapter);
    else this.embeddingCortex.setNlcAdapter(this.nlcAdapter);
    return this.nlcAdapter.getStatus();
  }

  async connectNlc({ fallbackInitPreset = 'small' } = {}) {
    const status = await this.nlcAdapter.loadFromIndexedDB({ fallbackInitPreset });
    this.memory.attachNlcModel(this.nlcAdapter.model);
    if (this.knowledgeIndex) this.knowledgeIndex.setNlcAdapter(this.nlcAdapter);
    else this.embeddingCortex.setNlcAdapter(this.nlcAdapter);
    if (this._worker) {
      this._worker.postMessage({ type: 'connect_nlc', fallbackInitPreset });
    }
    return status;
  }

  getNlcStatus() {
    return this.nlcAdapter.getStatus();
  }

  getCorpusStats() {
    return this.knowledgeIndex
      ? this.knowledgeIndex.getStats()
      : { totalChunks: 0, skippedEvalLeakage: 0, uniqueTerms: 0, hybridNlcActive: false };
  }

  getEmbeddingHealth() {
    return this.embeddingCortex.health();
  }

  async fitWhitening() {
    if (!this._initialized) await this.init({ hydrateCorpora: false });
    const w = await this.embeddingCortex.fitAndApplyWhitening();
    if (this._worker) {
      this._worker.postMessage({ type: 'fit_whitening' });
    }
    return w ? { applied: true, version: w.W_version, dim: w.dim } : { applied: false };
  }

  async recordFeedback(caseId, accepted, meta = {}) {
    const summary = await this.embeddingCortex.recordFeedback(caseId, accepted, meta);
    if (this._worker) {
      this._worker.postMessage({ type: 'feedback', caseId, accepted, meta });
    }
    return summary;
  }

  async ingestLocalCorpusText(rawText, filename = 'corpus.txt', { persist = true } = {}) {
    if (!this._initialized) await this.init({ hydrateCorpora: false });
    const res = this.knowledgeIndex.ingestRawText(rawText, filename, { antiLeakage: true });
    if (persist) {
      await this.knowledgeIndex.persistToStorage();
    }
    if (this._worker) {
      this._worker.postMessage({ type: 'ingest_corpus', rawText, filename });
    }
    return { ...res, stats: this.knowledgeIndex.getStats() };
  }

  /**
   * Run full cognitive pipeline directly (used inside Worker and Node tests).
   */
  async run(query, options = {}) {
    if (!this._initialized) await this.init({ hydrateCorpora: options.hydrateCorpora ?? false });
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const lang = options.lang || (/[\u0600-\u06FF]/.test(String(query || '')) ? 'fa' : 'en');

    const similarExperiences = await this.memory.findSimilarExperiences(query, 3);
    const plan = this.router.route(query, {
      ...options,
      memoryMatches: similarExperiences,
      embeddingCortex: this.embeddingCortex,
    });

    // Plan pattern reuse: promote effective modules recalled from verified past experience
    const bestPrior = similarExperiences.find(
      (s) => s.similarity >= 0.72 && s.experience?.verdict === 'accept' && !s.experience?.rejected
    );
    if (bestPrior && Array.isArray(bestPrior.experience.modulesEffective)) {
      plan.reusedPattern = {
        experienceId: bestPrior.experience.id,
        similarity: bestPrior.similarity,
        modules: bestPrior.experience.modulesEffective,
      };
      for (const mId of bestPrior.experience.modulesEffective) {
        if (!plan.steps.some((st) => st.moduleId === mId) && this.registry.get(mId)?.manifest?.enabled) {
          plan.steps.push({
            stepId: `step_${plan.steps.length + 1}`,
            moduleId: mId,
            capability: this.registry.get(mId).manifest.capabilities[0],
            input: { query, intent: plan.strategy, lang, style: options.style || 'neutral' },
            parallelGroup: 'g2',
            sideEffectApproval: Boolean(options.allowSideEffects),
            fromMemoryReuse: true,
          });
        }
      }
    }

    const workspace = new CognitiveWorkspace({
      goal: String(query || ''),
      intent: plan.strategy,
      maxSteps: options.maxSteps ?? 8,
      maxLatencyMs: options.maxLatencyMs ?? 4000,
    });

    await this.executor.execute(plan, workspace, {
      maxSteps: options.maxSteps ?? 8,
      maxLatencyMs: options.maxLatencyMs ?? 4000,
      allowSideEffects: Boolean(options.allowSideEffects),
      onStepEvent: options.onStepEvent,
      nlcAdapter: this.nlcAdapter,
      embeddingCortex: this.embeddingCortex,
    });

    const supervisorResult = this.supervisor.evaluate(plan, workspace, {
      ...options,
      embeddingCortex: this.embeddingCortex,
    });
    const answer = workspace.synthesize(supervisorResult, { lang, nlcAdapter: this.nlcAdapter });
    const elapsedMs = Number(
      ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2)
    );

    const modulesExecuted = workspace.toolTraces.map((t) => t.moduleId);
    const modulesEffective = supervisorResult.effectiveModules || Array.from(new Set(workspace.claims.map((c) => c.module)));
    const usedFallback = workspace.toolTraces.some((t) => t.usedFallback);
    const nlcStatus = this.nlcAdapter.getStatus();

    const ragTraceObj = workspace.toolTraces.find((t) => t.moduleId === 'knowledge.rag')?.meta || null;
    const retrievalConfidence = ragTraceObj?.retrievalTrace?.[0]?.calibratedConfidence ?? supervisorResult.confidence;

    const experience = await this.memory.saveExperience({
      query,
      intent: plan.strategy,
      lang,
      domain: plan.domains?.[0] || 'general',
      modulesExecuted,
      modulesEffective,
      strategy: plan.strategy,
      verdict: supervisorResult.verdict,
      confidence: supervisorResult.confidence,
      retrievalConfidence,
      answerConfidence: supervisorResult.confidence,
      answer,
      elapsedMs,
      success: supervisorResult.verdict === 'accept' || supervisorResult.verdict === 'independent_verification',
      usedFallback,
      nlcMode: nlcStatus.mode,
      claimCount: workspace.claims.length,
      conflictCount: workspace.conflicts.length,
    });

    try {
      await this.memory.saveModuleStats(this.registry.getStats());
    } catch {
      // Non-fatal
    }

    const telemetry = await this.memory.getTelemetrySummary();
    const embeddingHealth = this.getEmbeddingHealth();
    return {
      ok: true,
      query,
      lang,
      elapsedMs,
      plan,
      workspace: workspace.toJSON(),
      supervisor: supervisorResult,
      answer,
      experience,
      nlcStatus,
      corpusStats: this.getCorpusStats(),
      telemetry,
      embeddingHealth,
      retrievalTrace: ragTraceObj?.retrievalTrace || [],
      toolScores: plan.meta?.tool_scores || [],
      moduleStats: this.registry.getStats(),
    };
  }

  /**
   * Offload cognitive pipeline execution to dedicated ES Module Web Worker
   * so main UI thread never freezes. Transparently falls back to run() if Worker unavailable.
   */
  async runInWorker(query, options = {}) {
    if (typeof Worker === 'undefined' || options.useWorker === false) {
      return this.run(query, options);
    }

    if (!this._worker) {
      this._worker = new Worker('./ycca-cog-worker.js', { type: 'module' });
      this._worker.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || !msg.id) return;
        if (msg.type === 'step' && typeof this._workerWaiters.get(msg.id)?.onStepEvent === 'function') {
          this._workerWaiters.get(msg.id).onStepEvent(msg.event);
          return;
        }
        const waiter = this._workerWaiters.get(msg.id);
        if (!waiter) return;
        this._workerWaiters.delete(msg.id);
        if (msg.type === 'result') waiter.resolve(msg.payload);
        else waiter.reject(new Error(msg.error || 'Worker execution failed'));
      };
      this._worker.onerror = (err) => {
        for (const waiter of this._workerWaiters.values()) {
          waiter.reject(new Error(err?.message || 'Cognitive worker error'));
        }
        this._workerWaiters.clear();
        this._worker = null;
      };
    }

    const id = `wrk_${++this._workerSeq}`;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this._workerWaiters.delete(id);
        reject(new Error('Cognitive worker timed out.'));
      }, Number(options.workerTimeoutMs ?? 12000));

      this._workerWaiters.set(id, {
        onStepEvent: options.onStepEvent,
        resolve: async (val) => {
          clearTimeout(timeout);
          if (val?.moduleStats) {
            this.registry.importStats(val.moduleStats);
            try {
              await this.memory.saveModuleStats(val.moduleStats);
            } catch {
              // ignore
            }
          }
          if (val?.experience) {
            try {
              await this.memory.saveExperience(val.experience);
              val.telemetry = await this.memory.getTelemetrySummary();
            } catch {
              // ignore
            }
          }
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timeout);
          reject(err);
        },
      });

      this._worker.postMessage({
        type: 'run',
        id,
        query,
        options: {
          lang: options.lang,
          style: options.style,
          maxSteps: options.maxSteps,
          maxLatencyMs: options.maxLatencyMs,
          allowSideEffects: Boolean(options.allowSideEffects),
        },
      });
    }).catch(() => this.run(query, options));
  }

  /**
   * Safely install a module from a local JS file text (zero network access).
   */
  async installLocalModuleFromCode(codeText, filename = 'local-module.js') {
    const code = String(codeText || '');
    if (!code.trim()) throw new Error('Empty module file.');
    if (/(https?:\/\/|wss?:\/\/|XMLHttpRequest|navigator\.sendBeacon)/i.test(code)) {
      throw new Error('Security policy blocked external URL or network primitive in local module.');
    }
    if (typeof Blob === 'undefined' || typeof URL === 'undefined') {
      throw new Error('Blob URL module loading requires a browser environment.');
    }

    const blobUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    try {
      const mod = await import(/* @vite-ignore */ blobUrl);
      const manifest = mod.manifest || mod.default?.manifest;
      const handler = mod.handler || mod.default?.handler;
      const registered = this.registry.register(manifest, handler);

      if (this._worker) {
        this._worker.postMessage({ type: 'install_code', code, filename });
      }
      await this.memory.saveInstalledModuleRecord({
        id: registered.id,
        version: registered.version,
        filename,
        installedAt: new Date().toISOString(),
        manifest: registered,
      });
      return registered;
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  terminateWorker() {
    if (this._worker) {
      this._worker.terminate();
      this._worker = null;
    }
  }
}

export {
  APCARouter,
  CognitiveMemoryStore,
  CognitiveWorkspace,
  EmbeddingCortex,
  initializeNlcCortexAdapter,
  MetacognitiveSupervisor,
  ModuleRegistry,
  NLCCortexAdapter,
  PlanExecutor,
  registerCoreModules,
};
