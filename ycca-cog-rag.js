/**
 * Stage 12+: Local Multi-Format RAG Indexer & Embedding-Powered Knowledge Store
 *
 * Features:
 * - Parses local JSON, JSONL, CSV, Markdown, TXT corpora (zero external fetch)
 * - Semantic chunking with sentence change-point detection (cos(s_i, s_{i+1}) < μ - α·σ)
 * - Multi-vector K=8 token-centroid late interaction (MaxSim)
 * - Hierarchical RAPTOR-lite summaries (chunk -> document cluster summary -> coarse-to-fine routing)
 * - Powered by EmbeddingCortex + HybridRetriever (BM25F + char n-gram + Dense + RRF + MMR + CSLS + Graph PPR + Calibrator)
 * - Strict anti-leakage split guard (excludes validation / val / test / ood at ingest AND search)
 * - Persistence in IndexedDB ("ycca-cog-rag-db") + OPFS mirror ("ycca-rag-chunks.json")
 * @module ycca-cog-rag
 */

import { EmbeddingCortex } from './ycca-embed-core.js';
import { randomProjectionTFIDF, tokenizeEmbedText } from './ycca-embed-fallback.js';
import { cosine } from './ycca-embed-meta.js';

const RAG_DB_NAME = 'ycca-cog-rag-db';
const RAG_DB_VERSION = 2;
const FORBIDDEN_EVAL_SPLITS = new Set(['validation', 'val', 'test', 'ood']);

const memoryRagChunks = [];

function normalizeText(s) {
  return String(s || '')
    .replace(/\u064a/g, '\u06cc')
    .replace(/\u0649/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .replace(/\u0629/g, '\u0647')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\u200c/g, ' ')
    .toLowerCase()
    .trim();
}

export function tokenizeRagText(s) {
  return tokenizeEmbedText(normalizeText(s), { removeStopWords: true });
}

