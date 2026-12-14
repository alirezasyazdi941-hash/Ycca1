/**
 * Stage 7: Structured Working & Long-Term Experience Memory + NLC Continual Hooks.
 *
 * Uses local IndexedDB ("ycca-cog-memory-db") with Node.js in-memory fallback.
 * Strictly offline / privacy-preserving. Never fabricates or leaks eval splits.
 * @module ycca-cog-memory
 */

import { brierScore, expectedCalibrationError } from './nlc-statistics.js';

const COG_DB_NAME = 'ycca-cog-memory-db';
const COG_DB_VERSION = 1;

const memFallback = {
  experiences: [],
  moduleStats: {},
  installedModules: [],
};

function hasIDB() {
  return typeof indexedDB !== 'undefined';
}

function openCogDB() {
  return new Promise((resolve, reject) => {
    if (!hasIDB()) {
      resolve(null);
      return;
    }
    const req = indexedDB.open(COG_DB_NAME, COG_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('experiences')) {
        db.createObjectStore('experiences', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('module_stats')) {
        db.createObjectStore('module_stats', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('installed_modules')) {
        db.createObjectStore('installed_modules', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class CognitiveMemoryStore {
  constructor({ maxExperiences = 500, nlcModel = null } = {}) {
    this.maxExperiences = maxExperiences;
    this.nlcModel = nlcModel;
  }

  attachNlcModel(nlcModel) {
    this.nlcModel = nlcModel;
  }

  async saveExperience(entry) {
    const record = {
      id: entry.id || `cogexp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      query: String(entry.query || ''),
      intent: String(entry.intent || 'general'),
      modulesExecuted: Array.isArray(entry.modulesExecuted) ? entry.modulesExecuted : [],
      modulesEffective: Array.isArray(entry.modulesEffective) ? entry.modulesEffective : [],
      strategy: String(entry.strategy || 'knowledge_retrieval'),
      verdict: String(entry.verdict || 'abstain'),
      confidence: Number(entry.confidence ?? 0),
      answer: String(entry.answer || ''),
      elapsedMs: Number(entry.elapsedMs ?? 0),
      success: Boolean(entry.success),
      usedFallback: Boolean(entry.usedFallback),
      nlcMode: String(entry.nlcMode || 'deterministic_fallback'),
      error: entry.error || null,
      claimCount: Number(entry.claimCount ?? 0),
      conflictCount: Number(entry.conflictCount ?? 0),
      timestamp: entry.timestamp || new Date().toISOString(),
    };

    const db = await openCogDB();
    if (!db) {
      const idx = memFallback.experiences.findIndex((e) => e.id === record.id);
      if (idx >= 0) memFallback.experiences[idx] = structuredClone(record);
      else memFallback.experiences.push(structuredClone(record));
      if (memFallback.experiences.length > this.maxExperiences) {
        memFallback.experiences.shift();
      }
    } else {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('experiences', 'readwrite');
        tx.objectStore('experiences').put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }

    // Optional lightweight NLC continual hook (only when explicitly verified and accepted, no heavy training)
    this._forwardToNlcContinual(record);
    return record;
  }

  _forwardToNlcContinual(record) {
    const nlc =
      this.nlcModel ||
      (typeof globalThis !== 'undefined' && globalThis.YCCA_NLC ? globalThis.YCCA_NLC : null);
    if (!nlc?.continual || typeof nlc.continual.addExperience !== 'function') return null;
    if (record.verdict !== 'accept' || !record.success || record.confidence < 0.7) return null;

    try {
      return nlc.continual.addExperience({
        id: record.id,
        source: 'cognitive_supervisor_verified',
        task: 'reasoning',
        input: record.query,
        outcome: record.strategy,
        evidence: `verdict=${record.verdict};modules=${record.modulesExecuted.join(',')}`,
        confidence: record.confidence,
        evaluationStatus: 'verified',
        splitOrigin: 'production_verified',
      });
    } catch {
      return null;
    }
  }

  async listExperiences(limit = 50) {
    const db = await openCogDB();
    let list;
    if (!db) {
      list = memFallback.experiences.map((e) => structuredClone(e));
    } else {
      list = await new Promise((resolve, reject) => {
        const tx = db.transaction('experiences', 'readonly');
        const req = tx.objectStore('experiences').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }
    list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return list.slice(0, limit);
  }

  async findSimilarExperiences(query, limit = 5) {
    const tokens = new Set(
      String(query || '')
        .toLowerCase()
        .split(/[\s،,.;:!?؟]+/u)
        .filter((t) => t.length >= 2)
    );
    if (tokens.size === 0) return [];
    const all = await this.listExperiences(200);
    return all
      .map((exp) => {
        const expTokens = String(exp.query || '')
          .toLowerCase()
          .split(/[\s،,.;:!?؟]+/u)
          .filter((t) => t.length >= 2);
        const hits = expTokens.filter((t) => tokens.has(t)).length;
        const sim = expTokens.length ? hits / Math.max(tokens.size, expTokens.length) : 0;
        return { experience: exp, similarity: Number(sim.toFixed(3)) };
      })
      .filter((x) => x.similarity >= 0.25)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, limit);
  }

  async saveModuleStats(statsObj) {
    if (!statsObj || typeof statsObj !== 'object') return;
    const db = await openCogDB();
    if (!db) {
      memFallback.moduleStats = structuredClone(statsObj);
      return;
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction('module_stats', 'readwrite');
      const store = tx.objectStore('module_stats');
      for (const [id, st] of Object.entries(statsObj)) {
        store.put({ ...st, id });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async loadModuleStats() {
    const db = await openCogDB();
    if (!db) return structuredClone(memFallback.moduleStats);
    const items = await new Promise((resolve, reject) => {
      const tx = db.transaction('module_stats', 'readonly');
      const req = tx.objectStore('module_stats').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    const out = {};
    for (const item of items) out[item.id] = item;
    return out;
  }

  async saveInstalledModuleRecord(record) {
    const db = await openCogDB();
    if (!db) {
      const idx = memFallback.installedModules.findIndex((m) => m.id === record.id);
      if (idx >= 0) memFallback.installedModules[idx] = structuredClone(record);
      else memFallback.installedModules.push(structuredClone(record));
      return;
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction('installed_modules', 'readwrite');
      tx.objectStore('installed_modules').put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async listInstalledModuleRecords() {
    const db = await openCogDB();
    if (!db) return structuredClone(memFallback.installedModules);
    return new Promise((resolve, reject) => {
      const tx = db.transaction('installed_modules', 'readonly');
      const req = tx.objectStore('installed_modules').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async getTelemetrySummary() {
    const exps = await this.listExperiences(500);
    const total = exps.length;
    if (total === 0) {
      return {
        totalExperiences: 0,
        acceptRate: 0,
        verificationRate: 0,
        abstentionRate: 0,
        clarificationRate: 0,
        fallbackRate: 0,
        avgConfidence: 0,
        avgLatencyMs: 0,
        ece: 0,
        brier: 0,
      };
    }

    let accepts = 0;
    let verifs = 0;
    let abstains = 0;
    let clarifies = 0;
    let fallbacks = 0;
    let latencySum = 0;
    const confidences = [];
    const correctFlags = [];

    for (const e of exps) {
      if (e.verdict === 'accept') accepts += 1;
      else if (e.verdict === 'independent_verification') verifs += 1;
      else if (e.verdict === 'clarification') clarifies += 1;
      else abstains += 1;

      if (e.usedFallback) fallbacks += 1;
      latencySum += Number(e.elapsedMs || 0);
      const conf = Math.max(0, Math.min(1, Number(e.confidence || 0)));
      confidences.push(conf);
      // Calibrated target: accepted & high-claim success or appropriately abstained
      correctFlags.push(e.success && e.verdict === 'accept' ? 1 : 0);
    }

    const avgConf = confidences.reduce((s, c) => s + c, 0) / total;
    return {
      totalExperiences: total,
      acceptRate: Number((accepts / total).toFixed(4)),
      verificationRate: Number((verifs / total).toFixed(4)),
      abstentionRate: Number((abstains / total).toFixed(4)),
      clarificationRate: Number((clarifies / total).toFixed(4)),
      fallbackRate: Number((fallbacks / total).toFixed(4)),
      avgConfidence: Number(avgConf.toFixed(4)),
      avgLatencyMs: Number((latencySum / total).toFixed(2)),
      ece: expectedCalibrationError(confidences, correctFlags, 10),
      brier: brierScore(confidences, correctFlags),
    };
  }

  async generateCognitiveBenchmarkMarkdown({ nlcStatus = null, corpusStats = null, moduleStats = null } = {}) {
    const telemetry = await this.getTelemetrySummary();
    const stats = moduleStats || (await this.loadModuleStats());
    const recent = await this.listExperiences(10);

    const lines = [
      '# YCCA Cognitive Workspace Benchmark & Calibration Report',
      '',
      `- Generated At: ${new Date().toISOString()}`,
      `- NLC Cortex Mode: ${nlcStatus?.mode || 'deterministic_fallback'} (${nlcStatus?.checkpointName || 'none'})`,
      `- RAG Corpus Chunks: ${corpusStats?.totalChunks ?? '—'} (Eval Leakage Blocked: ${corpusStats?.skippedEvalLeakage ?? 0})`,
      '',
      '## Calibration & Metacognitive Telemetry',
      '',
      '| Metric | Value |',
      '|---|---|',
      `| Total Experiences | ${telemetry.totalExperiences} |`,
      `| Accept Rate | ${(telemetry.acceptRate * 100).toFixed(1)}% |`,
      `| Independent Verification Rate | ${(telemetry.verificationRate * 100).toFixed(1)}% |`,
      `| Abstention Rate | ${(telemetry.abstentionRate * 100).toFixed(1)}% |`,
      `| Clarification Rate | ${(telemetry.clarificationRate * 100).toFixed(1)}% |`,
      `| Fallback Usage Rate | ${(telemetry.fallbackRate * 100).toFixed(1)}% |`,
      `| Mean Calibrated Confidence | ${telemetry.avgConfidence.toFixed(4)} |`,
      `| Expected Calibration Error (ECE) | ${telemetry.ece.toFixed(6)} |`,
      `| Brier Score | ${telemetry.brier.toFixed(6)} |`,
      `| Mean Latency | ${telemetry.avgLatencyMs.toFixed(2)} ms |`,
      '',
      '## Module Reliability Stats',
      '',
      '| Module ID | Calls | Successes | Failures | Fallbacks | Avg Latency (ms) |',
      '|---|---:|---:|---:|---:|---:|',
    ];

    for (const [id, st] of Object.entries(stats || {})) {
      lines.push(`| ${id} | ${st.calls || 0} | ${st.successes || 0} | ${st.failures || 0} | ${st.fallbacksUsed || 0} | ${st.avgLatencyMs || 0} |`);
    }

    if (recent.length > 0) {
      lines.push('', '## Recent Verified Experiences (Last 10)', '');
      for (const exp of recent) {
        lines.push(`- **[${exp.verdict}]** \`${exp.strategy}\` (${exp.confidence.toFixed(2)}, ${exp.elapsedMs}ms) — ${exp.query}`);
      }
    }

    return lines.join('\n');
  }

  async clearMemoryForTests() {
    memFallback.experiences = [];
    memFallback.moduleStats = {};
    memFallback.installedModules = [];
  }
}
