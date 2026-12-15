/**
 * بازیاب هیبرید چندکاناله (HybridRetriever Cascade)
 *   1. Self-query metadata filtering & Anti-leakage guard (هرگز val/test/ood برنمی‌گرداند)
 *   2. کانال‌ها: BM25F (title/heading/body/tags/source) + Char n-gram (3/4-gram) + Dense (NLC/Fallback) + Graph PPR
 *   3. PRF / RM3 بسط کوئری و HyDE-lite بدون نیاز به LLM خارجی
 *   4. Cascade: Top-50 هر کانال -> تلفیق RRF (1/(60+rank)) -> MMR (λ=0.7) -> CSLS (k=10) -> کالیبراسیون
 * @module ycca-embed-hybrid
 */

import { charNgramEmbed, tokenizeEmbedText } from './ycca-embed-fallback.js';
import { blendFlatAndPpr, ppr } from './ycca-embed-graph.js';
import { cosine } from './ycca-embed-meta.js';

const FORBIDDEN_EVAL_SPLITS = new Set(['validation', 'val', 'test', 'ood']);

/**
 * استخراج فیلترهای متادیتا از متن کوئری به‌صورت خودکار (زبان، دامنه، نوع سند)
 */
export function extractSelfQueryFilter(query) {
  const q = String(query || '').toLowerCase();
  const faChars = (q.match(/[\u0600-\u06FF]/g) || []).length;
  const enChars = (q.match(/[a-z]/g) || []).length;
  const lang = faChars > 0 && enChars > 0 ? 'mixed' : faChars > 0 ? 'fa' : 'en';

  const domains = [];
  if (/(فیزیک|نیوتن|انرژی|شتاب|physics|force|kinetic)/u.test(q)) domains.push('physics');
  if (/(نجوم|فضا|سرعت گریز|مدار|خورشید|astronomy|orbit)/u.test(q)) domains.push('astronomy');
  if (/(اثبات|حقیقت|گودل|منطق|proof|truth|logic|soundness)/u.test(q)) domains.push('logic_epistemology');
  if (/(الگوریتم|کد|پیچیدگی|باینری|algorithm|coding|binary)/u.test(q)) domains.push('coding');

  const docType = /\.(json|jsonl|csv|md|txt)\b/i.exec(q)?.[1] || null;
  return { lang, domains, docType };
}

export class HybridRetriever {
  constructor(cortex) {
    this.cortex = cortex;
    this._cslsRT = new Map(); // cached average top-k target/doc neighbor similarity r_S(y)
  }

  clearCslsCache() {
    this._cslsRT.clear();
  }

  /**
   * محاسبهٔ BM25F وزن‌دار روی فیلدهای عنوان، سرتیتر، تگ، منبع و متن بدنه
   */
  scoreBM25F(queryTokens, docStats, { fieldWeights = { title: 2.6, tags: 1.9, source: 1.2, body: 1.0 } } = {}) {
    const { chunks, df, avgLen } = docStats;
    const N = Math.max(1, chunks.length);
    const k1 = 1.2;
    const b = 0.75;
    const hits = [];

    for (const ch of chunks) {
      if (FORBIDDEN_EVAL_SPLITS.has(String(ch.split || 'corpus').toLowerCase())) continue;
      let score = 0;
      let overlap = 0;
      for (const qt of queryTokens) {
        const tfBody = ch._tf?.get(qt) || 0;
        const tfTitle = ch._tfTitle?.get(qt) || 0;
        const tfTags = ch._tfTags?.get(qt) || 0;
        const tfSource = ch._tfSource?.get(qt) || 0;

        const weightedTf =
          tfTitle * fieldWeights.title +
          tfTags * fieldWeights.tags +
          tfSource * fieldWeights.source +
          tfBody * fieldWeights.body;

        if (weightedTf <= 0) continue;
        overlap += 1;
        const nq = df.get(qt) || 0;
        const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
        score += idf * ((weightedTf * (k1 + 1)) / (weightedTf + k1 * (1 - b + (b * ch._len) / avgLen)));
      }
      if (overlap > 0) {
        const coverage = overlap / Math.max(1, queryTokens.length);
        hits.push({ id: ch.id, score: Number((score * 0.65 + coverage * 1.4).toFixed(4)), coverage });
      }
    }
    hits.sort((a, b) => b.score - a.score);
    return hits;
  }

