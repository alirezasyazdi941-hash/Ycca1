// Balanced reasoning data. Every label is decided by the logic engine, never by the template.
import { solve } from './ycca-logic.js';
const W = (s) => s.split(' ');
const WORDS = {
  seen: { s: W('چراغ در پنجره موتور شیر پمپ کلید دریچه فن آژیر پرده قفل'), a: W('روشن باز داغ فعال سبز امن تمیز آماده'), n: W('گربه جانور ربات دانشجو پزشک شاعر راننده نقاش کوهنورد آشپز خلبان معلم'), p: W('علی سارا رضا مینا حسن نازنین کاوه لیلا') },
  unseen: { s: W('بخاری حسگر ترمز نمایشگر باتری آسانسور'), a: W('خاموش سالم سرخ مشغول'), n: W('ملوان نجار کشاورز خبرنگار معمار عکاس'), p: W('بهرام شیرین پویا ترانه') },
};
let seed = 1;
const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
const pick = (list, k) => { const c = [...list]; return Array.from({ length: k }, () => c.splice(rnd(c.length), 1)[0]); };
const one = (l) => l[rnd(l.length)];
const shuffle = (l) => pick(l, l.length);
const is = (x, neg) => `${x} ${neg ? 'نیست' : 'است'}`;

/** Each family returns { premises, question }. `alt` switches to wording never used in training. */
const FAMILIES = {
  conditional(w, d, alt) {
    const subj = pick(w.s, d + 1), adj = subj.map(() => one(w.a));
    const at = (i) => `${subj[i]} ${adj[i]}`;
    const prem = Array.from({ length: d }, (_, i) => `اگر ${at(i)} باشد${alt ? ' آنگاه' : '،'} ${is(at(i + 1))}.`);
    const back = rnd(2), neg = rnd(2);
    prem.push(`${is(at(back ? d : 0), neg)}.`);
    return { premises: shuffle(prem), question: `${is(at(back ? 0 : d))}؟` };
  },
  category(w, d, alt) {
    const n = pick(w.n, d + 1), who = one(w.p), broken = rnd(3) === 0 ? rnd(d) : -1;
    const prem = Array.from({ length: d }, (_, i) => {
      const [a, b] = i === broken ? [n[i + 1], n[i]] : [n[i], n[i + 1]];
      if (i === d - 1 && rnd(3) === 0) return `هیچ ${a} یک ${b} نیست.`;
      return alt ? `همهٔ ${a}‌ها ${b} هستند.` : `هر ${a} یک ${b} است.`;
    });
    return { premises: [...shuffle(prem), `${who} ${n[0]} است.`], question: `${who} ${n[d]} است؟` };
  },
  order(w, d) {
    const p = pick(w.p, d + 1), [hi, lo] = one([['بلندتر', 'کوتاه‌تر'], ['بزرگتر', 'کوچکتر'], ['سنگین‌تر', 'سبک‌تر']]);
    const broken = rnd(3) === 0 ? rnd(d) : -1;
    const prem = Array.from({ length: d }, (_, i) => {
      const [a, b] = i === broken ? [p[i + 1], p[i]] : [p[i], p[i + 1]];
      return rnd(2) ? `${a} از ${b} ${hi} است.` : `${b} از ${a} ${lo} است.`;
    });
    const [x, y] = rnd(2) ? [p[0], p[d]] : [p[d], p[0]];
    return { premises: shuffle(prem), question: `${x} از ${y} ${hi} است؟` };
  },
  choice(w, d) {
    const p = one(w.p), o = pick(w.n, d + 1), drop = rnd(3) === 0 ? 1 : 0, yes = rnd(2);
    const prem = [o.map((x) => `${p} ${x} است`).join(' یا ') + '.'];
    for (let i = drop; i < d; i++) prem.push(`${p} ${o[i]} نیست.`);
    return { premises: shuffle(prem), question: `${p} ${o[yes ? d : 0]} است؟` };
  },
};

const PLAN = [
  { split: 'train', share: 0.7, words: 'seen', depths: [1, 2, 3], alt: false },
  { split: 'validation', share: 0.1, words: 'seen', depths: [1, 2, 3], alt: false },
  { split: 'test', share: 0.1, words: 'unseen', depths: [1, 2, 3], alt: true },
  { split: 'ood', share: 0.1, words: 'seen', depths: [4, 5], alt: false },
];
const LABELS = { 'بله': 'yes', 'خیر': 'no', 'نامشخص': 'unknown' };

export function generate(total = 600, startSeed = 7) {
  seed = startSeed;
  const out = [], seen = new Set();
  for (const plan of PLAN) {
    const per = Math.round((total * plan.share) / 3), have = { 'بله': 0, 'خیر': 0, 'نامشخص': 0 };
    const names = Object.keys(FAMILIES);
    for (let tries = 0; Object.values(have).some((v) => v < per) && tries < per * 60; tries++) {
      const family = names[rnd(names.length)], depth = one(plan.depths);
      const { premises, question } = FAMILIES[family](WORDS[plan.words], depth, plan.alt);
      const text = `${premises.join(' ')} ${question}`;
      if (seen.has(text)) continue;
      const r = solve(text);
      if (!(r.answer in have) || have[r.answer] >= per) continue;
      seen.add(text);
      have[r.answer]++;
      out.push({ id: `${plan.split}-${out.length}`, input: `${text} ${r.answer}`, task: 'reasoning', split: plan.split,
        reasoningLabel: LABELS[r.answer], family, depth, language: 'fa', trace: r.steps.map((s) => s.split('  ←')[0]) });
    }
  }
  return out;
}

export const toJsonl = (rows) => rows.map(({ trace, ...r }) => JSON.stringify(r)).join('\n') + '\n';
/** Variant C: the engine's derivation is written before the final answer. */
export const toTracedJsonl = (rows) => rows.filter((r) => r.split === 'train').map(({ trace, ...r }) => {
  const i = r.input.lastIndexOf(' ');
  const steps = trace.length ? trace.join(' ، ') : 'دلیل کافی نیست';
  return JSON.stringify({ ...r, input: `${r.input.slice(0, i)} ${steps} پس ${r.input.slice(i + 1)}` });
}).join('\n') + '\n';
