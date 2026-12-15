/**
 * ماژول مستقل دیکشنری و مترجم آفلاین نادر (Nader Offline Lexicon & Morph-DP Engine)
 * Extracted & hardened pure ESM module replacing online/MyMemory paths with 100% offline execution.
 * IndexedDB store: "obsidian-ice-rare" (Node.js in-memory fallback included).
 * Zero external network calls.
 * @module ycca-mod-nader-lexicon
 */

export const NADER_DB_NAME = 'obsidian-ice-rare';
export const NADER_DB_VERSION = 1;

export const REWRITE = Object.freeze({
  neutral: { labelFa: 'خنثی / استاندارد', labelEn: 'Neutral / Standard', rules: [] },
  formal: {
    labelFa: 'رسمی و پژوهشی',
    labelEn: 'Formal / Academic',
    rules: [
      { match: 'می‌شه', replace: 'می‌شود' },
      { match: 'می شه', replace: 'می‌شود' },
      { match: 'نمی‌شه', replace: 'نمی‌شود' },
      { match: 'نمی شه', replace: 'نمی‌شود' },
      { match: 'ممنون', replace: 'سپاسگزارم' },
      { match: 'خوبه', replace: 'مناسب است' },
      { match: 'یه', replace: 'یک' },
      { match: 'باید', replace: 'لازم است' },
    ],
  },
  concise: {
    labelFa: 'مختصر و مستقیم',
    labelEn: 'Concise / Direct',
    rules: [
      { match: 'در واقع', replace: '' },
      { match: 'به‌طور کلی', replace: '' },
      { match: 'به طور کلی', replace: '' },
      { match: 'لازم به ذکر است که', replace: '' },
    ],
  },
  academic: {
    labelFa: 'علمی / مستند',
    labelEn: 'Scientific / Technical',
    rules: [
      { match: 'چیز', replace: 'مؤلفه' },
      { match: 'خیلی', replace: 'بسیار' },
      { match: 'درست', replace: 'معتبر' },
      { match: 'نه', replace: 'خیر' },
    ],
  },
});

export const RARE = Object.freeze([
  ['بانک', [
    { tr: 'bank (مؤسسه مالی)', domain: 'finance', hint: 'پول حساب وام اقتصاد money credit finance' },
    { tr: 'کرانه / ساحل رود', domain: 'nature', hint: 'رود آب دریا river shore coast water' },
    { tr: 'انباره / مخزن داده', domain: 'computing', hint: 'داده کد حافظه اطلاعات data database software' },
  ]],
  ['شیر', [
    { tr: 'شیر (حیوان / lion)', domain: 'biology', hint: 'حیوان جنگل جانور حیات وحش lion animal jungle' },
    { tr: 'شیر (نوشیدنی / milk)', domain: 'food', hint: 'نوشیدنی غذا لبنیات صبحانه milk drink food' },
    { tr: 'شیر آب / دریچه (valve/faucet)', domain: 'engineering', hint: 'آب لوله مهندسی مکانیک فشار valve faucet pipe' },
  ]],
  ['تیر', [
    { tr: 'تیر (سازه / beam)', domain: 'engineering', hint: 'سازه مهندسی ستون ساختمان beam structure steel' },
    { tr: 'تیر (پرتابه / arrow)', domain: 'history', hint: 'کمان هدف پرتاب arrow bow target' },
    { tr: 'تیر (چهارمین ماه خورشیدی)', domain: 'calendar', hint: 'ماه تابستان سال تاریخ month summer' },
  ]],
  ['دور', [
    { tr: 'دور (مسافت / far)', domain: 'physics', hint: 'فاصله مکان فضا مسافت far distance space' },
    { tr: 'دور (چرخش / revolution)', domain: 'physics', hint: 'چرخش مدار سرعت موتور rpm orbit turn rotation' },
  ]],
  ['پرده', [
    { tr: 'پرده (آویز پارچه‌ای / curtain)', domain: 'daily', hint: 'پنجره خانه اتاق پارچه curtain window' },
    { tr: 'پرده (بخش نمایش / act)', domain: 'art', hint: 'تئاتر نمایش داستان صحنه theater act scene' },
  ]],
  ['spring', [
    { tr: 'بهار (فصل)', domain: 'nature', hint: 'season weather summer winter bloom بهار فصل' },
    { tr: 'فنر (مکانیک)', domain: 'physics', hint: 'force physics elastic steel coil مکانیک نیرو فنر' },
    { tr: 'چشمه (آب)', domain: 'nature', hint: 'water river source mountain آب چشمه کوه' },
  ]],
  ['cell', [
    { tr: 'سلول (زیست‌شناسی)', domain: 'biology', hint: 'biology dna organism membrane زیست یاخته' },
    { tr: 'سلول / خانه (جدول یا شبکه)', domain: 'computing', hint: 'table grid matrix spreadsheet battery شبکه ماتریس' },
  ]],
  ['scale', [
    { tr: 'مقیاس / مقیاس‌بندی', domain: 'science', hint: 'size ratio vector metric model اندازه مقیاس مدل' },
    { tr: 'ترازو / مقیاس جرم', domain: 'physics', hint: 'mass weight gram kilogram وزن جرم ترازو' },
  ]],
  ['light', [
    { tr: 'نور / روشنایی', domain: 'physics', hint: 'photon wave speed optics خورشید نور موج سرعت' },
    { tr: 'سبک (وزن کم)', domain: 'daily', hint: 'weight light heavy کم وزن سبک' },
  ]],
  ['bark', [
    { tr: 'پوست درخت', domain: 'nature', hint: 'tree wood forest leaf درخت چوب جنگل' },
    { tr: 'پارس سگ', domain: 'biology', hint: 'dog sound animal سگ صدا' },
  ]],
]);

