/**
 * Stage 3: Tool RAG (BM25 + optional NLC embedding similarity) & APCA Hybrid Router.
 *
 * Computes the canonical 16 APCA features (matching SCHEMA.md),
 * selects one of the 6 canonical strategies:
 *   direct_answer | knowledge_retrieval | tool_calculation |
 *   independent_verification | clarification | abstention
 * and builds a deterministic Plan DSL (no reliance on fragile external function calling).
 * @module ycca-apca-router
 */

import { clamp01 } from './ycca-registry.js';

export const APCA_STRATEGIES = Object.freeze([
  'direct_answer',
  'knowledge_retrieval',
  'tool_calculation',
  'independent_verification',
  'clarification',
  'abstention',
]);

export const APCA_FEATURE_NAMES = Object.freeze([
  'ambiguity',
  'evidence_strength',
  'retrieval_relevance',
  'arithmetic_need',
  'tool_requirement',
  'contradiction_signal',
  'distribution_shift',
  'input_noise',
  'task_complexity',
  'memory_relevance',
  'previous_success',
  'recent_error_rate',
  'confidence_margin',
  'verification_availability',
  'remaining_budget',
  'risk_level',
]);

function normalizeQuery(s) {
  return String(s || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase()
    .trim();
}

function tokenize(s) {
  return normalizeQuery(s)
    .split(/[\s،,.;:!?؟()«»"'/\\]+/u)
    .filter((t) => t.length >= 2);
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
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Infer likely cognitive domains from a Persian/English query deterministically.
 */
export function detectQueryDomains(query) {
  const q = normalizeQuery(query);
  const domains = new Set();

  const isPhysicsAssign = /(?:m|جرم|v|سرعت|a|شتاب)\s*[=:]\s*\d+/i.test(q);
  if (
    /(\d\s*[+\-*/^=×÷]\s*\d|\d+\s*[a-zA-Z]\s*[+\-]|=\s*\d+.*[+\-]|×|÷)/.test(q) ||
    (!isPhysicsAssign && /[a-zA-Z]\s*[+\-*/^]/.test(q)) ||
    /\b(solve|equation|calculate|math|syllogism|logic|all|every|some|no|if\s+.+\s+then)\b/i.test(q) ||
    /(معادله|جمع|ضرب|تقسیم|تفریق|منطق|قیاس|هر\s+\S+\s+یک|هیچ\s+\S+\s+یک|بعضی\s+\S+|اگر\s+.+\s+آنگاه|فانی|استدلال)/u.test(q)
  ) {
    domains.add('math');
    domains.add('logic');
  }

  if (
    /\b(translate|translation|meaning|dictionary|nader|english|persian)\b/i.test(q) ||
    /(ترجمه|معنی|واژه|دیکشنری|لغت|انگلیسی|فارسی|به فارسی|به انگلیسی)/u.test(q)
  ) {
    domains.add('language');
    domains.add('translation');
  }

  if (
    /\b(proof|truth|validity|soundness|incompleteness|epistem|philosoph|knowledge|axiom|godel)\b/i.test(q) ||
    /(اثبات|حقیقت|صدق|اعتبار|استواری|ناتمامیت|فلسفه|معرفت|برهان|رابطه|گودل|یقین|بدیهی)/u.test(q)
  ) {
    domains.add('philosophy');
    domains.add('epistemology');
  }

  if (
    /\b(physics|newton|kinetic|momentum|km\/h)\b/i.test(q) ||
    /(?:m|جرم)\s*[=:]?\s*\d+.*(?:a|شتاب|v|سرعت)\s*[=:]?\s*\d+/i.test(q) ||
    /(فیزیک|نیوتن|نیرو|شتاب|انرژی جنبشی|کیلومتر بر ساعت)/u.test(q)
  ) {
    domains.add('physics');
    domains.add('mechanics');
  }

  if (
    /\b(astronomy|aerospace|escape velocity|orbit|planet)\b/i.test(q) ||
    /\d+(?:\.\d+)?\s*(?:au|واحد\s*نجومی)/iu.test(q) ||
    /(نجوم|فضا|سرعت گریز|سیاره|مدار|کهکشان|خورشید)/u.test(q)
  ) {
    domains.add('astronomy');
    domains.add('aerospace');
  }

  if (
    /\b(binary search|big-o|quicksort|mergesort|hash table|binary|hex|json)\b/i.test(q) ||
    /0x[0-9a-f]+/i.test(q) ||
    /(جستجوی دودویی|پیچیدگی زمانی|باینری|دودویی|هگز|الگوریتم)/u.test(q)
  ) {
    domains.add('coding');
    domains.add('engineering');
  }

  if (
    /\b(what is|who|capital|explain|why|how|define|compare|relationship|history|science)\b/i.test(q) ||
    /(چیست|کیست|پایتخت|توضیح|چرا|چگونه|رابطه|تعریف|کدام|مقایسه|علم|حافظه|فراشناخت)/u.test(q)
  ) {
    domains.add('knowledge');
    domains.add('rag');
  }

  return Array.from(domains);
}

/**
 * Lightweight local Tool RAG: BM25-like term weighting + domain match + optional NLC embedding.
 * Returns a shortlist of 5 to 15 modules (or all available if fewer than 5 exist).
 */
export function retrieveTools(registry, query, domains = [], options = {}) {
  const topK = Math.max(5, Math.min(15, Number(options.topK ?? 10)));
  const modules = registry.list({ enabledOnly: true });
  if (modules.length === 0) return [];

  const qTokens = tokenize(query);
  const domSet = new Set((domains || []).map((d) => String(d).toLowerCase()));
  const stats = registry.getStats();

  // Build IDF across module descriptors
  const docs = modules.map((m) => {
    const text = [
      m.id,
      m.description,
      ...(m.domain || []),
      ...(m.capabilities || []),
      ...(m.examples || []),
    ].join(' ');
    const toks = tokenize(text);
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    return { manifest: m, toks, tf, len: toks.length || 1 };
  });

  const avgLen = docs.reduce((s, d) => s + d.len, 0) / Math.max(1, docs.length);
  const df = new Map();
  for (const d of docs) {
    for (const t of new Set(d.toks)) df.set(t, (df.get(t) || 0) + 1);
  }

  let qVec = null;
  if (options.nlcOutput?.vector) {
    qVec = options.nlcOutput.vector;
  } else if (options.nlcModel && typeof options.nlcModel.embed === 'function') {
    try {
      qVec = options.nlcModel.embed(query);
    } catch {
      qVec = null;
    }
  } else if (options.nlcModel && typeof options.nlcModel.infer === 'function') {
    try {
      qVec = options.nlcModel.infer(query, false, { generate: false })?.vector || null;
    } catch {
      qVec = null;
    }
  }

  const k1 = 1.2;
  const b = 0.75;
  const N = docs.length;

  const scored = docs.map((d) => {
    let bm25 = 0;
    for (const qt of qTokens) {
      const f = d.tf.get(qt) || 0;
      if (f === 0) continue;
      const nq = df.get(qt) || 0;
      const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
      bm25 += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avgLen)));
    }

    let domainScore = 0;
    for (const md of d.manifest.domain || []) {
      if (domSet.has(md.toLowerCase())) domainScore += 1.5;
    }

    // Optional NLC semantic similarity if model available
    let semScore = 0;
    if (qVec && options.nlcModel) {
      try {
        const desc = `${d.manifest.id} ${d.manifest.description}`;
        const mVec =
          typeof options.nlcModel.embed === 'function'
            ? options.nlcModel.embed(desc)
            : typeof options.nlcModel.infer === 'function'
              ? options.nlcModel.infer(desc, false, { generate: false })?.vector
              : null;
        if (mVec) semScore = Math.max(0, cosineSim(qVec, mVec)) * 1.2;
      } catch {
        semScore = 0;
      }
    }

    // Stage 16 fix: apply prior & determinism bonus ONLY when base lexical/domain/semantic signal > 0
    const baseRelevance = bm25 + domainScore + semScore;
    const st = stats[d.manifest.id];
    const prior = baseRelevance > 0 && st && st.calls > 0 ? (st.successes / st.calls) * 0.4 : 0;
    const detBonus = baseRelevance > 0 && d.manifest.deterministic ? 0.15 : 0;

    const totalScore = baseRelevance > 0 ? Number((baseRelevance + prior + detBonus).toFixed(4)) : 0;
    return {
      moduleId: d.manifest.id,
      manifest: d.manifest,
      score: totalScore,
      bm25: Number(bm25.toFixed(4)),
      domainScore,
      semScore: Number(semScore.toFixed(4)),
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

/**
 * Compute the canonical 16 APCA features in [0, 1] matching SCHEMA.md.
 */
export function extractApca16Features(query, context = {}) {
  const q = normalizeQuery(query);
  const tokens = tokenize(query);
  const domains = context.domains || detectQueryDomains(query);
  const nlc = context.nlcOutput || null;
  const ragHits = context.ragHits || [];
  const memoryMatches = context.memoryMatches || [];
  const moduleStats = context.moduleStats || {};

  // 0: ambiguity
  const isVeryShort = tokens.length <= 2 && !/[0-9+\-*/=]/.test(q);
  const hasVagueRef = /^(این|آن|اون|چیز|چی|بگو|کمک|this|that|it|help|something|anything)\b/iu.test(q);
  const ambiguity = clamp01(
    (isVeryShort ? 0.55 : 0.1) +
      (hasVagueRef ? 0.35 : 0) +
      (domains.length === 0 ? 0.25 : 0) -
      (domains.includes('math') && /[0-9=]/.test(q) ? 0.2 : 0)
  );

  // 1: evidence_strength
  const topRag = ragHits[0]?.score ?? 0;
  const evidence_strength = clamp01(
    Math.max(
      topRag,
      domains.includes('math') || domains.includes('translation') ? 0.85 : 0,
      domains.includes('philosophy') ? 0.72 : 0
    )
  );

  // 2: retrieval_relevance
  const retrieval_relevance = clamp01(topRag);

  // 3: arithmetic_need
  const hasMathOp = /\d\s*[+\-*/^×÷]\s*\d/.test(q) || /\d*[a-z]\s*[+\-]\s*\d+\s*=\s*-?\d+/i.test(q);
  const hasLogicForm = /(همه|هر|هیچ|بعضی|اگر|آنگاه|all|every|no|some|if\s+.+then)/iu.test(q);
  const arithmetic_need = clamp01(hasMathOp ? 0.95 : hasLogicForm ? 0.75 : domains.includes('math') ? 0.55 : 0.05);

  // 4: tool_requirement
  const tool_requirement = clamp01(domains.length > 0 ? 0.85 : 0.2);

  // 5: contradiction_signal
  const contradiction_signal = clamp01(context.contradictionSignal ?? 0);

  // 6: distribution_shift
  const unknownRatio = q.length > 0 ? (q.match(/[^\p{L}\p{N}\s.,!?؟+\-*/^=()]/gu) || []).length / q.length : 0;
  const distribution_shift = clamp01(
    nlc?.uncertainty?.epistemicScore != null ? nlc.uncertainty.epistemicScore * 0.6 + unknownRatio * 0.4 : unknownRatio + (domains.length === 0 ? 0.35 : 0.1)
  );

  // 7: input_noise
  const repeatedChars = /(.)\1{4,}/.test(q) ? 0.4 : 0;
  const input_noise = clamp01(unknownRatio + repeatedChars + (tokens.length === 0 ? 0.6 : 0));

  // 8: task_complexity
  const task_complexity = clamp01(Math.min(1, domains.length * 0.28 + tokens.length / 25));

  // 9: memory_relevance
  const memory_relevance = clamp01(memoryMatches.length > 0 ? Math.min(1, 0.45 + memoryMatches.length * 0.15) : 0);

  // 10 & 11: previous_success & recent_error_rate
  const statValues = Object.values(moduleStats);
  let totalCalls = 0;
  let totalSucc = 0;
  let totalFail = 0;
  for (const st of statValues) {
    totalCalls += st.calls || 0;
    totalSucc += st.successes || 0;
    totalFail += st.failures || 0;
  }
  const previous_success = totalCalls > 0 ? clamp01(totalSucc / totalCalls) : 0.8;
  const recent_error_rate = totalCalls > 0 ? clamp01(totalFail / totalCalls) : 0.05;

  // 12: confidence_margin
  const confidence_margin = clamp01(
    nlc?.uncertainty?.confidence != null ? Math.abs(nlc.uncertainty.confidence - 0.5) * 2 : 1 - ambiguity
  );

  // 13: verification_availability
  const verification_availability = clamp01(domains.length >= 2 || hasMathOp || hasLogicForm ? 0.9 : 0.5);

  // 14: remaining_budget
  const remaining_budget = clamp01(context.remainingBudget ?? 1.0);

  // 15: risk_level
  const highRiskWords = /(پزشکی|تشخیص بیماری|دارو|دوز|جراحی|قانونی|حکم|سرمایه‌گذاری قطعی|medical|dosage|diagnosis|legal advice)/iu.test(q);
  const risk_level = clamp01(highRiskWords ? 0.9 : domains.includes('philosophy') ? 0.35 : 0.2);

  return [
    ambiguity,
    evidence_strength,
    retrieval_relevance,
    arithmetic_need,
    tool_requirement,
    contradiction_signal,
    distribution_shift,
    input_noise,
    task_complexity,
    memory_relevance,
    previous_success,
    recent_error_rate,
    confidence_margin,
    verification_availability,
    remaining_budget,
    risk_level,
  ].map((v) => Number(v.toFixed(4)));
}

/**
 * Hybrid APCA Router:
 * Stage A: Deterministic rules + low-cost Tool RAG shortlist.
 * Stage B: Optional NLC cortex consultation (window.YCCA_NLC or NLCHybridModel) when available.
 * Output: { strategy, features16, domains, shortlist, plan }
 */
export class APCARouter {
  constructor(registry, { nlcProvider = null } = {}) {
    this.registry = registry;
    this.nlcProvider = nlcProvider;
  }

  _resolveNlc(query) {
    const provider =
      this.nlcProvider ||
      (typeof globalThis !== 'undefined' && globalThis.YCCA_NLC ? globalThis.YCCA_NLC : null);
    if (!provider) return { model: null, output: null };
    try {
      if (typeof provider.analyze === 'function') {
        return { model: provider, output: provider.analyze(query, { generate: false }) };
      }
      if (typeof provider.infer === 'function') {
        return { model: provider, output: provider.infer(query, false, { generate: false }) };
      }
      if (provider.model && typeof provider.model.infer === 'function') {
        return { model: provider.model, output: provider.model.infer(query, false, { generate: false }) };
      }
    } catch {
      // Deterministic fallback below
    }
    return { model: null, output: null };
  }

  route(query, context = {}) {
    const q = String(query || '').trim();
    const domains = detectQueryDomains(q);
    const { model: nlcModel, output: nlcOutput } = this._resolveNlc(q);
    const shortlist = retrieveTools(this.registry, q, domains, {
      topK: context.topK ?? 10,
      nlcModel,
      nlcOutput,
    });

    const features16 = extractApca16Features(q, {
      ...context,
      domains,
      nlcOutput,
      moduleStats: this.registry.getStats(),
    });

    const [
      ambiguity,
      evidence_strength,
      _retrievalRel,
      arithmetic_need,
      _toolReq,
      contradiction_signal,
      _distShift,
      input_noise,
      task_complexity,
      _memRel,
      _prevSucc,
      _errRate,
      _confMargin,
      _verifAvail,
      remaining_budget,
      risk_level,
    ] = features16;

    // Hybrid Strategy Selection (deterministic first, NLC uncertainty/reasoning modulation)
    let strategy = 'knowledge_retrieval';
    const reasons = [];

    if (!q || input_noise > 0.75) {
      strategy = 'abstention';
      reasons.push('Empty or high-noise input.');
    } else if (risk_level >= 0.85 && evidence_strength < 0.7) {
      strategy = 'abstention';
      reasons.push('High-stakes domain without verified grounding.');
    } else if (ambiguity >= 0.65 && domains.length === 0) {
      strategy = 'clarification';
      reasons.push('Underspecified or ambiguous prompt without clear domain.');
    } else if (contradiction_signal >= 0.5) {
      strategy = 'independent_verification';
      reasons.push('Contradiction signal requires cross-verification.');
    } else if (arithmetic_need >= 0.65) {
      strategy = 'tool_calculation';
      reasons.push('Deterministic math/logic solver required.');
    } else if (task_complexity >= 0.55 || domains.length >= 2) {
      strategy = 'independent_verification';
      reasons.push('Multi-domain compositional query routed to cross-module verification.');
    } else if (domains.includes('translation') || domains.includes('language')) {
      strategy = 'direct_answer';
      reasons.push('Covered local deterministic translation/lexicon domain.');
    } else if (remaining_budget <= 0.1) {
      strategy = 'abstention';
      reasons.push('Insufficient thinking budget remaining.');
    } else {
      strategy = 'knowledge_retrieval';
      reasons.push('Local grounded retrieval + conceptual synthesis.');
    }

    // Build deterministic Plan DSL from shortlist + strategy
    const steps = [];
    const shortlistIds = new Set(shortlist.map((s) => s.moduleId));
    const maxSteps = Number(context.maxSteps ?? 6);

    const pushIfRegistered = (moduleId, capability, parallelGroup = 'g1') => {
      if (steps.length >= maxSteps) return;
      if (!this.registry.get(moduleId)?.manifest?.enabled) return;
      if (steps.some((s) => s.moduleId === moduleId)) return;
      steps.push({
        stepId: `step_${steps.length + 1}`,
        moduleId,
        capability,
        input: {
          query: q,
          intent: strategy,
          lang: /[\u0600-\u06FF]/.test(q) ? 'fa' : 'en',
          style: context.style || 'neutral',
          domains,
        },
        parallelGroup,
        sideEffectApproval: Boolean(context.allowSideEffects),
      });
    };

    if (strategy !== 'abstention' && strategy !== 'clarification') {
      if (domains.includes('math') || domains.includes('logic')) {
        pushIfRegistered('math.logic', 'math.solve_or_prove', 'g1');
      }
      if (domains.includes('physics') || domains.includes('mechanics')) {
        pushIfRegistered('science.physics', 'math.compute_expression', 'g1');
      }
      if (domains.includes('astronomy') || domains.includes('aerospace')) {
        pushIfRegistered('astronomy.aerospace', 'math.compute_expression', 'g1');
      }
      if (domains.includes('coding') || domains.includes('engineering')) {
        pushIfRegistered('engineering.coding', 'logic.check_consistency', 'g1');
      }
      if (domains.includes('translation') || domains.includes('language')) {
        pushIfRegistered('language.translation', 'lang.nader_translate_local', 'g1');
      }
      if (domains.includes('philosophy') || domains.includes('epistemology')) {
        pushIfRegistered('philosophy.analysis', 'phil.traverse_concept_graph', 'g1');
        pushIfRegistered('knowledge.rag', 'rag.bm25_retrieve', 'g1');
        if (/(اثبات|برهان|proof|logic|منطق)/iu.test(q)) {
          pushIfRegistered('math.logic', 'logic.extract_proof_steps', 'g1');
        }
      }
      if (domains.includes('knowledge') || domains.includes('rag') || steps.length === 0) {
        pushIfRegistered('knowledge.rag', 'rag.bm25_retrieve', 'g1');
      }

      for (const item of shortlist) {
        if (steps.length >= maxSteps) break;
        if (!shortlistIds.has(item.moduleId)) continue;
        if (item.score >= 1.5 && !steps.some((s) => s.moduleId === item.moduleId)) {
          pushIfRegistered(item.moduleId, item.manifest.capabilities[0], 'g2');
        }
      }
    }

    return {
      planId: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      query: q,
      strategy,
      reasons,
      domains,
      features16,
      nlcCalibration: nlcOutput
        ? {
            category: nlcOutput.category,
            reasoning: nlcOutput.reasoning,
            uncertainty: nlcOutput.uncertainty,
          }
        : null,
      shortlist: shortlist.map((s) => ({
        id: s.moduleId,
        score: s.score,
        domain: s.manifest.domain,
      })),
      steps,
    };
  }
}
