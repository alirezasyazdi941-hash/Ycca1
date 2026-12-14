/**
 * Stage 7 / 11+: Dedicated Web Worker for Off-Thread Cognitive Execution.
 * Keeps UI main thread responsive during Tool RAG, APCA routing, Plan execution,
 * NLC Cortex analysis, conflict detection, and Supervisor calibration.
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
