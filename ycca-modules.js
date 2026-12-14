/**
 * Stage 8 & Stage 12–13: Specialized Domain Modules & Local Dataset Adapters.
 *
 * Registers 7 specialized modules in ModuleRegistry:
 *   1. math.logic           (arithmetic, linear equations, DPLL syllogisms, proof steps)
 *   2. language.translation (Nader dictionary/fuzzy/glossary + FA/EN normalization)
 *   3. philosophy.analysis  (local epistemic/conceptual graph with "تحلیل چارچوبی")
 *   4. knowledge.rag        (LocalKnowledgeIndex: JSON/JSONL/CSV/MD/TXT, BM25 + NLC hybrid, anti-leakage)
 *   5. science.physics      (deterministic physics formulas, mechanics, SI unit conversions)
 *   6. astronomy.aerospace  (escape velocity, orbital speed, light travel time, solar system facts)
 *   7. engineering.coding   (Big-O complexity lookup, binary/hex/dec conversions, JSON/code checks)
 *
 * Strictly zero external network calls.
 * @module ycca-modules
 */

import { LocalKnowledgeIndex, parseLocalCorpusText } from './ycca-cog-rag.js';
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
    glossary: { type: 'object' },
  },
};

const BUILTIN_CORPUS = [
  {
    id: 'doc-proof-truth-1',
    source: 'ycca-corpus/epistemology-math.md#sec1',
    title: 'رابطهٔ اثبات ریاضی و حقیقت (Mathematical Proof vs Truth)',
    text: 'اثبات ریاضی یک زنجیرهٔ استنتاجی صوری از اصول موضوعه و قواعد استنتاج است، در حالی که حقیقت یک ویژگی معنایی یا تطابقی در یک ساختار یا مدل است. در منطق صوری، درستی (Soundness) تضمین می‌کند هر گزارهٔ اثبات‌پذیر در مدل‌های مجاز صادق است.',
    tags: ['اثبات', 'ریاضی', 'حقیقت', 'منطق', 'استنتاج', 'proof', 'truth', 'soundness', 'validity'],
    split: 'corpus',
  },
  {
    id: 'doc-proof-truth-2',
    source: 'ycca-corpus/godel-tarski.md#incompleteness',
    title: 'قضیهٔ ناتمامیت گودل و تعریف صدق تارسکی',
    text: 'بر پایهٔ قضیهٔ اول ناتمامیت گودل، در هر سامانهٔ صوری سازگار و به اندازهٔ کافی قوی که حساب مقدماتی را دربرگیرد، گزاره‌های صادقی وجود دارند که در همان سامانه اثبات‌پذیر نیستند؛ بنابراین مفهوم حقیقت فراتر از اثبات‌پذیری در یک نظام صوری ثابت است.',
    tags: ['گودل', 'ناتمامیت', 'اثبات', 'حقیقت', 'سازگاری', 'تارسکی', 'godel', 'incompleteness', 'truth', 'proof'],
    split: 'corpus',
  },
  {
    id: 'doc-apca-arch',
    source: 'ycca-corpus/SCHEMA.md#apca-strategies',
    title: 'معماری فراشناختی APCA و ۶ استراتژی کنترل',
    text: 'معماری APCA با ۱۶ ویژگی استاندارد یکی از ۶ استراتژی پاسخ مستقیم، بازیابی دانش، محاسبه با ابزار، راستی‌آزمایی مستقل، شفاف‌سازی یا امتناع صادقانه را انتخاب می‌کند تا از توهم جلوگیری شود.',
    tags: ['apca', 'فراشناخت', 'استراتژی', 'امتناع', 'راستی‌آزمایی', 'حافظه'],
    split: 'corpus',
  },
  {
    id: 'doc-ycca-memory',
    source: 'ycca-corpus/ycca-scientist-enriched.json#memory',
    title: 'حافظهٔ رویدادی و تثبیت دانش در YCCA',
    text: 'حافظه رویدادی تجربه‌های مشخص را همراه با زمینه و زمان نگه می‌دارد و تثبیت حافظه می‌تواند تجربه‌های تکرارشونده را به دانش فشرده‌تر تبدیل کند. فراشناخت شامل پایش و ارزیابی میزان اطمینان در تصمیم‌گیری است.',
    tags: ['حافظه', 'رویدادی', 'تثبیت', 'فراشناخت', 'اطمینان', 'ycca'],
    split: 'corpus',
  },
  {
    id: 'doc-logic-dpll',
    source: 'ycca-corpus/ycca-logic.js#sat',
    title: 'موتور منطق صوری YCCA و اثبات قیاس',
    text: 'موتور منطقی YCCA جملات فارسی و انگلیسی را به بندهای منطقی و حل‌گر SAT/DPLL تبدیل می‌کند و بدون حدس زدن، نتیجهٔ قطعی بله، خیر، نامشخص یا تناقض را همراه با گام‌های استنتاج برمی‌گرداند.',
    tags: ['منطق', 'قیاس', 'اثبات', 'استدلال', 'dpll', 'sat', 'سقراط'],
    split: 'corpus',
  },
  {
    id: 'doc-iran-capital',
    source: 'ycca-corpus/ycca-scientist-enriched.json#geo1',
    title: 'دانشنامهٔ جغرافیایی پایه',
    text: 'پایتخت ایران تهران است و بلندترین قله ایران دماوند است. پایتخت فرانسه پاریس و پایتخت ژاپن توکیو است.',
    tags: ['ایران', 'تهران', 'دماوند', 'پایتخت', 'فرانسه', 'پاریس', 'ژاپن', 'توکیو'],
    split: 'corpus',
  },
  {
    id: 'doc-physics-basics',
    source: 'ycca-corpus/physics-laws.md#mechanics',
    title: 'قوانین پایهٔ مکانیک نیوتنی و انرژی',
    text: 'قانون دوم نیوتن می‌گوید نیروی خالص برابر است با حاصل‌ضرب جرم در شتاب (F = m * a). انرژی جنبشی از رابطهٔ KE = 0.5 * m * v^2 و هم‌ارزی جرم و انرژی از رابطهٔ E = m * c^2 محاسبه می‌شود.',
    tags: ['فیزیک', 'نیوتن', 'نیرو', 'شتاب', 'انرژی', 'جنبشی', 'physics', 'force', 'kinetic'],
    split: 'corpus',
  },
  {
    id: 'doc-astro-escape',
    source: 'ycca-corpus/astronomy-reference.md#orbital',
    title: 'سرعت گریز زمین و فواصل نجومی',
    text: 'سرعت گریز از سطح زمین حدود ۱۱.۱۸۶ کیلومتر بر ثانیه است و فاصلهٔ متوسط زمین تا خورشید برابر یک واحد نجومی (۱۴۹,۵۹۷,۸۷۰.۷ کیلومتر، حدود ۸ دقیقه و ۱۹ ثانیه نوری) است.',
    tags: ['نجوم', 'فضا', 'سرعت گریز', 'مدار', 'زمین', 'خورشید', 'astronomy', 'escape velocity', 'orbit'],
    split: 'corpus',
  },
];

