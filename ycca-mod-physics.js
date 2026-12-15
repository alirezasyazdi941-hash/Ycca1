/**
 * ماژول قطعی و آفلاین فیزیک و تحلیل ابعادی (Deterministic Physics, SI & CODATA Module)
 *   - phys.dim_check: بررسی هم‌ارزی ابعادی [M, L, T, I, Θ, N, J] میان دو واحد یا عبارت
 *   - phys.constant_lookup: جستجوی ثابت‌های بنیادی CODATA
 *   - phys.unit_convert: تبدیل واحدهای SI همراه با پیشوندها و کنترل تطابق ابعادی
 *   - و همچنین پشتیبانی کامل از محاسبات کلاسیک F=m*a، KE=0.5*m*v^2 و سرعت برای سازگاری کامل با C11.
 * بدون فراخوانی شبکه‌ای، بدون eval، سازگار با VOID Output Contract.
 * @module ycca-mod-physics
 */

const MODULE_ID = 'science.physics';

// بردار ابعاد پایه SI: [M, L, T, I, Θ, N, J]
const BASE_UNITS = Object.freeze({
  kg: { factor: 1, dim: [1, 0, 0, 0, 0, 0, 0] },
  g: { factor: 1e-3, dim: [1, 0, 0, 0, 0, 0, 0] },
  t: { factor: 1e3, dim: [1, 0, 0, 0, 0, 0, 0] },
  m: { factor: 1, dim: [0, 1, 0, 0, 0, 0, 0] },
  s: { factor: 1, dim: [0, 0, 1, 0, 0, 0, 0] },
  min: { factor: 60, dim: [0, 0, 1, 0, 0, 0, 0] },
  h: { factor: 3600, dim: [0, 0, 1, 0, 0, 0, 0] },
  A: { factor: 1, dim: [0, 0, 0, 1, 0, 0, 0] },
  K: { factor: 1, dim: [0, 0, 0, 0, 1, 0, 0] },
  mol: { factor: 1, dim: [0, 0, 0, 0, 0, 1, 0] },
  cd: { factor: 1, dim: [0, 0, 0, 0, 0, 0, 1] },
  // واحدهای فرعی SI
  N: { factor: 1, dim: [1, 1, -2, 0, 0, 0, 0] },
  J: { factor: 1, dim: [1, 2, -2, 0, 0, 0, 0] },
  W: { factor: 1, dim: [1, 2, -3, 0, 0, 0, 0] },
  Pa: { factor: 1, dim: [1, -1, -2, 0, 0, 0, 0] },
  Hz: { factor: 1, dim: [0, 0, -1, 0, 0, 0, 0] },
  C: { factor: 1, dim: [0, 0, 1, 1, 0, 0, 0] },
  V: { factor: 1, dim: [1, 2, -3, -1, 0, 0, 0] },
  Ohm: { factor: 1, dim: [1, 2, -3, -2, 0, 0, 0] },
  Ω: { factor: 1, dim: [1, 2, -3, -2, 0, 0, 0] },
  F: { factor: 1, dim: [-1, -2, 4, 2, 0, 0, 0] },
  T: { factor: 1, dim: [1, 0, -2, -1, 0, 0, 0] },
  Wb: { factor: 1, dim: [1, 2, -2, -1, 0, 0, 0] },
  H: { factor: 1, dim: [1, 2, -2, -2, 0, 0, 0] },
  eV: { factor: 1.602176634e-19, dim: [1, 2, -2, 0, 0, 0, 0] },
  L: { factor: 1e-3, dim: [0, 3, 0, 0, 0, 0, 0] },
});

const SI_PREFIXES = Object.freeze({
  G: 1e9,
  M: 1e6,
  k: 1e3,
  h: 1e2,
  da: 1e1,
  d: 1e-1,
  c: 1e-2,
  m: 1e-3,
  u: 1e-6,
  µ: 1e-6,
  μ: 1e-6,
  n: 1e-9,
  p: 1e-12,
});

