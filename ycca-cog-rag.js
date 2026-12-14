/**
 * Stage 12: Local Multi-Format RAG Indexer & Knowledge Store (OPFS + IndexedDB)
 *
 * Features:
 * - Parses local JSON, JSONL, CSV, Markdown, and TXT corpora (zero external fetch)
 * - Semantic/paragraph chunking with provenance metadata
 * - Anti-leakage split guard (excludes validation / val / test / ood splits)
 * - Hybrid BM25 + optional NLC embedding cosine similarity
 * - Persistence in IndexedDB ("ycca-cog-rag-db") + OPFS mirror when available
 * @module ycca-cog-rag
 */

const RAG_DB_NAME = 'ycca-cog-rag-db';
const RAG_DB_VERSION = 1;
const FORBIDDEN_EVAL_SPLITS = new Set(['validation', 'val', 'test', 'ood']);

const memoryRagChunks = [];

function normalizeText(s) {
  return String(s || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\u200c/g, ' ')
    .toLowerCase()
    .trim();
}

const STOP_WORDS = new Set([
  'چیست', 'است', 'هست', 'هستند', 'را', 'در', 'به', 'از', 'با', 'که', 'یک', 'این', 'آن', 'و', 'یا', 'برای', 'می', 'شد', 'شود',
  'what', 'is', 'are', 'the', 'and', 'or', 'of', 'to', 'in', 'a', 'an', 'for', 'how', 'why', 'between',
]);

