/**
 * ماژول قطعی و آفلاین شیمی (Deterministic Offline Chemistry Module)
 *   - chem.periodic_lookup: جستجوی جدول تناوبی ۱۱۸ عنصر با نماد، عدد اتمی یا نام فارسی/انگلیسی
 *   - chem.molar_mass: محاسبهٔ دقیق جرم مولی فرمول‌های شیمیایی (با پرانتز، براکت و هیدرات)
 *   - chem.balance_equation: موازنهٔ واکنش‌های شیمیایی با حذفی گاوس دقیق کسری (BigInt Rational RREF)
 * بدون فراخوانی شبکه‌ای، بدون eval، سازگار با VOID Output Contract.
 * @module ycca-mod-chemistry
 */

const MODULE_ID = 'science.chemistry';

// جدول تناوبی کامل ۱۱۸ عنصر (IUPAC Standard Atomic Weights)
// [atomicNumber, symbol, nameEn, nameFa, atomicMass, category]
const ELEMENTS_RAW = [
  [1, 'H', 'Hydrogen', 'هیدروژن', 1.008, 'nonmetal'],
  [2, 'He', 'Helium', 'هلیم', 4.0026, 'noble_gas'],
  [3, 'Li', 'Lithium', 'لیتیم', 6.94, 'alkali_metal'],
  [4, 'Be', 'Beryllium', 'بریلیم', 9.0122, 'alkaline_earth'],
  [5, 'B', 'Boron', 'بور', 10.81, 'metalloid'],
  [6, 'C', 'Carbon', 'کربن', 12.011, 'nonmetal'],
  [7, 'N', 'Nitrogen', 'نیتروژن', 14.007, 'nonmetal'],
  [8, 'O', 'Oxygen', 'اکسیژن', 15.999, 'nonmetal'],
  [9, 'F', 'Fluorine', 'فلوئور', 18.998, 'halogen'],
  [10, 'Ne', 'Neon', 'نئون', 20.180, 'noble_gas'],
  [11, 'Na', 'Sodium', 'سدیم', 22.990, 'alkali_metal'],
  [12, 'Mg', 'Magnesium', 'منیزیم', 24.305, 'alkaline_earth'],
  [13, 'Al', 'Aluminium', 'آلومینیوم', 26.982, 'post_transition'],
  [14, 'Si', 'Silicon', 'سیلیسیم', 28.085, 'metalloid'],
  [15, 'P', 'Phosphorus', 'فسفر', 30.974, 'nonmetal'],
  [16, 'S', 'Sulfur', 'گوگرد', 32.06, 'nonmetal'],
  [17, 'Cl', 'Chlorine', 'کلر', 35.45, 'halogen'],
  [18, 'Ar', 'Argon', 'آرگون', 39.948, 'noble_gas'],
  [19, 'K', 'Potassium', 'پتاسیم', 39.098, 'alkali_metal'],
  [20, 'Ca', 'Calcium', 'کلسیم', 40.078, 'alkaline_earth'],
  [21, 'Sc', 'Scandium', 'اسکاندیم', 44.956, 'transition_metal'],
  [22, 'Ti', 'Titanium', 'تیتانیم', 47.867, 'transition_metal'],
  [23, 'V', 'Vanadium', 'وانادیم', 50.942, 'transition_metal'],
  [24, 'Cr', 'Chromium', 'کروم', 51.996, 'transition_metal'],
  [25, 'Mn', 'Manganese', 'منگنز', 54.938, 'transition_metal'],
  [26, 'Fe', 'Iron', 'آهن', 55.845, 'transition_metal'],
  [27, 'Co', 'Cobalt', 'کبالت', 58.933, 'transition_metal'],
  [28, 'Ni', 'Nickel', 'نیکل', 58.693, 'transition_metal'],
  [29, 'Cu', 'Copper', 'مس', 63.546, 'transition_metal'],
  [30, 'Zn', 'Zinc', 'روی', 65.38, 'transition_metal'],
  [31, 'Ga', 'Gallium', 'گالیم', 69.723, 'post_transition'],
  [32, 'Ge', 'Germanium', 'ژرمانیم', 72.630, 'metalloid'],
  [33, 'As', 'Arsenic', 'آرسنیک', 74.922, 'metalloid'],
  [34, 'Se', 'Selenium', 'سلنیم', 78.971, 'nonmetal'],
  [35, 'Br', 'Bromine', 'برم', 79.904, 'halogen'],
  [36, 'Kr', 'Krypton', 'کریپتون', 83.798, 'noble_gas'],
  [37, 'Rb', 'Rubidium', 'روبیدیم', 85.468, 'alkali_metal'],
  [38, 'Sr', 'Strontium', 'استرانسیم', 87.62, 'alkaline_earth'],
  [39, 'Y', 'Yttrium', 'ایتریم', 88.906, 'transition_metal'],
  [40, 'Zr', 'Zirconium', 'زیرکونیم', 91.224, 'transition_metal'],
  [41, 'Nb', 'Niobium', 'نیوبیم', 92.906, 'transition_metal'],
  [42, 'Mo', 'Molybdenum', 'مولیبدن', 95.95, 'transition_metal'],
  [43, 'Tc', 'Technetium', 'تکنسیم', 98, 'transition_metal'],
  [44, 'Ru', 'Ruthenium', 'روتنیم', 101.07, 'transition_metal'],
  [45, 'Rh', 'Rhodium', 'رودیم', 102.91, 'transition_metal'],
  [46, 'Pd', 'Palladium', 'پالادیم', 106.42, 'transition_metal'],
  [47, 'Ag', 'Silver', 'نقره', 107.87, 'transition_metal'],
  [48, 'Cd', 'Cadmium', 'کادمیم', 112.41, 'transition_metal'],
  [49, 'In', 'Indium', 'ایندیم', 114.82, 'post_transition'],
  [50, 'Sn', 'Tin', 'قلع', 118.71, 'post_transition'],
  [51, 'Sb', 'Antimony', 'آنتیموان', 121.76, 'metalloid'],
  [52, 'Te', 'Tellurium', 'تلوریم', 127.60, 'metalloid'],
  [53, 'I', 'Iodine', 'ید', 126.90, 'halogen'],
  [54, 'Xe', 'Xenon', 'زنون', 131.29, 'noble_gas'],
  [55, 'Cs', 'Cesium', 'سزیم', 132.91, 'alkali_metal'],
  [56, 'Ba', 'Barium', 'باریم', 137.33, 'alkaline_earth'],
  [57, 'La', 'Lanthanum', 'لانتان', 138.91, 'lanthanide'],
  [58, 'Ce', 'Cerium', 'سریم', 140.12, 'lanthanide'],
  [59, 'Pr', 'Praseodymium', 'پرازئودیمیم', 140.91, 'lanthanide'],
  [60, 'Nd', 'Neodymium', 'نئودیمیم', 144.24, 'lanthanide'],
  [61, 'Pm', 'Promethium', 'پرومتیم', 145, 'lanthanide'],
  [62, 'Sm', 'Samarium', 'ساماریم', 150.36, 'lanthanide'],
  [63, 'Eu', 'Europium', 'یوروپیم', 151.96, 'lanthanide'],
  [64, 'Gd', 'Gadolinium', 'گادولینیم', 157.25, 'lanthanide'],
  [65, 'Tb', 'Terbium', 'تربیم', 158.93, 'lanthanide'],
  [66, 'Dy', 'Dysprosium', 'دیسپروزیم', 162.50, 'lanthanide'],
  [67, 'Ho', 'Holmium', 'هولمیم', 164.93, 'lanthanide'],
  [68, 'Er', 'Erbium', 'اربیم', 167.26, 'lanthanide'],
  [69, 'Tm', 'Thulium', 'تولیم', 168.93, 'lanthanide'],
  [70, 'Yb', 'Ytterbium', 'ایتربیم', 173.05, 'lanthanide'],
  [71, 'Lu', 'Lutetium', 'لوتتیم', 174.97, 'lanthanide'],
  [72, 'Hf', 'Hafnium', 'هافنیم', 178.49, 'transition_metal'],
  [73, 'Ta', 'Tantalum', 'تانتالم', 180.95, 'transition_metal'],
  [74, 'W', 'Tungsten', 'تنگستن', 183.84, 'transition_metal'],
  [75, 'Re', 'Rhenium', 'رنیم', 186.21, 'transition_metal'],
  [76, 'Os', 'Osmium', 'اسمیم', 190.23, 'transition_metal'],
  [77, 'Ir', 'Iridium', 'ایریدیم', 192.22, 'transition_metal'],
  [78, 'Pt', 'Platinum', 'پلاتین', 195.08, 'transition_metal'],
  [79, 'Au', 'Gold', 'طلا', 196.97, 'transition_metal'],
  [80, 'Hg', 'Mercury', 'جیوه', 200.59, 'transition_metal'],
  [81, 'Tl', 'Thallium', 'تالیم', 204.38, 'post_transition'],
  [82, 'Pb', 'Lead', 'سرب', 207.2, 'post_transition'],
  [83, 'Bi', 'Bismuth', 'بیسموت', 208.98, 'post_transition'],
  [84, 'Po', 'Polonium', 'پولونیم', 209, 'post_transition'],
  [85, 'At', 'Astatine', 'استاتین', 210, 'metalloid'],
  [86, 'Rn', 'Radon', 'رادون', 222, 'noble_gas'],
  [87, 'Fr', 'Francium', 'فرانسیم', 223, 'alkali_metal'],
  [88, 'Ra', 'Radium', 'رادیم', 226, 'alkaline_earth'],
  [89, 'Ac', 'Actinium', 'اکتینیم', 227, 'actinide'],
  [90, 'Th', 'Thorium', 'توریم', 232.04, 'actinide'],
  [91, 'Pa', 'Protactinium', 'پروتاکتینیم', 231.04, 'actinide'],
  [92, 'U', 'Uranium', 'اورانیوم', 238.03, 'actinide'],
  [93, 'Np', 'Neptunium', 'نپتونیم', 237, 'actinide'],
  [94, 'Pu', 'Plutonium', 'پلوتونیم', 244, 'actinide'],
  [95, 'Am', 'Americium', 'امریسیم', 243, 'actinide'],
  [96, 'Cm', 'Curium', 'کوریم', 247, 'actinide'],
  [97, 'Bk', 'Berkelium', 'برکلیم', 247, 'actinide'],
  [98, 'Cf', 'Californium', 'کالیفرنیم', 251, 'actinide'],
  [99, 'Es', 'Einsteinium', 'اینشتینیم', 252, 'actinide'],
  [100, 'Fm', 'Fermium', 'فرمیم', 257, 'actinide'],
  [101, 'Md', 'Mendelevium', 'مندلیفیم', 258, 'actinide'],
  [102, 'No', 'Nobelium', 'نوبلیم', 259, 'actinide'],
  [103, 'Lr', 'Lawrencium', 'لارنسیم', 266, 'actinide'],
  [104, 'Rf', 'Rutherfordium', 'رادرفوردیم', 267, 'transition_metal'],
  [105, 'Db', 'Dubnium', 'دوبنیم', 268, 'transition_metal'],
  [106, 'Sg', 'Seaborgium', 'سیبورگیم', 269, 'transition_metal'],
  [107, 'Bh', 'Bohrium', 'بوهریم', 270, 'transition_metal'],
  [108, 'Hs', 'Hassium', 'هاسیم', 277, 'transition_metal'],
  [109, 'Mt', 'Meitnerium', 'مایتنریم', 278, 'transition_metal'],
  [110, 'Ds', 'Darmstadtium', 'دارمشتاتیم', 281, 'transition_metal'],
  [111, 'Rg', 'Roentgenium', 'رونتگنیم', 282, 'transition_metal'],
  [112, 'Cn', 'Copernicium', 'کوپرنیسیم', 285, 'transition_metal'],
  [113, 'Nh', 'Nihonium', 'نیهونیم', 286, 'post_transition'],
  [114, 'Fl', 'Flerovium', 'فلروویم', 289, 'post_transition'],
  [115, 'Mc', 'Moscovium', 'مسکوویم', 290, 'post_transition'],
  [116, 'Lv', 'Livermorium', 'لیورموریم', 293, 'post_transition'],
  [117, 'Ts', 'Tennessine', 'تنسین', 294, 'halogen'],
  [118, 'Og', 'Oganesson', 'اوگانسون', 294, 'noble_gas'],
];