export const SEED_LEXICON_TEXT = [
  'hello\tسلام\tgreeting\thi greeting salutation',
  'hi\tسلام\tgreeting\thello greeting',
  'friend\tدوست\tgeneral\tcompanion ally friend',
  'good\tخوب\tgeneral\tpositive fine good',
  'morning\tصبح\tdaily\tday dawn morning',
  'night\tشب\tdaily\tdark evening night',
  'book\tکتاب\tknowledge\tread text study کتاب دانش',
  'water\tآب\tnature\tliquid river sea آب مایع',
  'knowledge\tدانش\tepi\twisdom science learning معرفت علم',
  'science\tعلم\tscience\tresearch empirical knowledge پژوهش',
  'truth\tحقیقت\tphilosophy\tsemantic fact reality صدق حقیقت',
  'proof\tاثبات\tlogic\tderivation theorem logic برهان استنتاج',
  'math\tریاضی\tmath\tnumber algebra formula حساب',
  'mathematics\tریاضیات\tmath\tformal proof theorem عدد',
  'logic\tمنطق\tlogic\treasoning inference dpll استدلال',
  'reason\tاستدلال\tlogic\tinference mind logic خرد',
  'reasoning\tاستدلال\tlogic\tdeduction thought تفکر',
  'question\tپرسش\tgeneral\tquery ask سوال',
  'answer\tپاسخ\tgeneral\treply solution جواب',
  'memory\tحافظه\tcognition\trecall trace storage یادآوری',
  'model\tمدل\tcomputing\tneural network parameter شبکه',
  'language\tزبان\tlanguage\tspeech text bilingual واژه',
  'system\tسامانه\tengineering\tarchitecture framework شبکه',
  'world\tجهان\tphilosophy\tearth universe واقعیت',
  'earth\tزمین\tastronomy\tplanet orbit world سیاره',
  'sun\tخورشید\tastronomy\tstar solar light ستاره',
  'sky\tآسمان\tnature\tatmosphere space هوا',
  'bird\tپرنده\tnature\twing fly حیوان',
  'human\tانسان\tphilosophy\tperson mortal آدم',
  'mortal\tفانی\tlogic\thuman finite سقراط',
  'time\tزمان\tphysics\tduration second clock ساعت',
  'space\tفضا\tastronomy\tcosmos distance مکان',
  'peace\tصلح\tgeneral\tcalm harmony آرامش',
  'thank\tسپاس\tgreeting\tgratitude thanks',
  'thanks\tممنون\tgreeting\tthankful',
  'yes\tبله\tlogic\ttrue affirm آری',
  'no\tخیر\tlogic\tfalse reject نه',
  'unknown\tنامشخص\tlogic\tuncertain نامعلوم',
  'and\tو\tgrammar\tconjunction',
  'or\tیا\tgrammar\tdisjunction',
  'is\tاست\tgrammar\tcopula',
  'are\tهستند\tgrammar\tcopula',
  'the\t\tgrammar\tarticle',
  'a\tیک\tgrammar\tarticle',
  'what\tچیست\tgrammar\tquery',
  'how\tچگونه\tgrammar\tquery',
  'why\tچرا\tgrammar\tquery',
  'gravity\tگرانش\tphysics\tforce mass acceleration',
  'energy\tانرژی\tphysics\tkinetic joule work',
  'force\tنیرو\tphysics\tnewton mass acceleration',
  'velocity\tسرعت\tphysics\tspeed vector motion',
  'planet\tسیاره\tastronomy\torbit solar earth',
  'star\tستاره\tastronomy\tsun galaxy light',
  'orbit\tمدار\tastronomy\tplanet satellite velocity',
  'galaxy\tکهکشان\tastronomy\tstars cosmos',
  'algorithm\tالگوریتم\tcoding\tcomplexity sort search',
  'code\tکد\tcoding\tsoftware program script',
  'function\tتابع\tcoding\tmath routine method',
  'network\tشبکه\tcoding\tgraph node neural',
  'user\tکاربر\tcoding\tperson interface client',
  'hidden\tنهان\tgeneral\tconcealed secret پنهان',
  'calibration\tکالیبراسیون\tscience\tece brier confidence',
  'uncertainty\tعدم‌قطعیت\tepi\tentropy confidence doubt',
  'evidence\tشواهد\tscience\tcitation proof document',
  'conflict\tتعارض\tlogic\tcontradiction discrepancy',
  'vector\tبردار\tmath\tembedding cosine norm',
  'retrieval\tبازیابی\tcoding\trag search index',
  'hello friend\tسلام دوست\tgreeting\tphrase',
  'good morning\tصبح بخیر\tgreeting\tphrase',
  'good night\tشب بخیر\tgreeting\tphrase',
  'thank you\tسپاسگزارم\tgreeting\tphrase',
  'mathematical proof\tاثبات ریاضی\tlogic\tphrase',
  'escape velocity\tسرعت گریز\tastronomy\tphrase',
].join('\n');

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * نرمال‌سازی متن با حفظ ZWNJ (\u200c)؛ اصلاح ی/ک عربی، حذف اعراب و تبدیل ارقام.
 * Supports optional `{ stripZwnj: true }` to build dual index keys without losing the original ZWNJ form.
 */