export function tokenizeRagText(s) {
  return normalizeText(s)
    .split(/[\s،,.;:!?؟()«»"'/\\|\-_]+/u)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function cosineSim(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d > 0 ? dot / d : 0;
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
      if (!db.objectStoreNames.contains('chunks')) {
        db.createObjectStore('chunks', { keyPath: 'id' });
      }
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
 * Paragraph / semantic chunker for Markdown, TXT, or long JSON strings.
 */
export function chunkDocument(doc, { maxChunkChars = 420 } = {}) {
  const raw = String(doc?.text || '').trim();
  if (!raw) return [];
  const split = String(doc.split || 'train').toLowerCase();
  const paragraphs = raw.split(/\n{2,}|(?=#{1,3}\s)/u).map((p) => p.trim()).filter(Boolean);
  const out = [];
  let seq = 0;

  for (const para of paragraphs) {
    if (para.length <= maxChunkChars) {
      seq += 1;
      out.push({
        id: `${doc.id || 'doc'}:ch${seq}`,
        source: doc.source || doc.id || 'local-corpus',
        title: doc.title || 'Local Document',
        text: para,
        tags: Array.isArray(doc.tags) ? doc.tags : [],
        split,
      });
    } else {
      const sentences = para.split(/(?<=[.!؟?])\s+/u);
      let buf = '';
      for (const s of sentences) {
        if ((buf + ' ' + s).trim().length > maxChunkChars && buf) {
          seq += 1;
          out.push({
            id: `${doc.id || 'doc'}:ch${seq}`,
            source: doc.source || doc.id || 'local-corpus',
            title: doc.title || 'Local Document',
            text: buf.trim(),
            tags: Array.isArray(doc.tags) ? doc.tags : [],
            split,
          });
          buf = s;
        } else {
          buf = (buf + ' ' + s).trim();
        }
      }
      if (buf.trim()) {
        seq += 1;
        out.push({
          id: `${doc.id || 'doc'}:ch${seq}`,
          source: doc.source || doc.id || 'local-corpus',
          title: doc.title || 'Local Document',
          text: buf.trim(),
          tags: Array.isArray(doc.tags) ? doc.tags : [],
          split,
        });
      }
    }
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
    // MD / TXT
    pushIfAllowed({ id: filename, source: filename, title: filename, text, split: 'corpus' });
  }

  const chunks = docs.flatMap((d) => chunkDocument(d));
  return { chunks, skippedEvalLeakage };
}

export class LocalKnowledgeIndex {
  constructor(initialDocs = []) {
    this.chunks = [];
    this.skippedEvalLeakage = 0;
    this.df = new Map();
    this.avgLen = 1;
    this.nlcAdapter = null;
    this._chunkVectors = new Map();
    if (initialDocs.length) {
      this.addDocuments(initialDocs, { antiLeakage: true });
    }
  }

  setNlcAdapter(adapter) {
    this.nlcAdapter = adapter || null;
  }

  addDocuments(docs, { antiLeakage = true } = {}) {
    const existingIds = new Set(this.chunks.map((c) => c.id));
    let added = 0;
    for (const d of docs) {
      const sp = String(d.split || 'corpus').toLowerCase();
      if (antiLeakage && FORBIDDEN_EVAL_SPLITS.has(sp)) {
        this.skippedEvalLeakage += 1;
        continue;
      }
      const chunks = chunkDocument(d);
      for (const ch of chunks) {
        if (!existingIds.has(ch.id)) {
          existingIds.add(ch.id);
          const hayTokens = tokenizeRagText(`${ch.title || ''} ${ch.text} ${(ch.tags || []).join(' ')}`);
          const tf = new Map();
          for (const t of hayTokens) tf.set(t, (tf.get(t) || 0) + 1);
          this.chunks.push({ ...ch, _tokens: hayTokens, _tf: tf, _len: hayTokens.length || 1 });
          added += 1;
        }
      }
    }
    this._rebuildStats();
    return added;
  }

  ingestRawText(rawText, filename, { antiLeakage = true } = {}) {
    const { chunks, skippedEvalLeakage } = parseLocalCorpusText(rawText, filename, { antiLeakage });
    this.skippedEvalLeakage += skippedEvalLeakage;
    const existingIds = new Set(this.chunks.map((c) => c.id));
    let added = 0;
    for (const ch of chunks) {
      if (!existingIds.has(ch.id)) {
        existingIds.add(ch.id);
        const hayTokens = tokenizeRagText(`${ch.title || ''} ${ch.text} ${(ch.tags || []).join(' ')}`);
        const tf = new Map();
        for (const t of hayTokens) tf.set(t, (tf.get(t) || 0) + 1);
        this.chunks.push({ ...ch, _tokens: hayTokens, _tf: tf, _len: hayTokens.length || 1 });
        added += 1;
      }
    }
    this._rebuildStats();
    return { added, skippedEvalLeakage, totalChunks: this.chunks.length };
  }

  _rebuildStats() {
    this.df = new Map();
    let totalLen = 0;
    for (const ch of this.chunks) {
      totalLen += ch._len;
      for (const t of new Set(ch._tokens)) {
        this.df.set(t, (this.df.get(t) || 0) + 1);
      }
    }
    this.avgLen = this.chunks.length ? totalLen / this.chunks.length : 1;
  }

  getStats() {
    return {
      totalChunks: this.chunks.length,
      skippedEvalLeakage: this.skippedEvalLeakage,
      uniqueTerms: this.df.size,
      hybridNlcActive: Boolean(this.nlcAdapter?.getStatus?.().loaded),
    };
  }

  async persistToStorage() {
    const serializable = this.chunks.map(({ _tokens, _tf, _len, ...rest }) => rest);
    const db = await openRagDB();
    if (!db) {
      memoryRagChunks.length = 0;
      memoryRagChunks.push(...serializable);
    } else {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('chunks', 'readwrite');
        const store = tx.objectStore('chunks');
        for (const item of serializable.slice(0, 400)) store.put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
    await mirrorChunksToOPFS(serializable.slice(0, 400));
    return { persisted: serializable.length };
  }

  search(query, { topK = 4, minScore = 0.42 } = {}) {
    const qTokens = tokenizeRagText(query);
    if (qTokens.length === 0 || this.chunks.length === 0) {
      return { hits: [], queryTokens: qTokens, corpusSize: this.chunks.length, coverage: 0 };
    }

    let qVec = null;
    if (this.nlcAdapter?.getStatus?.().loaded) {
      try {
        qVec = this.nlcAdapter.embed(query);
      } catch {
        qVec = null;
      }
    }

    const N = this.chunks.length;
    const k1 = 1.2;
    const b = 0.75;

    const scored = [];
    for (const ch of this.chunks) {
      let bm25 = 0;
      let overlap = 0;
      for (const qt of qTokens) {
        const f = ch._tf.get(qt) || 0;
        if (f > 0) overlap += 1;
        const nq = this.df.get(qt) || 0;
        const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
        bm25 += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * ch._len) / this.avgLen)));
      }
      if (overlap === 0) continue;

      const tokenCoverage = overlap / qTokens.length;
      let semScore = 0;
      if (qVec) {
        let cVec = this._chunkVectors.get(ch.id);
        if (!cVec) {
          try {
            cVec = this.nlcAdapter.embed(ch.text);
            if (cVec) this._chunkVectors.set(ch.id, cVec);
          } catch {
            cVec = null;
          }
        }
        if (cVec) semScore = Math.max(0, cosineSim(qVec, cVec)) * 0.6;
      }

      const score = Number((bm25 * 0.6 + tokenCoverage * 1.45 + semScore).toFixed(4));
      if (score >= minScore) {
        scored.push({
          doc: ch,
          score,
          tokenCoverage: Number(tokenCoverage.toFixed(3)),
          semScore: Number(semScore.toFixed(3)),
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const hits = scored.slice(0, topK);
    const maxCov = hits.length ? Math.max(...hits.map((h) => h.tokenCoverage)) : 0;

    return {
      hits,
      queryTokens: qTokens,
      corpusSize: this.chunks.length,
      coverage: maxCov,
    };
  }
}
