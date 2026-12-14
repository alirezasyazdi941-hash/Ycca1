/**
 * Stage 8: Minimum Specialized Domain Modules & Local Dataset Adapters.
 *
 * Registers 4 core modules in ModuleRegistry:
 *   1. math.logic           (arithmetic, linear equations, DPLL syllogisms, proof steps)
 *   2. language.translation (Nader dictionary/translation adapter + FA/EN normalization + coverage)
 *   3. philosophy.analysis  (local epistemic/conceptual graph with "تحلیل چارچوبی" tag)
 *   4. knowledge.rag        (pure local BM25 + local YCCA/logic datasets with mandatory citations)
 *
 * Strictly zero external network calls.
 * @module ycca-modules
 */

import { solve as dpllSolve } from './ycca-logic.js';

const STANDARD_OUTPUT_SCHEMA = {
  type: 'object',
  required: ['claims', 'evidence', 'confidence'],
  properties: {
    claims: { type: 'array' },
    evidence: { type: 'array' },
    conflicts: { type: 'array' },
    confidence: { type: 'number' },
    meta: { type: 'object' },
  },
};

const STANDARD_INPUT_SCHEMA = {
  type: 'object',
  required: ['query'],
  properties: {
    query: { type: 'string' },
    intent: { type: 'string' },
    lang: { type: 'string' },
    style: { type: 'string' },
  },
};

// Curated local knowledge corpus (always available offline in both Browser & Worker & Node)
const BUILTIN_CORPUS = [
  {
    id: 'doc-proof-truth-1',
    source: 'ycca-corpus/epistemology-math.md#sec1',
    title: 'رابطهٔ اثبات ریاضی و حقیقت (Mathematical Proof vs Truth)',
    text: 'اثبات ریاضی یک زنجیرهٔ استنتاجی صوری از اصول موضوعه و قواعد استنتاج است، در حالی که حقیقت یک ویژگی معنایی یا تطابقی در یک ساختار یا مدل است. در منطق صوری، درستی (Soundness) تضمین می‌کند هر گزارهٔ اثبات‌پذیر در مدل‌های مجاز صادق است.',
    tags: ['اثبات', 'ریاضی', 'حقیقت', 'منطق', 'استنتاج', 'proof', 'truth', 'soundness', 'validity'],
  },
  {
    id: 'doc-proof-truth-2',
    source: 'ycca-corpus/godel-tarski.md#incompleteness',
    title: 'قضیهٔ ناتمامیت گودل و تعریف صدق تارسکی',
    text: 'بر پایهٔ قضیهٔ اول ناتمامیت گودل، در هر سامانهٔ صوری سازگار و به اندازهٔ کافی قوی که حساب مقدماتی را دربرگیرد، گزاره‌های صادقی وجود دارند که در همان سامانه اثبات‌پذیر نیستند؛ بنابراین مفهوم حقیقت فراتر از اثبات‌پذیری در یک نظام صوری ثابت است.',
    tags: ['گودل', 'ناتمامیت', 'اثبات', 'حقیقت', 'سازگاری', 'تارسکی', 'godel', 'incompleteness', 'truth', 'proof'],
  },
  {
    id: 'doc-apca-arch',
    source: 'ycca-corpus/SCHEMA.md#apca-strategies',
    title: 'معماری فراشناختی APCA و ۶ استراتژی کنترل',
    text: 'معماری APCA با ۱۶ ویژگی استاندارد یکی از ۶ استراتژی پاسخ مستقیم، بازیابی دانش، محاسبه با ابزار، راستی‌آزمایی مستقل، شفاف‌سازی یا امتناع صادقانه را انتخاب می‌کند تا از توهم جلوگیری شود.',
    tags: ['apca', 'فراشناخت', 'استراتژی', 'امتناع', 'راستی‌آزمایی', 'حافظه'],
  },
  {
    id: 'doc-ycca-memory',
    source: 'ycca-corpus/ycca-scientist-enriched.json#memory',
    title: 'حافظهٔ رویدادی و تثبیت دانش در YCCA',
    text: 'حافظه رویدادی تجربه‌های مشخص را همراه با زمینه و زمان نگه می‌دارد و تثبیت حافظه می‌تواند تجربه‌های تکرارشونده را به دانش فشرده‌تر تبدیل کند. فراشناخت شامل پایش و ارزیابی میزان اطمینان در تصمیم‌گیری است.',
    tags: ['حافظه', 'رویدادی', 'تثبیت', 'فراشناخت', 'اطمینان', 'ycca'],
  },
  {
    id: 'doc-logic-dpll',
    source: 'ycca-corpus/ycca-logic.js#sat',
    title: 'موتور منطق صوری YCCA و اثبات قیاس',
    text: 'موتور منطقی YCCA جملات فارسی و انگلیسی را به بندهای منطقی و حل‌گر SAT/DPLL تبدیل می‌کند و بدون حدس زدن، نتیجهٔ قطعی بله، خیر، نامشخص یا تناقض را همراه با گام‌های استنتاج برمی‌گرداند.',
    tags: ['منطق', 'قیاس', 'اثبات', 'استدلال', 'dpll', 'sat', 'سقراط'],
  },
  {
    id: 'doc-iran-capital',
    source: 'ycca-corpus/ycca-scientist-enriched.json#geo1',
    title: 'دانشنامهٔ جغرافیایی پایه',
    text: 'پایتخت ایران تهران است و بلندترین قله ایران دماوند است. پایتخت فرانسه پاریس و پایتخت ژاپن توکیو است.',
    tags: ['ایران', 'تهران', 'دماوند', 'پایتخت', 'فرانسه', 'پاریس', 'ژاپن', 'توکیو'],
  },
];

