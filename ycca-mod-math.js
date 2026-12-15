/**
 * ماژول قطعی و آفلاین ریاضی و جبر (Deterministic Math, AST & Algebra Module)
 *   - math.ast_eval: تجزیه و ارزیابی امن با AST دست‌نویس (بدون eval / Function)
 *   - math.solve_linear: حل معادلهٔ خطی تک‌متغیره (ax+b = cx+d) با گام‌های جبری
 *   - math.solve_quadratic: حل معادلهٔ درجه ۲ (ax²+bx+c=0) با دلتا و اعتبارسنجی جایگذاری
 *   - math.unit_convert: تبدیل واحدهای پایه (طول، جرم، زمان، دما، سرعت، زاویه)
 * بدون فراخوانی شبکه‌ای، کاملاً deterministic، سازگار با VOID Output Contract.
 * @module ycca-mod-math
 */

const MODULE_ID = 'math.engine';

function normalizeMathInput(s) {
  let out = String(s ?? '').normalize('NFC');
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  const ar = '٠١٢٣٤٥٦٧٨٩';
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(fa[i], String(i)).replaceAll(ar[i], String(i));
  }
  return out
    .replace(/×|⋅|·/g, '*')
    .replace(/÷/g, '/')
    .replace(/−|–|—/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/gi, 'pi')
    .trim();
}

function makeReject(capability, reason, steps = []) {
  return {
    claims: [],
    evidence: [],
    conflicts: [
      {
        id: `cf:math:${capability}:reject`,
        type: 'invalid_input_or_domain_error',
        between: [capability, reason],
        confidence: 1.0,
      },
    ],
    confidence: 0,
    meta: {
      module: MODULE_ID,
      capability,
      steps: steps.length ? steps : [`Reject (${capability}): ${reason}`],
      verifier: 'reject',
      error: reason,
    },
  };
}

// ============================================================================
// Safe Recursive-Descent AST Parser & Evaluator (No eval / No Function)
// ============================================================================
const SAFE_FUNCS = Object.freeze({
  sqrt: (x) => {
    if (x < 0) throw new Error('Square root of negative number in real domain');
    return Math.sqrt(x);
  },
  abs: (x) => Math.abs(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  log: (x) => {
    if (x <= 0) throw new Error('Logarithm argument must be positive');
    return Math.log10(x);
  },
  ln: (x) => {
    if (x <= 0) throw new Error('Natural log argument must be positive');
    return Math.log(x);
  },
  exp: (x) => Math.exp(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
});

const SAFE_CONSTS = Object.freeze({
  pi: Math.PI,
  e: Math.E,
});

function tokenizeExpr(raw) {
  const s = normalizeMathInput(raw);
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let dots = 0;
      while (j < s.length && /[0-9.]/.test(s[j])) {
        if (s[j] === '.') dots++;
        if (dots > 1) throw new Error(`Malformed number near index ${i}`);
        j++;
      }
      const numStr = s.slice(i, j);
      if (numStr === '.') throw new Error(`Stray decimal point at index ${i}`);
      tokens.push({ type: 'num', value: Number(numStr), raw: numStr });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[a-zA-Z0-9_]/.test(s[j])) j++;
      const ident = s.slice(i, j).toLowerCase();
      tokens.push({ type: 'ident', value: ident, raw: s.slice(i, j) });
      i = j;
      continue;
    }
    if ('+-*/^%(),'.includes(ch)) {
      tokens.push({ type: ch === ',' ? 'comma' : ch === '(' || ch === ')' ? 'paren' : 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`Unsupported token "${ch}" in expression`);
  }
  return tokens;
}

function insertImplicitMul(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const prev = out[out.length - 1];
    if (prev) {
      const prevVal = prev.type === 'num' || (prev.type === 'paren' && prev.value === ')') || (prev.type === 'ident' && !(prev.value in SAFE_FUNCS));
      const curStartsVal =
        cur.type === 'num' ||
        (cur.type === 'paren' && cur.value === '(' && prev.type !== 'ident') ||
        (cur.type === 'ident' && prev.type !== 'ident');
      if (prevVal && curStartsVal && !(prev.type === 'ident' && cur.type === 'paren' && cur.value === '(')) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

function parseExpressionToAst(raw) {
  const tokens = insertImplicitMul(tokenizeExpr(raw));
  if (tokens.length === 0) throw new Error('Empty expression');
  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parsePrimary() {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression');
    if (t.type === 'num') {
      consume();
      return { kind: 'num', value: t.value };
    }
    if (t.type === 'ident') {
      consume();
      if (peek()?.type === 'paren' && peek().value === '(') {
        if (!(t.value in SAFE_FUNCS)) throw new Error(`Unknown function "${t.value}"`);
        consume(); // '('
        const args = [];
        if (!(peek()?.type === 'paren' && peek().value === ')')) {
          args.push(parseAddSub());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseAddSub());
          }
        }
        if (!(peek()?.type === 'paren' && peek().value === ')')) {
          throw new Error(`Missing closing ")" for ${t.value}()`);
        }
        consume();
        return { kind: 'call', fn: t.value, args };
      }
      if (t.value in SAFE_CONSTS) {
        return { kind: 'const', name: t.value, value: SAFE_CONSTS[t.value] };
      }
      throw new Error(`Unknown identifier "${t.raw}"`);
    }
    if (t.type === 'paren' && t.value === '(') {
      consume();
      const inner = parseAddSub();
      if (!(peek()?.type === 'paren' && peek().value === ')')) {
        throw new Error('Unmatched opening parenthesis "("');
      }
      consume();
      return inner;
    }
    throw new Error(`Unexpected token "${t.value}"`);
  }

  function parseUnary() {
    const t = peek();
    if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
      consume();
      return { kind: 'unary', op: t.value, arg: parseUnary() };
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      const exp = parseUnary();
      return { kind: 'bin', op: '^', left: base, right: exp };
    }
    return base;
  }

  function parseMulDiv() {
    let node = parseUnary();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/' || peek().value === '%')) {
      const op = consume().value;
      const right = parseUnary();
      node = { kind: 'bin', op, left: node, right };
    }
    return node;
  }

  function parseAddSub() {
    let node = parseMulDiv();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      node = { kind: 'bin', op, left: node, right };
    }
    return node;
  }

  const ast = parseAddSub();
  if (pos !== tokens.length) {
    throw new Error(`Unexpected trailing token "${tokens[pos].value}"`);
  }
  return ast;
}