  /**
   * کانال شباهت n-gram کاراکتری (۳-گرم و ۴-گرم)
   */
  scoreCharNgram(query, allowedChunks, topK = 50) {
    const qVec = charNgramEmbed(query, {
      charIdfMap: this.cortex.charDf,
      numDocs: Math.max(1, this.cortex.chunks.length),
    });
    const hits = [];
    for (const ch of allowedChunks) {
      if (!ch._charVec) {
        ch._charVec = charNgramEmbed(`${ch.title || ''} ${ch.text}`, {
          charIdfMap: this.cortex.charDf,
          numDocs: Math.max(1, this.cortex.chunks.length),
        });
      }
      const s = cosine(qVec, ch._charVec);
      if (s > 0.04) hits.push({ id: ch.id, score: Number(s.toFixed(4)) });
    }
    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, topK);
  }

  /**
   * تلفیق رتبهٔ متقابل (Reciprocal Rank Fusion: score = Σ 1/(60 + rank))
   */
  fuseRRF(channelLists, k = 60) {
    const scores = new Map();
    const rankMeta = new Map();
    for (const { name, hits } of channelLists) {
      for (let r = 0; r < hits.length; r++) {
        const id = hits[r].id;
        const rank = r + 1;
        scores.set(id, (scores.get(id) || 0) + 1 / (k + rank));
        if (!rankMeta.has(id)) rankMeta.set(id, {});
        rankMeta.get(id)[name] = { rank, rawScore: hits[r].score };
      }
    }
    return Array.from(scores.entries())
      .map(([id, rrfScore]) => ({
        id,
        score: Number(rrfScore.toFixed(5)),
        rrfScore: Number(rrfScore.toFixed(5)),
        ranks: rankMeta.get(id),
      }))
      .sort((a, b) => b.score - a.score);
  }

  /**
   * تنوع‌بخشی با Maximal Marginal Relevance (λ = 0.7)
   */
  applyMMR(candidates, getVecFn, { lambda = 0.7, topK = 15 } = {}) {
    if (candidates.length <= 1) return candidates.slice(0, topK);
    const selected = [];
    const pool = [...candidates];
    const maxScore = Math.max(...pool.map((c) => c.score), 1e-6);

    while (selected.length < topK && pool.length > 0) {
      let bestIdx = 0;
      let bestMmr = -Infinity;
      for (let i = 0; i < pool.length; i++) {
        const cand = pool[i];
        const rel = cand.score / maxScore;
        const vc = getVecFn(cand.id);
        let maxSim = 0;
        if (vc && selected.length > 0) {
          for (const sel of selected) {
            const vs = getVecFn(sel.id);
            if (vs) maxSim = Math.max(maxSim, cosine(vc, vs));
          }
        }
        const mmr = lambda * rel - (1 - lambda) * maxSim;
        if (mmr > bestMmr) {
          bestMmr = mmr;
          bestIdx = i;
        }
      }
      selected.push(pool.splice(bestIdx, 1)[0]);
    }
    return selected;
  }

  /**
   * بازرتبه‌بندی ضد هاب‌نس CSLS: 2*cos(x,y) - r_T(x) - r_S(y) با کش k=10 همسایه
   */
  rerankCSLS(qVec, candidates, { k = 10 } = {}) {
    if (!qVec || candidates.length === 0) return candidates;
    const index = this.cortex.index;
    const allIds = index.getAllIds();
    const allVecs = index.getAllVectors();
    if (allVecs.length < 2) return candidates;

    // r_T(x): mean top-k similarity of query x to corpus vectors
    const qSims = [];
    for (let i = 0; i < allVecs.length; i++) {
      qSims.push(cosine(qVec, allVecs[i]));
    }
    qSims.sort((a, b) => b - a);
    const kEff = Math.min(k, qSims.length);
    const rT = qSims.slice(0, kEff).reduce((s, x) => s + x, 0) / Math.max(1, kEff);

    const out = candidates.map((cand) => {
      const yVec = index.getVectorById(cand.id);
      if (!yVec) return { ...cand, cslsScore: cand.score };
      const xy = cosine(qVec, yVec);

      let rS = this._cslsRT.get(cand.id);
      if (rS === undefined) {
        const nSims = [];
        for (let i = 0; i < allVecs.length; i++) {
          if (allIds[i] === cand.id) continue;
          nSims.push(cosine(yVec, allVecs[i]));
        }
        nSims.sort((a, b) => b - a);
        const kS = Math.min(k, nSims.length);
        rS = kS > 0 ? nSims.slice(0, kS).reduce((s, x) => s + x, 0) / kS : xy;
        this._cslsRT.set(cand.id, rS);
      }

      const cslsScore = Number((2 * xy - rT - rS).toFixed(4));
      return {
        ...cand,
        rawCosine: Number(xy.toFixed(4)),
        cslsScore,
        // Combine normalized CSLS with existing RRF/PPR rank signal smoothly
        score: Number((Math.max(0, 0.5 + cslsScore * 0.5) * 0.55 + cand.score * 0.45).toFixed(4)),
      };
    });

    out.sort((a, b) => b.score - a.score);
    return out;
  }

  /**
   * بسط کوئری PRF / RM3 بدون مدل ابری
   */
  expandQueryPRF(queryTokens, topHits, chunkById, { maxTerms = 4 } = {}) {
    const termFreq = new Map();
    for (const h of topHits.slice(0, 3)) {
      const ch = chunkById.get(h.id);
      if (!ch || !ch._tokens) continue;
      for (const tok of ch._tokens) {
        if (!queryTokens.includes(tok) && tok.length >= 3) {
          termFreq.set(tok, (termFreq.get(tok) || 0) + 1);
        }
      }
    }
    const extra = Array.from(termFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxTerms)
      .map(([t]) => t);
    return [...queryTokens, ...extra];
  }

  /**
   * جستجوی کامل هیبرید با پشتیبانی از mode ابلیشن و HyDE-lite
   */
  retrieve(query, opts = {}) {
    const topK = Number(opts.topK ?? 5);
    const mode = opts.mode || 'cascade_ppr'; // 'bm25' | 'char_ngram' | 'dense' | 'rrf' | 'cascade' | 'cascade_ppr'
    const useHyDE = Boolean(opts.useHyDE ?? false);
    const usePRF = Boolean(opts.usePRF ?? true);
    const selfFilter = opts.ignoreFilter ? null : extractSelfQueryFilter(query);

    const allChunks = this.cortex.chunks.filter((ch) => !FORBIDDEN_EVAL_SPLITS.has(String(ch.split || 'corpus').toLowerCase()));
    if (allChunks.length === 0) {
      return { hits: [], trace: { mode, totalChunks: 0 }, selfFilter };
    }

    const chunkById = this.cortex.chunkById;
    const baseTokens = tokenizeEmbedText(query, { removeStopWords: true });
    if (baseTokens.length === 0 && !opts.allowEmptyTokens) {
      return { hits: [], trace: { mode, totalChunks: allChunks.length, reason: 'empty_tokens' }, selfFilter };
    }

    // Channel 1: BM25F
    let bm25Hits = this.scoreBM25F(baseTokens, {
      chunks: allChunks,
      df: this.cortex.df,
      avgLen: this.cortex.avgLen,
    });

    if (usePRF && bm25Hits.length > 0 && (mode === 'cascade' || mode === 'cascade_ppr')) {
      const expanded = this.expandQueryPRF(baseTokens, bm25Hits, chunkById);
      if (expanded.length > baseTokens.length) {
        bm25Hits = this.scoreBM25F(expanded, {
          chunks: allChunks,
          df: this.cortex.df,
          avgLen: this.cortex.avgLen,
        });
      }
    }
    const bm25Top50 = bm25Hits.slice(0, 50);

    // Channel 2: Char n-gram
    const charTop50 = this.scoreCharNgram(query, allChunks, 50);

    // Channel 3: Dense Embedding (lazy ensure chunks embedded!)
    this.cortex.ensureEmbedded(allChunks);
    const qEmbObj = this.cortex.embed(query);
    let qVec = qEmbObj.vec;
    let denseTop50 = this.cortex.index.search(qVec, 50).filter((h) => chunkById.has(h.id));

    // Optional HyDE-lite (no external LLM): synthesize pseudo-document from top-3 & re-embed
    if (useHyDE && denseTop50.length > 0) {
      const pseudo = [query, ...denseTop50.slice(0, 3).map((h) => chunkById.get(h.id)?.text || '')].join(' ');
      qVec = this.cortex.embed(pseudo).vec;
      denseTop50 = this.cortex.index.search(qVec, 50).filter((h) => chunkById.has(h.id));
    }

    if (mode === 'bm25') {
      return this._finalizeHits(bm25Top50.slice(0, topK), chunkById, { bm25Top50, charTop50, denseTop50, mode, selfFilter });
    }
    if (mode === 'char_ngram') {
      return this._finalizeHits(charTop50.slice(0, topK), chunkById, { bm25Top50, charTop50, denseTop50, mode, selfFilter });
    }
    if (mode === 'dense') {
      return this._finalizeHits(denseTop50.slice(0, topK), chunkById, { bm25Top50, charTop50, denseTop50, mode, selfFilter });
    }

    // RRF Fusion
    let fused = this.fuseRRF([
      { name: 'bm25f', hits: bm25Top50 },
      { name: 'charNgram', hits: charTop50 },
      { name: 'dense', hits: denseTop50 },
    ]);

    if (mode === 'rrf') {
      return this._finalizeHits(fused.slice(0, topK), chunkById, { bm25Top50, charTop50, denseTop50, mode, selfFilter });
    }

    // Cascade: MMR(λ=0.7) + CSLS(k=10)
    const mmrList = this.applyMMR(fused.slice(0, 30), (id) => this.cortex.index.getVectorById(id), {
      lambda: 0.7,
      topK: 15,
    });
    let reranked = this.rerankCSLS(qVec, mmrList, { k: 10 });

    // Graph PPR blend
    if (mode === 'cascade_ppr' && this.cortex.graph && this.cortex.graph.size > 0) {
      const seeds = reranked.slice(0, 5).map((r) => ({ id: r.id, score: r.score }));
      const pprScores = ppr(seeds, this.cortex.graph, { damping: 0.85, maxIter: 18 });
      reranked = blendFlatAndPpr(reranked, pprScores, { alpha: 0.72 });
    }

    // Apply Calibrator probability
    const calibrated = reranked.map((item) => {
      const ch = chunkById.get(item.id);
      const rawCos = item.rawCosine ?? item.ranks?.dense?.rawScore ?? 0;
      const bm25Rank = item.ranks?.bm25f?.rank ?? null;
      const denseRank = item.ranks?.dense?.rank ?? null;
      const calibratedConfidence = this.cortex.calibrator.predict(
        Math.max(item.score, rawCos * 0.85)
      );
      return {
        id: item.id,
        doc: ch,
        score: item.score,
        calibratedConfidence,
        bm25Rank,
        denseRank,
        rrfScore: item.rrfScore ?? item.ranks?.bm25f?.rawScore ?? 0,
        cslsScore: item.cslsScore ?? null,
        pprContribution: item.pprContribution ?? 0,
        rawCosine: rawCos,
        tokenCoverage: bm25Top50.find((b) => b.id === item.id)?.coverage ?? 0,
      };
    });

    // Rank divergence signal between BM25F top1 and Dense top1
    const topBm25Id = bm25Top50[0]?.id || null;
    const topDenseId = denseTop50[0]?.id || null;
    const bm25DenseDivergence =
      topBm25Id && topDenseId && topBm25Id !== topDenseId && bm25Top50.length >= 2 && denseTop50.length >= 2
        ? Math.min(
            1,
            Math.abs(
              (calibrated[0]?.bm25Rank || 10) - (calibrated[0]?.denseRank || 10)
            ) / 15
          )
        : 0;

    return {
      hits: calibrated.slice(0, topK),
      qVec,
      trace: {
        mode,
        totalChunks: allChunks.length,
        bm25Top1: topBm25Id,
        denseTop1: topDenseId,
        bm25DenseDivergence: Number(bm25DenseDivergence.toFixed(3)),
        marginCSLS:
          calibrated.length >= 2
            ? Number(((calibrated[0].rawCosine || calibrated[0].score) - (calibrated[1].rawCosine || calibrated[1].score)).toFixed(4))
            : Number((calibrated[0]?.rawCosine || calibrated[0]?.score || 0).toFixed(4)),
      },
      selfFilter,
    };
  }

  _finalizeHits(rawList, chunkById, ctx) {
    const hits = rawList.map((item, idx) => {
      const ch = chunkById.get(item.id);
      const bm25Idx = ctx.bm25Top50.findIndex((b) => b.id === item.id);
      const denseIdx = ctx.denseTop50.findIndex((d) => d.id === item.id);
      return {
        id: item.id,
        doc: ch,
        score: item.score,
        calibratedConfidence: this.cortex.calibrator.predict(item.score),
        bm25Rank: bm25Idx >= 0 ? bm25Idx + 1 : null,
        denseRank: denseIdx >= 0 ? denseIdx + 1 : null,
        rrfScore: item.rrfScore ?? item.score,
        pprContribution: 0,
        rawCosine: ctx.denseTop50[denseIdx]?.score ?? item.score,
        tokenCoverage: ctx.bm25Top50[bm25Idx]?.coverage ?? 0,
        rank: idx + 1,
      };
    });
    return {
      hits,
      trace: {
        mode: ctx.mode,
        totalChunks: this.cortex.chunks.length,
        bm25DenseDivergence: 0,
        marginCSLS: hits.length >= 2 ? Number((hits[0].score - hits[1].score).toFixed(4)) : 0,
      },
      selfFilter: ctx.selfFilter,
    };
  }
}