const CODATA_CONSTANTS = Object.freeze([
  { id: 'c', symbol: 'c', nameEn: 'Speed of light in vacuum', nameFa: 'سرعت نور در خلأ', value: 299792458, unit: 'm/s', exact: true },
  { id: 'h', symbol: 'h', nameEn: 'Planck constant', nameFa: 'ثابت پلانک', value: 6.62607015e-34, unit: 'J·s', exact: true },
  { id: 'hbar', symbol: 'ħ', nameEn: 'Reduced Planck constant', nameFa: 'ثابت پلانک کاهیده', value: 1.054571817e-34, unit: 'J·s', exact: true },
  { id: 'G', symbol: 'G', nameEn: 'Newtonian constant of gravitation', nameFa: 'ثابت گرانش نیوتن', value: 6.67430e-11, unit: 'm^3/(kg·s^2)', exact: false },
  { id: 'e', symbol: 'e', nameEn: 'Elementary charge', nameFa: 'بار بنیادی الکترون', value: 1.602176634e-19, unit: 'C', exact: true },
  { id: 'k_B', symbol: 'k_B', nameEn: 'Boltzmann constant', nameFa: 'ثابت بولتزمن', value: 1.380649e-23, unit: 'J/K', exact: true },
  { id: 'N_A', symbol: 'N_A', nameEn: 'Avogadro constant', nameFa: 'عدد آووگادرو', value: 6.02214076e23, unit: 'mol^-1', exact: true },
  { id: 'R', symbol: 'R', nameEn: 'Molar gas constant', nameFa: 'ثابت عمومی گازها', value: 8.314462618, unit: 'J/(mol·K)', exact: true },
  { id: 'epsilon_0', symbol: 'ε_0', nameEn: 'Vacuum electric permittivity', nameFa: 'ضریب گذردهی خلأ', value: 8.8541878128e-12, unit: 'F/m', exact: false },
  { id: 'mu_0', symbol: 'μ_0', nameEn: 'Vacuum magnetic permeability', nameFa: 'تراوایی مغناطیسی خلأ', value: 1.25663706212e-6, unit: 'N/A^2', exact: false },
  { id: 'm_e', symbol: 'm_e', nameEn: 'Electron mass', nameFa: 'جرم الکترون', value: 9.1093837015e-31, unit: 'kg', exact: false },
  { id: 'm_p', symbol: 'm_p', nameEn: 'Proton mass', nameFa: 'جرم پروتون', value: 1.67262192369e-27, unit: 'kg', exact: false },
  { id: 'g_0', symbol: 'g_0', nameEn: 'Standard gravity', nameFa: 'شتاب گرانش استاندارد', value: 9.80665, unit: 'm/s^2', exact: true },
  { id: 'sigma', symbol: 'σ', nameEn: 'Stefan-Boltzmann constant', nameFa: 'ثابت استفان-بولتزمن', value: 5.670374419e-8, unit: 'W/(m^2·K^4)', exact: true },
]);

function normalizePhys(s) {
  let out = String(s ?? '').normalize('NFC');
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  const ar = '٠١٢٣٤٥٦٧٨٩';
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(fa[i], String(i)).replaceAll(ar[i], String(i));
  }
  return out
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/×|⋅|·/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .trim();
}

function makeReject(capability, reason, steps = []) {
  return {
    claims: [],
    evidence: [],
    conflicts: [{ id: `cf:physics:${capability}:reject`, type: 'invalid_physics_input', between: [capability, reason], confidence: 1.0 }],
    confidence: 0,
    meta: { module: MODULE_ID, capability, steps: steps.length ? steps : [`Reject: ${reason}`], verifier: 'reject', error: reason },
  };
}

function resolveSimpleUnit(tok) {
  if (tok in BASE_UNITS) return BASE_UNITS[tok];
  // Check 2-char prefix first ('da'), then 1-char prefix
  if (tok.length > 2 && tok.startsWith('da') && tok.slice(2) in BASE_UNITS) {
    const base = BASE_UNITS[tok.slice(2)];
    return { factor: base.factor * SI_PREFIXES.da, dim: base.dim };
  }
  if (tok.length > 1 && tok[0] in SI_PREFIXES) {
    const baseSym = tok.slice(1);
    if (baseSym in BASE_UNITS && baseSym !== 'kg') {
      const base = BASE_UNITS[baseSym];
      return { factor: base.factor * SI_PREFIXES[tok[0]], dim: base.dim };
    }
  }
  throw new Error(`Unknown physical unit "${tok}"`);
}