function openRagDB() {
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
      if (!db.objectStoreNames.contains('raptor_summaries')) db.createObjectStore('raptor_summaries', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function mirrorChunksToOPFS(chunks) {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return false;
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle('ycca-rag-chunks.json', { create: true });
    if (typeof handle.createWritable !== 'function') return false;
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(chunks));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * تقطیع معنایی (Semantic Chunking) با تشخیص نقطهٔ تغییر موضوع بین جملات:
 * cos(s_i, s_{i+1}) < μ - α·σ (α = 0.85) و سقف طول تکه
 */
export function chunkDocument(doc, { maxChunkChars = 420, alpha = 0.85, sentenceEmbedFn = null } = {}) {
  const raw = String(doc?.text || '').trim();
  if (!raw) return [];
  const split = String(doc.split || 'train').toLowerCase();
  const paragraphs = raw.split(/\n{2,}|(?=#{1,3}\s)/u).map((p) => p.trim()).filter(Boolean);
  const out = [];
  let seq = 0;

  const embedSentence =
    typeof sentenceEmbedFn === 'function'
      ? sentenceEmbedFn
      : (s) => randomProjectionTFIDF(s, { dim: 96 });

  const makeChunkObj = (textVal) => {
    seq += 1;
    return {
      id: `${doc.id || 'doc'}:ch${seq}`,
      source: doc.source || doc.id || 'local-corpus',
      title: doc.title || 'Local Document',
      text: textVal.trim(),
      tags: Array.isArray(doc.tags) ? doc.tags : [],
      split,
      docId: doc.id || 'doc',
    };
  };

  for (const para of paragraphs) {
    const sentences = para.split(/(?<=[.!؟?\n])\s+/u).map((s) => s.trim()).filter(Boolean);
    if (para.length <= maxChunkChars && sentences.length <= 2) {
      out.push(makeChunkObj(para));
      continue;
    }

    if (sentences.length <= 1) {
      // Single long string split cleanly by characters/words
      let buf = '';
      for (const word of para.split(/\s+/)) {
        if ((buf + ' ' + word).trim().length > maxChunkChars && buf) {
          out.push(makeChunkObj(buf));
          buf = word;
        } else {
          buf = (buf + ' ' + word).trim();
        }
      }
      if (buf) out.push(makeChunkObj(buf));
      continue;
    }

    // Compute adjacent sentence cosine similarity to detect topic change points
    const sVecs = sentences.map((s) => embedSentence(s));
    const adjSims = [];
    for (let i = 0; i < sentences.length - 1; i++) {
      adjSims.push(cosine(sVecs[i], sVecs[i + 1]));
    }
    const mu = adjSims.reduce((a, b) => a + b, 0) / Math.max(1, adjSims.length);
    const variance = adjSims.reduce((a, b) => a + (b - mu) * (b - mu), 0) / Math.max(1, adjSims.length);
    const sigma = Math.sqrt(variance);
    const threshold = mu - alpha * sigma;

    let buf = sentences[0];
    for (let i = 1; i < sentences.length; i++) {
      const sim = adjSims[i - 1];
      const nextLen = (buf + ' ' + sentences[i]).length;
      const isChangePoint = sim < threshold && buf.length >= Math.min(110, maxChunkChars * 0.35);
      if ((nextLen > maxChunkChars || isChangePoint) && buf) {
        out.push(makeChunkObj(buf));
        buf = sentences[i];
      } else {
        buf = `${buf} ${sentences[i]}`.trim();
      }
    }
    if (buf) out.push(makeChunkObj(buf));
  }

  return out;
}

/**
 * Parse local JSON / JSONL / CSV / MD / TXT text into normalized document chunks.
 */
export function parseLocalCorpusText(rawText, filename = 'corpus.txt', { antiLeakage = true } = {}) {
  const text = String(rawText || '').trim();
  if (!text) return { chunks: [], skippedEvalLeakage: 0 };
  const ext = filename.toLowerCase().split('.').pop();
  const docs = [];
  let skippedEvalLeakage = 0;

  const pushIfAllowed = (doc) => {
    const sp = String(doc.split || 'train').toLowerCase();
    if (antiLeakage && FORBIDDEN_EVAL_SPLITS.has(sp)) {
      skippedEvalLeakage += 1;
      return;
    }
    docs.push(doc);
  };

  if (ext === 'json') {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed.knowledge)) {
      parsed.knowledge.forEach((line, i) => {
        if (typeof line === 'string' && line.trim()) {
          pushIfAllowed({ id: `${filename}#k${i + 1}`, source: `${filename}#k${i + 1}`, title: filename, text: line.trim(), split: 'corpus' });
        }
      });
    } else if (Array.isArray(parsed.examples)) {
      const rootSplit = parsed.split || 'train';
      parsed.examples.forEach((ex, i) => {
        const sp = ex.split || rootSplit;
        pushIfAllowed({
          id: `${filename}#${ex.id || i + 1}`,
          source: `${filename}#${ex.id || i + 1}`,
          title: ex.category || filename,
          text: ex.target ? `${ex.input} → ${ex.target}` : String(ex.input || ''),
          tags: ex.concepts || [],
          split: sp,
        });
      });
    } else if (Array.isArray(parsed)) {
      parsed.forEach((item, i) => {
        pushIfAllowed({
          id: `${filename}#${item?.id || i + 1}`,
          source: item?.source || `${filename}#${i + 1}`,
          title: item?.title || filename,
          text: typeof item === 'string' ? item : String(item?.text || item?.input || ''),
          tags: item?.tags || [],
          split: item?.split || 'corpus',
        });
      });
    }
  } else if (ext === 'jsonl') {
    text.split(/\r?\n/).forEach((line, i) => {
      const s = line.trim();
      if (!s) return;
      try {
        const obj = JSON.parse(s);
        pushIfAllowed({
          id: `${filename}#${obj.id || i + 1}`,
          source: `${filename}#${obj.id || i + 1}`,
          title: obj.category || obj.task || filename,
          text: obj.target ? `${obj.input} → ${obj.target}` : String(obj.input || obj.text || ''),
          tags: obj.concepts || [],
          split: obj.split || 'train',
        });
      } catch {
        // skip malformed line
      }
    });
  } else if (ext === 'csv') {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const header = (lines[0] || '').split(',').map((h) => h.trim().toLowerCase());
    const textCol = Math.max(0, header.findIndex((h) => ['text', 'input', 'content', 'prompt'].includes(h)));
    const splitCol = header.indexOf('split');
    lines.slice(1).forEach((line, i) => {
      const cols = line.split(',');
      const sp = splitCol >= 0 ? (cols[splitCol] || 'train').trim() : 'corpus';
      const val = (cols[textCol] || '').replace(/^"|"$/g, '').trim();
      if (val) {
        pushIfAllowed({ id: `${filename}#r${i + 1}`, source: `${filename}#r${i + 1}`, title: filename, text: val, split: sp });
      }
    });
  } else {
    pushIfAllowed({ id: filename, source: filename, title: filename, text, split: 'corpus' });
  }

  const chunks = docs.flatMap((d) => chunkDocument(d));
  return { chunks, skippedEvalLeakage };
}

/**
 * استخراج تا K=8 مرکزبردار توکن/جمله برای تعامل دیرهنگام چندبرداری (Multi-Vector MaxSim)
 */
function buildChunkMultiVectors(ch, cortex, maxK = 8) {
  const nlc = cortex.nlcAdapter;
  let tokenVecs = null;
  if (nlc?.getStatus?.().loaded && typeof nlc.encodeTokens === 'function') {
    const res = nlc.encodeTokens(`${ch.title || ''} ${ch.text || ''}`);
    if (res?.vectors?.length) tokenVecs = res.vectors;
  }
  if (!tokenVecs || tokenVecs.length === 0) {
    const segs = String(ch.text || '')
      .split(/[.!؟?،؛\n]+/u)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3);
    const words = tokenizeEmbedText(ch.text || '', { removeStopWords: true });
    const units = segs.length >= 2 ? segs : words.slice(0, maxK);
    if (units.length === 0) return [cortex.embed(ch.text || '').vec];
    return units.slice(0, maxK).map((u) => cortex.embed(u).vec);
  }
  if (tokenVecs.length <= maxK) return tokenVecs;
  // Uniform segment centroid pooling down to K=8
  const centroids = [];
  const step = tokenVecs.length / maxK;
  const d = tokenVecs[0].length;
  for (let k = 0; k < maxK; k++) {
    const start = Math.floor(k * step);
    const end = Math.max(start + 1, Math.floor((k + 1) * step));
    const acc = new Float32Array(d);
    for (let i = start; i < end; i++) {
      for (let j = 0; j < d; j++) acc[j] += tokenVecs[i][j];
    }
    let norm = 0;
    for (let j = 0; j < d; j++) norm += acc[j] * acc[j];
    norm = Math.sqrt(norm) || 1;
    for (let j = 0; j < d; j++) acc[j] /= norm;
    centroids.push(acc);
  }
  return centroids;
}

function lateInteractionMaxSim(queryUnitVecs, docUnitVecs) {
  if (!queryUnitVecs?.length || !docUnitVecs?.length) return 0;
  let total = 0;
  for (const qv of queryUnitVecs) {
    let best = -1;
    for (const dv of docUnitVecs) {
      if (qv.length !== dv.length) continue;
      const c = cosine(qv, dv);
      if (c > best) best = c;
    }
    if (best > -1) total += best;
  }
  return Number((total / queryUnitVecs.length).toFixed(4));
}

export class LocalKnowledgeIndex {
  constructor(initialDocs = [], options = {}) {
    this.cortex = options.embeddingCortex || new EmbeddingCortex({ nlcAdapter: options.nlcAdapter || null });
    this.skippedEvalLeakage = 0;
    this.nlcAdapter = options.nlcAdapter || null;
    this.raptorClusters = new Map(); // docId/domain -> { summary, chunkIds, vec }
    this._multiVecCache = new Map();

    if (initialDocs.length) {
      this.addDocuments(initialDocs, { antiLeakage: true });
    }
  }

  get chunks() {
    return this.cortex.chunks;
  }

  get df() {
    return this.cortex.df;
  }

  get avgLen() {
    return this.cortex.avgLen;
  }

  setNlcAdapter(adapter) {
    this.nlcAdapter = adapter || null;
    this.cortex.setNlcAdapter(this.nlcAdapter);
    this._multiVecCache.clear();
    this._rebuildRaptorSummaries();
  }

  addDocuments(docs, { antiLeakage = true } = {}) {
    const allowedChunks = [];
    for (const d of docs) {
      const sp = String(d.split || 'corpus').toLowerCase();
      if (antiLeakage && FORBIDDEN_EVAL_SPLITS.has(sp)) {
        this.skippedEvalLeakage += 1;
        continue;
      }
      const chunks = chunkDocument(d);
      for (const ch of chunks) allowedChunks.push(ch);
    }
    const added = this.cortex.registerChunks(allowedChunks, { antiLeakage });
    if (added > 0) this._rebuildRaptorSummaries();
    return added;
  }

  ingestRawText(rawText, filename, { antiLeakage = true } = {}) {
    const { chunks, skippedEvalLeakage } = parseLocalCorpusText(rawText, filename, { antiLeakage });
    this.skippedEvalLeakage += skippedEvalLeakage;
    const added = this.cortex.registerChunks(chunks, { antiLeakage });
    if (added > 0) this._rebuildRaptorSummaries();
    return { added, skippedEvalLeakage, totalChunks: this.chunks.length };
  }

  /**
   * سلسله‌مراتب RAPTOR-lite: ساخت خلاصه‌های خوشه‌ای سند و نمایه‌سازی سطح میانی
   */
  _rebuildRaptorSummaries() {
    this.raptorClusters.clear();
    const byDoc = new Map();
    for (const ch of this.chunks) {
      const key = ch.docId || String(ch.source || ch.id).split('#')[0];
      if (!byDoc.has(key)) byDoc.set(key, []);
      byDoc.get(key).push(ch);
    }
    for (const [docKey, group] of byDoc.entries()) {
      const summaryText = group
        .slice(0, 3)
        .map((c) => `${c.title || ''}: ${c.text.slice(0, 140)}`)
        .join(' | ');
      const emb = this.cortex.embed(summaryText);
      this.raptorClusters.set(docKey, {
        id: docKey,
        summary: summaryText,
        chunkIds: group.map((c) => c.id),
        vec: emb.vec,
      });
    }
  }

  getStats() {
    return {
      totalChunks: this.chunks.length,
      skippedEvalLeakage: this.skippedEvalLeakage,
      uniqueTerms: this.df.size,
      raptorClusters: this.raptorClusters.size,
      hybridNlcActive: Boolean(this.nlcAdapter?.getStatus?.().loaded),
      embeddingMethod: this.cortex._activeMethodTag(),
      indexType: this.cortex.index.type,
    };
  }

  async persistToStorage() {
    const serializable = this.chunks.map(({ _tokens, _tf, _tfTitle, _tfTags, _tfSource, _len, _charVec, _simHash, _embeddedVersion, ...rest }) => rest);
    const db = await openRagDB();
    if (!db) {
      memoryRagChunks.length = 0;
      memoryRagChunks.push(...serializable);
    } else {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('chunks', 'readwrite');
        const store = tx.objectStore('chunks');
        for (const item of serializable.slice(0, 600)) store.put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    await mirrorChunksToOPFS(serializable.slice(0, 600));
    await this.cortex.index.persistToOPFS();
    await this.cortex.calibrator.persist();
    return { persisted: serializable.length };
  }

  async loadFromStorage() {
    await this.cortex.loadIndex();
    const db = await openRagDB();
    if (!db) return { loadedChunks: 0 };
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction('chunks', 'readonly');
      const req = tx.objectStore('chunks').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    if (rows.length > 0) {
      this.cortex.registerChunks(rows, { antiLeakage: true });
      this._rebuildRaptorSummaries();
    }
    return { loadedChunks: rows.length };
  }

  /**
   * جستجوی چندکانالهٔ کامل + RAPTOR coarse-to-fine + Multi-Vector MaxSim + محافظ ضدتخیل (Anti-Gibberish)
   */
  search(query, opts = {}) {
    const topK = Number(opts.topK ?? 4);
    const minScore = Number(opts.minScore ?? 0.2);
    const qTokens = tokenizeRagText(query);

    if (qTokens.length === 0 || this.chunks.length === 0) {
      return {
        hits: [],
        queryTokens: qTokens,
        corpusSize: this.chunks.length,
        coverage: 0,
        trace: { mode: opts.mode || 'cascade_ppr', totalChunks: this.chunks.length },
      };
    }

    const res = this.cortex.search(query, {
      topK: Math.max(topK, 6),
      mode: opts.mode || 'cascade_ppr',
      useHyDE: opts.useHyDE ?? false,
      usePRF: opts.usePRF ?? true,
    });

    // Multi-vector MaxSim & RAPTOR cluster boost on top candidates
    const qUnits = qTokens.slice(0, 6).map((t) => this.cortex.embed(t).vec);
    const qFullVec = res.qVec || this.cortex.embed(query).vec;

    const topRaptorDocs = new Set();
    if (this.raptorClusters.size > 0 && qFullVec) {
      const clusterScores = Array.from(this.raptorClusters.values())
        .map((c) => ({ id: c.id, sim: cosine(qFullVec, c.vec) }))
        .sort((a, b) => b.sim - a.sim)
        .slice(0, 3);
      for (const cs of clusterScores) {
        if (cs.sim > 0.15) topRaptorDocs.add(cs.id);
      }
    }

    const enhancedHits = [];
    for (const h of res.hits || []) {
      const ch = h.doc;
      if (!ch || FORBIDDEN_EVAL_SPLITS.has(String(ch.split || 'corpus').toLowerCase())) continue;

      // Guard against fabricated hits on completely unrelated gibberish (no lexical overlap & low dense cosine)
      const hasLexical = (h.tokenCoverage || 0) > 0 || h.bm25Rank !== null;
      const strongSemantic = (h.rawCosine || 0) >= 0.36;
      if (!hasLexical && !strongSemantic) continue;

      let mv = this._multiVecCache.get(ch.id);
      if (!mv) {
        mv = buildChunkMultiVectors(ch, this.cortex, 8);
        this._multiVecCache.set(ch.id, mv);
      }
      const maxSimScore = lateInteractionMaxSim(qUnits, mv);
      const docKey = ch.docId || String(ch.source || ch.id).split('#')[0];
      const raptorBoost = topRaptorDocs.has(docKey) ? 0.04 : 0;

      const combinedScore = Number(
        (h.score * 0.78 + Math.max(0, maxSimScore) * 0.22 + raptorBoost + (h.tokenCoverage || 0) * 0.35).toFixed(4)
      );
      if (combinedScore < minScore && !hasLexical) continue;

      enhancedHits.push({
        ...h,
        score: combinedScore,
        semScore: Number((Math.max(0, h.rawCosine || 0) * 0.7 + Math.max(0, maxSimScore) * 0.3).toFixed(4)),
        maxSimScore,
        raptorMatched: raptorBoost > 0,
      });
    }

    enhancedHits.sort((a, b) => b.score - a.score);
    const hits = enhancedHits.slice(0, topK);
    const maxCov = hits.length ? Math.max(...hits.map((h) => h.tokenCoverage || 0)) : 0;

    return {
      hits,
      queryTokens: qTokens,
      corpusSize: this.chunks.length,
      coverage: maxCov,
      trace: res.trace,
      distributionShift: res.distributionShift,
      selfFilter: res.selfFilter,
    };
  }
}