// Local conceptual graph for philosophy.analysis
const CONCEPT_GRAPH = {
  proof: {
    fa: 'اثبات (Proof)',
    en: 'Formal Proof',
    definitionFa: 'در چارچوب منطق و ریاضیات، اثبات دنباله‌ای متناهی و بررسی‌پذیر از گام‌های استنتاجی است که از اصول موضوعه و قضایای پیشین آغاز می‌شود.',
    definitionEn: 'In formal logic and mathematics, a proof is a finite verifiable derivation from axioms using inference rules.',
    edges: [
      { target: 'validity', relFa: 'وابسته به اعتبار صوری گام‌ها است', relEn: 'depends on deductive validity' },
      { target: 'soundness', relFa: 'در سامانه‌های استوار، اثبات‌پذیری متضمن صدق معنایی است', relEn: 'with soundness, provability implies semantic truth' },
      { target: 'incompleteness', relFa: 'طبق ناتمامیت گودل، همه‌ٔ حقایق در یک سامانهٔ صوری ثابت اثبات‌پذیر نیستند', relEn: 'by Gödel incompleteness, provability does not exhaust truth' },
    ],
  },
  truth: {
    fa: 'حقیقت (Truth)',
    en: 'Semantic Truth',
    definitionFa: 'در معناشناسی صوری (تارسکی) و معرفت‌شناسی، حقیقت ویژگی مطابقت یا برقراری یک گزاره در یک مدل یا واقعیت مرجع است، مستقل از اینکه فعلاً اثبات شده باشد.',
    definitionEn: 'In formal semantics (Tarski) and epistemology, truth is a semantic property of holding in a model/interpretation, distinct from syntactic provability.',
    edges: [
      { target: 'proof', relFa: 'اثبات معیار صوری برای تصدیق حقیقت در یک نظریه است اما با آن این‌همانی ندارد', relEn: 'proof certifies truth within a system without being identical to it' },
      { target: 'evidence', relFa: 'در علوم تجربی و معرفت‌شناسی، دسترسی به حقیقت از طریق شواهد و آزمون‌پذیری است', relEn: 'in empirical epistemology, truth claims require calibrated evidence' },
    ],
  },
  validity: {
    fa: 'اعتبار صوری (Validity)',
    en: 'Deductive Validity',
    definitionFa: 'استدلالی معتبر است که اگر مقدمات آن صادق باشند، محال باشد نتیجه‌اش کاذب شود؛ اعتبار به ساختار منطقی مربوط است نه صدق مادی مقدمات.',
    definitionEn: 'An argument is valid iff truth of premises guarantees truth of conclusion by logical form.',
    edges: [],
  },
  soundness: {
    fa: 'استواری (Soundness)',
    en: 'Soundness',
    definitionFa: 'یک سامانه یا استدلال زمانی استوار است که هم معتبر (صوری) باشد و هم مقدمات/اصول آن صادق باشند؛ استواری پل میان اثبات و حقیقت است.',
    definitionEn: 'Soundness combines deductive validity with true premises/axioms, bridging syntax (proof) and semantics (truth).',
    edges: [],
  },
  incompleteness: {
    fa: 'ناتمامیت (Incompleteness)',
    en: 'Gödel Incompleteness',
    definitionFa: 'در سامانه‌های صوری سازگارِ شامل حساب، همیشه گزاره‌های صادقی هست که درون همان سامانه نه اثبات می‌شوند و نه رد.',
    definitionEn: 'Consistent formal systems rich enough for arithmetic contain true statements unprovable within the system.',
    edges: [],
  },
};

