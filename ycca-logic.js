// YCCA Logic Engine: controlled Persian/English -> clauses -> SAT refutation. Never guesses.
const PRE = [[/ي/g, 'ی'], [/ك/g, 'ک'], [/[«»"]/g, ''], [/ئ?‌ی(?=\s)/g, '‌ی'], [/(\S) ها(?=\s|$|[،,.؟?])/g, '$1‌ها']];
const norm = (s) => PRE.reduce((t, [a, b]) => t.replace(a, b), String(s)).replace(/\s+/g, ' ').trim();
const COP = new Set(['است', 'هست', 'هستند', 'اند', 'باشد', 'باشند', 'بود', 'شود', 'می‌شود', 'شده', 'is', 'are']);
const NCOP = new Set(['نیست', 'نیستند', 'نباشد', 'نباشند', 'نبود', 'نشود', 'نمی‌شود', 'نشده']);
const singular = (w) => w.replace(/^([a-z]{3,})s$/i, '$1').toLowerCase().replace(/(‌?ها|‌ها‌?یی)$/u, '').replace(/‌(ای|ی)$/u, '') || w;
const stem = (w) => w.replace(/^(می‌|ب(?=.{3,}(?<!ده)$))/u, '').replace(/^یا(?=ی)/u, 'آ').replace(/(یده|یدند|ید|ده|ند|د|ه)$/u, '') || w;
const CMP = [['بلند', 'کوتاه'], ['بزرگ', 'کوچک'], ['بیش', 'کم'], ['سنگین', 'سبک'], ['پیر', 'جوان'], ['سریع', 'کند'], ['گران', 'ارزان'], ['گرم', 'سرد']];
const VARS = new Set(['کسی', 'او', 'وی', 'آن', 'آنها', 'آن‌ها', 'چیزی', 'someone', 'he', 'she', 'it', 'they']);
const L = (p, args = [], neg = false) => ({ p, args, neg });
const not = (l) => ({ ...l, neg: !l.neg });

function compare(a, word, b, neg) {
  let base = word.replace(/‌?تر$/u, '');
  for (const [hi, lo] of CMP) if (base === lo) return L('>' + hi, [b, a], neg);
  return L('>' + base, [a, b], neg);
}

/** One simple clause -> literal, or null when it cannot be read safely. */
export function parseAtom(text, varName = null) {
  let t = text.replace(/^[\s،,]+|[\s،,.]+$/g, '');
  let flip = false;
  const m0 = /^(?:not |نه |چنین نیست که |این‌طور نیست که )(.+)$/iu.exec(t);
  if (m0) { flip = true; t = m0[1]; }
  const ent = (x) => (VARS.has(x.toLowerCase()) && varName ? '?x' : x);
  const done = (l) => (flip ? not(l) : l);
  let m = /^(\S+) ?> ?(\S+)$/.exec(t);
  if (m) return done(L('>', [m[1], m[2]]));
  m = /^(.+?) از (.+?) (\S+?‌?تر) (است|نیست|باشد|نباشد)$/u.exec(t);
  if (m) return done(compare(ent(m[1]), m[3], ent(m[2]), /^ن/.test(m[4])));
  m = /^(\S+) is (not )?(\S+)er than (\S+)$/i.exec(t);
  if (m) return done(L('>' + m[3].toLowerCase(), [m[1], m[4]], !!m[2]));
  m = /^(.+?) (?:is|are) (not )?(?:an? )?(.+)$/i.exec(t);
  if (m) return done(L(singular(m[3]), [ent(m[1])], !!m[2]));
  const w = t.split(' ');
  if (w.length === 1) return t ? done(L(t)) : null;
  let neg = false;
  let last = w[w.length - 1];
  if (w.length > 4 && !COP.has(last) && !NCOP.has(last)) return null;
  const perfect = w.length > 2 && /یده$/u.test(w.at(-2));
  if (!perfect && (COP.has(last) || NCOP.has(last))) {
    neg = NCOP.has(last);
    w.pop();
    if (w.at(-1) === 'شده') w.pop();
    const en = w.findIndex((x) => x === 'is' || x === 'are');
    let subj, pred;
    if (en > 0) { subj = w.slice(0, en); pred = w.slice(en + 1); }
    else {
      const one = w.indexOf('یک');
      if (one > 0) { subj = w.slice(0, one); pred = w.slice(one + 1); }
      else { pred = [w.pop()]; subj = w; }
    }
    if (pred[0] === 'not') { neg = !neg; pred = pred.slice(1); }
    if (pred.length > 1 && (pred[0] === 'a' || pred[0] === 'an')) pred = pred.slice(1);
    if (!subj.length || !pred.length || subj.length > 4 || pred.length > 3) return null;
    return done(L(singular(pred.join(' ')), [ent(subj.join(' '))], neg));
  }
  // verbal clause: subject... verb
  w.pop();
  if (perfect) { neg = NCOP.has(last); last = w.pop(); }
  if (last.startsWith('نمی‌')) { neg = true; last = last.slice(1); }
  else if (/^ن.{3,}(د|ند)$/u.test(last)) { neg = true; last = last.slice(1); }
  return done(L('فعل:' + stem(last), [ent(w.join(' '))], neg));
}

const list = (s, v) => {
  const or = / (?:یا|or) /iu.test(s);
  const parts = s.split(or ? / (?:یا|or) /iu : / (?:و|and) |، ?/iu).map((x) => parseAtom(x, v));
  return parts.every(Boolean) ? { or, lits: parts } : null;
};

/** Sentence -> { clauses, exists } (clause = disjunction of literals) or null. */
export function parseSentence(raw, fresh) {
  const s = norm(raw).replace(/[.!؛]+$/u, '');
  let m = /^(?:اگر|if) (.+?)(?:،? (?:آنگاه|آن‌گاه|پس|then) |[،,] ?)(.+)$/iu.exec(s);
  if (m) {
    const isVar = /(^| )(کسی|چیزی|someone)( |$)/iu.test(m[1]) ? '?x' : null;
    const body = list(m[1], isVar), head = list(m[2], isVar);
    if (!body || !head) return null;
    const bodies = body.or ? body.lits.map((l) => [l]) : [body.lits];
    const heads = head.or ? [head.lits] : head.lits.map((h) => [h]);
    return { clauses: bodies.flatMap((b) => heads.map((h) => [...b.map(not), ...h])) };
  }
  m = /^(?:هر|همه‌?ی?|تمام|all|every) (?:کس|کسی|چیز) (?:که )?(.+?) (?:باشد|است)[،,]? (.+?) (?:است|هست|می‌باشد)$/iu.exec(s);
  if (m) {
    return { clauses: [[L(singular(m[1]), ['?x'], true), L(singular(m[2]), ['?x'])]] };
  }
  m = /^(هر|همه‌?ی?|تمام|all|every|هیچ|no|بعضی|برخی|some) (?:از )?(\S+) (?:(?:یک|an?|are|is) (?!(?:است|هستند|نیست|نیستند)(?: |$)))?(.+?)(?: (?:یک|an?))?(?: (است|هستند|اند|نیست|نیستند))?$/iu.exec(s);
  if (m) {
    const q = m[1].toLowerCase(), a = singular(m[2]);
    let pred = m[3].replace(/^(?:یک|an?|are|is) /i, ''), neg = /^ن/.test(m[4] || '');
    if (/^not /i.test(pred)) { neg = true; pred = pred.slice(4); }
    pred = singular(pred);
    if (/^(هیچ|no)$/.test(q)) return { clauses: [[L(a, ['?x'], true), L(pred, ['?x'], true)]], forall: [a, pred, true] };
    if (/^(بعضی|برخی|some)$/.test(q)) {
      const k = fresh();
      return { clauses: [[L(a, [k])], [L(pred, [k], neg)]], exists: [a, pred, neg] };
    }
    return { clauses: [[L(a, ['?x'], true), L(pred, ['?x'], neg)]], forall: [a, pred, neg] };
  }
  m = /^(?:یا|either) (.+?) (?:یا|or) (.+)$/iu.exec(s);
  const orS = m ? `${m[1]} یا ${m[2]}` : s;
  const p = list(orS, null);
  if (!p) return null;
  return { clauses: p.or ? [p.lits] : p.lits.map((l) => [l]) };
}

// ---- grounding + DPLL ----
const key = (l) => `${l.p}(${l.args.join(',')})`;
export const show = (l) => (l.neg ? '¬' : '') + (l.args.length ? key(l) : l.p);

function ground(items, constants) {
  const out = [];
  for (const { clause, src } of items) {
    const vars = [...new Set(clause.flatMap((l) => l.args).filter((a) => a.startsWith('?')))];
    const rec = (i, map) => {
      if (i === vars.length) {
        out.push({ src, lits: clause.map((l) => ({ ...l, args: l.args.map((a) => map[a] ?? a) })) });
        if (out.length > 60000) throw new Error('مسئله بیش از حد بزرگ است.');
        return;
      }
      for (const c of constants) rec(i + 1, { ...map, [vars[i]]: c });
    };
    rec(0, {});
  }
  // order axioms for every comparison predicate
  const rels = new Set(out.flatMap((c) => c.lits).filter((l) => l.p.startsWith('>')).map((l) => l.p));
  for (const r of rels)
    for (const a of constants) {
      out.push({ src: -1, lits: [L(r, [a, a], true)] });
      for (const b of constants) for (const c of constants)
        if (a !== b && b !== c) out.push({ src: -1, lits: [L(r, [a, b], true), L(r, [b, c], true), L(r, [a, c])] });
    }
  return out;
}

function propagate(cls, val, trace) {
  for (let changed = true; changed; ) {
    changed = false;
    for (const c of cls) {
      let free = null, n = 0, sat = false;
      for (const l of c.lits) {
        const v = val.get(key(l));
        if (v === undefined) { free = l; n++; } else if (v !== l.neg) { sat = true; break; }
      }
      if (sat) continue;
      if (n === 0) return false;
      if (n === 1) { val.set(key(free), !free.neg); trace?.push({ lit: free, src: c.src }); changed = true; }
    }
  }
  return true;
}

function sat(cls, val = new Map(), budget = { n: 20000 }) {
  if (--budget.n < 0) throw new Error('جست‌وجو از سقف مجاز گذشت.');
  if (!propagate(cls, val)) return false;
  for (const c of cls) {
    if (c.lits.some((l) => val.get(key(l)) === !l.neg)) continue;
    const l = c.lits.find((x) => !val.has(key(x)));
    return [!l.neg, l.neg].some((v) => sat(cls, new Map(val).set(key(l), v), budget));
  }
  return true;
}

function negateQuery(q, fresh) {
  if (q.exists) {
    const [a, b, neg] = q.exists;
    return [[L(a, ['?x'], true), L(b, ['?x'], !neg)]];
  }
  if (q.forall) {
    const [a, b, neg] = q.forall, k = fresh();
    return [[L(a, [k])], [L(b, [k], !neg)]];
  }
  // ¬(AND of clauses); supports one clause, or several unit clauses
  if (q.clauses.length === 1) return q.clauses[0].map((l) => [not(l)]);
  return [q.clauses.map((c) => not(c[0]))];
}

/** text: premises and a final question ending with ? or ؟ */
export function solve(text) {
  let n = 0;
  const fresh = () => `_k${++n}`;
  const parts = norm(text).split(/(?<=[.!؛?؟])(?=\s|$)|\n+/u).map((x) => x.trim()).filter(Boolean);
  const qi = parts.findIndex((x) => /[?؟]$/.test(x));
  if (qi < 0) return { error: 'سؤال را با ؟ پایان دهید.' };
  const premises = parts.filter((_, i) => i !== qi);
  const parsed = premises.map((p) => parseSentence(p, fresh));
  let qText = parts[qi].replace(/[?؟]+$/u, '').replace(/^آیا /u, '');
  const query = parseSentence(qText, fresh);
  const unread = premises.filter((_, i) => !parsed[i]);
  if (!query) unread.push(parts[qi]);
  if (unread.length) return { answer: null, unread };

  const kb = parsed.flatMap((p, src) => p.clauses.map((clause) => ({ clause, src })));
  const run = (extra, only) => {
    const items = (only ? kb.filter((c) => only.has(c.src)) : kb).concat(extra.map((clause) => ({ clause, src: -2 })));
    const consts = [...new Set(items.flatMap((c) => c.clause.flatMap((l) => l.args)).filter((a) => !a.startsWith('?')))];
    if (!consts.length) consts.push(fresh());
    if (consts.length > 30) throw new Error('بیش از ۳۰ موجودیت پشتیبانی نمی‌شود.');
    const g = ground(items, consts);
    return { g, sat: sat(g) };
  };
  const logic = parsed.map((p, i) => ({ sentence: premises[i], logic: p.clauses.map((c) => c.map(show).join(' ∨ ')).join(' ، ') }));

  try {
    if (!run([]).sat) return { answer: 'تناقض', logic, steps: [], used: core([]) };
    const asTrue = query.exists
      ? (() => { const [a, b, neg] = query.exists, k = fresh(); return [[L(a, [k])], [L(b, [k], neg)]]; })()
      : query.forall ? [[L(query.forall[0], ['?x'], true), L(query.forall[1], ['?x'], query.forall[2])]] : query.clauses;
    const no = negateQuery(query, fresh);
    let answer = 'نامشخص', extra = null;
    if (!run(no).sat) { answer = 'بله'; extra = no; }
    else if (!run(asTrue).sat) { answer = 'خیر'; extra = asTrue; }
    if (!extra) return { answer, logic, steps: [], used: [] };
    const used = core(extra);
    const { g } = run(extra, new Set(used));
    const trace = [];
    propagate(g.filter((c) => c.src !== -2), new Map(), trace); // forward from premises only
    const steps = trace.filter((t) => t.src >= 0 && !t.lit.args.join().includes('?'))
      .map((t) => `${show(t.lit)}  ← «${premises[t.src]}»`);
    return { answer, logic, steps, used: used.map((i) => premises[i]) };
  } catch (e) {
    return { error: e.message };
  }

  // smallest set of premises that still forces the result
  function core(extra) {
    let keep = new Set(premises.map((_, i) => i));
    for (const i of [...keep]) {
      const trial = new Set(keep);
      trial.delete(i);
      if (!run(extra, trial).sat) keep = trial;
    }
    return [...keep];
  }
}
