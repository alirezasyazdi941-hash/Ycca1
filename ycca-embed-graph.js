/**
 * لایهٔ GraphRAG سبک (Similarity Graph + Citation Graph + Personalized PageRank)
 *   - buildSimilarityGraph(chunks, vectors, k=8)
 *   - buildCitationGraph(chunks, meta)
 *   - ppr(seeds, graph, damping=0.85)
 *   - blendFlatAndPpr(flatHits, pprScores)
 * @module ycca-embed-graph
 */

import { cosine } from './ycca-embed-meta.js';

function addEdge(adj, u, v, weight) {
  if (u === v || weight <= 0) return;
  if (!adj.has(u)) adj.set(u, new Map());
  const row = adj.get(u);
  row.set(v, (row.get(v) || 0) + weight);
}

/**
 * ساخت گراف شباهت k-NN روی تکه‌های دانش با k=8
 */
export function buildSimilarityGraph(chunks, vectors, { k = 8, minSim = 0.15 } = {}) {
  const adj = new Map();
  const N = chunks.length;
  for (let i = 0; i < N; i++) {
    const idI = chunks[i].id;
    const vi = vectors[i];
    if (!vi) continue;
    const neighbors = [];
    for (let j = 0; j < N; j++) {
      if (i === j || !vectors[j]) continue;
      const sim = cosine(vi, vectors[j]);
      if (sim >= minSim) neighbors.push({ id: chunks[j].id, sim });
    }
    neighbors.sort((a, b) => b.sim - a.sim);
    for (const nb of neighbors.slice(0, k)) {
      addEdge(adj, idI, nb.id, nb.sim);
      addEdge(adj, nb.id, idI, nb.sim * 0.85);
    }
  }
  return adj;
}

/**
 * ساخت گراف ارجاعات، برچسب‌های مفهومی و اسناد هم‌منبع
 */
export function buildCitationGraph(chunks, extraMeta = {}) {
  const adj = new Map();
  const byTag = new Map();
  const bySourceDoc = new Map();

  for (const ch of chunks) {
    const docBase = String(ch.source || ch.id || '').split('#')[0];
    if (docBase) {
      if (!bySourceDoc.has(docBase)) bySourceDoc.set(docBase, []);
      bySourceDoc.get(docBase).push(ch.id);
    }
    for (const tag of ch.tags || []) {
      const t = String(tag).toLowerCase().trim();
      if (!t) continue;
      if (!byTag.has(t)) byTag.set(t, []);
      byTag.get(t).push(ch.id);
    }
  }

  for (const group of bySourceDoc.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        addEdge(adj, group[i], group[j], 0.65);
        addEdge(adj, group[j], group[i], 0.65);
      }
    }
  }

  for (const group of byTag.values()) {
    if (group.length > 32) continue; // skip noisy generic tags
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        addEdge(adj, group[i], group[j], 0.4);
        addEdge(adj, group[j], group[i], 0.4);
      }
    }
  }

  if (Array.isArray(extraMeta?.citations)) {
    for (const edge of extraMeta.citations) {
      if (edge?.from && edge?.to) {
        addEdge(adj, edge.from, edge.to, edge.weight ?? 0.9);
      }
    }
  }

  return adj;
}

export function mergeGraphs(graphA, graphB, weightB = 0.8) {
  const merged = new Map();
  for (const [u, row] of graphA.entries()) {
    for (const [v, w] of row.entries()) addEdge(merged, u, v, w);
  }
  for (const [u, row] of graphB.entries()) {
    for (const [v, w] of row.entries()) addEdge(merged, u, v, w * weightB);
  }
  return merged;
}

/**
 * اجرای Personalized PageRank با ضریب میرایی damping=0.85 روی گراف مفاهیم
 */
export function ppr(seeds, graph, { damping = 0.85, maxIter = 20 } = {}) {
  const scores = new Map();
  const seedWeights = new Map();
  let seedSum = 0;

  for (const s of seeds || []) {
    const id = typeof s === 'string' ? s : s?.id;
    const w = typeof s === 'string' ? 1 : Math.max(0.01, Number(s?.score ?? s?.weight ?? 1));
    if (!id) continue;
    seedWeights.set(id, (seedWeights.get(id) || 0) + w);
    seedSum += w;
  }

  if (seedSum === 0 || !graph || graph.size === 0) return scores;
  for (const [id, w] of seedWeights.entries()) {
    const normW = w / seedSum;
    seedWeights.set(id, normW);
    scores.set(id, normW);
  }

  // Row-normalize outgoing edge weights
  const outNorm = new Map();
  for (const [u, row] of graph.entries()) {
    let sum = 0;
    for (const w of row.values()) sum += w;
    if (sum > 0) outNorm.set(u, sum);
  }

  for (let it = 0; it < maxIter; it++) {
    const next = new Map();
    for (const [id, sw] of seedWeights.entries()) {
      next.set(id, (1 - damping) * sw);
    }

    for (const [u, sc] of scores.entries()) {
      const row = graph.get(u);
      const sum = outNorm.get(u);
      if (!row || !sum) continue;
      const transfer = damping * sc;
      for (const [v, w] of row.entries()) {
        next.set(v, (next.get(v) || 0) + transfer * (w / sum));
      }
    }

    scores.clear();
    for (const [k, v] of next.entries()) scores.set(k, v);
  }

  // Normalize max to [0, 1] for easy RRF/blending
  let maxVal = 0;
  for (const v of scores.values()) if (v > maxVal) maxVal = v;
  if (maxVal > 0) {
    for (const [k, v] of scores.entries()) scores.set(k, Number((v / maxVal).toFixed(5)));
  }

  return scores;
}

export function blendFlatAndPpr(flatHits, pprScores, { alpha = 0.7 } = {}) {
  const map = new Map();
  for (const h of flatHits) {
    const pprVal = pprScores.get(h.id) || 0;
    const blended = alpha * h.score + (1 - alpha) * pprVal;
    map.set(h.id, {
      ...h,
      flatScore: h.score,
      pprContribution: Number(((1 - alpha) * pprVal).toFixed(4)),
      pprRaw: pprVal,
      score: Number(blended.toFixed(4)),
    });
  }
  // Surface strong 1-hop graph neighbors discovered via PPR
  for (const [id, pprVal] of pprScores.entries()) {
    if (!map.has(id) && pprVal >= 0.35) {
      map.set(id, {
        id,
        flatScore: 0,
        pprContribution: Number(((1 - alpha) * pprVal).toFixed(4)),
        pprRaw: pprVal,
        score: Number(((1 - alpha) * pprVal).toFixed(4)),
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.score - a.score);
}
