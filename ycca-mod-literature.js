/**
 * ماژول قطعی و آفلاین ادبیات فارسی، عروض و بلاغت (Deterministic Persian Literature, Aruz & Rhetoric Module)
 *   - lit.aruz_analyze: هجابندی فارسی (کوتاه U / بلند -) و تطبیق DP با بحرهای کلاسیک عروضی
 *   - lit.rhyme_detect: تشخیص ردیف و حرف رَوی/قافیه در ابیات فارسی
 *   - lit.rhetoric_detect: تشخیص آرایه‌های تشبیه، استعارهٔ اضافی، تضاد/طباق، جناس و مراعات‌النظیر با الگوهای قطعی
 * بدون فراخوانی شبکه‌ای، بدون eval، کاملاً deterministic.
 * @module ycca-mod-literature
 */

const MODULE_ID = 'literature.persian';

// اوزان و بحرهای پرکاربرد شعر کلاسیک فارسی (U = هجای کوتاه، - = هجای بلند)
const ARUZ_METERS = Object.freeze([
  { id: 'hazaj_salem', name: 'هزج مثمن سالم', afaeil: 'مفاعیلن مفاعیلن مفاعیلن مفاعیلن', pattern: 'U---U---U---U---' },
  { id: 'hazaj_akhrab_makfuf', name: 'هزج مثمن اخرب مکفوف محذوف', afaeil: 'مفعول مفاعیل مفاعیل فعولن', pattern: '--UU--UU--UU--' },
  { id: 'hazaj_mosaddas_mahzuf', name: 'هزج مسدس محذوف', afaeil: 'مفاعیلن مفاعیلن فعولن', pattern: 'U---U---U--' },
  { id: 'ramal_mosamman_mahzuf', name: 'رمل مثمن محذوف', afaeil: 'فاعلاتن فاعلاتن فاعلاتن فاعلن', pattern: '-U---U---U---U-' },
  { id: 'ramal_mosamman_makhbun', name: 'رمل مثمن مخبون محذوف', afaeil: 'فاعلاتن فعلاتن فعلاتن فعلن', pattern: '-U--UU--UU--UU-' },
  { id: 'ramal_mosaddas_mahzuf', name: 'رمل مسدس محذوف', afaeil: 'فاعلاتن فاعلاتن فاعلن', pattern: '-U---U---U-' },
  { id: 'mojtas_makhbun', name: 'مجتث مثمن مخبون محذوف', afaeil: 'مفاعلن فعلاتن مفاعلن فعلن', pattern: 'U-U-UU--U-U-UU-' },
  { id: 'mozare_akhrab_makfuf', name: 'مضارع مثمن اخرب مکفوف محذوف', afaeil: 'مفعول فاعلات مفاعیل فاعلن', pattern: '--U-U-UU--U-U-' },
  { id: 'motaqareb_mahzuf', name: 'متقارب مثمن محذوف', afaeil: 'فعولن فعولن فعولن فعول', pattern: 'U--U--U--U-' },
  { id: 'khafif_mosaddas', name: 'خفیف مسدس مخبون', afaeil: 'فاعلاتن مفاعلن فعلن', pattern: '-U--U-U-UU-' },
  { id: 'rajaz_salem', name: 'رجز مثمن سالم', afaeil: 'مستفعلن مستفعلن مستفعلن مستفعلن', pattern: '--U---U---U---U-' },
  { id: 'monsareh_matvi', name: 'منسرح مثمن مطوی مکشوف', afaeil: 'مفتعلن فاعلات مفتعلن فاع', pattern: '-UU--U-U-UU--' },
  { id: 'sari_matvi', name: 'سریع مطوی مکشوف', afaeil: 'مفتعلن مفتعلن فاعلن', pattern: '-UU--UU--U-' },
]);