function evalAstWithSteps(node, steps = []) {
  if (node.kind === 'num') return node.value;
  if (node.kind === 'const') {
    steps.push(`const ${node.name} = ${node.value}`);
    return node.value;
  }
  if (node.kind === 'unary') {
    const v = evalAstWithSteps(node.arg, steps);
    const r = node.op === '-' ? -v : v;
    if (node.op === '-') steps.push(`-${v} = ${r}`);
    return r;
  }
  if (node.kind === 'call') {
    const args = node.args.map((a) => evalAstWithSteps(a, steps));
    const res = SAFE_FUNCS[node.fn](...args);
    if (!Number.isFinite(res)) throw new Error(`Non-finite result from ${node.fn}()`);
    steps.push(`${node.fn}(${args.join(', ')}) = ${Number(res.toFixed(10))}`);
    return res;
  }
  if (node.kind === 'bin') {
    const l = evalAstWithSteps(node.left, steps);
    const r = evalAstWithSteps(node.right, steps);
    let res;
    if (node.op === '+') res = l + r;
    else if (node.op === '-') res = l - r;
    else if (node.op === '*') res = l * r;
    else if (node.op === '/') {
      if (r === 0) throw new Error('Division by zero');
      res = l / r;
    } else if (node.op === '%') {
      if (r === 0) throw new Error('Modulo by zero');
      res = l % r;
    } else if (node.op === '^') {
      res = Math.pow(l, r);
    }
    if (!Number.isFinite(res)) throw new Error(`Non-finite result in ${l} ${node.op} ${r}`);
    steps.push(`${Number(l.toFixed(10))} ${node.op} ${Number(r.toFixed(10))} = ${Number(res.toFixed(10))}`);
    return res;
  }
  throw new Error('Invalid AST node');
}

function formatNum(n) {
  if (!Number.isFinite(n)) return NaN;
  const rounded = Number(n.toFixed(10));
  return Object.is(rounded, -0) ? 0 : rounded;
}