function parseUnitExpression(raw) {
  const s = normalizePhys(raw).replace(/\s+/g, '');
  if (!s) throw new Error('Empty unit expression');
  let pos = 0;
  const peek = () => s[pos] || null;

  const combine = (a, b, sign) => ({
    factor: sign > 0 ? a.factor * b.factor : a.factor / b.factor,
    dim: a.dim.map((d, idx) => d + sign * b.dim[idx]),
  });

  function parseFactor() {
    let base;
    if (peek() === '(') {
      pos++;
      base = parseExpr();
      if (peek() !== ')') throw new Error('Unmatched "(" in unit');
      pos++;
    } else {
      let ident = '';
      while (pos < s.length && /[A-Za-zµμΩ]/.test(s[pos])) ident += s[pos++];
      if (!ident) throw new Error(`Expected unit symbol near "${s.slice(pos)}"`);
      base = resolveSimpleUnit(ident);
    }
    if (peek() === '^') {
      pos++;
      let numStr = '';
      if (peek() === '+' || peek() === '-') numStr += s[pos++];
      while (pos < s.length && /[0-9]/.test(s[pos])) numStr += s[pos++];
      const exp = parseInt(numStr, 10);
      if (!Number.isFinite(exp)) throw new Error(`Invalid unit exponent "${numStr}"`);
      return {
        factor: Math.pow(base.factor, exp),
        dim: base.dim.map((d) => d * exp),
      };
    }
    return base;
  }

  function parseExpr() {
    let acc = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = s[pos++];
      const rhs = parseFactor();
      acc = combine(acc, rhs, op === '*' ? 1 : -1);
    }
    return acc;
  }

  const out = parseExpr();
  if (pos !== s.length) throw new Error(`Trailing characters in unit "${s.slice(pos)}"`);
  return out;
}

function formatDim(dim) {
  const names = ['M', 'L', 'T', 'I', 'Θ', 'N', 'J'];
  const parts = [];
  dim.forEach((p, idx) => {
    if (p !== 0) parts.push(p === 1 ? names[idx] : `${names[idx]}^${p}`);
  });
  return parts.length ? parts.join('·') : 'dimensionless';
}

