/**
 * ماژول قطعی و آفلاین منطق صوری (Deterministic Propositional & Syllogism Logic Module)
 *   - logic.truth_table: تجزیهٔ گزاره‌ها با AST، جدول ارزش کامل، تشخیص tautology / contradiction / contingent
 *   - logic.natural_deduce: بررسی اعتبار استنتاج (P1, P2, ... ⊢ C) همراه با گام‌های استنتاج طبیعی و مثال نقض
 *   - logic.dpll: پوشش‌دهندهٔ موتور SAT/DPLL (ycca-logic.js) منطبق با قرارداد خروجی VOID
 * بدون فراخوانی شبکه‌ای، بدون eval/Function، کاملاً deterministic.
 * @module ycca-mod-logic
 */

import { solve as dpllSolve } from './ycca-logic.js';

const MODULE_ID = 'logic.engine';
const MAX_VARS = 10;

function makeReject(capability, reason, steps = []) {
  return {
    claims: [],
    evidence: [],
    conflicts: [{ id: `cf:logic:${capability}:reject`, type: 'invalid_logic_input', between: [capability, reason], confidence: 1.0 }],
    confidence: 0,
    meta: { module: MODULE_ID, capability, steps: steps.length ? steps : [`Reject: ${reason}`], verifier: 'reject', error: reason },
  };
}

// ============================================================================
// Propositional Formula Lexer & Recursive-Descent AST Parser
// ============================================================================
function tokenizeProp(raw) {
  const s = String(raw ?? '').trim();
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (s.startsWith('<->', i) || s.startsWith('<=>', i)) {
      tokens.push({ type: 'iff', val: '<->' });
      i += 3;
      continue;
    }
    if (s.startsWith('->', i) || s.startsWith('=>', i)) {
      tokens.push({ type: 'imp', val: '->' });
      i += 2;
      continue;
    }
    if (s.startsWith('/\\', i) || s.startsWith('&&', i)) {
      tokens.push({ type: 'and', val: '∧' });
      i += 2;
      continue;
    }
    if (s.startsWith('\\/', i) || s.startsWith('||', i)) {
      tokens.push({ type: 'or', val: '∨' });
      i += 2;
      continue;
    }
    if (ch === '↔' || ch === '≡') { tokens.push({ type: 'iff', val: '<->' }); i++; continue; }
    if (ch === '→' || ch === '⊃') { tokens.push({ type: 'imp', val: '->' }); i++; continue; }
    if (ch === '∧' || ch === '&') { tokens.push({ type: 'and', val: '∧' }); i++; continue; }
    if (ch === '∨' || ch === '|') { tokens.push({ type: 'or', val: '∨' }); i++; continue; }
    if (ch === '⊕') { tokens.push({ type: 'xor', val: '⊕' }); i++; continue; }
    if (ch === '¬' || ch === '~' || ch === '!') { tokens.push({ type: 'not', val: '¬' }); i++; continue; }
    if (ch === '⊤') { tokens.push({ type: 'const', val: true }); i++; continue; }
    if (ch === '⊥') { tokens.push({ type: 'const', val: false }); i++; continue; }
    if (ch === '(' || ch === ')') { tokens.push({ type: ch, val: ch }); i++; continue; }
    if (/[A-Za-z]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      const word = s.slice(i, j);
      const low = word.toLowerCase();
      if (low === 'not') tokens.push({ type: 'not', val: '¬' });
      else if (low === 'and') tokens.push({ type: 'and', val: '∧' });
      else if (low === 'or') tokens.push({ type: 'or', val: '∨' });
      else if (low === 'xor') tokens.push({ type: 'xor', val: '⊕' });
      else if (low === 'implies') tokens.push({ type: 'imp', val: '->' });
      else if (low === 'iff') tokens.push({ type: 'iff', val: '<->' });
      else if (low === 'true') tokens.push({ type: 'const', val: true });
      else if (low === 'false') tokens.push({ type: 'const', val: false });
      else tokens.push({ type: 'var', val: word });
      i = j;
      continue;
    }
    throw new Error(`Unexpected symbol "${ch}" in propositional formula`);
  }
  return tokens;
}