export function normalize(text, { stripZwnj = false, lower = true } = {}) {
  let s = String(text ?? '').normalize('NFC');
  s = s
    .replace(/\u064a/g, '\u06cc') // ي -> ی
    .replace(/\u0649/g, '\u06cc') // ى -> ی
    .replace(/\u0643/g, '\u06a9') // ك -> ک
    .replace(/\u0629/g, '\u0647') // ة -> ه
    .replace(/\u06c0/g, '\u0647') // ۀ -> ه
    .replace(/\u0623/g, '\u0627') // أ -> ا
    .replace(/\u0625/g, '\u0627') // إ -> ا
    .replace(/\u0624/g, '\u0648') // ؤ -> و
    .replace(/[\u064b-\u065f\u0670\u0640\u200b\ufeff]/g, ''); // اعراب و کشیده حذف می‌شوند؛ ZWNJ حفظ می‌شود

  for (let i = 0; i < 10; i++) {
    s = s.replaceAll(PERSIAN_DIGITS[i], String(i)).replaceAll(ARABIC_DIGITS[i], String(i));
  }
  s = stripZwnj ? s.replace(/\u200c/g, ' ') : s.replace(/\u200c+/g, '\u200c');
  if (lower) s = s.replace(/[A-Z]+/g, (m) => m.toLowerCase());
  s = s.replace(/[ \t]+/g, ' ').trim();
  return s;
}

/**
 * جداکردن بخش‌های محافظت‌شده (URL، ایمیل، کد بک‌تیک، عدد، علائم نگارشی و سرخط)
 * تا در ترجمه و سبک‌نویسی دست‌نخورده بازگردانی شوند.
 */
export function protectSpans(text) {
  const spans = [];
  const raw = String(text ?? '');
  const tokenFor = (kind, val) => {
    const idx = spans.length;
    spans.push({ kind, value: val });
    return ` __NADER_SPAN_${idx}__ `;
  };

  // Protected patterns: newlines, fenced/inline code, URLs, emails, hex/numbers
  const pattern = /(\r?\n|`[^`]+`|https?:\/\/[^\s]+|www\.[^\s]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|0x[0-9a-fA-F]+|[+-]?\d+(?:[.,]\d+)?%?)/g;
  const masked = raw.replace(pattern, (m) => {
    if (m === '\n' || m === '\r\n') return tokenFor('newline', m);
    if (m.startsWith('`')) return tokenFor('code', m);
    if (/^(https?:|www\.)/i.test(m)) return tokenFor('url', m);
    if (m.includes('@')) return tokenFor('email', m);
    return tokenFor('number', m);
  });

  return { masked, spans };
}