function normalizeForMatch(s) {
  return String(s || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\u200c/g, ' ')
    .toLowerCase()
    .trim();
}

function tokenizeRag(s) {
  return normalizeForMatch(s)
    .split(/[\s،,.;:!?؟()«»"'/\\]+/u)
    .filter((t) => t.length >= 2 && !['چیست', 'است', 'هست', 'را', 'در', 'به', 'از', 'با', 'که', 'یک', 'این', 'آن', 'what', 'is', 'the', 'and', 'of'].includes(t));
}

function buildMathLogicModule() {
  const manifest = {
    id: 'math.logic',
    version: '1.0.0',
    domain: ['math', 'logic', 'reasoning'],
    capabilities: ['math.compute_expression', 'math.solve_linear_equation', 'logic.solve_syllogism', 'logic.extract_proof_steps'],
    description: 'Deterministic arithmetic calculator, single-variable linear equation solver, and Persian/English DPLL SAT syllogism prover.',
    input_schema: STANDARD_INPUT_SCHEMA,
    output_schema: STANDARD_OUTPUT_SCHEMA,
    deterministic: true,
    sideEffects: false,
    permissions: ['compute'],
    fallback: ['knowledge.rag'],
    enabled: true,
    tests: ['2+3*4=14', '2x+3=7 => x=2', 'همه انسان‌ها فانی هستند. سقراط انسان است. سقراط فانی است؟'],
    examples: ['2+3×4', '2x+3=7', 'همه انسان‌ها فانی هستند. سقراط انسان است. سقراط فانی است؟'],
  };

  const handler = async (input, _context, catalog) => {
    const rawQuery = String(input.query || '').trim();
    const norm = (await catalog.invoke('lang.normalize_bilingual', { text: rawQuery })).normalized;
    const claims = [];
    const evidence = [];

    // 1. Check linear equation like "2x+3=7" or "solve 2x + 3 = 7"
    const eqMatch = norm.match(/([+\-]?\d*(?:\.\d+)?\s*[a-zA-Z]\s*(?:[+\-]\s*\d+(?:\.\d+)?)?\s*=\s*[+\-]?\d+(?:\.\d+)?)/);
    if (eqMatch) {
      const solved = await catalog.invoke('math.solve_linear_equation', { equation: eqMatch[1] });
      if (solved.solved) {
        const evId = 'math.logic:ev:eq';
        evidence.push({
          id: evId,
          source: 'deterministic-algebra-solver',
          detail: `Equation "${eqMatch[1]}" -> steps: ${solved.steps.join(' ; ')}`,
          strength: 1.0,
        });
        claims.push({
          id: 'math.logic:cl:eq',
          module: 'math.logic',
          text: `حل معادلهٔ ${eqMatch[1]} برابر است با ${solved.variable} = ${solved.value}`,
          textEn: `Solving ${eqMatch[1]} yields ${solved.variable} = ${solved.value}`,
          confidence: 1.0,
          evidence: [evId],
        });
      }
    }

    // 2. Check arithmetic expression like "2+3×4" or "2 + 3 * 4"
    if (claims.length === 0) {
      const cleanedExpr = norm
        .replace(/[=؟?]/g, ' ')
        .replace(/×/g, '*')
        .replace(/÷/g, '/')
        .replace(/−/g, '-');
      const exprMatch = cleanedExpr.match(/([+\-]?\d+(?:\.\d+)?(?:\s*[+\-*/^]\s*[+\-]?\(?\d+(?:\.\d+)?\)?)+)/);
      if (exprMatch) {
        const expr = exprMatch[1].trim();
        const calc = await catalog.invoke('math.compute_expression', { expression: expr });
        if (calc && calc.value !== null) {
          const evId = 'math.logic:ev:arith';
          evidence.push({
            id: evId,
            source: 'deterministic-arithmetic-evaluator',
            detail: `Expression "${expr}" evaluated with operator precedence = ${calc.value}`,
            strength: 1.0,
          });
          claims.push({
            id: 'math.logic:cl:arith',
            module: 'math.logic',
            text: `حاصل عبارت ${expr} برابر است با ${calc.value}`,
            textEn: `The value of ${expr} equals ${calc.value}`,
            confidence: 1.0,
            evidence: [evId],
          });
        }
      }
    }

    // 3. Syllogism / Formal Logic via ycca-logic.js SAT/DPLL
    const hasLogicalStructure =
      /[.؛\n].*[؟?]$/.test(norm) ||
      /(هر|همه|هیچ|بعضی|برخی|اگر|آنگاه|آیا|all|every|no|some|if\s+.+\s+then)/iu.test(norm);
    if (claims.length === 0 && hasLogicalStructure) {
      // Ensure question ends with ؟ or ? if it looks like a logical inference
      const logicText = /[؟?]$/.test(norm) ? norm : `${norm}؟`;
      const res = dpllSolve(logicText);
      if (res && res.answer && res.answer !== null && !res.error) {
        const evId = 'math.logic:ev:dpll';
        const usedStr = (res.used || []).join(' | ') || 'DPLL SAT refutation';
        const stepsStr = (res.steps || []).join(' ; ') || 'SAT consistency check';
        evidence.push({
          id: evId,
          source: 'ycca-logic.js#dpllSolve',
          detail: `Premises: ${usedStr} | Steps: ${stepsStr}`,
          strength: res.answer === 'نامشخص' ? 0.65 : 0.98,
        });
        claims.push({
          id: 'math.logic:cl:dpll',
          module: 'math.logic',
          text: `نتیجهٔ استنتاج صوری (DPLL): پاسخ: ${res.answer}`,
          textEn: `Formal DPLL deduction result: ${res.answer}`,
          confidence: res.answer === 'نامشخص' ? 0.65 : 0.98,
          evidence: [evId],
        });
      }
    }

    // 4. Conceptual mathematical-proof support for proof/truth inquiries
    if (claims.length === 0 && /(اثبات|برهان|proof|logic|منطق)/iu.test(norm)) {
      const evId = 'math.logic:ev:proof-axiom';
      evidence.push({
        id: evId,
        source: 'formal-logic-definition',
        detail: 'Syntactic provability (Γ ⊢ φ) vs semantic entailment (Γ ⊨ φ): soundness bridges derivation to model truth.',
        strength: 0.9,
      });
      claims.push({
        id: 'math.logic:cl:proof-syntax',
        module: 'math.logic',
        text: 'در منطق ریاضی، اثبات‌پذیری (⊢) یک رابطهٔ نحوی و گام‌به‌گام از اصول است، در حالی که صدق/پیامد معنایی (⊨) در مدل‌ها تعریف می‌شود.',
        textEn: 'In mathematical logic, provability (⊢) is syntactic derivation from axioms, whereas truth/entailment (⊨) is semantic validity across models.',
        confidence: 0.9,
        evidence: [evId],
      });
    }

    const conf = claims.length > 0 ? Math.max(...claims.map((c) => c.confidence)) : 0;
    return {
      claims,
      evidence,
      conflicts: [],
      confidence: conf,
      meta: { module: 'math.logic', deterministic: true },
    };
  };

  return { manifest, handler };
}

function buildLanguageTranslationModule() {
  const manifest = {
    id: 'language.translation',
    version: '1.0.0',
    domain: ['language', 'translation', 'nader'],
    capabilities: ['lang.nader_translate_local', 'lang.nader_lookup_exact', 'lang.normalize_bilingual'],
    description: 'Nader dictionary & local bilingual Persian/English translator with ZWNJ normalization, coverage scoring, and unknown token tracking.',
    input_schema: STANDARD_INPUT_SCHEMA,
    output_schema: STANDARD_OUTPUT_SCHEMA,
    deterministic: true,
    sideEffects: false,
    permissions: ['lexicon'],
    fallback: ['knowledge.rag'],
    enabled: true,
    tests: ['Hello friend => سلام دوست'],
    examples: ['Hello friend', 'ترجمه کن: Hello friend', 'translate proof'],
  };

  const handler = async (input, _context, catalog) => {
    const raw = String(input.query || '').trim();
    // Strip common command prefixes to isolate target text
    const target = raw
      .replace(/^(?:لطفاً\s*)?(?:ترجمه\s*کن|ترجمهٔ|ترجمه|معنی|به فارسی ترجمه کن|به انگلیسی ترجمه کن|translate(?:\s+to\s+\w+)?)\s*[:：\-]?\s*/iu, '')
      .replace(/^["'«»]+|["'«»]+$/gu, '')
      .trim() || raw;

    const res = await catalog.invoke('lang.nader_translate_local', {
      text: target,
      style: input.style || 'neutral',
    });

    const evId = 'language.translation:ev:nader';
    const coveragePct = Math.round((res.coverage || 0) * 100);
    const unknownNote = res.unknown?.length ? ` | unknown: [${res.unknown.join(', ')}]` : '';

    const evidence = [
      {
        id: evId,
        source: 'nader-local-lexicon-adapter',
        detail: `Matched: ${res.matchedTerms?.join(', ') || 'none'} | coverage=${res.coverage}${unknownNote}`,
        strength: Math.max(0.25, res.coverage || 0),
      },
    ];

    const claims =
      res.coverage > 0
        ? [
            {
              id: 'language.translation:cl:1',
              module: 'language.translation',
              text: `ترجمهٔ محلی: «${res.translation}» (پوشش واژگان: ${coveragePct}%${res.unknown?.length ? `، واژگان ناشناخته: ${res.unknown.join('، ')}` : ''})`,
              textEn: `Local translation: "${res.translation}" (coverage: ${coveragePct}%)`,
              confidence: Math.max(0.4, res.coverage),
              evidence: [evId],
            },
          ]
        : [];

    return {
      claims,
      evidence,
      conflicts: [],
      confidence: claims.length ? claims[0].confidence : 0.1,
      meta: {
        translation: res.translation,
        coverage: res.coverage,
        unknown: res.unknown,
        style: res.style,
      },
    };
  };

  return { manifest, handler };
}

function buildPhilosophyAnalysisModule() {
  const manifest = {
    id: 'philosophy.analysis',
    version: '1.0.0',
    domain: ['philosophy', 'epistemology', 'conceptual'],
    capabilities: ['phil.traverse_concept_graph', 'phil.frame_epistemic_bounds', 'phil.assess_incompleteness_context'],
    description: 'Local conceptual & epistemic graph analyzer explicitly tagged as framework-based analysis (تحلیل چارچوبی).',
    input_schema: STANDARD_INPUT_SCHEMA,
    output_schema: STANDARD_OUTPUT_SCHEMA,
    deterministic: true,
    sideEffects: false,
    permissions: ['graph'],
    fallback: ['knowledge.rag'],
    enabled: true,
    tests: ['رابطهٔ اثبات ریاضی و حقیقت چیست؟'],
    examples: ['رابطهٔ اثبات ریاضی و حقیقت چیست؟', 'What is the difference between validity and soundness?'],
  };

  const handler = async (input) => {
    const q = normalizeForMatch(input.query);
    const matchedNodes = [];

    if (/(اثبات|برهان|proof)/u.test(q)) matchedNodes.push('proof');
    if (/(حقیقت|صدق|truth)/u.test(q)) matchedNodes.push('truth');
    if (/(اعتبار|validity)/u.test(q)) matchedNodes.push('validity');
    if (/(استوار|soundness)/u.test(q)) matchedNodes.push('soundness');
    if (/(گودل|ناتمامیت|incomplete|godel)/u.test(q)) matchedNodes.push('incompleteness');

    // Ensure proof/truth queries also pull soundness & incompleteness from graph
    if (matchedNodes.includes('proof') && matchedNodes.includes('truth')) {
      if (!matchedNodes.includes('soundness')) matchedNodes.push('soundness');
      if (!matchedNodes.includes('incompleteness')) matchedNodes.push('incompleteness');
    }

    const claims = [];
    const evidence = [];

    for (const key of matchedNodes) {
      const node = CONCEPT_GRAPH[key];
      if (!node) continue;
      const evId = `philosophy.analysis:ev:${key}`;
      evidence.push({
        id: evId,
        source: `local-concept-graph#${key}`,
        detail: `${node.fa} — ${node.en}`,
        strength: 0.85,
      });
      claims.push({
        id: `philosophy.analysis:cl:${key}`,
        module: 'philosophy.analysis',
        text: `[تحلیل چارچوبی] ${node.fa}: ${node.definitionFa}`,
        textEn: `[Framework Analysis] ${node.en}: ${node.definitionEn}`,
        confidence: 0.84,
        evidence: [evId],
      });
    }

    if (matchedNodes.includes('proof') && matchedNodes.includes('truth')) {
      const evRel = 'philosophy.analysis:ev:proof-truth-bridge';
      evidence.push({
        id: evRel,
        source: 'local-concept-graph#proof->truth',
        detail: 'Soundness (⊢ ⇒ ⊨) vs Gödel Incompleteness (∃φ: ⊨φ ∧ ⊬φ)',
        strength: 0.88,
      });
      claims.push({
        id: 'philosophy.analysis:cl:relation',
        module: 'philosophy.analysis',
        text: '[تحلیل چارچوبی] جمع‌بندی رابطه: در سامانه‌های صوری استوار، هر اثبات ریاضی به حقیقت در مدل می‌انجامد؛ اما طبق قضیهٔ ناتمامیت گودل، حقیقت ریاضی گسترده‌تر از اثبات‌پذیری درون یک نظام صوری ثابت است.',
        textEn: '[Framework Analysis] Synthesis: In sound formal systems proof implies truth, yet by Gödel incompleteness semantic truth exceeds provability within any fixed consistent formal system.',
        confidence: 0.86,
        evidence: [evRel],
      });
    }

    const conf = claims.length > 0 ? Number((claims.reduce((s, c) => s + c.confidence, 0) / claims.length).toFixed(4)) : 0;
    return {
      claims,
      evidence,
      conflicts: [],
      confidence: conf,
      meta: {
        tag: 'تحلیل چارچوبی',
        matchedConcepts: matchedNodes,
      },
    };
  };

  return { manifest, handler };
}

function buildKnowledgeRagModule(externalCorpusDocs = []) {
  const corpus = [...BUILTIN_CORPUS, ...externalCorpusDocs];

  const manifest = {
    id: 'knowledge.rag',
    version: '1.0.0',
    domain: ['knowledge', 'rag', 'facts', 'reasoning'],
    capabilities: ['rag.bm25_retrieve', 'rag.format_citations', 'rag.assess_grounding_coverage'],
    description: 'Offline local BM25 knowledge retriever over built-in YCCA corpora with mandatory source citations.',
    input_schema: STANDARD_INPUT_SCHEMA,
    output_schema: STANDARD_OUTPUT_SCHEMA,
    deterministic: true,
    sideEffects: false,
    permissions: ['local_corpus'],
    fallback: [],
    enabled: true,
    tests: ['رابطه اثبات ریاضی و حقیقت', 'پایتخت ایران چیست؟'],
    examples: ['پایتخت ایران چیست؟', 'فراشناخت چیست؟', 'رابطهٔ اثبات ریاضی و حقیقت چیست؟'],
  };

  const handler = async (input) => {
    const qTokens = tokenizeRag(input.query);
    if (qTokens.length === 0) {
      return { claims: [], evidence: [], conflicts: [], confidence: 0, meta: { hits: 0 } };
    }

    const docs = corpus.map((doc) => {
      const hayTokens = tokenizeRag(`${doc.title || ''} ${doc.text} ${(doc.tags || []).join(' ')}`);
      const tf = new Map();
      for (const t of hayTokens) tf.set(t, (tf.get(t) || 0) + 1);
      return { doc, hayTokens, tf, len: hayTokens.length || 1 };
    });

    const N = docs.length;
    const avgLen = docs.reduce((s, d) => s + d.len, 0) / Math.max(1, N);
    const df = new Map();
    for (const d of docs) {
      for (const t of new Set(d.hayTokens)) df.set(t, (df.get(t) || 0) + 1);
    }

    const k1 = 1.2;
    const b = 0.75;
    const scored = docs
      .map((d) => {
        let bm25 = 0;
        let overlap = 0;
        for (const qt of qTokens) {
          const f = d.tf.get(qt) || 0;
          if (f > 0) overlap += 1;
          const nq = df.get(qt) || 0;
          const idf = Math.log(1 + (N - nq + 0.5) / (nq + 0.5));
          bm25 += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avgLen)));
        }
        const coverage = overlap / qTokens.length;
        const score = bm25 * 0.65 + coverage * 1.5;
        return { doc: d.doc, score, coverage, overlap };
      })
      .filter((x) => x.overlap > 0 && x.score >= 0.4)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    const claims = [];
    const evidence = [];

    scored.forEach((hit, idx) => {
      const evId = `knowledge.rag:ev:${hit.doc.id || idx + 1}`;
      const strength = Number(Math.min(0.95, 0.45 + hit.coverage * 0.5).toFixed(3));
      evidence.push({
        id: evId,
        source: hit.doc.source || `local-corpus#${hit.doc.id}`,
        detail: `${hit.doc.title || 'Fact'}: ${hit.doc.text}`,
        strength,
      });
      claims.push({
        id: `knowledge.rag:cl:${hit.doc.id || idx + 1}`,
        module: 'knowledge.rag',
        text: `${hit.doc.text} (منبع: ${hit.doc.source})`,
        textEn: `${hit.doc.text} (Source: ${hit.doc.source})`,
        confidence: strength,
        evidence: [evId],
      });
    });

    const conf = claims.length > 0 ? Math.max(...claims.map((c) => c.confidence)) : 0;
    return {
      claims,
      evidence,
      conflicts: [],
      confidence: conf,
      meta: { hits: scored.length, queryTokens: qTokens },
    };
  };

  return { manifest, handler };
}

/**
 * Optionally hydrate additional local knowledge records from the local JSON corpora
 * (never makes external network requests).
 */
export async function loadLocalCorpusExtensions() {
  const extra = [];
  const tryReadJson = async (relPath) => {
    try {
      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        const resp = await fetch(`./${relPath}`);
        if (resp.ok) return await resp.json();
      } else if (typeof process !== 'undefined' && process.versions?.node) {
        const fs = await import('node:fs/promises');
        const raw = await fs.readFile(new URL(`./${relPath}`, import.meta.url), 'utf8');
        return JSON.parse(raw);
      }
    } catch {
      return null;
    }
    return null;
  };

  const scientist = await tryReadJson('ycca-scientist-enriched_3176c654.json');
  if (scientist && Array.isArray(scientist.knowledge)) {
    scientist.knowledge.slice(0, 120).forEach((line, i) => {
      if (typeof line === 'string' && line.trim()) {
        extra.push({
          id: `sci-${i + 1}`,
          source: `ycca-scientist-enriched_3176c654.json#k${i + 1}`,
          title: 'YCCA Local Knowledge',
          text: line.trim(),
          tags: [],
        });
      }
    });
  }

  const logicTrain = await tryReadJson('nlc-logic-train.json');
  if (logicTrain && Array.isArray(logicTrain.examples)) {
    logicTrain.examples.slice(0, 50).forEach((ex, i) => {
      if (ex?.input && ex?.target) {
        extra.push({
          id: `logic-ex-${i + 1}`,
          source: `nlc-logic-train.json#${ex.id || i + 1}`,
          title: 'YCCA Logic Relation',
          text: `${ex.input} → ${ex.target}`,
          tags: ex.concepts || [],
        });
      }
    });
  }

  return extra;
}

/**
 * Register all 4 core specialized modules in the supplied ModuleRegistry.
 */
export function registerCoreModules(registry, extraCorpusDocs = []) {
  const defs = [
    buildMathLogicModule(),
    buildLanguageTranslationModule(),
    buildPhilosophyAnalysisModule(),
    buildKnowledgeRagModule(extraCorpusDocs),
  ];
  for (const { manifest, handler } of defs) {
    registry.register(manifest, handler);
  }
  return defs.map((d) => d.manifest.id);
}
