/**
 * Stage 7: Structured Working & Long-Term Experience Memory + NLC Continual Hooks.
 *
 * Uses local IndexedDB ("ycca-cog-memory-db") with Node.js in-memory fallback.
 * Strictly offline / privacy-preserving. Never fabricates or leaks eval splits.
 * @module ycca-cog-memory
 */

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
      strategy: String(entry.strategy || 'knowledge_retrieval'),
      verdict: String(entry.verdict || 'abstain'),
      confidence: Number(entry.confidence ?? 0),
      answer: String(entry.answer || ''),
      elapsedMs: Number(entry.elapsedMs ?? 0),
      success: Boolean(entry.success),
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

  async clearMemoryForTests() {
    memFallback.experiences = [];
    memFallback.moduleStats = {};
    memFallback.installedModules = [];
  }
}
