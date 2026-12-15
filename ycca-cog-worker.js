/**
 * Stage 7 / 11+: Dedicated Web Worker for Off-Thread Cognitive & Embedding Execution.
 * Keeps UI main thread responsive during Embedding batching, Hybrid RAG Cascade,
 * Tool RAG, APCA routing, Plan execution, Whitening, and Calibration.
 */

import { CognitiveOrchestrator } from './ycca-cog-core.js';

const orchestrator = new CognitiveOrchestrator();
const readyPromise = orchestrator.init({ hydrateCorpora: true, hydrateMemoryStats: false, autoProbeNlc: true });

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (!msg) return;

  await readyPromise;

  if (msg.type === 'connect_nlc') {
    try {
      const status = await orchestrator.connectNlc({ fallbackInitPreset: msg.fallbackInitPreset || 'small' });
      self.postMessage({ type: 'nlc_connected', status });
    } catch (err) {
      self.postMessage({ type: 'nlc_error', error: String(err?.message || err) });
    }
    return;
  }

  if (msg.type === 'ingest_corpus') {
    try {
      const res = await orchestrator.ingestLocalCorpusText(msg.rawText, msg.filename, { persist: false });
      self.postMessage({ type: 'corpus_ingested', res });
    } catch (err) {
      self.postMessage({ type: 'corpus_error', error: String(err?.message || err) });
    }
    return;
  }

  if (msg.type === 'install_code') {
    try {
      const manifest = await orchestrator.installLocalModuleFromCode(msg.code, msg.filename);
      self.postMessage({ type: 'installed', manifest });
    } catch (err) {
      self.postMessage({ type: 'install_error', error: String(err?.message || err) });
    }
    return;
  }

  if (msg.type === 'fit_whitening') {
    try {
      const res = await orchestrator.fitWhitening();
      self.postMessage({ type: 'whitening_done', res });
    } catch (err) {
      self.postMessage({ type: 'whitening_error', error: String(err?.message || err) });
    }
    return;
  }

  if (msg.type === 'feedback') {
    try {
      const summary = await orchestrator.recordFeedback(msg.caseId, msg.accepted, msg.meta || {});
      self.postMessage({ type: 'feedback_saved', summary });
    } catch (err) {
      self.postMessage({ type: 'feedback_error', error: String(err?.message || err) });
    }
    return;
  }

  if (msg.type === 'embed_batch') {
    try {
      const texts = Array.isArray(msg.texts) ? msg.texts : [];
      const { vecs, elapsedMs, cacheHits } = orchestrator.embeddingCortex.embedBatch(texts);
      const dim = orchestrator.embeddingCortex.dim;
      const flat = new Float32Array(vecs.length * dim);
      for (let i = 0; i < vecs.length; i++) {
        flat.set(vecs[i], i * dim);
      }
      self.postMessage(
        { type: 'embed_batch_done', id: msg.id, count: vecs.length, dim, elapsedMs, cacheHits, buffer: flat.buffer },
        [flat.buffer]
      );
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, error: String(err?.message || err) });
    }
    return;
  }

  if (msg.type === 'run') {
    try {
      const payload = await orchestrator.run(msg.query, {
        ...(msg.options || {}),
        useWorker: false,
        onStepEvent: (event) => {
          self.postMessage({ type: 'step', id: msg.id, event });
        },
      });
      self.postMessage({ type: 'result', id: msg.id, payload });
    } catch (err) {
      self.postMessage({
        type: 'error',
        id: msg.id,
        error: String(err?.message || err),
      });
    }
  }
};