const BY_NUMBER = new Map();
const BY_SYMBOL = new Map();
const BY_NAME = new Map();
for (const [number, symbol, nameEn, nameFa, mass, category] of ELEMENTS_RAW) {
  const el = Object.freeze({ number, symbol, nameEn, nameFa, mass, category });
  BY_NUMBER.set(number, el);
  BY_SYMBOL.set(symbol.toLowerCase(), el);
  BY_NAME.set(nameEn.toLowerCase(), el);
  BY_NAME.set(nameFa, el);
}

function normalizeDigits(s) {
  let out = String(s ?? '').normalize('NFC');
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  const ar = '٠١٢٣٤٥٦٧٨٩';
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(fa[i], String(i)).replaceAll(ar[i], String(i));
  }
  return out.replace(/ي/g, 'ی').replace(/ك/g, 'ک').trim();
}

function makeReject(capability, reason, steps = []) {
  return {
    claims: [],
    evidence: [],
    conflicts: [
      {
        id: `cf:chem:${capability}:reject`,
        type: 'invalid_chemistry_input',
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
// Chemical Formula Parser (nested (), [], hydrates · or ., strict validation)
// ============================================================================
function parseSingleFormulaPart(formulaStr) {
  const s = formulaStr.trim();
  if (!s) throw new Error('Empty formula fragment');
  let i = 0;

  function parseGroup(closingChar = null) {
    const counts = new Map();
    while (i < s.length) {
      const ch = s[i];
      if (closingChar && ch === closingChar) {
        i++;
        return counts;
      }
      if (ch === '(' || ch === '[') {
        const expectedClose = ch === '(' ? ')' : ']';
        i++;
        const inner = parseGroup(expectedClose);
        let numStr = '';
        while (i < s.length && /[0-9]/.test(s[i])) numStr += s[i++];
        const mult = numStr ? parseInt(numStr, 10) : 1;
        if (mult <= 0) throw new Error('Multiplier must be positive');
        for (const [el, c] of inner.entries()) {
          counts.set(el, (counts.get(el) || 0) + c * mult);
        }
        continue;
      }
      if (/[A-Z]/.test(ch)) {
        let sym = ch;
        i++;
        while (i < s.length && /[a-z]/.test(s[i])) sym += s[i++];
        if (!BY_SYMBOL.has(sym.toLowerCase())) {
          throw new Error(`Unknown chemical element symbol "${sym}"`);
        }
        const canonical = BY_SYMBOL.get(sym.toLowerCase()).symbol;
        let numStr = '';
        while (i < s.length && /[0-9]/.test(s[i])) numStr += s[i++];
        const mult = numStr ? parseInt(numStr, 10) : 1;
        if (mult <= 0) throw new Error(`Invalid atom count for ${canonical}`);
        counts.set(canonical, (counts.get(canonical) || 0) + mult);
        continue;
      }
      throw new Error(`Unexpected character "${ch}" in chemical formula "${s}"`);
    }
    if (closingChar) throw new Error(`Unclosed group expecting "${closingChar}"`);
    return counts;
  }

  return parseGroup(null);
}

export function parseChemicalFormula(rawFormula) {
  const clean = normalizeDigits(rawFormula).replace(/\s+/g, '');
  if (!clean) throw new Error('Empty chemical formula');
  const parts = clean.split(/[·.]/);
  const total = new Map();
  for (const part of parts) {
    const m = /^(\d+)?(.*)$/.exec(part);
    const prefixMult = m[1] ? parseInt(m[1], 10) : 1;
    const subCounts = parseSingleFormulaPart(m[2]);
    for (const [sym, cnt] of subCounts.entries()) {
      total.set(sym, (total.get(sym) || 0) + cnt * prefixMult);
    }
  }
  if (total.size === 0) throw new Error('No elements found in formula');
  return total;
}

// ============================================================================
// Capability 1: chem.periodic_lookup
// ============================================================================
async function handlePeriodicLookup(input = {}) {
  const rawQuery = normalizeDigits(input.symbol ?? input.atomicNumber ?? input.name ?? input.query ?? '');
  const steps = [`Normalize periodic query "${rawQuery}"`];
  let found = null;

  if (typeof input.atomicNumber === 'number') {
    found = BY_NUMBER.get(input.atomicNumber) || null;
  } else if (/^\d+$/.test(rawQuery)) {
    found = BY_NUMBER.get(parseInt(rawQuery, 10)) || null;
  }

  if (!found && input.symbol) {
    found = BY_SYMBOL.get(String(input.symbol).trim().toLowerCase()) || null;
  }

  if (!found) {
    // Extract direct symbol/number/name tokens from natural query
    const zMatch = /(?:عدد اتمی|atomic\s*number|z)\s*[=:]?\s*(\d+)/iu.exec(rawQuery);
    if (zMatch) found = BY_NUMBER.get(parseInt(zMatch[1], 10)) || null;
  }

  if (!found) {
    const tokens = rawQuery.split(/[\s،,.:;!?؟()]+/u).filter(Boolean);
    for (const tok of tokens) {
      if (BY_SYMBOL.has(tok.toLowerCase())) {
        found = BY_SYMBOL.get(tok.toLowerCase());
        break;
      }
      if (BY_NAME.has(tok.toLowerCase()) || BY_NAME.has(tok)) {
        found = BY_NAME.get(tok.toLowerCase()) || BY_NAME.get(tok);
        break;
      }
      if (/^\d+$/.test(tok) && BY_NUMBER.has(parseInt(tok, 10))) {
        found = BY_NUMBER.get(parseInt(tok, 10));
        break;
      }
    }
  }

  if (!found) {
    return makeReject('chem.periodic_lookup', `Element not found for "${rawQuery}"`, steps);
  }

  steps.push(`Matched element Z=${found.number} (${found.symbol}): ${found.nameEn} / ${found.nameFa}, mass=${found.mass}`);
  const ref = `ev:chem:periodic_lookup:${found.symbol}`;
  return {
    claims: [
      {
        id: `science.chemistry:cl:periodic_lookup:${found.symbol}`,
        module: MODULE_ID,
        capability: 'chem.periodic_lookup',
        text: `عنصر ${found.nameFa} (${found.nameEn}) با نماد ${found.symbol}، عدد اتمی ${found.number} و جرم اتمی استاندارد ${found.mass} u (${found.category}).`,
        textEn: `${found.nameEn} (${found.symbol}): Z=${found.number}, atomic mass=${found.mass} u (${found.category}).`,
        value: found,
        confidence: 1.0,
        evidence: [ref],
      },
    ],
    evidence: [
      {
        ref,
        id: ref,
        source: 'ycca-mod-chemistry#iupac_periodic_table',
        quote: `Z=${found.number} ${found.symbol} (${found.nameEn}), mass=${found.mass}`,
        detail: steps.join(' ; '),
        score: 1.0,
        strength: 1.0,
      },
    ],
    conflicts: [],
    confidence: 1.0,
    meta: { module: MODULE_ID, capability: 'chem.periodic_lookup', element: found, steps, verifier: 'accept' },
  };
}

// ============================================================================
// Capability 2: chem.molar_mass
// ============================================================================
async function handleMolarMass(input = {}) {
  let formula = String(input.formula ?? '').trim();
  if (!formula) {
    const q = normalizeDigits(input.query || '');
    const stripped = q
      .replace(/^(?:جرم مولی|وزن مولکولی|molar\s*mass\s*(?:of)?)\s*[:：]?\s*/iu, '')
      .replace(/(?:چقدر است|چیست|را حساب کن|محاسبه کن|[؟?])/gu, ' ')
      .trim();
    const cand = stripped.match(/([A-Z][A-Za-z0-9()[\]·.]*)/);
    formula = cand ? cand[1] : stripped;
  }

  const steps = [];
  try {
    const counts = parseChemicalFormula(formula);
    let total = 0;
    const breakdown = [];
    for (const [sym, cnt] of counts.entries()) {
      const el = BY_SYMBOL.get(sym.toLowerCase());
      const contrib = Number((el.mass * cnt).toFixed(6));
      total += contrib;
      breakdown.push({ symbol: sym, count: cnt, atomicMass: el.mass, subtotal: contrib });
      steps.push(`${sym}: ${cnt} × ${el.mass} = ${contrib}`);
    }
    const molarMass = Number(total.toFixed(4));
    steps.push(`Total molar mass (${formula}) = ${molarMass} g/mol`);

    const ref = `ev:chem:molar_mass:${formula}`;
    return {
      claims: [
        {
          id: `science.chemistry:cl:molar_mass:${formula}`,
          module: MODULE_ID,
          capability: 'chem.molar_mass',
          text: `جرم مولی ${formula} برابر است با ${molarMass} g/mol`,
          textEn: `Molar mass of ${formula} = ${molarMass} g/mol`,
          value: molarMass,
          confidence: 1.0,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-mod-chemistry#molar_mass',
          quote: `${formula}: ${steps.join(' + ')}`,
          detail: steps.join(' ; '),
          score: 1.0,
          strength: 1.0,
        },
      ],
      conflicts: [],
      confidence: 1.0,
      meta: { module: MODULE_ID, capability: 'chem.molar_mass', formula, molarMass, breakdown, steps, verifier: 'accept' },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('chem.molar_mass', err.message, steps);
  }
}

// ============================================================================
// Exact BigInt Rational Linear Algebra for Stoichiometric Balancing
// ============================================================================
function absBig(x) {
  return x < 0n ? -x : x;
}

function gcdBig(a, b) {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function lcmBig(a, b) {
  if (a === 0n || b === 0n) return 0n;
  return absBig((a / gcdBig(a, b)) * b);
}

function rat(n, d = 1n) {
  if (d === 0n) throw new Error('Zero denominator in rational solver');
  const sign = d < 0n ? -1n : 1n;
  const g = gcdBig(n, d);
  return [(n * sign) / g, (d * sign) / g];
}

function ratSub(a, b) {
  return rat(a[0] * b[1] - b[0] * a[1], a[1] * b[1]);
}

function ratMul(a, b) {
  return rat(a[0] * b[0], a[1] * b[1]);
}

function ratDiv(a, b) {
  if (b[0] === 0n) throw new Error('Division by zero in RREF');
  return rat(a[0] * b[1], a[1] * b[0]);
}

function solveNullSpaceExact(matrixRows, numVars) {
  const m = matrixRows.length;
  const n = numVars;
  const A = matrixRows.map((row) => row.map((v) => rat(BigInt(v), 1n)));
  const pivotCols = [];
  let r = 0;

  for (let c = 0; c < n && r < m; c++) {
    let piv = -1;
    for (let i = r; i < m; i++) {
      if (A[i][c][0] !== 0n) {
        piv = i;
        break;
      }
    }
    if (piv === -1) continue;
    [A[r], A[piv]] = [A[piv], A[r]];
    const scale = A[r][c];
    for (let j = c; j < n; j++) A[r][j] = ratDiv(A[r][j], scale);
    for (let i = 0; i < m; i++) {
      if (i === r || A[i][c][0] === 0n) continue;
      const factor = A[i][c];
      for (let j = c; j < n; j++) {
        A[i][j] = ratSub(A[i][j], ratMul(factor, A[r][j]));
      }
    }
    pivotCols.push(c);
    r++;
  }

  const freeCols = [];
  const pivSet = new Set(pivotCols);
  for (let c = 0; c < n; c++) if (!pivSet.has(c)) freeCols.push(c);

  if (freeCols.length !== 1) {
    return { ok: false, nullity: freeCols.length };
  }

  const freeCol = freeCols[0];
  const vec = Array.from({ length: n }, () => rat(0n, 1n));
  vec[freeCol] = rat(1n, 1n);
  for (let i = 0; i < pivotCols.length; i++) {
    const pc = pivotCols[i];
    vec[pc] = rat(-A[i][freeCol][0], A[i][freeCol][1]);
  }

  // Scale rational vector to minimal positive integers
  let commonDen = 1n;
  for (const [, d] of vec) commonDen = lcmBig(commonDen, d);
  let ints = vec.map(([num, den]) => num * (commonDen / den));
  if (ints[0] < 0n) ints = ints.map((v) => -v);

  let commonGcd = 0n;
  for (const v of ints) commonGcd = commonGcd === 0n ? absBig(v) : gcdBig(commonGcd, absBig(v));
  if (commonGcd > 1n) ints = ints.map((v) => v / commonGcd);

  if (ints.some((v) => v <= 0n)) {
    return { ok: false, nullity: 1, reason: 'Non-positive stoichiometric coefficient encountered' };
  }
  return { ok: true, coefficients: ints.map((v) => Number(v)) };
}

// ============================================================================
// Capability 3: chem.balance_equation
// ============================================================================
async function handleBalanceEquation(input = {}) {
  const raw = normalizeDigits(input.equation ?? input.query ?? '')
    .replace(/^(?:balance(?:\s+equation)?|موازنه(?:\s+واکنش)?)\s*[:：]?\s*/iu, '')
    .replace(/−>/g, '->')
    .replace(/→|=>|⟶|=/g, '->')
    .trim();

  const steps = [];
  if (!raw || !raw.includes('->')) {
    return makeReject('chem.balance_equation', 'Missing reaction arrow ("->" or "→")');
  }
  const sides = raw.split('->');
  if (sides.length !== 2) {
    return makeReject('chem.balance_equation', 'Reaction must have exactly one LHS and one RHS');
  }

  try {
    const stripCoeff = (term) => term.replace(/^\d+\s*/, '').trim();
    const lhsSpecies = sides[0].split('+').map(stripCoeff).filter(Boolean);
    const rhsSpecies = sides[1].split('+').map(stripCoeff).filter(Boolean);
    if (lhsSpecies.length === 0 || rhsSpecies.length === 0) {
      throw new Error('Both reactants and products are required');
    }

    const lhsParsed = lhsSpecies.map((sp) => parseChemicalFormula(sp));
    const rhsParsed = rhsSpecies.map((sp) => parseChemicalFormula(sp));
    const elements = Array.from(
      new Set([...lhsParsed, ...rhsParsed].flatMap((m) => Array.from(m.keys())))
    ).sort();

    // Check every element appears on both sides
    for (const el of elements) {
      const inL = lhsParsed.some((m) => m.has(el));
      const inR = rhsParsed.some((m) => m.has(el));
      if (!inL || !inR) {
        throw new Error(`Element "${el}" appears on only one side of the equation`);
      }
    }

    const totalSpecies = lhsSpecies.length + rhsSpecies.length;
    const matrix = elements.map((el) => {
      const row = [];
      for (const m of lhsParsed) row.push(m.get(el) || 0);
      for (const m of rhsParsed) row.push(-(m.get(el) || 0));
      return row;
    });
    steps.push(`Element matrix (${elements.length}×${totalSpecies}) for [${elements.join(', ')}]`);

    const solved = solveNullSpaceExact(matrix, totalSpecies);
    if (!solved.ok) {
      throw new Error(solved.reason || `Cannot isolate unique positive stoichiometry (nullity=${solved.nullity})`);
    }

    const coeffs = solved.coefficients;
    const lhsCoeffs = coeffs.slice(0, lhsSpecies.length);
    const rhsCoeffs = coeffs.slice(lhsSpecies.length);

    // Independent atom-balance verification
    for (const el of elements) {
      const sumL = lhsParsed.reduce((s, m, idx) => s + (m.get(el) || 0) * lhsCoeffs[idx], 0);
      const sumR = rhsParsed.reduce((s, m, idx) => s + (m.get(el) || 0) * rhsCoeffs[idx], 0);
      if (sumL !== sumR) {
        throw new Error(`Balance verification failed for ${el}: ${sumL} != ${sumR}`);
      }
      steps.push(`Verified ${el}: LHS=${sumL}, RHS=${sumR}`);
    }

    const fmtSide = (species, cs) =>
      species.map((sp, i) => (cs[i] === 1 ? sp : `${cs[i]}${sp}`)).join(' + ');
    const balanced = `${fmtSide(lhsSpecies, lhsCoeffs)} → ${fmtSide(rhsSpecies, rhsCoeffs)}`;
    steps.push(`Balanced: ${balanced}`);

    const ref = 'ev:chem:balance_equation:1';
    return {
      claims: [
        {
          id: 'science.chemistry:cl:balance_equation:1',
          module: MODULE_ID,
          capability: 'chem.balance_equation',
          text: `واکنش موازنه‌شده: ${balanced} (ضرایب: [${coeffs.join(', ')}])`,
          textEn: `Balanced reaction: ${balanced} (coefficients: [${coeffs.join(', ')}])`,
          value: { coefficients: coeffs, balanced, lhsSpecies, rhsSpecies },
          confidence: 1.0,
          evidence: [ref],
        },
      ],
      evidence: [
        {
          ref,
          id: ref,
          source: 'ycca-mod-chemistry#gaussian_rref',
          quote: `${balanced} | coeffs=[${coeffs.join(',')}]`,
          detail: steps.join(' ; '),
          score: 1.0,
          strength: 1.0,
        },
      ],
      conflicts: [],
      confidence: 1.0,
      meta: {
        module: MODULE_ID,
        capability: 'chem.balance_equation',
        coefficients: coeffs,
        balanced,
        steps,
        verifier: 'accept',
      },
    };
  } catch (err) {
    steps.push(`Error: ${err.message}`);
    return makeReject('chem.balance_equation', err.message, steps);
  }
}

export function buildChemistryModule() {
  const manifest = {
    id: MODULE_ID,
    version: '1.0.0',
    domain: ['chemistry', 'chem', 'science', 'stoichiometry'],
    capabilities: ['chem.periodic_lookup', 'chem.molar_mass', 'chem.balance_equation'],
    description: 'Deterministic offline chemistry engine: 118-element IUPAC periodic table lookup, nested formula molar mass calculator, and exact BigInt-rational Gaussian equation balancer.',
    input_schema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        formula: { type: 'string' },
        equation: { type: 'string' },
        symbol: { type: 'string' },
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
    tests: ['H2O molar mass => 18.015', 'H2+O2->H2O => [2,1,2]', 'C3H8+O2->CO2+H2O => [1,5,3,4]'],
    examples: ['جرم مولی H2O چیست؟', 'H2 + O2 -> H2O', 'C3H8 + O2 -> CO2 + H2O', 'عنصر Fe'],
  };

  const handlers = {
    'chem.periodic_lookup': (input, ctx) => handlePeriodicLookup(input, ctx),
    'chem.molar_mass': (input, ctx) => handleMolarMass(input, ctx),
    'chem.balance_equation': (input, ctx) => handleBalanceEquation(input, ctx),
  };

  const handler = async (input, ctx = {}) => {
    const cap = ctx?.capability || input?.capability;
    if (cap && handlers[cap]) return handlers[cap](input, ctx);
    const q = normalizeDigits(input?.equation ?? input?.formula ?? input?.query ?? '');
    if (q.includes('->') || q.includes('→')) return handleBalanceEquation(input, ctx);
    if (/(?:جرم مولی|وزن مولکولی|molar\s*mass)/iu.test(q) || input?.formula) return handleMolarMass(input, ctx);
    if (/(?:عنصر|جدول تناوبی|عدد اتمی|element|periodic)/iu.test(q) || input?.symbol || input?.atomicNumber) {
      return handlePeriodicLookup(input, ctx);
    }
    if (/[A-Z][a-z]?\d/.test(q)) return handleMolarMass(input, ctx);
    return handlePeriodicLookup(input, ctx);
  };

  return { manifest, handlers, handler };
}