const CONCEPT_GRAPH = {
  proof: {
    fa: 'اثبات (Proof)',
    en: 'Formal Proof',
    definitionFa: 'در چارچوب منطق و ریاضیات، اثبات دنباله‌ای متناهی و بررسی‌پذیر از گام‌های استنتاجی است که از اصول موضوعه و قضایای پیشین آغاز می‌شود.',
    definitionEn: 'In formal logic and mathematics, a proof is a finite verifiable derivation from axioms using inference rules.',
  },
  truth: {
    fa: 'حقیقت (Truth)',
    en: 'Semantic Truth',
    definitionFa: 'در معناشناسی صوری (تارسکی) و معرفت‌شناسی، حقیقت ویژگی مطابقت یا برقراری یک گزاره در یک مدل یا واقعیت مرجع است، مستقل از اینکه فعلاً اثبات شده باشد.',
    definitionEn: 'In formal semantics (Tarski) and epistemology, truth is a semantic property of holding in a model/interpretation, distinct from syntactic provability.',
  },
  validity: {
    fa: 'اعتبار صوری (Validity)',
    en: 'Deductive Validity',
    definitionFa: 'استدلالی معتبر است که اگر مقدمات آن صادق باشند، محال باشد نتیجه‌اش کاذب شود؛ اعتبار به ساختار منطقی مربوط است نه صدق مادی مقدمات.',
    definitionEn: 'An argument is valid iff truth of premises guarantees truth of conclusion by logical form.',
  },
  soundness: {
    fa: 'استواری (Soundness)',
    en: 'Soundness',
    definitionFa: 'یک سامانه یا استدلال زمانی استوار است که هم معتبر (صوری) باشد و هم مقدمات/اصول آن صادق باشند؛ استواری پل میان اثبات و حقیقت است.',
    definitionEn: 'Soundness combines deductive validity with true premises/axioms, bridging syntax (proof) and semantics (truth).',
  },
  incompleteness: {
    fa: 'ناتمامیت (Incompleteness)',
    en: 'Gödel Incompleteness',
    definitionFa: 'در سامانه‌های صوری سازگارِ شامل حساب، همیشه گزاره‌های صادقی هست که درون همان سامانه نه اثبات می‌شوند و نه رد.',
    definitionEn: 'Consistent formal systems rich enough for arithmetic contain true statements unprovable within the system.',
  },
  knowledge: {
    fa: 'دانش و معرفت (Knowledge)',
    en: 'Epistemic Knowledge',
    definitionFa: 'در معرفت‌شناسی کلاسیک و سامانه‌های شناختی، دانش نیازمند باور توجیه‌شدهٔ مبتنی بر شواهد معتبر و آزمون‌پذیر است نه صرفِ تکرار زبانی.',
    definitionEn: 'In epistemology and cognitive systems, reliable knowledge requires evidence-grounded justification rather than unverified generation.',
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

function buildMathLogicModule(nlcAdapter = null) {
  const manifest = {
    id: 'math.logic',
    version: '1.1.0',
    domain: ['math', 'logic', 'reasoning'],
    capabilities: ['math.compute_expression', 'math.solve_linear_equation', 'logic.solve_syllogism', 'logic.extract_proof_steps'],
    description: 'Deterministic arithmetic calculator, single-variable linear equation solver, DPLL SAT syllogism prover, and optional NLC reasoning calibration.',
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

  const handler = async (input, context, catalog) => {
    const rawQuery = String(input.query || '').trim();
    const norm = (await catalog.invoke('lang.normalize_bilingual', { text: rawQuery })).normalized;
    const claims = [];
    const evidence = [];

    const eqMatch = norm.match(/([+\-]?\d*(?:\.\d+)?\s*[a-zA-Z]\s*(?:[+\-]\s*\d+(?:\.\d+)?)?\s*=\s*[+\-]?\d+(?:\.\d+)?)/);
    if (eqMatch) {
      const solved = await catalog.invoke('math.solve_linear_equation', { equation: eqMatch[1] });
      const hasOperator = /[+\-]/.test(eqMatch[1].split('=')[0].replace(/^\s*[+\-]?/, '')) || /\d\s*[a-zA-Z]/.test(eqMatch[1]);
      if (solved.solved && hasOperator) {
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

    const hasLogicalStructure =
      /[.؛\n].*[؟?]$/.test(norm) ||
      /(هر|همه|هیچ|بعضی|برخی|اگر|آنگاه|آیا|all|every|no|some|if\s+.+\s+then)/iu.test(norm);
    if (claims.length === 0 && hasLogicalStructure) {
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

    if (claims.length === 0 && /(اثبات|برهان|proof|logic|منطق)/iu.test(norm)) {
      const evId = 'math.logic:ev:proof-axiom';
      evidence.push({
        id: evId,
        source: 'formal-logic-definition',
        detail: 'Syntactic provability (Γ ⊢ φ) vs semantic entailment (Γ ⊨ φ): soundness bridges derivation to model truth.',
        strength: 0.92,
      });
      claims.push({
        id: 'math.logic:cl:proof-syntax',
        module: 'math.logic',
        text: 'در منطق ریاضی، اثبات‌پذیری (⊢) یک رابطهٔ نحوی و گام‌به‌گام از اصول است، در حالی که صدق/پیامد معنایی (⊨) در مدل‌ها تعریف می‌شود.',
        textEn: 'In mathematical logic, provability (⊢) is syntactic derivation from axioms, whereas truth/entailment (⊨) is semantic validity across models.',
        confidence: 0.92,
        evidence: [evId],
      });
    }

    // Optional NLC reasoning trace signal as supplementary evidence (never overrides symbolic solver)
    const activeNlc = context?.nlcAdapter || nlcAdapter;
    if (claims.length > 0 && activeNlc?.getStatus?.().loaded) {
      try {
        const r = activeNlc.reason(norm);
        if (r?.label) {
          evidence.push({
            id: 'math.logic:ev:nlc-reason',
            source: 'nlc-50m-cortex#reasoning-head',
            detail: `NLC reasoning head: label=${r.label}, confidence=${Number(r.confidence ?? 0).toFixed(3)}`,
            strength: 0.55,
          });
        }
      } catch {
        // ignore NLC optional signal error
      }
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
    version: '1.1.0',
    domain: ['language', 'translation', 'nader'],
    capabilities: ['lang.nader_translate_local', 'lang.nader_lookup_exact', 'lang.nader_fuzzy_match', 'lang.normalize_bilingual'],
    description: 'Nader dictionary, fuzzy spelling matcher (Levenshtein<=2), glossary enforcement, FA/EN normalization, and coverage tracking.',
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
    const target = raw
      .replace(/^(?:لطفاً\s*)?(?:ترجمه\s*کن|ترجمهٔ|ترجمه|معنی|به فارسی ترجمه کن|به انگلیسی ترجمه کن|translate(?:\s+to\s+\w+)?)\s*[:：\-]?\s*/iu, '')
      .replace(/^["'«»]+|["'«»]+$/gu, '')
      .trim() || raw;

    const res = await catalog.invoke('lang.nader_translate_local', {
      text: target,
      style: input.style || 'neutral',
      glossary: input.glossary || null,
    });

    const evId = 'language.translation:ev:nader';
    const coveragePct = Math.round((res.coverage || 0) * 100);
    const unknownNote = res.unknown?.length ? ` | unknown: [${res.unknown.join(', ')}]` : '';
    const fuzzyNote = res.fuzzyTerms?.length ? ` | fuzzy: [${res.fuzzyTerms.join(', ')}]` : '';

    const evidence = [
      {
        id: evId,
        source: 'nader-local-lexicon-adapter',
        detail: `Matched: ${res.matchedTerms?.join(', ') || 'none'} | coverage=${res.coverage}${fuzzyNote}${unknownNote}`,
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
        fuzzyTerms: res.fuzzyTerms || [],
        style: res.style,
      },
    };
  };

  return { manifest, handler };
}

function buildPhilosophyAnalysisModule() {
  const manifest = {
    id: 'philosophy.analysis',
    version: '1.1.0',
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
    if (/(دانش|معرفت|knowledge|epistem)/u.test(q)) matchedNodes.push('knowledge');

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

function buildKnowledgeRagModule(knowledgeIndex) {
  const manifest = {
    id: 'knowledge.rag',
    version: '1.2.0',
    domain: ['knowledge', 'rag', 'facts', 'reasoning'],
    capabilities: ['rag.bm25_retrieve', 'rag.format_citations', 'rag.assess_grounding_coverage'],
    description: 'Offline local multi-format RAG (BM25 + NLC cosine similarity, anti-leakage split guard, mandatory source citations).',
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

  const handler = async (input, context) => {
    if (context?.nlcAdapter) {
      knowledgeIndex.setNlcAdapter(context.nlcAdapter);
    }
    const res = knowledgeIndex.search(input.query, { topK: 3, minScore: 0.42 });

    const claims = [];
    const evidence = [];

    res.hits.forEach((hit, idx) => {
      const evId = `knowledge.rag:ev:${hit.doc.id || idx + 1}`;
      const strength = Number(Math.min(0.95, 0.45 + hit.tokenCoverage * 0.48 + hit.semScore * 0.15).toFixed(3));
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
      meta: {
        hits: res.hits.length,
        corpusSize: res.corpusSize,
        coverage: res.coverage,
        queryTokens: res.queryTokens,
        skippedEvalLeakage: knowledgeIndex.skippedEvalLeakage,
      },
    };
  };

  return { manifest, handler };
}

function buildPhysicsModule() {
  const manifest = {
    id: 'science.physics',
    version: '1.0.0',
    domain: ['physics', 'science', 'mechanics', 'units'],
    capabilities: ['math.compute_expression', 'math.verify_arithmetic_claim'],
    description: 'Deterministic classical mechanics, kinetic energy, Newton second law (F=ma), and SI unit conversions.',
    input_schema: STANDARD_INPUT_SCHEMA,
    output_schema: STANDARD_OUTPUT_SCHEMA,
    deterministic: true,
    sideEffects: false,
    permissions: ['compute'],
    fallback: ['knowledge.rag'],
    enabled: true,
    tests: ['m=5 a=3 force', '108 km/h to m/s'],
    examples: ['محاسبه نیرو برای m=5 و a=3', 'تبدیل 108 km/h به m/s'],
  };

  const handler = async (input) => {
    const q = normalizeForMatch(input.query);
    const claims = [];
    const evidence = [];

    // 1. Speed conversion: km/h -> m/s
    const kmhMatch = q.match(/(-?\d+(?:\.\d+)?)\s*(?:km\/h|kmh|کیلومتر\s*بر\s*ساعت)/iu);
    if (kmhMatch) {
      const kmh = Number(kmhMatch[1]);
      const ms = Number((kmh / 3.6).toFixed(4));
      const evId = 'science.physics:ev:unit-speed';
      evidence.push({ id: evId, source: 'si-unit-conversion#speed', detail: `${kmh} km/h ÷ 3.6 = ${ms} m/s`, strength: 1.0 });
      claims.push({
        id: 'science.physics:cl:unit-speed',
        module: 'science.physics',
        text: `تبدیل واحد سرعت: ${kmh} km/h برابر است با ${ms} m/s`,
        textEn: `Speed conversion: ${kmh} km/h = ${ms} m/s`,
        confidence: 1.0,
        evidence: [evId],
      });
    }

    // 2. Newton F = m * a
    const mMatch = q.match(/(?:m|mass|جرم)\s*[=:]?\s*(\d+(?:\.\d+)?)/i);
    const aMatch = q.match(/(?:a|accel|شتاب)\s*[=:]?\s*(\d+(?:\.\d+)?)/i);
    if (mMatch && aMatch) {
      const m = Number(mMatch[1]);
      const a = Number(aMatch[1]);
      const F = Number((m * a).toFixed(6));
      const evId = 'science.physics:ev:newton2';
      evidence.push({ id: evId, source: 'newton-second-law#F=ma', detail: `F = m*a = ${m} * ${a} = ${F} N`, strength: 1.0 });
      claims.push({
        id: 'science.physics:cl:newton2',
        module: 'science.physics',
        text: `بر پایهٔ قانون دوم نیوتن (F=m×a): نیرو برابر است با ${F} نیوتن`,
        textEn: `By Newton's second law (F=m*a): Force = ${F} N`,
        confidence: 1.0,
        evidence: [evId],
      });
    }

    // 3. Kinetic energy KE = 0.5 * m * v^2
    const vMatch = q.match(/(?:v|velocity|speed|سرعت)\s*[=:]?\s*(\d+(?:\.\d+)?)/i);
    if (mMatch && vMatch && /(انرژی|جنبشی|kinetic|energy)/iu.test(q)) {
      const m = Number(mMatch[1]);
      const v = Number(vMatch[1]);
      const ke = Number((0.5 * m * v * v).toFixed(6));
      const evId = 'science.physics:ev:kinetic';
      evidence.push({ id: evId, source: 'classical-mechanics#KE=0.5mv2', detail: `KE = 0.5 * ${m} * ${v}^2 = ${ke} J`, strength: 1.0 });
      claims.push({
        id: 'science.physics:cl:kinetic',
        module: 'science.physics',
        text: `انرژی جنبشی (KE=0.5×m×v²) برابر است با ${ke} ژول`,
        textEn: `Kinetic energy (KE=0.5*m*v^2) = ${ke} J`,
        confidence: 1.0,
        evidence: [evId],
      });
    }

    // 4. Conceptual Newton/energy explanation when no numeric args provided
    if (claims.length === 0 && /(فیزیک|نیوتن|نیرو|انرژی جنبشی|شتاب|physics|newton|kinetic|momentum)/iu.test(q)) {
      const evId = 'science.physics:ev:law-ref';
      evidence.push({
        id: evId,
        source: 'classical-mechanics-axioms',
        detail: 'F = m*a (N), KE = 0.5*m*v^2 (J), p = m*v (kg·m/s)',
        strength: 0.9,
      });
      claims.push({
        id: 'science.physics:cl:law-ref',
        module: 'science.physics',
        text: 'در مکانیک کلاسیک، قانون دوم نیوتن F=m×a، انرژی جنبشی KE=0.5×m×v² و تکانه p=m×v روابط قطعی و آزمون‌پذیر سامانه هستند.',
        textEn: 'In classical mechanics, Newton second law F=m*a, kinetic energy KE=0.5*m*v^2, and momentum p=m*v hold deterministically.',
        confidence: 0.9,
        evidence: [evId],
      });
    }

    const conf = claims.length ? Math.max(...claims.map((c) => c.confidence)) : 0;
    return { claims, evidence, conflicts: [], confidence: conf, meta: { module: 'science.physics', deterministic: true } };
  };

  return { manifest, handler };
}

function buildAstronomyModule() {
  const manifest = {
    id: 'astronomy.aerospace',
    version: '1.0.0',
    domain: ['astronomy', 'aerospace', 'space'],
    capabilities: ['math.compute_expression', 'rag.bm25_retrieve'],
    description: 'Deterministic orbital & escape velocity calculations, astronomical distance conversions (AU/light-minutes), and Solar System reference facts.',
    input_schema: STANDARD_INPUT_SCHEMA,
    output_schema: STANDARD_OUTPUT_SCHEMA,
    deterministic: true,
    sideEffects: false,
    permissions: ['compute'],
    fallback: ['knowledge.rag'],
    enabled: true,
    tests: ['سرعت گریز زمین چقدر است؟', '2 AU to km'],
    examples: ['سرعت گریز زمین چقدر است؟', 'تبدیل 1 AU به کیلومتر'],
  };

  const AU_KM = 149597870.7;
  const LIGHT_SPEED_KMS = 299792.458;

  const handler = async (input) => {
    const q = normalizeForMatch(input.query);
    const claims = [];
    const evidence = [];

    const auMatch = q.match(/(\d+(?:\.\d+)?)\s*(?:au|واحد\s*نجومی)/iu);
    if (auMatch) {
      const au = Number(auMatch[1]);
      const km = Math.round(au * AU_KM);
      const lightSec = Number((km / LIGHT_SPEED_KMS).toFixed(2));
      const evId = 'astronomy.aerospace:ev:au';
      evidence.push({ id: evId, source: 'iau-2012#au', detail: `${au} AU = ${km} km (${lightSec} light-seconds)`, strength: 1.0 });
      claims.push({
        id: 'astronomy.aerospace:cl:au',
        module: 'astronomy.aerospace',
        text: `${au} واحد نجومی برابر است با ${km.toLocaleString('en-US')} کیلومتر (زمان سفر نور: ${lightSec} ثانیه)`,
        textEn: `${au} AU = ${km.toLocaleString('en-US')} km (${lightSec} light-seconds)`,
        confidence: 1.0,
        evidence: [evId],
      });
    }

    if (claims.length === 0 && /(سرعت گریز|escape velocity)/iu.test(q)) {
      // v_e = sqrt(2 * GM_earth / R_earth) with GM = 3.986004418e14, R = 6371000m
      const ve = Math.sqrt((2 * 3.986004418e14) / 6371000) / 1000;
      const evId = 'astronomy.aerospace:ev:escape-earth';
      evidence.push({ id: evId, source: 'astrophysics#escape-velocity', detail: `v_e = sqrt(2GM/R) = ${ve.toFixed(3)} km/s (Earth)`, strength: 0.98 });
      claims.push({
        id: 'astronomy.aerospace:cl:escape-earth',
        module: 'astronomy.aerospace',
        text: `سرعت گریز از سطح زمین از رابطهٔ √(2GM/R) برابر است با ${ve.toFixed(3)} کیلومتر بر ثانیه.`,
        textEn: `Earth surface escape velocity from sqrt(2GM/R) = ${ve.toFixed(3)} km/s.`,
        confidence: 0.98,
        evidence: [evId],
      });
    }

    if (claims.length === 0 && /(نجوم|فضا|سیاره|مدار|کهکشان|خورشید|ماه|astronomy|orbit|planet|aerospace|satellite)/iu.test(q)) {
      const evId = 'astronomy.aerospace:ev:leo';
      const vOrb = Math.sqrt(3.986004418e14 / (6371000 + 400000)) / 1000;
      evidence.push({ id: evId, source: 'orbital-mechanics#vis-viva', detail: `Circular LEO (400 km altitude) orbital velocity = ${vOrb.toFixed(3)} km/s`, strength: 0.93 });
      claims.push({
        id: 'astronomy.aerospace:cl:leo',
        module: 'astronomy.aerospace',
        text: `در مدار دایره‌ای پایین زمین (ارتفاع ۴۰۰ کیلومتر)، سرعت مداری برابر است با ${vOrb.toFixed(3)} کیلومتر بر ثانیه.`,
        textEn: `At 400 km Low Earth Orbit, circular orbital speed = ${vOrb.toFixed(3)} km/s.`,
        confidence: 0.93,
        evidence: [evId],
      });
    }

    const conf = claims.length ? Math.max(...claims.map((c) => c.confidence)) : 0;
    return { claims, evidence, conflicts: [], confidence: conf, meta: { module: 'astronomy.aerospace', deterministic: true } };
  };

  return { manifest, handler };
}

function buildEngineeringCodingModule() {
  const manifest = {
    id: 'engineering.coding',
    version: '1.0.0',
    domain: ['coding', 'engineering', 'software', 'algorithms'],
    capabilities: ['logic.check_consistency', 'math.compute_expression'],
    description: 'Deterministic software engineering helper: Big-O complexity lookup, binary/hex/decimal base conversions, and local JSON validity diagnostics.',
    input_schema: STANDARD_INPUT_SCHEMA,
    output_schema: STANDARD_OUTPUT_SCHEMA,
    deterministic: true,
    sideEffects: false,
    permissions: ['compute'],
    fallback: ['knowledge.rag'],
    enabled: true,
    tests: ['0xff to decimal', 'Big-O of binary search'],
    examples: ['تبدیل 255 به باینری و هگز', 'پیچیدگی زمانی جستجوی دودویی (Binary Search)'],
  };

  const handler = async (input) => {
    const q = normalizeForMatch(input.query);
    const claims = [];
    const evidence = [];

    // 1. Hex/Binary/Decimal conversion
    const hexMatch = q.match(/0x([0-9a-f]+)/i);
    const decToBase = q.match(/(\d+)\s*(?:به|to)\s*(?:باینری|دودویی|هگز|hex|binary)/iu);
    if (hexMatch) {
      const val = parseInt(hexMatch[1], 16);
      const evId = 'engineering.coding:ev:hex';
      evidence.push({ id: evId, source: 'base-converter#hex', detail: `0x${hexMatch[1]} = ${val} (dec) = 0b${val.toString(2)}`, strength: 1.0 });
      claims.push({
        id: 'engineering.coding:cl:hex',
        module: 'engineering.coding',
        text: `تبدیل مبنا: 0x${hexMatch[1]} برابر است با ${val} در مبنای ۱۰ و ${val.toString(2)} در باینری.`,
        textEn: `Base conversion: 0x${hexMatch[1]} = ${val} (dec) = 0b${val.toString(2)}.`,
        confidence: 1.0,
        evidence: [evId],
      });
    } else if (decToBase) {
      const val = parseInt(decToBase[1], 10);
      const evId = 'engineering.coding:ev:dec';
      evidence.push({ id: evId, source: 'base-converter#dec', detail: `${val} -> bin=0b${val.toString(2)}, hex=0x${val.toString(16)}`, strength: 1.0 });
      claims.push({
        id: 'engineering.coding:cl:dec',
        module: 'engineering.coding',
        text: `تبدیل عدد ${val}: باینری 0b${val.toString(2)} و هگزادسیمال 0x${val.toString(16).toUpperCase()}.`,
        textEn: `Base conversion for ${val}: binary=0b${val.toString(2)}, hex=0x${val.toString(16).toUpperCase()}.`,
        confidence: 1.0,
        evidence: [evId],
      });
    }

    // 2. Algorithm Big-O complexity
    if (claims.length === 0 && /(binary search|جستجوی دودویی|پیچیدگی|big-o|quicksort|mergesort|الگوریتم|hash table)/iu.test(q)) {
      let summaryFa = 'پیچیدگی الگوریتم‌ها: جستجوی دودویی O(log n)، جدول درهم‌سازی (میانگین) O(1)، مرتب‌سازی ادغامی (Merge Sort) O(n log n) و مرتب‌سازی سریع در بدترین حالت O(n²).';
      let summaryEn = 'Algorithm complexities: Binary Search O(log n), Hash Table avg O(1), Merge Sort O(n log n), Quicksort worst O(n^2).';
      if (/(binary search|جستجوی دودویی)/iu.test(q)) {
        summaryFa = 'پیچیدگی زمانی جستجوی دودویی (Binary Search) روی آرایهٔ مرتب در بدترین حالت O(log n) و حافظهٔ نسخهٔ تکراری O(1) است.';
        summaryEn = 'Binary Search on a sorted array runs in O(log n) worst-case time and O(1) iterative space.';
      }
      const evId = 'engineering.coding:ev:bigo';
      evidence.push({ id: evId, source: 'algorithm-complexity-reference', detail: summaryEn, strength: 0.96 });
      claims.push({
        id: 'engineering.coding:cl:bigo',
        module: 'engineering.coding',
        text: summaryFa,
        textEn: summaryEn,
        confidence: 0.96,
        evidence: [evId],
      });
    }

    // 3. Inline JSON validator
    const jsonSnippet = String(input.query || '').match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (claims.length === 0 && jsonSnippet) {
      let valid = false;
      let errMsg = '';
      try {
        JSON.parse(jsonSnippet[1]);
        valid = true;
      } catch (e) {
        errMsg = String(e?.message || e);
      }
      const evId = 'engineering.coding:ev:json';
      evidence.push({ id: evId, source: 'json-syntax-parser', detail: valid ? 'Valid JSON structure' : `Invalid JSON: ${errMsg}`, strength: 1.0 });
      claims.push({
        id: 'engineering.coding:cl:json',
        module: 'engineering.coding',
        text: valid ? 'ساختار JSON معتبر است.' : `خطای نحوی JSON: ${errMsg}`,
        textEn: valid ? 'JSON syntax is valid.' : `JSON syntax error: ${errMsg}`,
        confidence: 1.0,
        evidence: [evId],
      });
    }

    const conf = claims.length ? Math.max(...claims.map((c) => c.confidence)) : 0;
    return { claims, evidence, conflicts: [], confidence: conf, meta: { module: 'engineering.coding', deterministic: true } };
  };

  return { manifest, handler };
}

/**
 * Hydrate additional local knowledge records from the local JSON/JSONL corpora
 * with strict anti-leakage filtering (never loads validation/val/test/ood).
 */
export async function loadLocalCorpusExtensions() {
  const extra = [];
  const tryReadText = async (relPath) => {
    try {
      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        const resp = await fetch(`./${relPath}`);
        if (resp.ok) return await resp.text();
      } else if (typeof process !== 'undefined' && process.versions?.node) {
        const fs = await import('node:fs/promises');
        return await fs.readFile(new URL(`./${relPath}`, import.meta.url), 'utf8');
      }
    } catch {
      return null;
    }
    return null;
  };

  for (const relPath of ['ycca-scientist-enriched_3176c654.json', 'nlc-logic-train.json', 'nlc-hybrid-starter.jsonl']) {
    const raw = await tryReadText(relPath);
    if (!raw) continue;
    try {
      const { chunks } = parseLocalCorpusText(raw, relPath, { antiLeakage: true });
      for (const ch of chunks.slice(0, 120)) {
        extra.push(ch);
      }
    } catch {
      // Skip malformed optional file
    }
  }

  return extra;
}

/**
 * Register all 7 specialized domain modules in the supplied ModuleRegistry
 * and return knowledgeIndex + registered module IDs.
 */
export function registerCoreModules(registry, extraCorpusDocs = [], options = {}) {
  const knowledgeIndex = options.knowledgeIndex || new LocalKnowledgeIndex([...BUILTIN_CORPUS, ...extraCorpusDocs]);
  if (options.nlcAdapter) {
    knowledgeIndex.setNlcAdapter(options.nlcAdapter);
  }

  const defs = [
    buildMathLogicModule(options.nlcAdapter || null),
    buildLanguageTranslationModule(),
    buildPhilosophyAnalysisModule(),
    buildKnowledgeRagModule(knowledgeIndex),
    buildPhysicsModule(),
    buildAstronomyModule(),
    buildEngineeringCodingModule(),
  ];
  for (const { manifest, handler } of defs) {
    registry.register(manifest, handler);
  }
  return {
    moduleIds: defs.map((d) => d.manifest.id),
    knowledgeIndex,
  };
}