export function parsePropFormula(raw) {
  const tokens = tokenizeProp(raw);
  if (tokens.length === 0) throw new Error('Empty propositional formula');
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseAtom() {
    const t = peek();
    if (!t) throw new Error('Unexpected end of formula');
    if (t.type === 'not') {
      consume();
      return { kind: 'not', arg: parseAtom() };
    }
    if (t.type === '(') {
      consume();
      const inner = parseIff();
      if (peek()?.type !== ')') throw new Error('Missing closing ")"');
      consume();
      return inner;
    }
    if (t.type === 'var') {
      consume();
      return { kind: 'var', name: t.val };
    }
    if (t.type === 'const') {
      consume();
      return { kind: 'const', value: t.val };
    }
    throw new Error(`Unexpected token "${t.val}"`);
  }

  function parseAnd() {
    let node = parseAtom();
    while (peek()?.type === 'and') {
      consume();
      node = { kind: 'and', left: node, right: parseAtom() };
    }
    return node;
  }

  function parseOrXor() {
    let node = parseAnd();
    while (peek()?.type === 'or' || peek()?.type === 'xor') {
      const op = consume().type;
      node = { kind: op, left: node, right: parseAnd() };
    }
    return node;
  }

  function parseImp() {
    const left = parseOrXor();
    if (peek()?.type === 'imp') {
      consume();
      return { kind: 'imp', left, right: parseImp() };
    }
    return left;
  }

  function parseIff() {
    let node = parseImp();
    while (peek()?.type === 'iff') {
      consume();
      node = { kind: 'iff', left: node, right: parseImp() };
    }
    return node;
  }

  const ast = parseIff();
  if (pos !== tokens.length) throw new Error(`Trailing token "${tokens[pos].val}"`);
  return ast;
}

function collectVars(node, out = new Set()) {
  if (!node) return out;
  if (node.kind === 'var') out.add(node.name);
  if (node.arg) collectVars(node.arg, out);
  if (node.left) collectVars(node.left, out);
  if (node.right) collectVars(node.right, out);
  return out;
}

function evalPropAst(node, env) {
  switch (node.kind) {
    case 'var': return Boolean(env[node.name]);
    case 'const': return Boolean(node.value);
    case 'not': return !evalPropAst(node.arg, env);
    case 'and': return evalPropAst(node.left, env) && evalPropAst(node.right, env);
    case 'or': return evalPropAst(node.left, env) || evalPropAst(node.right, env);
    case 'xor': return evalPropAst(node.left, env) !== evalPropAst(node.right, env);
    case 'imp': return !evalPropAst(node.left, env) || evalPropAst(node.right, env);
    case 'iff': return evalPropAst(node.left, env) === evalPropAst(node.right, env);
    default: throw new Error(`Unsupported AST node ${node.kind}`);
  }
}

function astEquals(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'var') return a.name === b.name;
  if (a.kind === 'const') return a.value === b.value;
  if (a.kind === 'not') return astEquals(a.arg, b.arg);
  return astEquals(a.left, b.left) && astEquals(a.right, b.right);
}

function buildTruthTableRows(ast, vars) {
  const n = vars.length;
  const total = 1 << n;
  const rows = [];
  let trueCount = 0;
  for (let mask = 0; mask < total; mask++) {
    const env = {};
    for (let i = 0; i < n; i++) {
      env[vars[i]] = Boolean((mask >> (n - 1 - i)) & 1);
    }
    const result = evalPropAst(ast, env);
    if (result) trueCount += 1;
    rows.push({ assignment: env, result });
  }
  const classification =
    trueCount === total ? 'tautology' : trueCount === 0 ? 'contradiction' : 'contingent';
  return { rows, trueCount, total, classification };
}

