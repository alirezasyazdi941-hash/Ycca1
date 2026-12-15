/**
 * لایهٔ کالیبراسیون احتمالاتی رتبه‌بندی و بازخورد برخط (Platt, Isotonic PAVA, Temperature)
 *   - fit(pairs) روی (similarity, accept ∈ {0, 1})
 *   - predict(score) -> calibrated probability in [0, 1]
 *   - eceBrier(pairs) -> { ece, brier, count }
 *   - acceptReject(caseId, accepted, meta) -> تفکیک بر اساس زبان، دامنه و ماژول
 *   - Persistence in "ycca-cog-rag-db" ("calibration_state")
 * @module ycca-embed-calib
 */

import { brierScore, expectedCalibrationError } from './nlc-statistics.js';

const RAG_DB_NAME = 'ycca-cog-rag-db';
const RAG_DB_VERSION = 2;

let memCalibrationStore = null;

function openCalibDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(RAG_DB_NAME, RAG_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('whitening_state')) db.createObjectStore('whitening_state', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('calibration_state')) db.createObjectStore('calibration_state', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('index_meta')) db.createObjectStore('index_meta', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function sigmoid(z) {
  return 1 / (1 + Math.exp(-Math.max(-25, Math.min(25, z))));
}

/**
 * الگوریتم Pool Adjacent Violators (PAVA) برای رگرسیون یکنواخت ایزوتونیک
 */
function fitIsotonicPAVA(pairs) {
  if (!pairs || pairs.length === 0) return [];
  const sorted = [...pairs]
    .map((p) => ({ x: Number(p.score ?? p.similarity ?? 0), y: p.accept ? 1 : 0, w: 1 }))
    .sort((a, b) => a.x - b.x);

  const blocks = [];
  for (const item of sorted) {
    blocks.push({ minX: item.x, maxX: item.x, sumY: item.y, weight: 1, avgY: item.y });
    while (blocks.length >= 2 && blocks[blocks.length - 2].avgY > blocks[blocks.length - 1].avgY) {
      const b = blocks.pop();
      const a = blocks[blocks.length - 1];
      a.maxX = Math.max(a.maxX, b.maxX);
      a.sumY += b.sumY;
      a.weight += b.weight;
      a.avgY = a.sumY / a.weight;
    }
  }
  return blocks.map((b) => ({ maxX: b.maxX, prob: Number(Math.max(0.02, Math.min(0.98, b.avgY)).toFixed(4)) }));
}

export class Calibrator {
  constructor(method = 'platt') {
    this.method = method; // 'platt' | 'isotonic' | 'temperature'
    // Prior calibrated defaults before online feedback arrives
    this.plattA = 3.2;
    this.plattB = -1.1;
    this.temperature = 1.0;
    this.isotonicBins = [];
    this.history = [];
    this.scopePairs = {
      lang: {},
      domain: {},
      module: {},
    };
  }

  fit(pairs, method = this.method) {
    if (!Array.isArray(pairs) || pairs.length === 0) return this.getSummary();
    this.method = method;
    this.history = pairs.map((p, idx) => ({
      caseId: p.caseId || `fb_${idx}`,
      score: Number(p.score ?? p.similarity ?? 0),
      accept: p.accept ? 1 : 0,
      lang: p.lang || 'fa',
      domain: p.domain || 'general',
      module: p.module || 'knowledge.rag',
    }));

    // 1. Platt Scaling (gradient descent on binary cross-entropy)
    let a = 3.0;
    let b = -1.0;
    const lr = 0.25;
    const n = this.history.length;
    for (let ep = 0; ep < 140; ep++) {
      let gA = 0;
      let gB = 0;
      for (const p of this.history) {
        const pred = sigmoid(a * p.score + b);
        const err = pred - p.accept;
        gA += err * p.score;
        gB += err;
      }
      a -= (lr * gA) / n + 1e-4 * a;
      b -= (lr * gB) / n;
    }
    this.plattA = Number(a.toFixed(5));
    this.plattB = Number(b.toFixed(5));

    // 2. Temperature scaling over raw logit log(p/(1-p))
    let temp = 1.0;
    for (let ep = 0; ep < 80; ep++) {
      let gT = 0;
      for (const p of this.history) {
        const clamped = Math.max(0.02, Math.min(0.98, p.score));
        const logit = Math.log(clamped / (1 - clamped));
        const pred = sigmoid(logit / temp);
        gT += (pred - p.accept) * (-logit / (temp * temp));
      }
      temp = Math.max(0.25, Math.min(5.0, temp - (0.15 * gT) / n));
    }
    this.temperature = Number(temp.toFixed(5));

    // 3. Isotonic PAVA bins
    this.isotonicBins = fitIsotonicPAVA(this.history);

    // Rebuild per-scope tracking
    this.scopePairs = { lang: {}, domain: {}, module: {} };
    for (const item of this.history) {
      this._pushScopePair('lang', item.lang, item);
      this._pushScopePair('domain', item.domain, item);
      this._pushScopePair('module', item.module, item);
    }

    return this.getSummary();
  }

  _pushScopePair(scopeKey, valKey, item) {
    if (!valKey) return;
    if (!this.scopePairs[scopeKey][valKey]) this.scopePairs[scopeKey][valKey] = [];
    this.scopePairs[scopeKey][valKey].push(item);
  }

  predict(score, { method = this.method } = {}) {
    const s = Number(score ?? 0);
    if (method === 'isotonic' && this.isotonicBins.length > 0) {
      for (const bin of this.isotonicBins) {
        if (s <= bin.maxX) return bin.prob;
      }
      return this.isotonicBins[this.isotonicBins.length - 1].prob;
    }
    if (method === 'temperature') {
      const clamped = Math.max(0.02, Math.min(0.98, s));
      const logit = Math.log(clamped / (1 - clamped));
      return Number(sigmoid(logit / Math.max(0.25, this.temperature)).toFixed(4));
    }
    return Number(sigmoid(this.plattA * s + this.plattB).toFixed(4));
  }

  eceBrier(pairs = this.history) {
    if (!Array.isArray(pairs) || pairs.length === 0) {
      return { ece: 0, brier: 0, count: 0 };
    }
    const confidences = pairs.map((p) => {
      if (typeof p.predicted === 'number') return p.predicted;
      return this.predict(p.score ?? p.similarity ?? 0);
    });
    const flags = pairs.map((p) => (p.accept ? 1 : 0));
    return {
      ece: expectedCalibrationError(confidences, flags, 10),
      brier: brierScore(confidences, flags),
      count: pairs.length,
    };
  }

  /**
   * ثبت بازخورد کاربر (قبول/رد) و بازکالیبره‌سازی برخط
   */
  acceptReject(caseId, accepted, meta = {}) {
    const entry = {
      caseId: String(caseId || `case_${Date.now()}`),
      score: Number(meta.score ?? meta.similarity ?? (accepted ? 0.8 : 0.3)),
      accept: accepted ? 1 : 0,
      lang: meta.lang || 'fa',
      domain: meta.domain || 'general',
      module: meta.module || 'knowledge.rag',
      timestamp: new Date().toISOString(),
    };
    this.history.push(entry);
    if (this.history.length > 500) this.history.shift();
    this.fit(this.history, this.method);
    return this.getSummary();
  }

  getSummary() {
    const overall = this.eceBrier(this.history);
    const byLang = {};
    const byDomain = {};
    const byModule = {};
    for (const [k, arr] of Object.entries(this.scopePairs.lang)) byLang[k] = this.eceBrier(arr);
    for (const [k, arr] of Object.entries(this.scopePairs.domain)) byDomain[k] = this.eceBrier(arr);
    for (const [k, arr] of Object.entries(this.scopePairs.module)) byModule[k] = this.eceBrier(arr);

    return {
      method: this.method,
      platt: { a: this.plattA, b: this.plattB },
      temperature: this.temperature,
      overall,
      byLang,
      byDomain,
      byModule,
    };
  }

  async persist() {
    const record = {
      id: 'active_calibrator',
      method: this.method,
      plattA: this.plattA,
      plattB: this.plattB,
      temperature: this.temperature,
      isotonicBins: this.isotonicBins,
      history: this.history.slice(-300),
      updatedAt: new Date().toISOString(),
    };
    memCalibrationStore = record;
    const db = await openCalibDB();
    if (!db) return true;
    await new Promise((resolve, reject) => {
      const tx = db.transaction('calibration_state', 'readwrite');
      tx.objectStore('calibration_state').put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  }

  async restore() {
    const db = await openCalibDB();
    let rec = null;
    if (!db) rec = memCalibrationStore;
    else {
      rec = await new Promise((resolve, reject) => {
        const tx = db.transaction('calibration_state', 'readonly');
        const req = tx.objectStore('calibration_state').get('active_calibrator');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    }
    if (!rec) return false;
    this.method = rec.method || 'platt';
    if (Array.isArray(rec.history) && rec.history.length > 0) {
      this.fit(rec.history, this.method);
    } else {
      this.plattA = rec.plattA ?? this.plattA;
      this.plattB = rec.plattB ?? this.plattB;
      this.temperature = rec.temperature ?? this.temperature;
      this.isotonicBins = rec.isotonicBins || [];
    }
    return true;
  }
}