// واژگان پرتکرار عروضی با تقطیع دقیق برای کاهش خطای نبودِ حرکت در خط فارسی
const PROSODY_LEXICON = Object.freeze({
  الا: 'U-',
  یا: '-',
  ایها: '-U-',
  الساقی: '--U',
  ساقی: '--',
  ادر: 'U-',
  کاسا: '--',
  ناولها: '---',
  اگر: 'U-',
  آن: '-',
  ترک: '-',
  شیرازی: '---',
  به: 'U',
  دست: '-',
  آرد: '--',
  دل: 'U',
  ما: '-',
  را: '-',
  در: '-',
  شب: 'U',
  روز: '-',
  تاریک: '--',
  بیا: 'U-',
  تا: '-',
  گل: 'U',
  می: '-',
  دوش: '-',
  دیدم: '--',
  که: 'U',
  من: 'U',
  تو: 'U',
  او: '-',
  از: '-',
  و: 'U',
  بر: '-',
  با: '-',
  درون: 'U-',
  خوش: 'U',
  روی: '-',
  عشق: '-',
  جان: '-',
  جهان: 'U-',
  صلاح: 'U-',
  کار: '-',
  کجا: 'U-',
  خراب: 'U-',
  حافظ: '--',
  خدا: 'U-',
  سحر: 'U-',
  باد: '-',
  صبا: 'U-',
  چمن: 'U-',
  سرو: '-',
});

const ANTONYM_PAIRS = [
  ['شب', 'روز'],
  ['آب', 'آتش'],
  ['خنده', 'گریه'],
  ['شادی', 'غم'],
  ['وصل', 'هجر'],
  ['وصال', 'فراق'],
  ['آسمان', 'زمین'],
  ['کفر', 'دین'],
  ['ظلمت', 'نور'],
  ['تاریکی', 'روشنایی'],
  ['سرد', 'گرم'],
  ['اول', 'آخر'],
  ['آغاز', 'انجام'],
  ['زنده', 'مرده'],
  ['دوست', 'دشمن'],
  ['پیدا', 'پنهان'],
];

const HARMONY_GROUPS = [
  { name: 'باغ و طبیعت', words: ['گل', 'بلبل', 'چمن', 'باغ', 'سرو', 'لاله', 'سنبل', 'باد', 'صبا'] },
  { name: 'بزم و عرفان', words: ['می', 'ساقی', 'پیمانه', 'ساغر', 'جام', 'باده', 'مست', 'میخانه'] },
  { name: 'افلاک و نور', words: ['آسمان', 'خورشید', 'ماه', 'ستاره', 'اختر', 'فلک', 'صبح'] },
];

function normalizePersianPoetry(s) {
  return String(s ?? '')
    .normalize('NFC')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .trim();
}

function makeReject(capability, reason, steps = []) {
  return {
    claims: [],
    evidence: [],
    conflicts: [{ id: `cf:lit:${capability}:reject`, type: 'invalid_literature_input', between: [capability, reason], confidence: 1.0 }],
    confidence: 0,
    meta: { module: MODULE_ID, capability, steps: steps.length ? steps : [`Reject: ${reason}`], verifier: 'reject', error: reason },
  };
}