// ============================================================================
// Capability 1: logic.truth_table
// ============================================================================
async function handleTruthTable(input = {}) {
  const raw = String(input.formula ?? input.expression ?? input.query ?? '')
    .replace(/^(?:truth[_\s]?table|جدول\s*ارزش|توتولوژی)\s*[:：]?\s*/iu, '')
    .trim();
  const steps = [];
  try {
    const ast = parsePropFormula(raw);
    const vars = Array.from(collectVars(ast)).sort();
    if (vars.length > MAX_VARS) {
      return makeReject('logic.truth_table', `Too many propositional variables (${vars.length} > ${MAX_VARS})`, steps);
    }
    steps.push(`Parsed formula "${raw}" with variables [${vars.join(', ') || 'none'}]`);
    const { rows, trueCount, total, classification } = buildTruthTableRows(ast, vars);
    steps.push(`Evaluated ${total} row(s): ${trueCount} true, ${total - trueCount} false -> ${classification}`);

    const classFa =
      classification === 'tautology'
        ? 'همارز همیشگی (Tautology)'
        : classification === 'contradiction'
          ? 'تناقض (Contradiction)'
          : 'ممکن (Contingent)';
    const ref = 'ev:logic:truth_table:1';
    return {
      claims: [
        {
          id: 'logic.engine:cl:truth_table:1',
          module: MODULE_ID,
          capability: 'logic.truth_table',
          text: `جدول ارزش گزارهٔ «${raw}»: ${classFa} (${trueCount} از ${total} سطر صادق است).`,
          textEn: `Truth table of "${raw}": ${classification} (${trueCount}/${total} rows true).`,
          value: { classification, variables: vars, trueCount, totalRows: total, rows },
          confidence: 1.0,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-mod-logic#truth_table',
          quote: `${raw} -> ${classification} (${trueCount}/${total})`,
          detail: steps.join(' ; '),
          score: 1.0,
          strength: 1.0,
        },
      ],
      conflicts: [],
      confidence: 1.0,
      meta: { module: MODULE_ID, capability: 'logic.truth_table', classification, vars, rows, steps, verifier: 'accept' },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('logic.truth_table', err.message, steps);
  }
}

// ============================================================================
// Capability 2: logic.natural_deduce
// ============================================================================
function tryDeriveSteps(premiseAsts, conclusionAst) {
  const known = premiseAsts.map((ast, idx) => ({ ast, rule: `Premise ${idx + 1}` }));
  const derivedRules = [];
  const hasKnown = (target) => known.some((k) => astEquals(k.ast, target));

  for (let pass = 0; pass < 4; pass++) {
    let added = false;
    // Simplification: A ∧ B => A, B
    for (const k of [...known]) {
      if (k.ast.kind === 'and') {
        for (const side of [k.ast.left, k.ast.right]) {
          if (!hasKnown(side)) {
            known.push({ ast: side, rule: '∧-Elimination (Simplification)' });
            derivedRules.push('∧-Elimination');
            added = true;
          }
        }
      }
    }
    // Modus Ponens: A -> B and A => B
    for (const k of [...known]) {
      if (k.ast.kind === 'imp' && hasKnown(k.ast.left) && !hasKnown(k.ast.right)) {
        known.push({ ast: k.ast.right, rule: 'Modus Ponens (→-Elimination)' });
        derivedRules.push('Modus Ponens (A→B, A ⊢ B)');
        added = true;
      }
      // Modus Tollens: A -> B and ¬B => ¬A
      if (k.ast.kind === 'imp') {
        const negB = { kind: 'not', arg: k.ast.right };
        const negA = { kind: 'not', arg: k.ast.left };
        if (hasKnown(negB) && !hasKnown(negA)) {
          known.push({ ast: negA, rule: 'Modus Tollens' });
          derivedRules.push('Modus Tollens (A→B, ¬B ⊢ ¬A)');
          added = true;
        }
      }
      // Disjunctive Syllogism: A ∨ B and ¬A => B
      if (k.ast.kind === 'or') {
        const negL = { kind: 'not', arg: k.ast.left };
        const negR = { kind: 'not', arg: k.ast.right };
        if (hasKnown(negL) && !hasKnown(k.ast.right)) {
          known.push({ ast: k.ast.right, rule: 'Disjunctive Syllogism' });
          derivedRules.push('Disjunctive Syllogism');
          added = true;
        }
        if (hasKnown(negR) && !hasKnown(k.ast.left)) {
          known.push({ ast: k.ast.left, rule: 'Disjunctive Syllogism' });
          derivedRules.push('Disjunctive Syllogism');
          added = true;
        }
      }
    }
    if (hasKnown(conclusionAst)) break;
    if (!added) break;
  }
  return { directlyDerived: hasKnown(conclusionAst), rules: derivedRules };
}

async function handleNaturalDeduce(input = {}) {
  let premises = Array.isArray(input.premises) ? input.premises : null;
  let conclusion = input.conclusion ? String(input.conclusion) : null;

  if (!premises || !conclusion) {
    const raw = String(input.argument ?? input.query ?? '')
      .replace(/^(?:natural[_\s]?deduce|استنتاج\s*طبیعی|اعتبار\s*استنتاج)\s*[:：]?\s*/iu, '')
      .trim();
    const turnstileMatch = /^(.*)\s*(?:⊢|\|-)\s*(.+)$/.exec(raw);
    if (!turnstileMatch) {
      return makeReject('logic.natural_deduce', 'Expected argument with turnstile "⊢" or "|-" (e.g. "p->q, p ⊢ q")');
    }
    premises = turnstileMatch[1].split(/[,;؛]+/).map((s) => s.trim()).filter(Boolean);
    conclusion = turnstileMatch[2].trim();
  }

  if (!premises.length || !conclusion) {
    return makeReject('logic.natural_deduce', 'Both premises and conclusion are required');
  }

  const steps = [];
  try {
    const pAsts = premises.map((p) => parsePropFormula(p));
    const cAst = parsePropFormula(conclusion);
    const varsSet = collectVars(cAst);
    for (const pa of pAsts) collectVars(pa, varsSet);
    const vars = Array.from(varsSet).sort();
    if (vars.length > MAX_VARS) {
      return makeReject('logic.natural_deduce', `Too many variables (${vars.length} > ${MAX_VARS})`);
    }

    steps.push(`Premises: [${premises.join(', ')}] ⊢ Conclusion: ${conclusion}`);
    const proof = tryDeriveSteps(pAsts, cAst);
    for (const r of proof.rules) steps.push(`Rule applied: ${r}`);

    // Build combined implication (P1 ∧ P2 ∧ ... ∧ Pn) -> C
    let conj = pAsts[0];
    for (let i = 1; i < pAsts.length; i++) {
      conj = { kind: 'and', left: conj, right: pAsts[i] };
    }
    const entailmentAst = { kind: 'imp', left: conj, right: cAst };
    const tt = buildTruthTableRows(entailmentAst, vars);
    const valid = tt.classification === 'tautology';
    const counterexamples = tt.rows.filter((r) => !r.result).map((r) => r.assignment);

    steps.push(
      valid
        ? `Semantic verification: ((∧ Premises) → Conclusion) is a tautology across all ${tt.total} valuation(s)`
        : `Invalid: found ${counterexamples.length} counterexample(s), e.g. ${JSON.stringify(counterexamples[0])}`
    );

    const ref = 'ev:logic:natural_deduce:1';
    return {
      claims: [
        {
          id: 'logic.engine:cl:natural_deduce:1',
          module: MODULE_ID,
          capability: 'logic.natural_deduce',
          text: valid
            ? `استنتاج «${premises.join('، ')} ⊢ ${conclusion}» معتبر است (Valid)${proof.rules.length ? ` [قواعد: ${proof.rules.join('، ')}]` : ''}.`
            : `استنتاج «${premises.join('، ')} ⊢ ${conclusion}» نامعتبر است (Invalid)؛ مثال نقض: ${JSON.stringify(counterexamples[0])}.`,
          textEn: valid
            ? `Argument "${premises.join(', ')} ⊢ ${conclusion}" is VALID.`
            : `Argument "${premises.join(', ')} ⊢ ${conclusion}" is INVALID; counterexample: ${JSON.stringify(counterexamples[0])}.`,
          value: { valid, counterexamples, rules: proof.rules, directlyDerived: proof.directlyDerived },
          confidence: 1.0,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-mod-logic#natural_deduce',
          quote: `${premises.join(', ')} ⊢ ${conclusion} => valid=${valid}`,
          detail: steps.join(' ; '),
          score: 1.0,
          strength: 1.0,
        },
      ],
      conflicts: [],
      confidence: 1.0,
      meta: { module: MODULE_ID, capability: 'logic.natural_deduce', valid, counterexamples, steps, verifier: 'accept' },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('logic.natural_deduce', err.message, steps);
  }
}

// ============================================================================
// Capability 3: logic.dpll (Wrapper around ycca-logic.js)
// ============================================================================
async function handleDpll(input = {}) {
  const raw = String(input.text ?? input.query ?? '').trim();
  if (!raw) {
    return makeReject('logic.dpll', 'Empty logical text for DPLL solver');
  }
  const logicText = /[؟?]$/.test(raw) ? raw : `${raw}؟`;
  const steps = [`Normalize DPLL query "${logicText}"`];
  try {
    const res = dpllSolve(logicText);
    if (!res || !res.answer || res.error) {
      return makeReject('logic.dpll', res?.error || 'Could not parse syllogism for DPLL', steps);
    }
    const used = Array.isArray(res.used) ? res.used : [];
    const dpllSteps = Array.isArray(res.steps) ? res.steps : [];
    steps.push(...dpllSteps);
    const ref = 'ev:logic:dpll:1';
    const isUnknown = res.answer === 'نامشخص';
    const conf = isUnknown ? 0.65 : 0.98;
    return {
      claims: [
        {
          id: 'logic.engine:cl:dpll:1',
          module: MODULE_ID,
          capability: 'logic.dpll',
          text: `نتیجهٔ حل‌گر صوری DPLL: پاسخ: ${res.answer}`,
          textEn: `DPLL SAT deduction result: ${res.answer}`,
          value: { answer: res.answer, used },
          confidence: conf,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-logic.js#solve',
          quote: `Answer=${res.answer} | Used: ${used.join(' | ') || 'N/A'}`,
          detail: steps.join(' ; '),
          score: conf,
          strength: conf,
        },
      ],
      conflicts: [],
      confidence: conf,
      meta: { module: MODULE_ID, capability: 'logic.dpll', answer: res.answer, steps, verifier: isUnknown ? 'partial' : 'accept' },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('logic.dpll', err.message, steps);
  }
}

export function buildLogicModule() {
  const manifest = {
    id: MODULE_ID,
    version: '1.0.0',
    domain: ['logic', 'propositional', 'syllogism', 'deduction'],
    capabilities: ['logic.truth_table', 'logic.natural_deduce', 'logic.dpll'],
    description: 'Deterministic propositional logic AST engine: complete truth table & tautology classifier, semantic + natural deduction validator, and DPLL syllogism wrapper.',
    input_schema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        formula: { type: 'string' },
        premises: { type: 'array' },
        conclusion: { type: 'string' },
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
    fallback: ['math.logic', 'knowledge.rag'],
    enabled: true,
    tests: ['p ∨ ¬p => tautology', 'p->q, p ⊢ q => valid', 'p->q, q ⊢ p => invalid'],
    examples: ['p ∨ ¬p', 'p->q, p ⊢ q', 'جدول ارزش (p ∧ q) -> p'],
  };

  const handlers = {
    'logic.truth_table': (input, ctx) => handleTruthTable(input, ctx),
    'logic.natural_deduce': (input, ctx) => handleNaturalDeduce(input, ctx),
    'logic.dpll': (input, ctx) => handleDpll(input, ctx),
  };

  const handler = async (input, ctx = {}) => {
    const cap = ctx?.capability || input?.capability;
    if (cap && handlers[cap]) return handlers[cap](input, ctx);
    const q = String(input?.formula ?? input?.argument ?? input?.query ?? '');
    if (input?.premises || input?.conclusion || /⊢|\|-/.test(q)) {
      return handleNaturalDeduce(input, ctx);
    }
    if (/(جدول ارزش|truth\s*table|توتولوژی|tautology|[¬∨∧→↔⊤⊥]|->|<->)/iu.test(q)) {
      return handleTruthTable(input, ctx);
    }
    return handleDpll(input, ctx);
  };

  return { manifest, handlers, handler };
}
