/**
 * Stage 3+: Embedding-Powered Tool RAG & APCA Hybrid Router (16 Features + 6 Strategies)
 *
 * Connects EmbeddingCortex + HybridRetriever + Memory + DistributionShift directly
 * to APCA's 16 canonical features and scores all 36 composite capabilities + 7 modules.
 * @module ycca-apca-router
 */

import { cosine } from './ycca-embed-meta.js';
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

/**
 * Infer likely cognitive domains from a Persian/English query deterministically.
 */
export function detectQueryDomains(query) {
  const q = normalizeQuery(query);
  const domains = new Set();

  const isPhysicsAssign = /(?:m|جرم|v|سرعت|a|شتاب)\s*[=:]\s*\d+/i.test(q);
  const hasArithmeticExpr =
    /(\d\s*[+\-*/^=×÷]\s*\d|\d+\s*[a-zA-Z]\s*[+\-]|=\s*\d+.*[+\-]|×|÷)/.test(q) ||
    (!isPhysicsAssign && /[a-zA-Z]\s*[+\-*/^]/.test(q));
  const hasMathWords =
    /\b(solve|equation|calculate|math)\b/i.test(q) ||
    /(معادله|جمع|ضرب|تقسیم|تفریق)/u.test(q);
  const hasSyllogismOrLogicWords =
    /\b(syllogism|logic|all|every|some|no|if\s+.+\s+then)\b/i.test(q) ||
    /(منطق|قیاس|هر\s+\S+\s+یک|هیچ\s+\S+\s+یک|بعضی\s+\S+|اگر\s+.+\s+آنگاه|فانی|استدلال)/u.test(q);
  if (hasArithmeticExpr || hasMathWords) {
    domains.add('math');
  }
  if (hasSyllogismOrLogicWords) {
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
    /[a-zA-Z]\s*(?:\^2|²)/.test(query) ||
    /(?:درجه\s*[۲2]|quadratic|ast_eval|solve_linear|solve_quadratic|\b(?:sqrt|sin|cos|tan|log|ln)\s*\()/iu.test(q)
  ) {
    domains.add('math');
    domains.add('algebra');
  }

  if (
    /(?:موازنه|جرم مولی|وزن مولکولی|جدول تناوبی|عدد اتمی|شیمی|molar\s*mass|balance\s*equation|periodic\s*(?:table|lookup)|chemistry|stoichiometry)/iu.test(q) ||
    (/(?:->|→)/.test(query) && /[A-Z][a-z]?\d*\s*\+/.test(query)) ||
    /\b(?:H2O|CO2|C3H8|Fe2O3|H2SO4|NaCl|NH3|CH4|HCl|Ca\(OH\)2)\b/.test(query)
  ) {
    domains.add('chemistry');
    domains.add('chem');
  }

  if (
    /\b(physics|newton|kinetic|momentum|km\/h|codata|dim_check)\b/i.test(q) ||
    /(?:m|جرم)\s*[=:]?\s*\d+.*(?:a|شتاب|v|سرعت)\s*[=:]?\s*\d+/i.test(q) ||
    /(فیزیک|نیوتن|نیرو|شتاب|انرژی جنبشی|کیلومتر بر ساعت|تطابق ابعاد|بررسی ابعاد|ثابت پلانک|ثابت گرانش|بولتزمن|آووگادرو|سرعت نور|≡|≢|kg\*m)/iu.test(q)
  ) {
    domains.add('physics');
    domains.add('mechanics');
    domains.add('dimensions');
  }

  if (
    /(?:جدول ارزش|truth[_\s]?table|توتولوژی|tautology|استنتاج طبیعی|natural[_\s]?deduce|⊢|\|-|[¬∨∧→↔⊤⊥])/iu.test(query)
  ) {
    domains.add('logic');
    domains.add('propositional');
  }

  if (
    /(?:عروض|وزن عروضی|وزن شعر|تقطیع|بحر\s+(?:هزج|رمل|مجتث|مضارع|متقارب)|قافیه|ردیف|حرف رَوی|تشبیه|استعاره|تضاد|طباق|آرایه|بلاغت|حافظ|aruz|rhyme|rhetoric)/iu.test(q)
  ) {
    domains.add('literature');
    domains.add('persian_poetry');
    domains.add('aruz');
  }

  if (
    /(?:مغالطه|حمله شخصی|پهلوان‌پنبه|توسل به اکثریت|دوراهی کاذب|شیب لغزنده|دور منطقی|ساختار استدلال|مقدمه و نتیجه|fallacy|ad[_\s]?hominem|strawman|arg_structure)/iu.test(q) ||
    (/(بی‌سواد|نادان|احمق|مغرض)/.test(q) && /(پس|بنابراین|غلط)/.test(q))
  ) {
    domains.add('philosophy');
    domains.add('argumentation');
    domains.add('fallacy');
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
 * Tool RAG: امتیازدهی هم‌زمان ماژول‌ها و توانمندی‌ها با BM25 + EmbeddingCortex/NLC
 */
export function retrieveTools(registry, query, domains = [], options = {}) {
  const topK = Math.max(5, Math.min(15, Number(options.topK ?? 12)));
  const modules = registry.list({ enabledOnly: true });
  if (modules.length === 0) return [];

  const qTokens = tokenize(String(query || '').replace(/_/g, ' '));
  const domSet = new Set((domains || []).map((d) => String(d).toLowerCase()));
  const stats = registry.getStats();
  const ec = options.embeddingCortex || null;

  const docs = modules.map((m) => {
    const text = [
      m.id,
      m.description,
      ...(m.domain || []),
      ...(m.capabilities || []),
      ...(m.examples || []),
    ]
      .join(' ')
      .replace(/_/g, ' ');
    const toks = tokenize(text);
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    return { manifest: m, text, toks, tf, len: toks.length || 1 };
  });

  const avgLen = docs.reduce((s, d) => s + d.len, 0) / Math.max(1, docs.length);
  const df = new Map();
  for (const d of docs) {
    for (const t of new Set(d.toks)) df.set(t, (df.get(t) || 0) + 1);
  }

  let qVec = null;
  if (ec) {
    qVec = ec.embed(query).vec;
  } else if (options.nlcOutput?.vector) {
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

    let semScore = 0;
    if (qVec) {
      try {
        let mVec = null;
        if (ec) {
          mVec = ec.embed(`${d.manifest.id} ${d.manifest.description} ${(d.manifest.capabilities || []).join(' ')}`).vec;
        } else if (options.nlcModel) {
          const desc = `${d.manifest.id} ${d.manifest.description}`;
          mVec =
            typeof options.nlcModel.embed === 'function'
              ? options.nlcModel.embed(desc)
              : typeof options.nlcModel.infer === 'function'
                ? options.nlcModel.infer(desc, false, { generate: false })?.vector
                : null;
        }
        if (mVec) {
          const rawC = cosine(qVec, mVec);
          if (rawC >= 0.28 || bm25 > 0 || domainScore > 0) {
            semScore = Math.max(0, rawC) * 1.25;
          }
        }
      } catch {
        semScore = 0;
      }
    }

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
 * رتبه‌بندی تمام ۳۶ توانمندی مرکب با Embedding + شباهت واژگانی برای meta.tool_scores
 */
export function scoreCompositeCapabilities(registry, query, embeddingCortex = null) {
  const caps = registry?.capabilities?.list?.() || [];
  if (caps.length === 0) return [];
  const qTokens = new Set(tokenize(query));
  const qVec = embeddingCortex ? embeddingCortex.embed(query).vec : null;

  return caps
    .map((cap) => {
      const capToks = tokenize(`${cap.id} ${cap.family} ${cap.description}`);
      let lex = 0;
      for (const t of capToks) if (qTokens.has(t)) lex += 1;
      const lexScore = capToks.length ? lex / capToks.length : 0;
      let vecScore = 0;
      if (qVec && embeddingCortex) {
        const cVec = embeddingCortex.embed(`${cap.id} ${cap.description} ${cap.family}`).vec;
        vecScore = Math.max(0, cosine(qVec, cVec));
      }
      const score = Number((lexScore * 0.55 + vecScore * 0.45).toFixed(4));
      return { id: cap.id, family: cap.family, score, vecScore: Number(vecScore.toFixed(4)) };
    })
    .filter((x) => x.score > 0.08)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}

/**
 * Compute the canonical 16 APCA features in [0, 1] matching SCHEMA.md,
 * fused with EmbeddingCortex, Calibrator, CSLS margin, and DistributionShift signals.
 */
export function extractApca16Features(query, context = {}) {
  const q = normalizeQuery(query);
  const tokens = tokenize(query);
  const domains = context.domains || detectQueryDomains(query);
  const nlc = context.nlcOutput || null;
  const ragHits = context.ragHits || [];
  const ragTrace = context.ragTrace || null;
  const distShift = context.distributionShift || null;
  const memoryMatches = context.memoryMatches || [];
  const moduleStats = context.moduleStats || {};

  // 0: ambiguity
  const isVeryShort = tokens.length <= 2 && !/[0-9+\-*/=]/.test(q);
  const hasVagueRef = /^(این|آن|اون|چیز|چی|بگو|کمک|this|that|it|help|something|anything)\b/iu.test(q);
  const lowCslsMargin = ragTrace?.marginCSLS != null && ragTrace.marginCSLS < 0.12 ? 0.12 : 0;
  const ambiguity = clamp01(
    (isVeryShort ? 0.55 : 0.1) +
      (hasVagueRef ? 0.35 : 0) +
      (domains.length === 0 ? 0.25 : 0) +
      lowCslsMargin -
      (domains.includes('math') && /[0-9=]/.test(q) ? 0.2 : 0)
  );

  // 1: evidence_strength
  const topRagCal = ragHits[0]?.calibratedConfidence ?? ragHits[0]?.score ?? 0;
  const evidence_strength = clamp01(
    Math.max(
      topRagCal,
      domains.includes('math') || domains.includes('translation') || domains.includes('chemistry') || domains.includes('propositional') ? 0.85 : 0,
      domains.includes('philosophy') || domains.includes('literature') ? 0.72 : 0
    )
  );

  // 2: retrieval_relevance
  const retrieval_relevance = clamp01(ragHits[0]?.calibratedConfidence ?? ragHits[0]?.rawCosine ?? topRagCal);

  // 3: arithmetic_need
  const hasMathOp = /\d\s*[+\-*/^×÷]\s*\d/.test(q) || /\d*[a-z]\s*[+\-]\s*\d+\s*=\s*-?\d+/i.test(q);
  const hasLogicForm = /(همه|هر|هیچ|بعضی|اگر|آنگاه|all|every|no|some|if\s+.+then)/iu.test(q);
  const arithmetic_need = clamp01(hasMathOp ? 0.95 : hasLogicForm ? 0.75 : domains.includes('math') ? 0.55 : 0.05);

  // 4: tool_requirement
  const tool_requirement = clamp01(domains.length > 0 ? 0.85 : 0.2);

  // 5: contradiction_signal (includes BM25F vs Dense divergence!)
  const divSig = ragTrace?.bm25DenseDivergence ?? 0;
  const contradiction_signal = clamp01(Math.max(context.contradictionSignal ?? 0, divSig * 0.45));

  // 6: distribution_shift (Mahalanobis + NLC epistemicScore + char unknown ratio)
  const unknownRatio = q.length > 0 ? (q.match(/[^\p{L}\p{N}\s.,!?؟+\-*/^=()]/gu) || []).length / q.length : 0;
  const mahaShift = distShift?.shiftScore ?? 0;
  const distribution_shift = clamp01(
    Math.max(
      mahaShift,
      nlc?.uncertainty?.epistemicScore != null
        ? nlc.uncertainty.epistemicScore * 0.6 + unknownRatio * 0.4
        : unknownRatio + (domains.length === 0 ? 0.35 : 0.08)
    )
  );

  // 7: input_noise
  const repeatedChars = /(.)\1{4,}/.test(q) ? 0.4 : 0;
  const input_noise = clamp01(unknownRatio + repeatedChars + (tokens.length === 0 ? 0.6 : 0));

  // 8: task_complexity
  const task_complexity = clamp01(Math.min(1, domains.length * 0.28 + tokens.length / 25));

  // 9: memory_relevance (from vector cosine recall)
  const memory_relevance = clamp01(
    memoryMatches.length > 0
      ? Math.min(1, Math.max(memoryMatches[0].similarity ?? 0.4, 0.4 + memoryMatches.length * 0.12))
      : 0
  );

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

  // 12: confidence_margin (CSLS margin + NLC margin)
  const cslsMargin = ragTrace?.marginCSLS;
  const nlcMargin = nlc?.uncertainty?.confidence != null ? Math.abs(nlc.uncertainty.confidence - 0.5) * 2 : null;
  const confidence_margin = clamp01(
    cslsMargin != null && cslsMargin > 0
      ? Math.min(1, cslsMargin * 2.5)
      : nlcMargin != null
        ? nlcMargin
        : 1 - ambiguity
  );

  // 13: verification_availability (NLC checkpoint + Graph PPR + Deterministic solvers)
  const hasSolver =
    domains.length >= 2 ||
    hasMathOp ||
    hasLogicForm ||
    domains.includes('physics') ||
    domains.includes('chemistry') ||
    domains.includes('astronomy') ||
    domains.includes('coding') ||
    domains.includes('translation') ||
    domains.includes('literature') ||
    domains.includes('propositional');
  const hasNlc = Boolean(nlc);
  const hasGraph = Boolean(context.hasGraph);
  const verification_availability = clamp01(
    hasSolver ? 0.9 : domains.length > 0 && (hasNlc || hasGraph) ? 0.65 : domains.length > 0 ? 0.45 : hasNlc ? 0.3 : 0
  );

  // 14: remaining_budget (drops automatically on OOD distribution shift)
  const baseBudget = context.remainingBudget ?? 1.0;
  const remaining_budget = clamp01(distShift?.isOOD ? baseBudget * 0.55 : baseBudget);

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
 * Hybrid APCA Router backed by EmbeddingCortex + Tool RAG + 16 Features.
 */
export class APCARouter {
  constructor(registry, { nlcProvider = null, embeddingCortex = null } = {}) {
    this.registry = registry;
    this.nlcProvider = nlcProvider;
    this.embeddingCortex = embeddingCortex;
  }

  setEmbeddingCortex(cortex) {
    this.embeddingCortex = cortex || null;
  }

  _resolveNlc(query) {
    const provider =
      this.nlcProvider ||
      (typeof globalThis !== 'undefined' && globalThis.YCCA_NLC ? globalThis.YCCA_NLC : null);
    if (!provider) return { model: null, output: null };
    try {
      if (typeof provider.getStatus === 'function' && !provider.getStatus().loaded) {
        return { model: null, output: null };
      }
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
    const ec = context.embeddingCortex || this.embeddingCortex || null;
    const domains = detectQueryDomains(q);
    const { model: nlcModel, output: nlcOutput } = this._resolveNlc(q);

    const shortlist = retrieveTools(this.registry, q, domains, {
      topK: context.topK ?? 10,
      nlcModel,
      nlcOutput,
      embeddingCortex: ec,
    });
    const toolScores = scoreCompositeCapabilities(this.registry, q, ec);

    // Lightweight RAG/Shift preview from EmbeddingCortex when available
    const distShift = ec ? ec.measureShift(q) : { mahalanobis: 0, zScore: 0, shiftScore: 0.1, isOOD: false };
    let ragPreview = context.ragPreview || null;
    if (!ragPreview && ec && ec.chunks.length > 0 && q.length >= 2) {
      try {
        ragPreview = ec.search(q, { topK: 3, mode: 'cascade_ppr' });
      } catch {
        ragPreview = null;
      }
    }

    const features16 = extractApca16Features(q, {
      ...context,
      domains,
      nlcOutput,
      ragHits: context.ragHits || ragPreview?.hits || [],
      ragTrace: context.ragTrace || ragPreview?.trace || null,
      distributionShift: distShift,
      hasGraph: Boolean(ec?.graph?.size > 0),
      moduleStats: this.registry.getStats(),
    });

    const [
      ambiguity,
      evidence_strength,
      _retrievalRel,
      arithmetic_need,
      _toolReq,
      contradiction_signal,
      _distShiftFeat,
      input_noise,
      task_complexity,
      _memRel,
      _prevSucc,
      _errRate,
      confidence_margin,
      verification_availability,
      remaining_budget,
      risk_level,
    ] = features16;

    let strategy = 'knowledge_retrieval';
    const reasons = [];

    if (!q || input_noise > 0.75) {
      strategy = 'abstention';
      reasons.push('Empty or high-noise input.');
    } else if (risk_level >= 0.85 && evidence_strength < 0.7) {
      strategy = 'abstention';
      reasons.push('High-stakes domain without verified grounding.');
    } else if (
      (ambiguity >= 0.65 && domains.length === 0) ||
      (confidence_margin < 0.15 && verification_availability < 0.25 && domains.length === 0)
    ) {
      strategy = 'clarification';
      reasons.push('Underspecified prompt with low confidence margin and no verification source.');
    } else if (contradiction_signal >= 0.5) {
      strategy = 'independent_verification';
      reasons.push('Contradiction or BM25/Dense divergence requires cross-verification.');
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
      if (domains.includes('algebra') || (domains.includes('math') && /(?:1\s*\/\s*0|\b(?:sqrt|sin|cos|tan|log|ln)\(|[a-zA-Z]\s*(?:\^2|²)|درجه\s*[۲2]|ast_eval|solve_quadratic|solve_linear)/iu.test(q))) {
        const mathCap = /[a-zA-Z]\s*(?:\^2|²)|درجه\s*[۲2]|solve_quadratic/iu.test(q)
          ? 'math.solve_quadratic'
          : q.includes('=')
            ? 'math.solve_linear'
            : 'math.ast_eval';
        pushIfRegistered('math.engine', mathCap, 'g1');
      } else if (domains.includes('math') || domains.includes('logic')) {
        pushIfRegistered('math.logic', 'math.solve_or_prove', 'g1');
      }
      if (domains.includes('propositional')) {
        const logicCap = /⊢|\|-/.test(q)
          ? 'logic.natural_deduce'
          : /(جدول ارزش|truth[_\s]?table|توتولوژی|tautology|[¬∨∧→↔⊤⊥]|->|<->)/iu.test(q)
            ? 'logic.truth_table'
            : 'logic.dpll';
        pushIfRegistered('logic.engine', logicCap, 'g1');
      }
      if (domains.includes('chemistry') || domains.includes('chem')) {
        const chemCap = /(?:->|→)/.test(q) || /موازنه|balance/iu.test(q)
          ? 'chem.balance_equation'
          : /(?:عنصر|جدول تناوبی|عدد اتمی|element|periodic)/iu.test(q)
            ? 'chem.periodic_lookup'
            : 'chem.molar_mass';
        pushIfRegistered('science.chemistry', chemCap, 'g1');
      }
      if (domains.includes('physics') || domains.includes('mechanics') || domains.includes('dimensions')) {
        const physCap = /(≡|≢|ابعاد|dim_check|dimension)/iu.test(q)
          ? 'phys.dim_check'
          : /(ثابت|codata|پلانک|گرانش|بولتزمن|آووگادرو|سرعت نور)/iu.test(q)
            ? 'phys.constant_lookup'
            : 'math.compute_expression';
        pushIfRegistered('science.physics', physCap, 'g1');
      }
      if (domains.includes('astronomy') || domains.includes('aerospace')) {
        pushIfRegistered('astronomy.aerospace', 'math.compute_expression', 'g1');
      }
      if (domains.includes('coding') || domains.includes('engineering')) {
        pushIfRegistered('engineering.coding', 'logic.check_consistency', 'g1');
      }
      if (domains.includes('literature') || domains.includes('persian_poetry') || domains.includes('aruz')) {
        const litCap = /(قافیه|ردیف|رَوی|rhyme)/iu.test(q)
          ? 'lit.rhyme_detect'
          : /(آرایه|تشبیه|استعاره|تضاد|طباق|بلاغت|rhetoric)/iu.test(q)
            ? 'lit.rhetoric_detect'
            : 'lit.aruz_analyze';
        pushIfRegistered('literature.persian', litCap, 'g1');
      }
      if (domains.includes('translation') || domains.includes('language')) {
        pushIfRegistered('language.translation', 'local_dict_translate', 'g1');
      }
      if (domains.includes('fallacy') || domains.includes('argumentation')) {
        const argCap = /(ساختار استدلال|مقدمه و نتیجه|arg_structure)/iu.test(q)
          ? 'phil.arg_structure'
          : 'phil.fallacy_detect';
        pushIfRegistered('philosophy.argument', argCap, 'g1');
      }
      if (domains.includes('philosophy') || domains.includes('epistemology')) {
        if (!domains.includes('fallacy') && !domains.includes('argumentation')) {
          pushIfRegistered('philosophy.analysis', 'phil.traverse_concept_graph', 'g1');
        }
        pushIfRegistered('knowledge.rag', 'rag.bm25_retrieve', 'g1');
        if (/(اثبات|برهان|proof|logic|منطق)/iu.test(q)) {
          pushIfRegistered('math.logic', 'logic.extract_proof_steps', 'g1');
        }
      }
      if (domains.includes('knowledge') || domains.includes('rag') || steps.length === 0) {
        pushIfRegistered('knowledge.rag', 'rag.bm25_retrieve', 'g1');
      }

      const STRICT_TOOL_IDS = new Set([
        'math.engine',
        'logic.engine',
        'science.chemistry',
        'science.physics',
        'literature.persian',
        'philosophy.argument',
        'verification.verifier',
        'astronomy.aerospace',
        'engineering.coding',
      ]);
      for (const item of shortlist) {
        if (steps.length >= maxSteps) break;
        if (!shortlistIds.has(item.moduleId)) continue;
        if (STRICT_TOOL_IDS.has(item.moduleId)) continue;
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
      nlcCalibration: nlcOutput?.vector
        ? {
            category: nlcOutput.category,
            reasoning: nlcOutput.reasoning,
            uncertainty: nlcOutput.uncertainty,
          }
        : null,
      shortlist: shortlist.map((s) => ({
        id: s.moduleId,
        score: s.score,
        semScore: s.semScore,
        domain: s.manifest.domain,
      })),
      steps,
      meta: {
        ood: Boolean(distShift?.isOOD),
        shiftScore: distShift?.shiftScore ?? 0,
        mahalanobis: distShift?.mahalanobis ?? 0,
        tool_scores: toolScores,
        marginCSLS: ragPreview?.trace?.marginCSLS ?? null,
      },
    };
  }
}
