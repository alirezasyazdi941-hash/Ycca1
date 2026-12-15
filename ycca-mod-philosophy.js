/**
 * ماژول قطعی و آفلاین فلسفهٔ استدلال و مغالطه‌شناسی (Deterministic Philosophy & Argumentation Module)
 *   - phil.fallacy_detect: تشخیص مغالطه‌های رایج استدلالی (حمله شخصی ad_hominem، پهلوان‌پنبه، اکثریت، دوراهی کاذب، ...)
 *   - phil.arg_structure: استخراج ساختار مقدمه (Premises) و نتیجه (Conclusion) از متن فارسی/انگلیسی
 * بدون فراخوانی شبکه‌ای، بدون eval، کاملاً deterministic.
 * @module ycca-mod-philosophy
 */

const MODULE_ID = 'philosophy.argument';

const FALLACY_RULES = [
  {
    id: 'ad_hominem',
    nameFa: 'حملهٔ شخصی (Ad Hominem)',
    nameEn: 'Ad Hominem',
    patterns: [
      /(بی‌سواد|نادان|احمق|مغرض|فاسد|دروغگو|بیکار|دیوانه|حسود).{0,60}(پس|بنابراین|حرفش|نظرش|استدلالش|ادعایش|غلط|باطل|ارزشی ندارد)/iu,
      /(تو خودت|خودت هم|چون تو|تو کی هستی|شخصیت تو).{0,60}(غلط|نمی‌فهمی|نمی‌دانی|قابل قبول نیست)/iu,
      /(attacking the person|you are an? (?:idiot|fool|liar|hypocrite)|your character|ad\s*hominem)/iu,
    ],
    reason: 'به‌جای نقد گزاره یا استدلال، ویژگی شخصی گوینده هدف قرار گرفته است.',
  },
  {
    id: 'strawman',
    nameFa: 'پهلوان‌پنبه (Strawman)',
    nameEn: 'Strawman',
    patterns: [
      /(یعنی می‌گویی همه|پس تو طرفدار .* هستی|منظورت این است که کلاً)/iu,
      /(so you're saying|strawman|misrepresenting the argument)/iu,
    ],
    reason: 'موضع طرف مقابل تحریف یا ساده‌سازی افراطی شده و سپس رد شده است.',
  },
  {
    id: 'appeal_to_popularity',
    nameFa: 'توسل به اکثریت (Ad Populum)',
    nameEn: 'Appeal to Popularity',
    patterns: [
      /(همه می‌گویند|اکثریت مردم معتقدند|میلیون‌ها نفر قبول دارند).{0,50}(پس|بنابراین|حتماً درست|درست است)/iu,
      /(everyone believes|majority thinks|most people agree).{0,40}(therefore|so it must be true)/iu,
    ],
    reason: 'فراوانی باور عمومی به‌عنوان دلیل صدق منطقی تلقی شده است.',
  },
  {
    id: 'false_dilemma',
    nameFa: 'دوراهی کاذب (False Dilemma)',
    nameEn: 'False Dilemma',
    patterns: [
      /(یا با مایی یا بر ما|فقط دو راه وجود دارد|یا این است یا آن، راه سومی نیست)/iu,
      /(either you are with us or against us|only two choices|false dilemma)/iu,
    ],
    reason: 'گزینه‌های میانی و بدیل‌های ممکن نادیده گرفته شده‌اند.',
  },
  {
    id: 'slippery_slope',
    nameFa: 'شیب لغزنده (Slippery Slope)',
    nameEn: 'Slippery Slope',
    patterns: [
      /(اگر این اجازه داده شود.*حتماً به نابودی|یک قدم برداریم کار به فاجعه می‌کشد)/iu,
      /(if we allow this.*eventually|slippery slope)/iu,
    ],
    reason: 'زنجیرهٔ پیامدهای افراطی بدون اثبات علیت قطعی فرض گرفته شده است.',
  },
  {
    id: 'circular_reasoning',
    nameFa: 'مصادره به مطلوب / دور منطقی (Circular Reasoning)',
    nameEn: 'Circular Reasoning',
    patterns: [
      /(درست است چون خودش می‌گوید درست است|به این دلیل معتبر است که معتبر بودن آن بدیهی است)/iu,
      /(true because it is true|circular reasoning|begging the question)/iu,
    ],
    reason: 'نتیجه در خود مقدمه به‌طور پنهان یا آشکار مفروض گرفته شده است.',
  },
  {
    id: 'post_hoc',
    nameFa: 'علت کاذب / پسا-وقوع (Post Hoc)',
    nameEn: 'Post Hoc Ergo Propter Hoc',
    patterns: [
      /(بعد از آن رخ داد پس حتماً علتش|تا آمدیم این اتفاق افتاد پس تقصیر)/iu,
      /(happened after.*therefore caused by|post hoc)/iu,
    ],
    reason: 'تقدم زمانی به اشتباه به‌معنای رابطهٔ علی قطعی گرفته شده است.',
  },
];

function normalizeText(s) {
  return String(s ?? '')
    .normalize('NFC')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .trim();
}

function makeReject(capability, reason, steps = []) {
  return {
    claims: [],
    evidence: [],
    conflicts: [{ id: `cf:phil:${capability}:reject`, type: 'invalid_philosophy_input', between: [capability, reason], confidence: 1.0 }],
    confidence: 0,
    meta: { module: MODULE_ID, capability, steps: steps.length ? steps : [`Reject: ${reason}`], verifier: 'reject', error: reason },
  };
}

// ============================================================================
// Capability 1: phil.fallacy_detect
// ============================================================================
async function handleFallacyDetect(input = {}) {
  const raw = normalizeText(input.text ?? input.argument ?? input.query ?? '');
  if (!raw || raw.length < 6) {
    return makeReject('phil.fallacy_detect', 'Argument text is empty or too short for fallacy detection');
  }

  const steps = [`Scan argument (${raw.length} chars) against ${FALLACY_RULES.length} deterministic fallacy rules`];
  const detected = [];

  for (const rule of FALLACY_RULES) {
    for (const re of rule.patterns) {
      const m = re.exec(raw);
      if (m) {
        detected.push({
          type: rule.id,
          nameFa: rule.nameFa,
          nameEn: rule.nameEn,
          quote: m[0],
          reason: rule.reason,
        });
        steps.push(`Matched rule "${rule.id}" on span "${m[0]}"`);
        break;
      }
    }
  }

  const ref = 'ev:phil:fallacy_detect:1';
  const hasHit = detected.length > 0;
  return {
    claims: [
      {
        id: 'philosophy.argument:cl:fallacy_detect:1',
        module: MODULE_ID,
        capability: 'phil.fallacy_detect',
        text: hasHit
          ? `مغالطه(های) شناسایی‌شده: ${detected.map((d) => `${d.nameFa} [${d.type}] — ${d.reason}`).join(' | ')}`
          : 'در بررسی قاعده‌محور فعلی، الگوی مغالطهٔ صریح در متن شناسایی نشد.',
        textEn: hasHit
          ? `Detected fallacy/fallacies: ${detected.map((d) => `${d.nameEn} (${d.type})`).join(', ')}.`
          : 'No explicit informal fallacy rule matched the provided text.',
        value: { fallacies: detected, primary: detected[0]?.type || null },
        confidence: hasHit ? 0.91 : 0.6,
        evidence: [ref],
      },
    ],
    evidence: [
      {
        ref,
        id: ref,
        source: 'ycca-mod-philosophy#fallacy_rules',
        quote: hasHit ? detected.map((d) => `${d.type}:"${d.quote}"`).join(' ; ') : 'no_fallacy_matched',
        detail: steps.join(' ; '),
        score: hasHit ? 0.91 : 0.6,
        strength: hasHit ? 0.91 : 0.6,
      },
    ],
    conflicts: [],
    confidence: hasHit ? 0.91 : 0.6,
    meta: { module: MODULE_ID, capability: 'phil.fallacy_detect', fallacies: detected, steps, verifier: hasHit ? 'accept' : 'partial' },
  };
}

// ============================================================================
// Capability 2: phil.arg_structure
// ============================================================================
async function handleArgStructure(input = {}) {
  const raw = normalizeText(input.text ?? input.argument ?? input.query ?? '');
  if (!raw || raw.length < 6) {
    return makeReject('phil.arg_structure', 'Argument text too short to extract premise/conclusion structure');
  }

  const clauses = raw
    .split(/(?:[.!؟?؛;\n]+|(?:\s+(?:پس|بنابراین|در نتیجه|از این رو|زیرا|چون|therefore|thus|hence|so|because|since)\b))/iu)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  // Also preserve marker scanning on sentence boundaries
  const segments = raw
    .split(/[.!؟?؛;\n]+|(?=پس\s|بنابراین\s|در نتیجه\s|زیرا\s|چون\s|therefore\s|thus\s|hence\s|because\s)/iu)
    .map((s) => s.trim())
    .filter(Boolean);

  const premises = [];
  const conclusions = [];
  const neutral = [];
  const steps = [`Segmented argument into ${segments.length} clause(s)`];

  for (const seg of segments) {
    if (/^(?:پس|بنابراین|در نتیجه|از این رو|نتیجه می‌گیریم|therefore|thus|hence|consequently|so)\b/iu.test(seg)) {
      const cleaned = seg.replace(/^(?:پس|بنابراین|در نتیجه|از این رو|نتیجه می‌گیریم|therefore|thus|hence|consequently|so)\s*[,،:]?\s*/iu, '').trim();
      if (cleaned) conclusions.push(cleaned);
    } else if (/^(?:زیرا|چون|به دلیل اینکه|از آنجا که|because|since|given that)\b/iu.test(seg)) {
      const cleaned = seg.replace(/^(?:زیرا|چون|به دلیل اینکه|از آنجا که|because|since|given that)\s*[,،:]?\s*/iu, '').trim();
      if (cleaned) premises.push(cleaned);
    } else {
      neutral.push(seg);
    }
  }

  if (premises.length === 0 && neutral.length > 0 && conclusions.length > 0) {
    premises.push(...neutral);
  } else if (conclusions.length === 0 && neutral.length >= 2) {
    premises.push(...neutral.slice(0, -1));
    conclusions.push(neutral[neutral.length - 1]);
  } else if (neutral.length > 0) {
    premises.push(...neutral);
  }

  steps.push(`Extracted ${premises.length} premise(s) and ${conclusions.length} conclusion(s)`);
  const complete = premises.length >= 1 && conclusions.length >= 1;
  const ref = 'ev:phil:arg_structure:1';
  const conf = complete ? 0.88 : 0.6;
  return {
    claims: [
      {
        id: 'philosophy.argument:cl:arg_structure:1',
        module: MODULE_ID,
        capability: 'phil.arg_structure',
        text: `ساختار استدلال — مقدمات (${premises.length}): ${premises.join(' | ') || 'ندارد'} ← نتیجه: ${conclusions.join(' | ') || 'نامشخص'}`,
        value: { premises, conclusion: conclusions[0] || null, conclusions, clauseCount: clauses.length },
        confidence: conf,
        evidence: [ref],
      },
    ],
    evidence: [
      {
        ref,
        id: ref,
        source: 'ycca-mod-philosophy#arg_structure',
        quote: `Premises=[${premises.join('; ')}] -> Conclusion="${conclusions[0] || ''}"`,
        detail: steps.join(' ; '),
        score: conf,
        strength: conf,
      },
    ],
    conflicts: [],
    confidence: conf,
    meta: { module: MODULE_ID, capability: 'phil.arg_structure', premises, conclusions, steps, verifier: complete ? 'accept' : 'partial' },
  };
}

export function buildPhilosophyModule() {
  const manifest = {
    id: MODULE_ID,
    version: '1.0.0',
    domain: ['philosophy', 'argumentation', 'fallacy', 'critical_thinking'],
    capabilities: ['phil.fallacy_detect', 'phil.arg_structure'],
    description: 'Deterministic informal fallacy detector (ad_hominem, strawman, false_dilemma, etc.) and rule-based premise/conclusion argument extractor.',
    input_schema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        text: { type: 'string' },
        argument: { type: 'string' },
        capability: { type: 'string' },
      },
    },
    output_schema: {
      type: 'object',
      required: ['claims', 'evidence', 'confidence'],
      properties: {
        claims: { type: 'array' },
        evidence: { type: 'array' },
        conflicts: { type: 'array' },
        confidence: { type: 'number' },
        meta: { type: 'object' },
      },
    },
    deterministic: true,
    sideEffects: [],
    permissions: ['compute'],
    fallback: ['philosophy.analysis', 'knowledge.rag'],
    enabled: true,
    tests: ['تو بی‌سوادی پس حرفت غلط است => ad_hominem'],
    examples: ['تو خودت بی‌سوادی پس حرفت درباره علم غلط است', 'چون همه انسان‌ها فانی‌اند، پس سقراط فانی است'],
  };

  const handlers = {
    'phil.fallacy_detect': (input, ctx) => handleFallacyDetect(input, ctx),
    'phil.arg_structure': (input, ctx) => handleArgStructure(input, ctx),
  };

  const handler = async (input, ctx = {}) => {
    const cap = ctx?.capability || input?.capability;
    if (cap && handlers[cap]) return handlers[cap](input, ctx);
    const q = normalizeText(input?.text ?? input?.query ?? '');
    if (/(ساختار استدلال|مقدمه و نتیجه|arg_structure|premise|conclusion)/iu.test(q)) {
      return handleArgStructure(input, ctx);
    }
    return handleFallacyDetect(input, ctx);
  };

  return { manifest, handlers, handler };
}