function splitHemistichs(raw) {
  const clean = normalizePersianPoetry(raw)
    .replace(/^(?:وزن عروضی|تقطیع|عروض|قافیه|آرایه|aruz|rhyme|rhetoric)\s*[:：]?\s*/iu, '')
    .trim();
  const byBreak = clean
    .split(/[\n/؛|*]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  return byBreak.length ? byBreak : clean ? [clean] : [];
}

function scanWordToSyllables(word) {
  const w = word.replace(/[^\u0600-\u06FF\u200c]/g, '');
  if (!w) return '';
  if (PROSODY_LEXICON[w]) return PROSODY_LEXICON[w];

  // Heuristic deterministic Persian orthographic scansion
  const longVowels = new Set(['ا', 'آ', 'و', 'ی']);
  const chars = Array.from(w.replace(/\u200c/g, ''));
  if (chars.length === 1) return 'U';
  if (chars.length === 2) {
    return longVowels.has(chars[1]) ? '-' : 'U';
  }

  let out = '';
  let i = 0;
  while (i < chars.length) {
    const c = chars[i];
    const next = chars[i + 1];
    const next2 = chars[i + 2];
    if (next && longVowels.has(next)) {
      if (next2 && !longVowels.has(next2) && (i + 3 >= chars.length || !longVowels.has(chars[i + 3]))) {
        out += '-';
        i += 3;
      } else {
        out += '-';
        i += 2;
      }
    } else if (next && !longVowels.has(next)) {
      out += '-';
      i += 2;
    } else {
      out += 'U';
      i += 1;
    }
  }
  return out || '-';
}

function patternEditDistance(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

// ============================================================================
// Capability 1: lit.aruz_analyze
// ============================================================================
async function handleAruzAnalyze(input = {}) {
  const raw = String(input.verse ?? input.text ?? input.query ?? '').trim();
  const hemistichs = splitHemistichs(raw);
  if (hemistichs.length === 0 || !/[\u0600-\u06FF]/.test(raw)) {
    return makeReject('lit.aruz_analyze', 'Expected Persian verse or hemistich for Aruz scansion');
  }

  const target = hemistichs[0];
  const words = target.split(/\s+/).filter(Boolean);
  if (words.length < 2) {
    return makeReject('lit.aruz_analyze', 'Verse too short for reliable Aruz meter identification');
  }

  const steps = [];
  const wordScans = words.map((w) => ({ word: w, scan: scanWordToSyllables(w) }));
  const fullScan = wordScans.map((x) => x.scan).join('');
  steps.push(`Syllabification (${words.length} words): ${wordScans.map((x) => `${x.word}[${x.scan}]`).join(' ')}`);
  steps.push(`Pattern: ${fullScan} (len=${fullScan.length})`);

  const ranked = ARUZ_METERS.map((m) => {
    const dist = patternEditDistance(fullScan, m.pattern);
    const maxLen = Math.max(fullScan.length, m.pattern.length);
    const sim = Number(Math.max(0, 1 - dist / maxLen).toFixed(3));
    return { ...m, distance: dist, similarity: sim };
  }).sort((a, b) => b.similarity - a.similarity || a.distance - b.distance);

  const candidates = ranked.slice(0, 3);
  const top = candidates[0];
  steps.push(`Top meter: ${top.name} (${top.afaeil}), similarity=${top.similarity}`);

  const ref = 'ev:lit:aruz_analyze:1';
  const conf = Number(Math.max(0.55, Math.min(0.96, top.similarity)).toFixed(3));
  return {
    claims: [
      {
        id: 'literature.persian:cl:aruz_analyze:1',
        module: MODULE_ID,
        capability: 'lit.aruz_analyze',
        text: `تحلیل عروضی مصراع «${target}»: محتمل‌ترین وزن «${top.name}» (${top.afaeil}) با تطابق ${Math.round(top.similarity * 100)}٪؛ نامزدهای دیگر: ${candidates.slice(1).map((c) => c.name).join('، ')}.`,
        textEn: `Aruz scan: probable meter "${top.name}" (${top.afaeil}), similarity=${Math.round(top.similarity * 100)}%.`,
        value: { scan: fullScan, topMeter: top, meters: candidates },
        confidence: conf,
        evidence: [ref],
      },
    ],
    evidence: [
      {
        ref,
        id: ref,
        source: 'ycca-mod-literature#aruz_dp',
        quote: `${target} -> ${fullScan} ≈ ${top.name}`,
        detail: steps.join(' ; '),
        score: conf,
        strength: conf,
      },
    ],
    conflicts: [],
    confidence: conf,
    meta: {
      module: MODULE_ID,
      capability: 'lit.aruz_analyze',
      scan: fullScan,
      meters: candidates,
      steps,
      verifier: top.similarity >= 0.65 ? 'accept' : 'partial',
    },
  };
}

// ============================================================================
// Capability 2: lit.rhyme_detect
// ============================================================================
async function handleRhymeDetect(input = {}) {
  const raw = String(input.verse ?? input.text ?? input.query ?? '').trim();
  const parts = splitHemistichs(raw);
  if (parts.length < 2) {
    return makeReject('lit.rhyme_detect', 'At least two hemistichs/lines separated by "/" or newline are needed for rhyme detection');
  }

  const steps = [];
  const words1 = parts[0].replace(/[.,!?؟،؛:()«»]/g, '').split(/\s+/).filter(Boolean);
  const words2 = parts[1].replace(/[.,!?؟،؛:()«»]/g, '').split(/\s+/).filter(Boolean);
  if (!words1.length || !words2.length) {
    return makeReject('lit.rhyme_detect', 'Empty hemistich words');
  }

  // Detect radif from trailing identical words
  const radifWords = [];
  let i1 = words1.length - 1;
  let i2 = words2.length - 1;
  while (i1 > 0 && i2 > 0 && words1[i1] === words2[i2]) {
    radifWords.unshift(words1[i1]);
    i1--;
    i2--;
  }

  const w1 = words1[i1] || words1[words1.length - 1];
  const w2 = words2[i2] || words2[words2.length - 1];
  let suffix = '';
  for (let k = 1; k <= Math.min(w1.length, w2.length); k++) {
    if (w1[w1.length - k] === w2[w2.length - k]) {
      suffix = w1[w1.length - k] + suffix;
    } else {
      break;
    }
  }
  const rawi = suffix.length ? suffix[suffix.length - 1] : null;
  const hasRhyme = suffix.length >= 1;
  steps.push(`Rhyme words: "${w1}" vs "${w2}", radif="${radifWords.join(' ') || 'ندارد'}"`);
  steps.push(`Common rhyme suffix="${suffix}", rawi="${rawi || 'none'}"`);

  const ref = 'ev:lit:rhyme_detect:1';
  return {
    claims: [
      {
        id: 'literature.persian:cl:rhyme_detect:1',
        module: MODULE_ID,
        capability: 'lit.rhyme_detect',
        text: hasRhyme
          ? `قافیه در واژگان «${w1}» و «${w2}» با حروف مشترک «${suffix}» (حرف رَوی: «${rawi}»)${radifWords.length ? ` و ردیف «${radifWords.join(' ')}»` : ' (بدون ردیف)'} تشخیص داده شد.`
          : `اشتراک قافیهٔ واضح میان «${w1}» و «${w2}» یافت نشد.`,
        value: { rhymeWords: [w1, w2], radif: radifWords.join(' '), commonSuffix: suffix, rawi, hasRhyme },
        confidence: hasRhyme ? 0.92 : 0.55,
        evidence: [ref],
      },
    ],
    evidence: [
      {
        ref,
        id: ref,
        source: 'ycca-mod-literature#rhyme_detect',
        quote: `(${w1}, ${w2}) -> suffix="${suffix}", rawi="${rawi || '-'}"`,
        detail: steps.join(' ; '),
        score: hasRhyme ? 0.92 : 0.55,
        strength: hasRhyme ? 0.92 : 0.55,
      },
    ],
    conflicts: [],
    confidence: hasRhyme ? 0.92 : 0.55,
    meta: { module: MODULE_ID, capability: 'lit.rhyme_detect', rawi, suffix, radif: radifWords.join(' '), steps, verifier: hasRhyme ? 'accept' : 'partial' },
  };
}

// ============================================================================
// Capability 3: lit.rhetoric_detect
// ============================================================================
async function handleRhetoricDetect(input = {}) {
  const raw = normalizePersianPoetry(input.text ?? input.verse ?? input.query ?? '')
    .replace(/^(?:آرایه(?:\s*های\s*ادبی)?|بلاغت|rhetoric)\s*[:：]?\s*/iu, '')
    .trim();
  if (!raw || raw.length < 3) {
    return makeReject('lit.rhetoric_detect', 'Text too short for rhetoric pattern detection');
  }

  const devices = [];
  const steps = [`Scan text (${raw.length} chars) for Persian rhetorical patterns`];

  // 1. تشبیه (Simile)
  const simileRe = /(?:^|\s)(مثل|مانند|همچو|همچون|چون|بسان|شبیه|گویا|گویی)(?=\s|$)/u;
  const simileMatch = simileRe.exec(raw);
  if (simileMatch) {
    devices.push({ type: 'تشبیه (Simile)', marker: simileMatch[1], quote: raw });
    steps.push(`Matched simile marker "${simileMatch[1]}"`);
  }

  // 2. تضاد / طباق (Antithesis)
  const words = new Set(raw.replace(/[.,!?؟،؛:()«»]/g, '').split(/\s+/));
  for (const [a, b] of ANTONYM_PAIRS) {
    if (words.has(a) && words.has(b)) {
      devices.push({ type: 'تضاد / طباق (Antithesis)', marker: `${a} ↔ ${b}`, quote: `${a} ... ${b}` });
      steps.push(`Matched antithesis pair (${a}, ${b})`);
    }
  }

  // 3. استعاره (Metaphor)
  const metaRe = /(نرگس مست|آتش دل|دریای غم|شب هجر|سرو روان|لعل لب|چشم مست|باران اشک|تیر مژگان|آیینه دل)/u;
  const metaMatch = metaRe.exec(raw);
  if (metaMatch) {
    devices.push({ type: 'استعاره (Metaphor)', marker: metaMatch[1], quote: metaMatch[1] });
    steps.push(`Matched metaphor "${metaMatch[1]}"`);
  }

  // 4. مراعات‌النظیر (Semantic harmony)
  for (const grp of HARMONY_GROUPS) {
    const hits = grp.words.filter((w) => words.has(w));
    if (hits.length >= 2) {
      devices.push({ type: 'مراعات‌النظیر (Harmony)', marker: hits.join('، '), quote: grp.name });
      steps.push(`Matched harmony group "${grp.name}": [${hits.join(', ')}]`);
    }
  }

  const ref = 'ev:lit:rhetoric_detect:1';
  const found = devices.length > 0;
  return {
    claims: [
      {
        id: 'literature.persian:cl:rhetoric_detect:1',
        module: MODULE_ID,
        capability: 'lit.rhetoric_detect',
        text: found
          ? `آرایه‌های ادبی یافت‌شده: ${devices.map((d) => `${d.type} [${d.marker}]`).join('؛ ')}.`
          : 'در الگوهای پایهٔ فعلی، آرایهٔ تشبیه/تضاد/استعارهٔ شاخصی تشخیص داده نشد.',
        value: { devices },
        confidence: found ? 0.88 : 0.5,
        evidence: [ref],
      },
    ],
    evidence: [
      {
        ref,
        id: ref,
        source: 'ycca-mod-literature#rhetoric_regex',
        quote: found ? devices.map((d) => `${d.type}:${d.marker}`).join(' | ') : 'no_pattern_match',
        detail: steps.join(' ; '),
        score: found ? 0.88 : 0.5,
        strength: found ? 0.88 : 0.5,
      },
    ],
    conflicts: [],
    confidence: found ? 0.88 : 0.5,
    meta: { module: MODULE_ID, capability: 'lit.rhetoric_detect', devices, steps, verifier: found ? 'accept' : 'partial' },
  };
}

export function buildLiteratureModule() {
  const manifest = {
    id: MODULE_ID,
    version: '1.0.0',
    domain: ['literature', 'persian_poetry', 'aruz', 'rhyme', 'rhetoric'],
    capabilities: ['lit.aruz_analyze', 'lit.rhyme_detect', 'lit.rhetoric_detect'],
    description: 'Deterministic Persian literature analyzer: Aruz meter syllable scanner & DP matcher, rhyme/rawi/radif detector, and rule-based rhetoric detector.',
    input_schema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        verse: { type: 'string' },
        text: { type: 'string' },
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
    fallback: ['knowledge.rag'],
    enabled: true,
    tests: ['الا یا ایها الساقی ادر کاسا و ناولها => هزج مثمن سالم'],
    examples: ['وزن عروضی: الا یا ایها الساقی ادر کاسا و ناولها', 'قافیه: اگر آن ترک شیرازی به دست آرد دل ما را / به خال هندویش بخشم سمرقند و بخارا را'],
  };

  const handlers = {
    'lit.aruz_analyze': (input, ctx) => handleAruzAnalyze(input, ctx),
    'lit.rhyme_detect': (input, ctx) => handleRhymeDetect(input, ctx),
    'lit.rhetoric_detect': (input, ctx) => handleRhetoricDetect(input, ctx),
  };

  const handler = async (input, ctx = {}) => {
    const cap = ctx?.capability || input?.capability;
    if (cap && handlers[cap]) return handlers[cap](input, ctx);
    const q = String(input?.verse ?? input?.text ?? input?.query ?? '');
    if (/(قافیه|ردیف|رَوی|rhyme)/iu.test(q)) return handleRhymeDetect(input, ctx);
    if (/(آرایه|تشبیه|استعاره|تضاد|بلاغت|rhetoric)/iu.test(q)) return handleRhetoricDetect(input, ctx);
    return handleAruzAnalyze(input, ctx);
  };

  return { manifest, handlers, handler };
}