// ============================================================================
// Capability 1: math.ast_eval
// ============================================================================
async function handleAstEval(input = {}) {
  const raw = String(input.expression ?? input.expr ?? input.query ?? '').trim();
  const clean = normalizeMathInput(raw)
    .replace(/^(?:calculate|compute|eval|حساب کن|محاسبه کن|حاصل)\s*[:：]?\s*/iu, '')
    .replace(/[=؟?]+$/g, '')
    .trim();

  if (!clean) {
    return makeReject('math.ast_eval', 'Empty arithmetic expression');
  }

  const steps = [];
  try {
    const ast = parseExpressionToAst(clean);
    steps.push(`AST parsed cleanly for "${clean}"`);
    const rawVal = evalAstWithSteps(ast, steps);
    const value = formatNum(rawVal);
    if (!Number.isFinite(value)) {
      return makeReject('math.ast_eval', 'Expression evaluated to non-finite number', steps);
    }

    const ref = 'ev:math:ast_eval:1';
    return {
      claims: [
        {
          id: 'math.engine:cl:ast_eval:1',
          module: MODULE_ID,
          capability: 'math.ast_eval',
          text: `نتیجهٔ ارزیابی عبارت «${clean}» برابر است با ${value}`,
          textEn: `AST evaluation of "${clean}" equals ${value}`,
          value,
          confidence: 1.0,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-mod-math#ast_eval',
          quote: `${clean} = ${value} (${steps.slice(1).join(' ; ') || 'atomic'})`,
          detail: `${clean} = ${value}`,
          score: 1.0,
          strength: 1.0,
        },
      ],
      conflicts: [],
      confidence: 1.0,
      meta: {
        module: MODULE_ID,
        capability: 'math.ast_eval',
        expression: clean,
        steps,
        verifier: 'accept',
      },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('math.ast_eval', err.message, steps);
  }
}

// ============================================================================
// Linear & Quadratic Equation Parsing Helpers
// ============================================================================
function parseLinearSide(sideStr) {
  const s = normalizeMathInput(sideStr).replace(/\s+/g, '');
  if (!s) throw new Error('Empty equation side');
  const norm = s.startsWith('+') || s.startsWith('-') ? s : `+${s}`;
  const matches = norm.match(/[+\-][^+\-]+/g);
  if (!matches || matches.join('') !== norm) {
    throw new Error(`Invalid polynomial side "${sideStr}"`);
  }
  let coeffX = 0;
  let constant = 0;
  let varName = null;

  for (const term of matches) {
    const varMatch = /^([+\-]?\d*(?:\.\d+)?)([a-zA-Z])$/.exec(term);
    if (varMatch) {
      const cStr = varMatch[1];
      const v = varMatch[2];
      if (varName && varName !== v) throw new Error(`Multiple variables "${varName}" and "${v}" in single-variable solver`);
      varName = v;
      const c = cStr === '+' || cStr === '' ? 1 : cStr === '-' ? -1 : Number(cStr);
      if (!Number.isFinite(c)) throw new Error(`Bad coefficient "${term}"`);
      coeffX += c;
    } else if (/^[+\-]?\d+(?:\.\d+)?$/.test(term)) {
      const num = Number(term);
      if (!Number.isFinite(num)) throw new Error(`Bad constant "${term}"`);
      constant += num;
    } else {
      throw new Error(`Unsupported linear term "${term}"`);
    }
  }
  return { coeffX, constant, varName };
}

// ============================================================================
// Capability 2: math.solve_linear
// ============================================================================
async function handleSolveLinear(input = {}) {
  const raw = String(input.equation ?? input.query ?? '').trim();
  const clean = normalizeMathInput(raw)
    .replace(/^(?:solve|حل معادله|حل کن|معادله)\s*[:：]?\s*/iu, '')
    .replace(/[؟?]+$/g, '')
    .trim();

  if (!clean || !clean.includes('=')) {
    return makeReject('math.solve_linear', 'Missing "=" in linear equation');
  }
  const parts = clean.split('=');
  if (parts.length !== 2) {
    return makeReject('math.solve_linear', 'Equation must contain exactly one "="');
  }

  const steps = [];
  try {
    const lhs = parseLinearSide(parts[0]);
    const rhs = parseLinearSide(parts[1]);
    if (lhs.varName && rhs.varName && lhs.varName !== rhs.varName) {
      throw new Error(`Mixed variables "${lhs.varName}" and "${rhs.varName}"`);
    }
    const variable = lhs.varName || rhs.varName;
    if (!variable) throw new Error('No variable found in linear equation');

    const a = formatNum(lhs.coeffX - rhs.coeffX);
    const rhsConst = formatNum(rhs.constant - lhs.constant);
    steps.push(`Standard form: ${a}${variable} = ${rhsConst}`);

    if (Math.abs(a) < 1e-12) {
      if (Math.abs(rhsConst) < 1e-12) {
        const ref = 'ev:math:solve_linear:identity';
        steps.push('0 = 0 (infinite solutions / identity)');
        return {
          claims: [
            {
              id: 'math.engine:cl:solve_linear:identity',
              module: MODULE_ID,
              capability: 'math.solve_linear',
              text: `معادلهٔ «${clean}» یک اتحاد است (بی‌نهایت جواب برای ${variable}).`,
              value: { variable, root: Infinity, identity: true },
              confidence: 0.75,
              evidence: [ref],
            },
          ],
          evidence: [{ ref, id: ref, source: 'ycca-mod-math#solve_linear', quote: steps.join(' | '), detail: steps.join(' | '), score: 0.75, strength: 0.75 }],
          conflicts: [],
          confidence: 0.75,
          meta: { module: MODULE_ID, capability: 'math.solve_linear', steps, verifier: 'partial' },
        };
      }
      steps.push(`Inconsistent: 0 = ${rhsConst}`);
      return makeReject('math.solve_linear', `No solution (0 = ${rhsConst})`, steps);
    }

    const root = formatNum(rhsConst / a);
    steps.push(`${variable} = ${rhsConst} / ${a} = ${root}`);
    const checkDiff = Math.abs((lhs.coeffX * root + lhs.constant) - (rhs.coeffX * root + rhs.constant));
    steps.push(`Verification: |LHS - RHS| = ${checkDiff.toExponential(2)}`);

    const ref = 'ev:math:solve_linear:1';
    return {
      claims: [
        {
          id: 'math.engine:cl:solve_linear:1',
          module: MODULE_ID,
          capability: 'math.solve_linear',
          text: `حل معادلهٔ خطی ${clean} برابر است با ${variable} = ${root}`,
          textEn: `Linear equation ${clean} solution: ${variable} = ${root}`,
          value: { variable, root, a, b: lhs.constant - rhs.constant },
          confidence: 1.0,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-mod-math#solve_linear',
          quote: `${clean} => ${variable} = ${root} (residual=${checkDiff.toExponential(1)})`,
          detail: steps.join(' ; '),
          score: 1.0,
          strength: 1.0,
        },
      ],
      conflicts: [],
      confidence: 1.0,
      meta: {
        module: MODULE_ID,
        capability: 'math.solve_linear',
        variable,
        root,
        steps,
        verifier: 'accept',
      },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('math.solve_linear', err.message, steps);
  }
}

// ============================================================================
// Capability 3: math.solve_quadratic
// ============================================================================
function parseQuadraticExpr(exprStr) {
  const s = normalizeMathInput(exprStr).replace(/\s+/g, '');
  if (!s) throw new Error('Empty quadratic expression');
  const norm = s.startsWith('+') || s.startsWith('-') ? s : `+${s}`;
  const terms = norm.match(/[+\-][^+\-]+/g);
  if (!terms || terms.join('') !== norm) {
    throw new Error(`Malformed quadratic expression "${exprStr}"`);
  }

  let a = 0;
  let b = 0;
  let c = 0;
  let variable = 'x';

  for (const term of terms) {
    const qMatch = /^([+\-]?\d*(?:\.\d+)?)([a-zA-Z])\^2$/.exec(term);
    if (qMatch) {
      const k = qMatch[1];
      variable = qMatch[2];
      a += k === '+' || k === '' ? 1 : k === '-' ? -1 : Number(k);
      continue;
    }
    const lMatch = /^([+\-]?\d*(?:\.\d+)?)([a-zA-Z])$/.exec(term);
    if (lMatch) {
      const k = lMatch[1];
      variable = lMatch[2];
      b += k === '+' || k === '' ? 1 : k === '-' ? -1 : Number(k);
      continue;
    }
    if (/^[+\-]?\d+(?:\.\d+)?$/.test(term)) {
      c += Number(term);
      continue;
    }
    throw new Error(`Unsupported quadratic term "${term}"`);
  }
  return { a, b, c, variable };
}

async function handleSolveQuadratic(input = {}) {
  const steps = [];
  let a;
  let b;
  let c;
  let variable = 'x';
  let displayEq = '';

  try {
    if (
      typeof input.a === 'number' &&
      typeof input.b === 'number' &&
      typeof input.c === 'number'
    ) {
      a = input.a;
      b = input.b;
      c = input.c;
      displayEq = `${a}x^2 + (${b})x + (${c}) = 0`;
    } else {
      const raw = String(input.equation ?? input.expression ?? input.query ?? '').trim();
      const clean = normalizeMathInput(raw)
        .replace(/^(?:solve|حل معادله|معادله درجه [۲2]|quadratic)\s*[:：]?\s*/iu, '')
        .replace(/[؟?]+$/g, '')
        .trim();
      if (!clean) throw new Error('Empty quadratic equation');
      displayEq = clean.includes('=') ? clean : `${clean} = 0`;
      const [lhsStr, rhsStr = '0'] = displayEq.split('=');
      if (displayEq.split('=').length > 2) throw new Error('Multiple "=" signs');
      const lhs = parseQuadraticExpr(lhsStr);
      const rhs = parseQuadraticExpr(rhsStr);
      a = formatNum(lhs.a - rhs.a);
      b = formatNum(lhs.b - rhs.b);
      c = formatNum(lhs.c - rhs.c);
      variable = lhs.variable || rhs.variable || 'x';
    }

    if (![a, b, c].every(Number.isFinite)) {
      throw new Error('Non-finite quadratic coefficients');
    }
    if (Math.abs(a) < 1e-12) {
      throw new Error('Quadratic coefficient a=0 (not a degree-2 equation)');
    }

    steps.push(`Normalized form: ${a}${variable}^2 + (${b})${variable} + (${c}) = 0`);
    const discriminant = formatNum(b * b - 4 * a * c);
    steps.push(`Discriminant Δ = b^2 - 4ac = (${b})^2 - 4*(${a})*(${c}) = ${discriminant}`);

    const ref = 'ev:math:solve_quadratic:1';
    if (discriminant > 1e-12) {
      const sqrtD = Math.sqrt(discriminant);
      const r1 = formatNum((-b + sqrtD) / (2 * a));
      const r2 = formatNum((-b - sqrtD) / (2 * a));
      const roots = [r1, r2];
      const res1 = Math.abs(a * r1 * r1 + b * r1 + c);
      const res2 = Math.abs(a * r2 * r2 + b * r2 + c);
      steps.push(`Δ > 0 -> two real roots: ${variable}_1 = ${r1}, ${variable}_2 = ${r2}`);
      steps.push(`Substitution residual max = ${Math.max(res1, res2).toExponential(2)}`);
      return {
        claims: [
          {
            id: 'math.engine:cl:solve_quadratic:1',
            module: MODULE_ID,
            capability: 'math.solve_quadratic',
            text: `ریشه‌های حقیقی معادلهٔ درجهٔ دو (${displayEq}): ${variable}₁ = ${r1} و ${variable}₂ = ${r2} (Δ = ${discriminant})`,
            textEn: `Real roots of ${displayEq}: ${variable}_1 = ${r1}, ${variable}_2 = ${r2} (Δ = ${discriminant})`,
            value: { variable, roots, discriminant, a, b, c },
            confidence: 1.0,
            evidence: [ref],
          },
        ],
        evidence: [
          {
            ref,
            id: ref,
            source: 'ycca-mod-math#solve_quadratic',
            quote: `${displayEq} => roots=[${r1}, ${r2}], Δ=${discriminant}`,
            detail: steps.join(' ; '),
            score: 1.0,
            strength: 1.0,
          },
        ],
        conflicts: [],
        confidence: 1.0,
        meta: { module: MODULE_ID, capability: 'math.solve_quadratic', roots, discriminant, steps, verifier: 'accept' },
      };
    }

    if (Math.abs(discriminant) <= 1e-12) {
      const r = formatNum(-b / (2 * a));
      steps.push(`Δ = 0 -> repeated real root: ${variable} = ${r}`);
      return {
        claims: [
          {
            id: 'math.engine:cl:solve_quadratic:1',
            module: MODULE_ID,
            capability: 'math.solve_quadratic',
            text: `معادلهٔ ${displayEq} یک ریشهٔ مضاعف دارد: ${variable} = ${r} (Δ = 0)`,
            value: { variable, roots: [r], discriminant: 0, a, b, c },
            confidence: 1.0,
            evidence: [ref],
          },
        ],
        evidence: [{ ref, id: ref, source: 'ycca-mod-math#solve_quadratic', quote: `Repeated root ${r}`, detail: steps.join(' ; '), score: 1.0, strength: 1.0 }],
        conflicts: [],
        confidence: 1.0,
        meta: { module: MODULE_ID, capability: 'math.solve_quadratic', roots: [r], discriminant: 0, steps, verifier: 'accept' },
      };
    }

    const real = formatNum(-b / (2 * a));
    const imag = formatNum(Math.sqrt(-discriminant) / (2 * Math.abs(a)));
    steps.push(`Δ < 0 -> complex conjugate roots: ${real} ± ${imag}i`);
    return {
      claims: [
        {
          id: 'math.engine:cl:solve_quadratic:1',
          module: MODULE_ID,
          capability: 'math.solve_quadratic',
          text: `معادلهٔ ${displayEq} دارای ریشهٔ حقیقی نیست؛ ریشه‌های مختلط: ${real} ± ${imag}i (Δ = ${discriminant})`,
          value: { variable, roots: [`${real}+${imag}i`, `${real}-${imag}i`], complex: true, discriminant, a, b, c },
          confidence: 0.95,
          evidence: [ref],
        },
      ],
      evidence: [{ ref, id: ref, source: 'ycca-mod-math#solve_quadratic', quote: `Complex roots ${real} ± ${imag}i`, detail: steps.join(' ; '), score: 0.95, strength: 0.95 }],
      conflicts: [],
      confidence: 0.95,
      meta: { module: MODULE_ID, capability: 'math.solve_quadratic', complex: true, discriminant, steps, verifier: 'partial' },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('math.solve_quadratic', err.message, steps);
  }
}

// ============================================================================
// Capability 4: math.unit_convert
// ============================================================================
const BASIC_UNIT_GROUPS = {
  length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, mi: 1609.344 },
  mass: { mg: 1e-6, g: 0.001, kg: 1, t: 1000, lb: 0.45359237, oz: 0.028349523125 },
  time: { ms: 0.001, s: 1, min: 60, h: 3600, day: 86400 },
  speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704 },
  angle: { rad: 1, deg: Math.PI / 180 },
};

async function handleUnitConvert(input = {}) {
  let val = input.value;
  let from = input.from;
  let to = input.to;

  if (val === undefined || !from || !to) {
    const q = normalizeMathInput(input.query || '');
    const m = /(-?\d+(?:\.\d+)?)\s*([a-zA-Z/]+)\s*(?:to|به|in|->)\s*([a-zA-Z/]+)/i.exec(q);
    if (m) {
      val = Number(m[1]);
      from = m[2];
      to = m[3];
    }
  }

  val = Number(val);
  from = String(from || '').trim();
  to = String(to || '').trim();
  if (!Number.isFinite(val) || !from || !to) {
    return makeReject('math.unit_convert', 'Invalid value or unit specification');
  }

  const steps = [];
  // Temperature special handling
  const tFrom = from.toUpperCase();
  const tTo = to.toUpperCase();
  if (['C', 'F', 'K'].includes(tFrom) && ['C', 'F', 'K'].includes(tTo)) {
    const kelvin = tFrom === 'C' ? val + 273.15 : tFrom === 'F' ? (val - 32) * (5 / 9) + 273.15 : val;
    const out = formatNum(tTo === 'C' ? kelvin - 273.15 : tTo === 'F' ? (kelvin - 273.15) * (9 / 5) + 32 : kelvin);
    steps.push(`Convert ${val} ${tFrom} -> ${kelvin} K -> ${out} ${tTo}`);
    const ref = 'ev:math:unit_convert:temp';
    return {
      claims: [{ id: 'math.engine:cl:unit_convert:1', module: MODULE_ID, capability: 'math.unit_convert', text: `${val} ${tFrom} برابر است با ${out} ${tTo}`, value: out, confidence: 1.0, evidence: [ref] }],
      evidence: [{ ref, id: ref, source: 'ycca-mod-math#unit_convert', quote: `${val} ${tFrom} = ${out} ${tTo}`, detail: steps[0], score: 1.0, strength: 1.0 }],
      conflicts: [],
      confidence: 1.0,
      meta: { module: MODULE_ID, capability: 'math.unit_convert', steps, verifier: 'accept' },
    };
  }

  for (const [groupName, table] of Object.entries(BASIC_UNIT_GROUPS)) {
    if (from in table && to in table) {
      const base = val * table[from];
      const out = formatNum(base / table[to]);
      steps.push(`Dimension=${groupName}: ${val} ${from} = ${base} base = ${out} ${to}`);
      const ref = 'ev:math:unit_convert:1';
      return {
        claims: [{ id: 'math.engine:cl:unit_convert:1', module: MODULE_ID, capability: 'math.unit_convert', text: `تبدیل واحد (${groupName}): ${val} ${from} = ${out} ${to}`, value: out, confidence: 1.0, evidence: [ref] }],
        evidence: [{ ref, id: ref, source: 'ycca-mod-math#unit_convert', quote: `${val} ${from} = ${out} ${to}`, detail: steps[0], score: 1.0, strength: 1.0 }],
        conflicts: [],
        confidence: 1.0,
        meta: { module: MODULE_ID, capability: 'math.unit_convert', dimension: groupName, steps, verifier: 'accept' },
      };
    }
  }

  return makeReject('math.unit_convert', `Incompatible or unknown units: "${from}" -> "${to}"`, [`Cannot convert ${from} to ${to}`]);
}

// ============================================================================
// Unified Module Builder
// ============================================================================
export function buildMathModule() {
  const manifest = {
    id: MODULE_ID,
    version: '1.0.0',
    domain: ['math', 'arithmetic', 'algebra', 'units'],
    capabilities: ['math.ast_eval', 'math.solve_linear', 'math.solve_quadratic', 'math.unit_convert'],
    description: 'Deterministic AST math evaluator (no eval), linear & quadratic equation solvers with step traces and substitution verification, and base unit converter.',
    input_schema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        expression: { type: 'string' },
        equation: { type: 'string' },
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
    tests: ['0.5*2*(3+4)^2 => 49', '2x+3=7 => x=2', 'x^2-3x+2 => [2,1]'],
    examples: ['0.5*2*(3+4)^2', '2x+3=7', 'x²-3x+2=0', '10 km to m'],
  };

  const handlers = {
    'math.ast_eval': (input, ctx) => handleAstEval(input, ctx),
    'math.solve_linear': (input, ctx) => handleSolveLinear(input, ctx),
    'math.solve_quadratic': (input, ctx) => handleSolveQuadratic(input, ctx),
    'math.unit_convert': (input, ctx) => handleUnitConvert(input, ctx),
  };

  const handler = async (input, ctx = {}) => {
    const cap = ctx?.capability || input?.capability;
    if (cap && handlers[cap]) {
      return handlers[cap](input, ctx);
    }
    const q = normalizeMathInput(input?.equation ?? input?.expression ?? input?.query ?? '');
    if (/\b(?:to|به)\b/i.test(q) && /\d+\s*[a-zA-Z/]+/.test(q)) {
      return handleUnitConvert(input, ctx);
    }
    if (/[a-zA-Z]\^2/.test(q) || /\bquadratic\b|درجه\s*[۲2]/iu.test(q)) {
      return handleSolveQuadratic(input, ctx);
    }
    if (q.includes('=') && /[a-zA-Z]/.test(q)) {
      return handleSolveLinear(input, ctx);
    }
    return handleAstEval(input, ctx);
  };

  return { manifest, handlers, handler };
}