// ============================================================================
// Capability 1: phys.dim_check
// ============================================================================
async function handleDimCheck(input = {}) {
  let lhsStr = String(input.lhs ?? input.exprA ?? '').trim();
  let rhsStr = String(input.rhs ?? input.exprB ?? '').trim();

  if (!lhsStr || !rhsStr) {
    const q = normalizePhys(input.query || '')
      .replace(/^(?:تطابق ابعاد|بررسی ابعاد|dim_check|dimensions?)\s*[:：]?\s*/iu, '')
      .trim();
    const parts = q.split(/\s*(?:≡|≢|===|==|=|vs|و|and)\s*/iu).filter(Boolean);
    if (parts.length >= 2) {
      lhsStr = parts[0];
      rhsStr = parts[1];
    }
  }

  if (!lhsStr || !rhsStr) {
    return makeReject('phys.dim_check', 'Two unit expressions (lhs and rhs) are required');
  }

  const steps = [];
  try {
    const uL = parseUnitExpression(lhsStr);
    const uR = parseUnitExpression(rhsStr);
    steps.push(`LHS "${lhsStr}" -> [${formatDim(uL.dim)}]`);
    steps.push(`RHS "${rhsStr}" -> [${formatDim(uR.dim)}]`);
    const compatible = uL.dim.every((v, idx) => v === uR.dim[idx]);
    steps.push(`Comparison result: ${compatible ? '≡ MATCH' : '≢ MISMATCH'}`);

    const ref = 'ev:physics:dim_check:1';
    return {
      claims: [
        {
          id: 'science.physics:cl:dim_check:1',
          module: MODULE_ID,
          capability: 'phys.dim_check',
          text: compatible
            ? `ابعاد «${lhsStr}» و «${rhsStr}» هم‌ارز هستند (${formatDim(uL.dim)}).`
            : `ابعاد «${lhsStr}» (${formatDim(uL.dim)}) با «${rhsStr}» (${formatDim(uR.dim)}) هم‌ارز نیست.`,
          textEn: compatible
            ? `Dimensions match: ${lhsStr} ≡ ${rhsStr} [${formatDim(uL.dim)}].`
            : `Dimensions differ: ${lhsStr} [${formatDim(uL.dim)}] ≢ ${rhsStr} [${formatDim(uR.dim)}].`,
          value: { compatible, lhsDim: uL.dim, rhsDim: uR.dim },
          confidence: 1.0,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-mod-physics#si_dimensions',
          quote: `${lhsStr} [${formatDim(uL.dim)}] vs ${rhsStr} [${formatDim(uR.dim)}] => compatible=${compatible}`,
          detail: steps.join(' ; '),
          score: 1.0,
          strength: 1.0,
        },
      ],
      conflicts: [],
      confidence: 1.0,
      meta: { module: MODULE_ID, capability: 'phys.dim_check', compatible, steps, verifier: 'accept' },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('phys.dim_check', err.message, steps);
  }
}

// ============================================================================
// Capability 2: phys.constant_lookup
// ============================================================================
async function handleConstantLookup(input = {}) {
  const raw = String(input.symbol ?? input.name ?? input.query ?? '').trim();
  const q = raw.toLowerCase();
  const steps = [`Search CODATA catalog for "${raw}"`];

  const match = CODATA_CONSTANTS.find(
    (c) =>
      c.id.toLowerCase() === q ||
      c.symbol.toLowerCase() === q ||
      c.nameEn.toLowerCase().includes(q) ||
      (q.length >= 2 && raw.includes(c.nameFa)) ||
      (c.id === 'h' && /planck|پلانک/iu.test(raw) && !/reduced|کاهیده/iu.test(raw)) ||
      (c.id === 'hbar' && /reduced planck|کاهیده|hbar/iu.test(raw)) ||
      (c.id === 'c' && /speed of light|سرعت نور/iu.test(raw)) ||
      (c.id === 'G' && /gravitation|گرانش/iu.test(raw)) ||
      (c.id === 'k_B' && /boltzmann|بولتزمن/iu.test(raw)) ||
      (c.id === 'N_A' && /avogadro|آووگادرو/iu.test(raw)) ||
      (c.id === 'e' && /elementary charge|بار بنیادی|بار الکترون/iu.test(raw))
  );

  if (!match) {
    return makeReject('phys.constant_lookup', `CODATA constant not found for "${raw}"`, steps);
  }
  steps.push(`Matched CODATA: ${match.symbol} = ${match.value} ${match.unit}`);
  const ref = `ev:physics:constant_lookup:${match.id}`;
  return {
    claims: [
      {
        id: `science.physics:cl:constant_lookup:${match.id}`,
        module: MODULE_ID,
        capability: 'phys.constant_lookup',
        text: `ثابت ${match.nameFa} (${match.symbol}): ${match.value} ${match.unit}`,
        textEn: `${match.nameEn} (${match.symbol}) = ${match.value} ${match.unit}`,
        value: match,
        confidence: 1.0,
        evidence: [ref],
      },
    ],
    evidence: [
      {
        ref,
        id: ref,
        source: 'ycca-mod-physics#codata',
        quote: `${match.symbol} = ${match.value} ${match.unit}`,
        detail: steps.join(' ; '),
        score: 1.0,
        strength: 1.0,
      },
    ],
    conflicts: [],
    confidence: 1.0,
    meta: { module: MODULE_ID, capability: 'phys.constant_lookup', constant: match, steps, verifier: 'accept' },
  };
}

// ============================================================================
// Capability 3: phys.unit_convert
// ============================================================================
async function handlePhysUnitConvert(input = {}) {
  let val = input.value;
  let from = input.from;
  let to = input.to;
  if (val === undefined || !from || !to) {
    const q = normalizePhys(input.query || '');
    const m = /(-?\d+(?:\.\d+)?)\s*([A-Za-zµμΩ/*^0-9]+)\s*(?:to|به|in|->)\s*([A-Za-zµμΩ/*^0-9]+)/i.exec(q);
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
    return makeReject('phys.unit_convert', 'Expected finite numeric value, source unit, and target unit');
  }

  const steps = [];
  try {
    const uFrom = parseUnitExpression(from);
    const uTo = parseUnitExpression(to);
    steps.push(`Parsed "${from}" [${formatDim(uFrom.dim)}] and "${to}" [${formatDim(uTo.dim)}]`);
    const compat = uFrom.dim.every((d, i) => d === uTo.dim[i]);
    if (!compat) {
      return makeReject('phys.unit_convert', `Incompatible dimensions: ${from} [${formatDim(uFrom.dim)}] vs ${to} [${formatDim(uTo.dim)}]`, steps);
    }
    const out = Number(((val * uFrom.factor) / uTo.factor).toPrecision(10));
    steps.push(`${val} * (${uFrom.factor} / ${uTo.factor}) = ${out} ${to}`);
    const ref = 'ev:physics:unit_convert:1';
    return {
      claims: [
        {
          id: 'science.physics:cl:unit_convert:1',
          module: MODULE_ID,
          capability: 'phys.unit_convert',
          text: `تبدیل واحد SI: ${val} ${from} برابر است با ${out} ${to}`,
          textEn: `SI conversion: ${val} ${from} = ${out} ${to}`,
          value: out,
          confidence: 1.0,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-mod-physics#unit_convert',
          quote: `${val} ${from} = ${out} ${to}`,
          detail: steps.join(' ; '),
          score: 1.0,
          strength: 1.0,
        },
      ],
      conflicts: [],
      confidence: 1.0,
      meta: { module: MODULE_ID, capability: 'phys.unit_convert', value: out, steps, verifier: 'accept' },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('phys.unit_convert', err.message, steps);
  }
}

// ============================================================================
// Mechanics Compatibility Handler (F=ma, KE=0.5mv^2, km/h) for C11
// ============================================================================
async function handleClassicalMechanics(input = {}) {
  const q = normalizePhys(input.query || '').toLowerCase();
  const claims = [];
  const evidence = [];
  const steps = [];

  const kmhMatch = q.match(/(-?\d+(?:\.\d+)?)\s*(?:km\/h|kmh|کیلومتر\s*بر\s*ساعت)/iu);
  if (kmhMatch) {
    const kmh = Number(kmhMatch[1]);
    const ms = Number((kmh / 3.6).toFixed(4));
    const ref = 'ev:physics:unit_convert:speed';
    steps.push(`${kmh} km/h / 3.6 = ${ms} m/s`);
    evidence.push({ ref, id: ref, source: 'si-unit-conversion#speed', quote: `${kmh} km/h = ${ms} m/s`, detail: steps[steps.length - 1], score: 1.0, strength: 1.0 });
    claims.push({
      id: 'science.physics:cl:unit-speed',
      module: MODULE_ID,
      capability: 'phys.unit_convert',
      text: `تبدیل واحد سرعت: ${kmh} km/h برابر است با ${ms} m/s`,
      textEn: `Speed conversion: ${kmh} km/h = ${ms} m/s`,
      value: ms,
      confidence: 1.0,
      evidence: [ref],
    });
  }

  const mMatch = q.match(/(?:m|mass|جرم)\s*[=:]?\s*(\d+(?:\.\d+)?)/i);
  const aMatch = q.match(/(?:a|accel|شتاب)\s*[=:]?\s*(\d+(?:\.\d+)?)/i);
  if (mMatch && aMatch) {
    const m = Number(mMatch[1]);
    const a = Number(aMatch[1]);
    const F = Number((m * a).toFixed(6));
    const ref = 'ev:physics:mechanics:newton2';
    steps.push(`F = m*a = ${m} * ${a} = ${F} N`);
    evidence.push({ ref, id: ref, source: 'newton-second-law#F=ma', quote: `F = ${F} N`, detail: steps[steps.length - 1], score: 1.0, strength: 1.0 });
    claims.push({
      id: 'science.physics:cl:newton2',
      module: MODULE_ID,
      capability: 'math.compute_expression',
      text: `بر پایهٔ قانون دوم نیوتن (F=m×a): نیرو برابر است با ${F} نیوتن`,
      textEn: `By Newton's second law (F=m*a): Force = ${F} N`,
      value: F,
      confidence: 1.0,
      evidence: [ref],
    });
  }

  const vMatch = q.match(/(?:v|velocity|speed|سرعت)\s*[=:]?\s*(\d+(?:\.\d+)?)/i);
  if (mMatch && vMatch && /(انرژی|جنبشی|kinetic|energy)/iu.test(q)) {
    const m = Number(mMatch[1]);
    const v = Number(vMatch[1]);
    const ke = Number((0.5 * m * v * v).toFixed(6));
    const ref = 'ev:physics:mechanics:kinetic';
    steps.push(`KE = 0.5 * ${m} * ${v}^2 = ${ke} J`);
    evidence.push({ ref, id: ref, source: 'classical-mechanics#KE=0.5mv2', quote: `KE = ${ke} J`, detail: steps[steps.length - 1], score: 1.0, strength: 1.0 });
    claims.push({
      id: 'science.physics:cl:kinetic',
      module: MODULE_ID,
      capability: 'math.compute_expression',
      text: `انرژی جنبشی (KE=0.5×m×v²) برابر است با ${ke} ژول`,
      textEn: `Kinetic energy (KE=0.5*m*v^2) = ${ke} J`,
      value: ke,
      confidence: 1.0,
      evidence: [ref],
    });
  }

  if (claims.length === 0 && /(فیزیک|نیوتن|نیرو|انرژی جنبشی|شتاب|physics|newton|kinetic|momentum)/iu.test(q)) {
    const ref = 'ev:physics:mechanics:axioms';
    steps.push('Classical mechanics reference');
    evidence.push({ ref, id: ref, source: 'classical-mechanics-axioms', quote: 'F=m*a, KE=0.5*m*v^2, p=m*v', detail: 'F=m*a, KE=0.5*m*v^2, p=m*v', score: 0.9, strength: 0.9 });
    claims.push({
      id: 'science.physics:cl:law-ref',
      module: MODULE_ID,
      capability: 'math.verify_arithmetic_claim',
      text: 'در مکانیک کلاسیک، قانون دوم نیوتن F=m×a، انرژی جنبشی KE=0.5×m×v² و تکانه p=m×v روابط قطعی و آزمون‌پذیر سامانه هستند.',
      value: null,
      confidence: 0.9,
      evidence: [ref],
    });
  }

  if (claims.length === 0) {
    return makeReject('phys.unit_convert', 'No physical formula, constant, or unit conversion matched query', steps);
  }
  const conf = Math.max(...claims.map((c) => c.confidence));
  return {
    claims,
    evidence,
    conflicts: [],
    confidence: conf,
    meta: { module: MODULE_ID, deterministic: true, steps, verifier: 'accept' },
  };
}

export function buildPhysicsModule() {
  const manifest = {
    id: MODULE_ID,
    version: '1.1.0',
    domain: ['physics', 'science', 'mechanics', 'units', 'dimensions'],
    capabilities: [
      'phys.dim_check',
      'phys.constant_lookup',
      'phys.unit_convert',
      'math.compute_expression',
      'math.verify_arithmetic_claim',
    ],
    description: 'Deterministic SI dimensional consistency checker, CODATA fundamental constant lookup, SI prefix unit converter, and classical mechanics calculator.',
    input_schema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        lhs: { type: 'string' },
        rhs: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        value: { type: 'number' },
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
    tests: ['N ≡ kg*m/s^2 => true', 'J ≢ kg*m/s^2 => false', 'm=5 a=3 => F=15', '108 km/h to m/s => 30'],
    examples: ['بررسی ابعاد N و kg*m/s^2', 'ثابت پلانک', '10 km to m', 'محاسبه نیرو برای m=5 و a=3'],
  };

  const handlers = {
    'phys.dim_check': (input, ctx) => handleDimCheck(input, ctx),
    'phys.constant_lookup': (input, ctx) => handleConstantLookup(input, ctx),
    'phys.unit_convert': (input, ctx) => handlePhysUnitConvert(input, ctx),
    'math.compute_expression': (input, ctx) => handleClassicalMechanics(input, ctx),
    'math.verify_arithmetic_claim': (input, ctx) => handleClassicalMechanics(input, ctx),
  };

  const handler = async (input, ctx = {}) => {
    const cap = ctx?.capability || input?.capability;
    if (cap && handlers[cap]) return handlers[cap](input, ctx);
    const q = normalizePhys(input?.query || '');
    if ((input?.lhs && input?.rhs) || /(≡|≢|ابعاد|dim_check|dimension)/iu.test(q)) {
      return handleDimCheck(input, ctx);
    }
    if (/(ثابت|codata|planck|پلانک|آووگادرو|بولتزمن|سرعت نور)/iu.test(q)) {
      return handleConstantLookup(input, ctx);
    }
    if (input?.from && input?.to) {
      return handlePhysUnitConvert(input, ctx);
    }
    if (/\d+(?:\.\d+)?\s*[A-Za-zµμΩ/*^]+\s*(?:to|به|->)\s*[A-Za-zµμΩ/*^]+/i.test(q) && !/(?:m|جرم)\s*[=:]/.test(q)) {
      const conv = await handlePhysUnitConvert(input, ctx);
      if (conv.meta?.verifier === 'accept') return conv;
    }
    return handleClassicalMechanics(input, ctx);
  };

  return { manifest, handlers, handler };
}
