/**
 * Stage 7 / 10: Dedicated Web Worker for Off-Thread Cognitive Execution.
 * Keeps UI main thread responsive during Tool RAG, APCA routing, Plan execution,
 * conflict detection, and Supervisor calibration.
 */

import { CognitiveOrchestrator } from './ycca-cog-core.js';

const orchestrator = new CognitiveOrchestrator();
const readyPromise = orchestrator.init({ hydrateCorpora: true, hydrateMemoryStats: false });

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (!msg) return;

  await readyPromise;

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