export function restoreSpans(text, spans = []) {
  let out = String(text ?? '');
  for (let i = 0; i < spans.length; i++) {
    const sp = spans[i];
    const tokenRe = new RegExp(`\\s*__NADER_SPAN_${i}__\\s*`, 'gi');
    if (sp.kind === 'newline') {
      out = out.replace(tokenRe, sp.value);
    } else {
      out = out.replace(tokenRe, (_m, offset, full) => {
        const before = offset > 0 ? full[offset - 1] : '';
        const afterIdx = offset + _m.length;
        const after = afterIdx < full.length ? full[afterIdx] : '';
        const lead = before && !/[\s(\[«\n]/.test(before) ? ' ' : '';
        const trail = after && !/[\s.,!?؟،؛)\]»\n]/.test(after) ? ' ' : '';
        return `${lead}${sp.value}${trail}`;
      });
    }
  }
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function tokenize(text, { preserveZwnj = true } = {}) {
  const norm = normalize(text, { stripZwnj: !preserveZwnj, lower: true });
  if (!norm) return [];
  const regex = preserveZwnj
    ? /__nader_span_\d+__|[\p{L}\p{N}\u200c]+(?:[_-][\p{L}\p{N}\u200c]+)*|[.,!?؟،؛:()«»"']/gu
    : /__nader_span_\d+__|[\p{L}\p{N}]+(?:[_-][\p{L}\p{N}]+)*|[.,!?؟،؛:()«»"']/gu;
  return norm.match(regex) || [];
}

/**
 * فاصلهٔ ویرایشی لونشتاین برای تطبیق فازی سریع
 */
export function levenshtein(a, b, maxLimit = Infinity) {
  const s = String(a || '');
  const t = String(b || '');
  if (s === t) return 0;
  if (Math.abs(s.length - t.length) > maxLimit) return Infinity;
  const dp = new Array(t.length + 1);
  for (let j = 0; j <= t.length; j++) dp[j] = j;
  for (let i = 1; i <= s.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    let rowMin = dp[0];
    for (let j = 1; j <= t.length; j++) {
      const temp = dp[j];
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > maxLimit) return Infinity;
  }
  return dp[t.length];
}

const FA_PREFIXES = ['می\u200c', 'نمی\u200c', 'بی\u200c', 'نا', 'هم', 'پسا', 'فرا'];
const FA_SUFFIXES = ['\u200cها', '\u200cهای', 'های', 'ها', 'ان', 'ات', 'گر', 'گار', 'مند', 'وار', 'انه', 'تر', 'ترین', 'ام', 'ات', 'اش', 'یم', 'ید', 'ند', 'است', 'ی'];
const AR_PREFIXES = ['ال', 'بال', 'وال', 'لل'];
const TR_SUFFIXES = ['lar', 'ler', 'lik', 'lık', 'suz', 'sız', 'ci', 'cı'];
const EN_SUFFIXES = ['ing', 'ed', 'es', 's', 'ly', 'ment', 'tion'];

/**
 * مورفولوژی سبک فارسی/عربی/ترکی/انگلیسی با جریمهٔ DP
 */
export function morphStrip(word) {
  const w = normalize(word, { stripZwnj: false, lower: true });
  const candidates = [{ stem: w, penalty: 0, affix: null }];
  if (w.length < 4) return candidates;

  const tryAdd = (stem, penalty, affix) => {
    const clean = stem.replace(/^\u200c|\u200c$/g, '');
    if (clean.length >= 2 && clean !== w && !candidates.some((c) => c.stem === clean)) {
      candidates.push({ stem: clean, penalty, affix });
    }
  };

  for (const p of [...FA_PREFIXES, ...AR_PREFIXES]) {
    if (w.startsWith(p) && w.length - p.length >= 2) {
      tryAdd(w.slice(p.length), 0.35, `pre:${p}`);
    }
  }
  for (const s of [...FA_SUFFIXES, ...TR_SUFFIXES, ...EN_SUFFIXES]) {
    if (w.endsWith(s) && w.length - s.length >= 2) {
      tryAdd(w.slice(0, w.length - s.length), s.length >= 3 ? 0.3 : 0.45, `suf:${s}`);
    }
  }
  return candidates;
}

export function parseSeed(rawText = SEED_LEXICON_TEXT) {
  const entries = [];
  const lines = String(rawText || '').split(/\r?\n/);
  for (const line of lines) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    const parts = s.split(/\t|\|/);
    if (parts.length >= 2) {
      const src = parts[0].trim();
      const trg = parts[1].trim();
      const domain = (parts[2] || 'general').trim();
      const hint = (parts[3] || '').trim();
      if (src) entries.push({ src, trg, domain, hint });
    }
  }
  return entries;
}

function makeChar3Grams(word) {
  const s = `^${word}$`;
  const grams = [];
  for (let i = 0; i <= s.length - 3; i++) grams.push(s.slice(i, i + 3));
  return grams;
}

/**
 * ساخت ایندکس افزایشی باکت‌بندی‌شده (طول + حرف اول + n-gram + فرم با/بی ZWNJ)
 */
export function buildIndex(seedEntries = parseSeed(), customEntries = []) {
  const exactMap = new Map();       // normalized key -> list of senses
  const phrases = new Map();        // multi-word normalized phrase -> sense
  const byLength = new Map();       // length -> Set(keys)
  const byFirstChar = new Map();    // firstChar -> Set(keys)
  const byNgram = new Map();        // 3gram -> Set(keys)
  const rareMap = new Map();

  for (const [term, senses] of RARE) {
    rareMap.set(normalize(term, { stripZwnj: false }), senses);
    rareMap.set(normalize(term, { stripZwnj: true }), senses);
  }

  const indexObj = {
    exactMap,
    phrases,
    byLength,
    byFirstChar,
    byNgram,
    rareMap,
    entryCount: 0,
    addEntry(entry, sourceTag = 'seedLexicon') {
      if (!entry?.src) return;
      const keys = new Set([
        normalize(entry.src, { stripZwnj: false }),
        normalize(entry.src, { stripZwnj: true }),
      ]);
      const trg = entry.trg ?? '';
      const isPhrase = /\s/.test(normalize(entry.src, { stripZwnj: true }));

      for (const k of keys) {
        if (!k) continue;
        const sense = {
          word: k,
          translation: trg,
          domain: entry.domain || 'general',
          hint: entry.hint || '',
          source: sourceTag,
          dir: /[\u0600-\u06FF]/.test(k) ? 'fa->en' : 'en->fa',
        };
        if (isPhrase) {
          phrases.set(k, sense);
        } else {
          if (!exactMap.has(k)) exactMap.set(k, []);
          const arr = exactMap.get(k);
          if (!arr.some((x) => x.translation === sense.translation && x.domain === sense.domain)) {
            arr.push(sense);
          }
          // Length bucket
          if (!byLength.has(k.length)) byLength.set(k.length, new Set());
          byLength.get(k.length).add(k);
          // First char bucket
          const fc = k[0];
          if (!byFirstChar.has(fc)) byFirstChar.set(fc, new Set());
          byFirstChar.get(fc).add(k);
          // 3-gram bucket
          for (const g of makeChar3Grams(k)) {
            if (!byNgram.has(g)) byNgram.set(g, new Set());
            byNgram.get(g).add(k);
          }
        }
      }

      // Reverse index when target is non-empty single/multi term
      if (trg && !isPhrase) {
        for (const rk of new Set([normalize(trg, { stripZwnj: false }), normalize(trg, { stripZwnj: true })])) {
          if (!rk) continue;
          const revSense = {
            word: rk,
            translation: normalize(entry.src, { stripZwnj: false }),
            domain: entry.domain || 'general',
            hint: entry.hint || '',
            source: sourceTag,
            dir: /[\u0600-\u06FF]/.test(rk) ? 'fa->en' : 'en->fa',
          };
          if (!exactMap.has(rk)) exactMap.set(rk, []);
          const arr = exactMap.get(rk);
          if (!arr.some((x) => x.translation === revSense.translation)) {
            arr.push(revSense);
          }
          if (!byLength.has(rk.length)) byLength.set(rk.length, new Set());
          byLength.get(rk.length).add(rk);
          const fc = rk[0];
          if (!byFirstChar.has(fc)) byFirstChar.set(fc, new Set());
          byFirstChar.get(fc).add(rk);
          for (const g of makeChar3Grams(rk)) {
            if (!byNgram.has(g)) byNgram.set(g, new Set());
            byNgram.get(g).add(rk);
          }
        }
      }
      indexObj.entryCount += 1;
    },
  };

  for (const e of seedEntries) indexObj.addEntry(e, 'seedLexicon');
  for (const e of customEntries) indexObj.addEntry(e, 'customLexicon');
  return indexObj;
}

const DEFAULT_INDEX = buildIndex();

function cosineArr(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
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

/**
 * انتخاب معنای بهینه برای واژه‌های چندمعنایی با بافت + دامنه + embedding NLC یا بردار محلی
 */
function disambiguateSenses(term, senses, context = {}) {
  if (!senses || senses.length === 0) return null;
  if (senses.length === 1) return senses[0];

  const ctxText = normalize(context.fullText || '', { stripZwnj: true });
  const ctxTokens = new Set(ctxText.split(/[\s،,.;:!?؟()«»"'/\\]+/u).filter(Boolean));
  const domainHint = String(context.domain || '').toLowerCase();
  const embedFn = typeof context.embedFn === 'function' ? context.embedFn : null;
  const ctxVec = embedFn && context.fullText ? embedFn(context.fullText) : null;

  let best = senses[0];
  let bestScore = -Infinity;

  for (const s of senses) {
    let score = 0;
    if (domainHint && String(s.domain || '').toLowerCase().includes(domainHint)) {
      score += 2.0;
    }
    const hintTokens = normalize(s.hint || s.tr || s.translation || '', { stripZwnj: true })
      .split(/[\s،,.;:/()]+/u)
      .filter((t) => t.length >= 2);
    for (const ht of hintTokens) {
      if (ctxTokens.has(ht)) score += 1.5;
    }
    if (ctxVec && embedFn) {
      try {
        const sVec = embedFn(`${term} ${s.domain || ''} ${s.hint || ''} ${s.tr || s.translation || ''}`);
        score += cosineArr(ctxVec, sVec) * 2.5;
      } catch {
        // ignore
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return { ...best, polysemyResolved: true, candidatesCount: senses.length, disambigScore: Number(bestScore.toFixed(3)) };
}

export function lookupExact(word, index = DEFAULT_INDEX, context = {}) {
  const kZwnj = normalize(word, { stripZwnj: false });
  const kPlain = normalize(word, { stripZwnj: true });
  const rareSenses = index.rareMap.get(kZwnj) || index.rareMap.get(kPlain);
  if (rareSenses && rareSenses.length > 0 && (context.fullText || context.domain || context.embedFn)) {
    const picked = disambiguateSenses(kZwnj, rareSenses, context);
    if (picked) {
      return {
        word: kZwnj,
        translation: picked.tr,
        domain: picked.domain,
        source: 'RARE',
        dir: /[\u0600-\u06FF]/.test(kZwnj) ? 'fa->en' : 'en->fa',
        polysemyResolved: true,
        candidatesCount: rareSenses.length,
      };
    }
  }

  const hits = index.exactMap.get(kZwnj) || index.exactMap.get(kPlain);
  if (hits && hits.length > 0) {
    const picked = disambiguateSenses(kZwnj, hits, context);
    return picked;
  }

  // Morph stripping exact check
  for (const mc of morphStrip(kZwnj)) {
    if (mc.penalty === 0) continue;
    const mHits = index.exactMap.get(mc.stem);
    if (mHits && mHits.length > 0) {
      const picked = disambiguateSenses(mc.stem, mHits, context);
      return { ...picked, morphAffix: mc.affix, morphPenalty: mc.penalty };
    }
  }
  return null;
}

export function fuzzyLookup(word, { maxDistance = 2, index = DEFAULT_INDEX, context = {} } = {}) {
  const k = normalize(word, { stripZwnj: false });
  if (!k) return { match: null, distance: Infinity, candidates: [] };
  const exact = lookupExact(k, index, context);
  if (exact) return { match: exact, distance: exact.morphPenalty ? 0.5 : 0, candidates: [exact] };

  // Bucketed candidate pruning: length delta <= maxDistance & (3-gram overlap OR first char)
  const candidateKeys = new Set();
  const grams = makeChar3Grams(k);
  for (let len = Math.max(1, k.length - maxDistance); len <= k.length + maxDistance; len++) {
    const lenSet = index.byLength.get(len);
    if (!lenSet) continue;
    for (const gram of grams) {
      const gSet = index.byNgram.get(gram);
      if (!gSet) continue;
      for (const ck of gSet) {
        if (lenSet.has(ck)) candidateKeys.add(ck);
      }
    }
    const fcSet = index.byFirstChar.get(k[0]);
    if (fcSet) {
      for (const ck of fcSet) {
        if (lenSet.has(ck)) candidateKeys.add(ck);
      }
    }
  }

  let best = null;
  let bestDist = Infinity;
  const morphCands = morphStrip(k);

  for (const ck of candidateKeys) {
    for (const mc of morphCands) {
      const d = levenshtein(mc.stem, ck, maxDistance) + mc.penalty;
      if (d <= maxDistance && d < bestDist) {
        const sense = disambiguateSenses(ck, index.exactMap.get(ck) || [], context);
        if (sense) {
          bestDist = d;
          best = { ...sense, input: word, morphAffix: mc.affix };
        }
      }
    }
  }

  return { match: best, distance: Number.isFinite(bestDist) ? Number(bestDist.toFixed(2)) : Infinity };
}

/**
 * سبک‌نویسی دقیق و توکن‌محور با مرز واژه؛ زیررشتهٔ سراسری هرگز جایگزین نمی‌شود!
 * به‌عنوان نمونه: «نه» در «نهان»، «شبکه»، «کاربر» هرگز تغییر نمی‌کند.
 */
export function styleText(text, style = 'neutral', protectedTokens = []) {
  const rules = (REWRITE[style] || REWRITE.neutral).rules || [];
  let out = String(text ?? '');
  if (rules.length === 0) return out;

  const lockSet = new Set(protectedTokens.map((t) => normalize(t, { stripZwnj: false })));

  // Token-aware boundary regex for Persian/English scripts (never breaks inside words like "نهان")
  const WORD_BOUNDARY_PRE = '(?<![\\p{L}\\p{N}\\u200c])';
  const WORD_BOUNDARY_POST = '(?![\\p{L}\\p{N}\\u200c])';

  for (const r of rules) {
    if (!r.match) continue;
    if (lockSet.has(normalize(r.match, { stripZwnj: false }))) continue;
    const escaped = r.match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${WORD_BOUNDARY_PRE}${escaped}${WORD_BOUNDARY_POST}`, 'gu');
    out = out.replace(re, r.replace);
  }
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

function applyBidiMarkers(text, targetDir = 'auto') {
  if (!text) return '';
  if (targetDir === 'rtl') return `\u202B${text}\u202C`;
  if (targetDir === 'ltr') return `\u202A${text}\u202C`;
  return text;
}

export function translateTokens(tokens, options = {}) {
  const index = options.index || DEFAULT_INDEX;
  const glossary = options.glossary && typeof options.glossary === 'object' ? options.glossary : {};
  const glossaryMap = new Map(
    Object.entries(glossary).map(([k, v]) => [normalize(k, { stripZwnj: false }), String(v)])
  );
  const context = {
    fullText: options.fullText || tokens.join(' '),
    domain: options.domain || '',
    embedFn: options.embedFn || null,
  };

  const out = [];
  const unknown = [];
  const matchedTerms = [];
  const fuzzyTerms = [];
  const polysemyCases = [];
  const evidenceRefs = new Set();
  let meaningful = 0;
  let covered = 0;

  for (const tok of tokens) {
    if (/^__nader_span_\d+__$/i.test(tok) || /^[.,!?؟،؛:()«»"']$/.test(tok)) {
      out.push(tok);
      continue;
    }

    const cleanNorm = normalize(tok, { stripZwnj: false });
    if (glossaryMap.has(cleanNorm)) {
      const gVal = glossaryMap.get(cleanNorm);
      out.push(gVal);
      meaningful += 1;
      covered += 1;
      matchedTerms.push(`${tok}->${gVal}[glossary]`);
      evidenceRefs.add(`seedLexicon:glossary:${cleanNorm}`);
      continue;
    }

    const exact = lookupExact(cleanNorm, index, context);
    if (exact) {
      if (exact.translation) out.push(exact.translation);
      meaningful += 1;
      covered += 1;
      matchedTerms.push(`${tok}->${exact.translation || '(drop)'}`);
      evidenceRefs.add(`${exact.source || 'seedLexicon'}:${exact.word}`);
      if (exact.polysemyResolved) {
        polysemyCases.push({ word: tok, chosen: exact.translation, domain: exact.domain, candidates: exact.candidatesCount });
      }
      continue;
    }

    const fz = cleanNorm.length >= 3 ? fuzzyLookup(cleanNorm, { maxDistance: 2, index, context }) : { match: null };
    if (fz.match && fz.match.translation) {
      out.push(fz.match.translation);
      meaningful += 1;
      covered += Math.max(0.65, 1 - fz.distance * 0.15);
      fuzzyTerms.push(`${tok}~${fz.match.word}(d=${fz.distance})->${fz.match.translation}`);
      matchedTerms.push(`${tok}~>${fz.match.translation}`);
      evidenceRefs.add(`${fz.match.source || 'seedLexicon'}:fuzzy:${fz.match.word}`);
    } else {
      meaningful += 1;
      unknown.push(tok);
      out.push(tok);
    }
  }

  return {
    outputTokens: out,
    unknown,
    matchedTerms,
    fuzzyTerms,
    polysemyCases,
    evidenceRefs: Array.from(evidenceRefs),
    coverage: meaningful > 0 ? Number(Math.min(1, covered / meaningful).toFixed(3)) : 0,
  };
}

export function localTranslateText(text, options = {}) {
  const style = typeof options === 'string' ? options : (options.style || 'neutral');
  const opts = typeof options === 'object' && options ? options : {};
  const index = opts.index || DEFAULT_INDEX;
  const raw = String(text ?? '');
  const { masked, spans } = protectSpans(raw);

  // Check multi-word exact phrase first when no protected spans inside
  const normPlain = normalize(masked, { stripZwnj: true });
  if (spans.length === 0 && !opts.glossary && index.phrases.has(normPlain)) {
    const ph = index.phrases.get(normPlain);
    const styled = styleText(ph.translation, style);
    return {
      translation: opts.bidi ? applyBidiMarkers(styled, /[\u0600-\u06FF]/.test(styled) ? 'rtl' : 'ltr') : styled,
      coverage: 1,
      unknown: [],
      matchedTerms: [normPlain],
      fuzzyTerms: [],
      polysemyCases: [],
      evidenceRefs: [`${ph.source}:${normPlain}`],
      style,
      spansPreserved: 0,
      mode: 'offline',
    };
  }

  const tokens = tokenize(masked, { preserveZwnj: true });
  const tr = translateTokens(tokens, { ...opts, index, fullText: raw });
  const joined = tr.outputTokens
    .join(' ')
    .replace(/\s+([.,!?؟،؛:])/g, '$1');
  const glossaryKeys = opts.glossary ? Object.keys(opts.glossary).concat(Object.values(opts.glossary)) : [];
  const styled = styleText(joined, style, glossaryKeys);
  const restored = restoreSpans(styled, spans);
  const finalText = opts.bidi
    ? applyBidiMarkers(restored, /[\u0600-\u06FF]/.test(restored) ? 'rtl' : 'ltr')
    : restored;

  return {
    translation: finalText,
    coverage: tr.coverage,
    unknown: tr.unknown,
    matchedTerms: tr.matchedTerms,
    fuzzyTerms: tr.fuzzyTerms,
    polysemyCases: tr.polysemyCases,
    evidenceRefs: tr.evidenceRefs,
    style,
    spansPreserved: spans.length,
    mode: 'offline',
  };
}

// --- IndexedDB "obsidian-ice-rare" (Node memory fallback) ---
const memNaderStore = { customLexicon: [], history: [] };

function openNaderDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(NADER_DB_NAME, NADER_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('custom_lexicon')) {
        db.createObjectStore('custom_lexicon', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('history')) {
        db.createObjectStore('history', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class NaderMemoryStore {
  async saveCustomEntry(src, trg, domain = 'custom', hint = '') {
    const record = {
      id: `${normalize(src, { stripZwnj: false })}::${domain}`,
      src: String(src).trim(),
      trg: String(trg).trim(),
      domain,
      hint,
      createdAt: new Date().toISOString(),
    };
    const db = await openNaderDB();
    if (!db) {
      const i = memNaderStore.customLexicon.findIndex((x) => x.id === record.id);
      if (i >= 0) memNaderStore.customLexicon[i] = record;
      else memNaderStore.customLexicon.push(record);
      return record;
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction('custom_lexicon', 'readwrite');
      tx.objectStore('custom_lexicon').put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return record;
  }

  async listCustomEntries() {
    const db = await openNaderDB();
    if (!db) return [...memNaderStore.customLexicon];
    return new Promise((resolve, reject) => {
      const tx = db.transaction('custom_lexicon', 'readonly');
      const req = tx.objectStore('custom_lexicon').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async recordHistory(entry) {
    const record = {
      id: entry.id || `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceText: String(entry.sourceText || ''),
      translation: String(entry.translation || ''),
      style: String(entry.style || 'neutral'),
      coverage: Number(entry.coverage ?? 0),
      mode: 'offline',
      timestamp: new Date().toISOString(),
    };
    const db = await openNaderDB();
    if (!db) {
      memNaderStore.history.unshift(record);
      if (memNaderStore.history.length > 200) memNaderStore.history.length = 200;
      return record;
    }
    await new Promise((resolve, reject) => {
      const tx = db.transaction('history', 'readwrite');
      tx.objectStore('history').put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return record;
  }

  async listHistory(limit = 30) {
    const db = await openNaderDB();
    if (!db) return memNaderStore.history.slice(0, limit);
    const items = await new Promise((resolve, reject) => {
      const tx = db.transaction('history', 'readonly');
      const req = tx.objectStore('history').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return items.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, limit);
  }
}

/**
 * ثبت ماژول استاندارد language.translation v1.2.0 سازگار با قرارداد VOID
 */
export function buildNaderLexiconModule(options = {}) {
  const store = options.store || new NaderMemoryStore();
  const index = options.index || DEFAULT_INDEX;

  const manifest = {
    id: 'language.translation',
    version: '1.2.0',
    domain: ['language', 'translation', 'nader'],
    capabilities: ['local_dict_translate', 'fuzzy_lookup', 'style_rewrite', 'glossary_lock', 'bidi'],
    description: 'Offline Nader bilingual dictionary, DP morph/fuzzy lookup, protected-span & boundary-safe style rewrite, with polysemy disambiguation (zero external calls).',
    input_schema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        style: { type: 'string' },
        glossary: { type: 'object' },
        domain: { type: 'string' },
        bidi: { type: 'boolean' },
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
    permissions: ['indexeddb:read', 'indexeddb:write'],
    fallback: ['nlc_or_identity'],
    enabled: true,
    tests: ['Hello friend => سلام دوست', 'styleText("نهان") safe'],
    examples: ['Hello friend', 'ترجمه کن: Hello friend', 'translate proof'],
  };

  const handler = async (input, context = {}) => {
    const raw = String(input.query || '').trim();
    const target =
      raw
        .replace(
          /^(?:لطفاً\s*)?(?:ترجمه\s*کن|ترجمهٔ|ترجمه|معنی|به فارسی ترجمه کن|به انگلیسی ترجمه کن|translate(?:\s+to\s+\w+)?)\s*[:：\-]?\s*/iu,
          ''
        )
        .replace(/^["'«»]+|["'«»]+$/gu, '')
        .trim() || raw;

    const embedFn = context?.embeddingCortex
      ? (t) => context.embeddingCortex.embed(t)?.vec || null
      : context?.nlcAdapter?.getStatus?.().loaded
        ? (t) => context.nlcAdapter.embed(t)
        : null;

    const res = localTranslateText(target, {
      index,
      style: input.style || 'neutral',
      glossary: input.glossary || null,
      domain: input.domain || '',
      bidi: Boolean(input.bidi),
      embedFn,
    });

    const coveragePct = Math.round((res.coverage || 0) * 100);
    const evId = 'ev:seedLexicon:nader-1';
    const evidence = [
      {
        id: evId,
        source: `seedLexicon (${res.evidenceRefs.slice(0, 5).join(', ') || 'obsidian-ice-rare'})`,
        detail: `Offline Nader index | matched=${res.matchedTerms.join(', ') || 'none'} | coverage=${res.coverage}${res.fuzzyTerms.length ? ` | fuzzy=${res.fuzzyTerms.join(', ')}` : ''}`,
        strength: Math.max(0.3, res.coverage || 0),
      },
    ];

    const claims =
      res.coverage > 0 || res.spansPreserved > 0
        ? [
            {
              id: 'language.translation:cl:1',
              module: 'language.translation',
              text: `ترجمهٔ آفلاین: «${res.translation}» (پوشش واژگان: ${coveragePct}%${res.unknown.length ? `، واژگان ناشناخته: ${res.unknown.join('، ')}` : ''})`,
              textEn: `Offline translation: "${res.translation}" (coverage: ${coveragePct}%)`,
              confidence: Math.max(0.45, res.coverage || 0.5),
              evidence: [evId],
            },
          ]
        : [];

    const conflicts =
      res.polysemyCases.length > 0 && !res.polysemyCases.every((p) => p.disambigScore > 0.5)
        ? res.polysemyCases.map((p, i) => ({
            id: `language.translation:cf:${i + 1}`,
            type: 'polysemy_ambiguity',
            detail: `Term "${p.word}" has ${p.candidates} candidate senses; selected "${p.chosen}" (${p.domain}).`,
            severity: 'low',
          }))
        : [];

    if (context?.allowSideEffects) {
      await store.recordHistory({
        sourceText: target,
        translation: res.translation,
        style: res.style,
        coverage: res.coverage,
      });
    }

    return {
      claims,
      evidence,
      conflicts,
      confidence: claims.length ? claims[0].confidence : 0.15,
      meta: {
        mode: 'offline',
        translation: res.translation,
        coverage: res.coverage,
        unknown: res.unknown,
        fuzzyTerms: res.fuzzyTerms,
        polysemyCases: res.polysemyCases,
        spansPreserved: res.spansPreserved,
        style: res.style,
      },
    };
  };

  return { manifest, handler, index, store };
}
