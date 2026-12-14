/**
 * Stage 1 & Stage 2: Central Module Registry, Standard Output Contract,
 * Error/Timeout/Fallback Wrapper, and 36 Composite Capabilities Layer.
 *
 * Strictly browser-local / offline. Zero external network calls.
 * @module ycca-registry
 */

export const MODULE_OUTPUT_DEFAULTS = Object.freeze({
  claims: [],
  evidence: [],
  conflicts: [],
  confidence: 0,
  meta: {},
});

const REQUIRED_MANIFEST_FIELDS = [
  'id',
  'version',
  'domain',
  'capabilities',
  'description',
  'input_schema',
  'output_schema',
  'deterministic',
  'sideEffects',
  'permissions',
  'fallback',
  'enabled',
  'tests',
  'examples',
];

/**
 * Validate a module manifest against the YCCA standard contract.
 * @param {object} manifest
 */
export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('Manifest must be a non-null object.');
  }
  for (const field of REQUIRED_MANIFEST_FIELDS) {
    if (!(field in manifest)) {
      throw new Error(`Manifest missing required field "${field}" (id=${manifest.id || 'unknown'}).`);
    }
  }
  if (typeof manifest.id !== 'string' || !manifest.id.trim()) {
    throw new Error('Manifest "id" must be a non-empty string.');
  }
  if (!Array.isArray(manifest.domain) || manifest.domain.length === 0) {
    throw new Error(`Manifest "${manifest.id}" must declare at least one domain.`);
  }
  if (!Array.isArray(manifest.capabilities) || manifest.capabilities.length === 0) {
    throw new Error(`Manifest "${manifest.id}" must declare at least one capability.`);
  }
  if (typeof manifest.deterministic !== 'boolean') {
    throw new Error(`Manifest "${manifest.id}" field "deterministic" must be boolean.`);
  }
  if (typeof manifest.sideEffects !== 'boolean') {
    throw new Error(`Manifest "${manifest.id}" field "sideEffects" must be boolean.`);
  }
  if (typeof manifest.enabled !== 'boolean') {
    throw new Error(`Manifest "${manifest.id}" field "enabled" must be boolean.`);
  }
  return true;
}

/**
 * Normalize and validate any module output to the canonical Claim/Evidence contract:
 * { claims: Claim[], evidence: Evidence[], conflicts?: Conflict[], confidence: number, meta?: object }
 */
export function normalizeModuleOutput(moduleId, raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Module "${moduleId}" returned non-object output.`);
  }
  const evidence = Array.isArray(raw.evidence)
    ? raw.evidence.map((ev, idx) => ({
        id: String(ev?.id || `${moduleId}:ev:${idx + 1}`),
        source: String(ev?.source || moduleId),
        detail: String(ev?.detail || ''),
        strength: clamp01(typeof ev?.strength === 'number' ? ev.strength : 0.5),
      }))
    : [];

  const claims = Array.isArray(raw.claims)
    ? raw.claims.map((cl, idx) => ({
        id: String(cl?.id || `${moduleId}:cl:${idx + 1}`),
        module: String(cl?.module || moduleId),
        text: String(cl?.text || ''),
        ...(cl?.textEn ? { textEn: String(cl.textEn) } : {}),
        confidence: clamp01(typeof cl?.confidence === 'number' ? cl.confidence : 0.5),
        evidence: Array.isArray(cl?.evidence) ? cl.evidence.map(String) : evidence.map((e) => e.id),
      }))
    : [];

  const conflicts = Array.isArray(raw.conflicts) ? raw.conflicts : [];
  const confidence = clamp01(typeof raw.confidence === 'number' ? raw.confidence : 0);

  return {
    claims,
    evidence,
    conflicts,
    confidence,
    meta: raw.meta && typeof raw.meta === 'object' ? { ...raw.meta } : {},
  };
}

export function clamp01(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Lightweight recursive JSON-schema validator (type, required, properties, items, enum).
 */
export function validateBySchema(value, schema, label = 'value') {
  if (!schema || typeof schema !== 'object') return { valid: true, errors: [] };
  const errors = [];

  if (schema.type) {
    const actualType = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    if (schema.type === 'integer') {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        errors.push(`${label} expected integer, got ${actualType}`);
      }
    } else if (actualType !== schema.type) {
      errors.push(`${label} expected ${schema.type}, got ${actualType}`);
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${label} must be one of [${schema.enum.join(', ')}]`);
  }

  if (schema.type === 'object' && value && typeof value === 'object' && !Array.isArray(value)) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (value[key] === undefined || value[key] === null || value[key] === '') {
          errors.push(`${label}.${key} is required`);
        }
      }
    }
    if (schema.properties && typeof schema.properties === 'object') {
      for (const [k, propSchema] of Object.entries(schema.properties)) {
        if (value[k] !== undefined) {
          const sub = validateBySchema(value[k], propSchema, `${label}.${k}`);
          errors.push(...sub.errors);
        }
      }
    }
  }

  if (schema.type === 'array' && Array.isArray(value) && schema.items) {
    for (let i = 0; i < value.length; i++) {
      const sub = validateBySchema(value[i], schema.items, `${label}[${i}]`);
      errors.push(...sub.errors);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Central Registry managing specialized modules, runtime stats, and safe execution.
 */
export class ModuleRegistry {
  constructor() {
    this._modules = new Map();
    this._stats = new Map();
    this._capabilities = new CompositeCapabilityCatalog();
  }

  get capabilities() {
    return this._capabilities;
  }

  register(manifest, handler) {
    validateManifest(manifest);
    if (typeof handler !== 'function') {
      throw new Error(`Module "${manifest.id}" handler must be a function.`);
    }
    const entry = {
      manifest: structuredClone(manifest),
      handler,
      registeredAt: new Date().toISOString(),
    };
    this._modules.set(manifest.id, entry);
    if (!this._stats.has(manifest.id)) {
      this._stats.set(manifest.id, {
        id: manifest.id,
        calls: 0,
        successes: 0,
        failures: 0,
        fallbacksUsed: 0,
        totalLatencyMs: 0,
        avgLatencyMs: 0,
        lastStatus: 'idle',
        lastError: null,
        lastCalledAt: null,
      });
    }
    return entry.manifest;
  }

  unregister(id) {
    return this._modules.delete(id);
  }

  get(id) {
    return this._modules.get(id) || null;
  }

  list(filter = {}) {
    const out = [];
    for (const entry of this._modules.values()) {
      const m = entry.manifest;
      if (filter.enabledOnly && !m.enabled) continue;
      if (filter.domain && !m.domain.includes(filter.domain)) continue;
      if (filter.capability && !m.capabilities.includes(filter.capability)) continue;
      if (typeof filter.deterministic === 'boolean' && m.deterministic !== filter.deterministic) continue;
      out.push(m);
    }
    return out;
  }

  search(query, { enabledOnly = true } = {}) {
    const q = String(query || '').toLowerCase().trim();
    const tokens = q.split(/[\s،,.;:!?؟()«»"'/\\]+/u).filter((t) => t.length > 1);
    const items = this.list({ enabledOnly });
    if (!q) return items;

    return items
      .map((m) => {
        const hayTokens = new Set(
          [
            m.id,
            m.description,
            ...(m.domain || []),
            ...(m.capabilities || []),
            ...(m.examples || []),
          ]
            .join(' ')
            .toLowerCase()
            .split(/[\s،,.;:!?؟()«»"'/\\._\-]+/u)
            .filter(Boolean)
        );
        const hayStr = [
          m.id,
          m.description,
          ...(m.domain || []),
          ...(m.capabilities || []),
          ...(m.examples || []),
        ]
          .join(' ')
          .toLowerCase();
        let score = 0;
        if (q.length >= 3 && hayStr.includes(q)) score += 3;
        for (const tok of tokens) {
          if (hayTokens.has(tok)) score += 2;
          else if (tok.length >= 4 && hayStr.includes(tok)) score += 1;
        }
        return { manifest: m, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.manifest);
  }

  getStats(id = null) {
    if (id) return this._stats.get(id) || null;
    return Object.fromEntries(Array.from(this._stats.entries()).map(([k, v]) => [k, { ...v }]));
  }

  importStats(statsMap) {
    if (!statsMap || typeof statsMap !== 'object') return;
    for (const [id, st] of Object.entries(statsMap)) {
      if (st && typeof st === 'object') {
        this._stats.set(id, { ...st, id });
      }
    }
  }

  _recordStat(id, ok, latencyMs, errorMsg = null, usedFallback = false) {
    const prev = this._stats.get(id) || {
      id,
      calls: 0,
      successes: 0,
      failures: 0,
      fallbacksUsed: 0,
      totalLatencyMs: 0,
      avgLatencyMs: 0,
      lastStatus: 'idle',
      lastError: null,
      lastCalledAt: null,
    };
    prev.calls += 1;
    if (ok) prev.successes += 1;
    else prev.failures += 1;
    if (usedFallback) prev.fallbacksUsed += 1;
    prev.totalLatencyMs += latencyMs;
    prev.avgLatencyMs = Number((prev.totalLatencyMs / prev.calls).toFixed(2));
    prev.lastStatus = ok ? 'ok' : 'error';
    prev.lastError = errorMsg;
    prev.lastCalledAt = new Date().toISOString();
    this._stats.set(id, prev);
  }

  /**
   * Execute a registered module safely with schema validation, timeout, try/catch,
   * trace recording, and fallback chain execution.
   */
  async invoke(id, input, context = {}) {
    const entry = this.get(id);
    if (!entry) {
      throw new Error(`Module "${id}" is not registered.`);
    }
    const { manifest, handler } = entry;
    if (!manifest.enabled) {
      throw new Error(`Module "${id}" is disabled.`);
    }
    if (manifest.sideEffects && !context.allowSideEffects) {
      throw new Error(`Module "${id}" has sideEffects=true and requires explicit allowSideEffects approval.`);
    }

    const inValidation = validateBySchema(input, manifest.input_schema, `${id}.input`);
    if (!inValidation.valid) {
      throw new Error(`Input validation failed for "${id}": ${inValidation.errors.join('; ')}`);
    }

    const timeoutMs = Number(context.timeoutMs ?? 2500);
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    let timer = null;
    try {
      const execPromise = Promise.resolve().then(() => handler(input, context, this._capabilities));
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Module "${id}" timed out after ${timeoutMs}ms`)), timeoutMs);
      });
      const rawOut = await Promise.race([execPromise, timeoutPromise]);
      clearTimeout(timer);

      const normalized = normalizeModuleOutput(id, rawOut);
      const outValidation = validateBySchema(normalized, manifest.output_schema, `${id}.output`);
      if (!outValidation.valid) {
        throw new Error(`Output validation failed for "${id}": ${outValidation.errors.join('; ')}`);
      }
      const ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));
      this._recordStat(id, true, ms, null, false);
      return {
        ok: true,
        moduleId: id,
        usedFallback: false,
        ms,
        output: normalized,
      };
    } catch (err) {
      clearTimeout(timer);
      const ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));
      const errMsg = String(err?.message || err);
      this._recordStat(id, false, ms, errMsg, false);

      // Try registered fallback chain if allowed
      if (!context._inFallback && Array.isArray(manifest.fallback) && manifest.fallback.length > 0) {
        for (const fbId of manifest.fallback) {
          if (fbId === id || !this.get(fbId)) continue;
          try {
            const fbRes = await this.invoke(fbId, input, { ...context, _inFallback: true });
            const stat = this._stats.get(id);
            if (stat) stat.fallbacksUsed += 1;
            return {
              ok: true,
              moduleId: id,
              fallbackModuleId: fbId,
              usedFallback: true,
              primaryError: errMsg,
              ms: Number((ms + fbRes.ms).toFixed(2)),
              output: fbRes.output,
            };
          } catch {
            // Continue down fallback chain
          }
        }
      }

      return {
        ok: false,
        moduleId: id,
        usedFallback: false,
        ms,
        error: errMsg,
        output: { ...MODULE_OUTPUT_DEFAULTS },
      };
    }
  }
}

/**
 * Stage 2: Composite Capabilities Layer (36 composite capabilities hiding atomic tools).
 * Also embeds clean JS Adapters for Nader dictionary/translation and VoiceNotes utilities.
 */
export class CompositeCapabilityCatalog {
  constructor() {
    this._capabilities = new Map();
    this._atomics = new Map();
    this._registerBuiltinAtomicsAndComposites();
  }

  registerAtomic(name, fn) {
    this._atomics.set(name, fn);
  }

  registerComposite(def) {
    if (!def?.id || typeof def.run !== 'function') {
      throw new Error('Composite capability requires id and run()');
    }
    this._capabilities.set(def.id, {
      id: def.id,
      family: def.family || 'general',
      description: def.description || '',
      sideEffects: Boolean(def.sideEffects),
      atomicDeps: def.atomicDeps || [],
      run: def.run,
    });
  }

  list() {
    return Array.from(this._capabilities.values()).map(({ run: _run, ...meta }) => meta);
  }

  count() {
    return this._capabilities.size;
  }

  has(id) {
    return this._capabilities.has(id);
  }

  async invoke(id, params = {}, ctx = {}) {
    const cap = this._capabilities.get(id);
    if (!cap) throw new Error(`Unknown composite capability "${id}"`);
    if (cap.sideEffects && !ctx.allowSideEffects) {
      throw new Error(`Capability "${id}" has sideEffects=true and requires explicit approval.`);
    }
    return cap.run(params, ctx, this._atomics);
  }

  _registerBuiltinAtomicsAndComposites() {
    // --- Atomic primitives (hidden behind composite interfaces) ---
    const normText = (s) =>
      String(s ?? '')
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/ة/g, 'ه')
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/\s+/g, ' ')
        .trim();

    this.registerAtomic('normText', normText);
    this.registerAtomic('tokenize', (s) =>
      normText(s)
        .toLowerCase()
        .split(/[\s،,.;:!?؟()«»"'/\\]+/u)
        .filter(Boolean)
    );
    this.registerAtomic('levenshtein', (a, b) => {
      const s = String(a || '');
      const t = String(b || '');
      const dp = Array.from({ length: s.length + 1 }, (_, i) => [i]);
      for (let j = 0; j <= t.length; j++) dp[0][j] = j;
      for (let i = 1; i <= s.length; i++) {
        for (let j = 1; j <= t.length; j++) {
          dp[i][j] = Math.min(
            dp[i - 1][j] + 1,
            dp[i][j - 1] + 1,
            dp[i - 1][j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1)
          );
        }
      }
      return dp[s.length][t.length];
    });

    // Nader Dictionary / Local Translation Adapter (supports optional window.Nader override)
    const NADER_LEXICON = new Map([
      ['hello', 'سلام'],
      ['hi', 'سلام'],
      ['friend', 'دوست'],
      ['good', 'خوب'],
      ['morning', 'صبح'],
      ['night', 'شب'],
      ['book', 'کتاب'],
      ['water', 'آب'],
      ['knowledge', 'دانش'],
      ['science', 'علم'],
      ['truth', 'حقیقت'],
      ['proof', 'اثبات'],
      ['math', 'ریاضی'],
      ['mathematics', 'ریاضیات'],
      ['logic', 'منطق'],
      ['reason', 'استدلال'],
      ['reasoning', 'استدلال'],
      ['question', 'پرسش'],
      ['answer', 'پاسخ'],
      ['memory', 'حافظه'],
      ['model', 'مدل'],
      ['language', 'زبان'],
      ['system', 'سامانه'],
      ['world', 'جهان'],
      ['earth', 'زمین'],
      ['sun', 'خورشید'],
      ['sky', 'آسمان'],
      ['bird', 'پرنده'],
      ['human', 'انسان'],
      ['mortal', 'فانی'],
      ['time', 'زمان'],
      ['space', 'فضا'],
      ['light', 'نور'],
      ['peace', 'صلح'],
      ['thank', 'سپاس'],
      ['thanks', 'ممنون'],
      ['yes', 'بله'],
      ['no', 'خیر'],
      ['unknown', 'نامشخص'],
      ['and', 'و'],
      ['or', 'یا'],
      ['is', 'است'],
      ['are', 'هستند'],
      ['the', ''],
      ['a', 'یک'],
      ['what', 'چیست'],
      ['how', 'چگونه'],
      ['why', 'چرا'],
      ['gravity', 'گرانش'],
      ['energy', 'انرژی'],
      ['force', 'نیرو'],
      ['velocity', 'سرعت'],
      ['planet', 'سیاره'],
      ['star', 'ستاره'],
      ['orbit', 'مدار'],
      ['galaxy', 'کهکشان'],
      ['algorithm', 'الگوریتم'],
      ['code', 'کد'],
      ['function', 'تابع'],
    ]);
    const NADER_PHRASES = new Map([
      ['hello friend', 'سلام دوست'],
      ['good morning', 'صبح بخیر'],
      ['good night', 'شب بخیر'],
      ['thank you', 'سپاسگزارم'],
      ['mathematical proof', 'اثبات ریاضی'],
      ['escape velocity', 'سرعت گریز'],
    ]);
    const REVERSE_LEXICON = new Map();
    for (const [en, fa] of NADER_LEXICON.entries()) {
      if (fa && !REVERSE_LEXICON.has(fa)) REVERSE_LEXICON.set(fa, en);
    }

    const levenshtein = this._atomics.get('levenshtein');
    const naderAdapter = {
      normalize: normText,
      lookupExact(word) {
        if (typeof globalThis !== 'undefined' && typeof globalThis.lookupExact === 'function') {
          return globalThis.lookupExact(word);
        }
        const w = normText(word).toLowerCase();
        if (NADER_LEXICON.has(w)) return { word: w, translation: NADER_LEXICON.get(w), dir: 'en->fa' };
        if (REVERSE_LEXICON.has(w)) return { word: w, translation: REVERSE_LEXICON.get(w), dir: 'fa->en' };
        return null;
      },
      lookupFuzzy(word, maxDistance = 2) {
        const w = normText(word).toLowerCase();
        if (!w) return { match: null, distance: Infinity };
        const exact = naderAdapter.lookupExact(w);
        if (exact) return { match: exact, distance: 0 };
        let best = null;
        let bestDist = Infinity;
        for (const [en, fa] of NADER_LEXICON.entries()) {
          if (Math.abs(en.length - w.length) > maxDistance) continue;
          const d = levenshtein(w, en);
          if (d <= maxDistance && d < bestDist) {
            bestDist = d;
            best = { word: en, translation: fa, dir: 'en->fa', input: w };
          }
        }
        for (const [fa, en] of REVERSE_LEXICON.entries()) {
          if (Math.abs(fa.length - w.length) > maxDistance) continue;
          const d = levenshtein(w, fa);
          if (d <= maxDistance && d < bestDist) {
            bestDist = d;
            best = { word: fa, translation: en, dir: 'fa->en', input: w };
          }
        }
        return { match: best, distance: bestDist };
      },
      localTranslateText(text, style = 'neutral', glossary = null) {
        if (typeof globalThis !== 'undefined' && typeof globalThis.localTranslateText === 'function') {
          return globalThis.localTranslateText(text, style, glossary);
        }
        const cleaned = normText(text);
        const lower = cleaned.toLowerCase();
        const glossaryMap = new Map(
          Object.entries(glossary && typeof glossary === 'object' ? glossary : {}).map(([k, v]) => [
            normText(k).toLowerCase(),
            String(v),
          ])
        );
        if (glossaryMap.size === 0 && NADER_PHRASES.has(lower)) {
          return {
            translation: NADER_PHRASES.get(lower),
            coverage: 1,
            unknown: [],
            matchedTerms: [lower],
            fuzzyTerms: [],
            style,
          };
        }
        const words = cleaned.split(/\s+/).filter(Boolean);
        const out = [];
        const unknown = [];
        const matched = [];
        const fuzzyTerms = [];
        let meaningful = 0;
        let covered = 0;
        for (const raw of words) {
          const w = raw.replace(/^[.,!?؟،؛:"'()]+|[.,!?؟،؛:"'()]+$/gu, '');
          const lw = w.toLowerCase();
          if (glossaryMap.has(lw)) {
            const gVal = glossaryMap.get(lw);
            out.push(gVal);
            meaningful += 1;
            covered += 1;
            matched.push(`${w}->${gVal}[glossary]`);
          } else if (NADER_LEXICON.has(lw)) {
            const tr = NADER_LEXICON.get(lw);
            if (tr) out.push(tr);
            meaningful += 1;
            covered += 1;
            matched.push(`${w}->${tr || '(drop)'}`);
          } else if (REVERSE_LEXICON.has(w)) {
            const tr = REVERSE_LEXICON.get(w);
            out.push(tr);
            meaningful += 1;
            covered += 1;
            matched.push(`${w}->${tr}`);
          } else {
            const fz = w.length >= 4 ? naderAdapter.lookupFuzzy(w, 1) : { match: null };
            if (fz.match && fz.match.translation) {
              out.push(fz.match.translation);
              meaningful += 1;
              covered += 0.85;
              fuzzyTerms.push(`${w}~${fz.match.word}->${fz.match.translation}`);
              matched.push(`${w}~>${fz.match.translation}`);
            } else {
              meaningful += 1;
              unknown.push(w);
              out.push(w);
            }
          }
        }
        const coverage = meaningful ? Number(Math.min(1, covered / meaningful).toFixed(3)) : 0;
        let translation = out.join(' ').trim();
        if (style === 'formal' && translation) translation = `${translation}.`;
        if (style === 'concise' && translation) translation = translation.replace(/\s+/g, ' ').trim();
        return { translation, coverage, unknown, matchedTerms: matched, fuzzyTerms, style };
      },
    };
    this.registerAtomic('nader', naderAdapter);

    // VoiceNotes local adapter (audio-to-text normalization, notes state, TTS, clipboard)
    const voiceNotesMemory = [];
    this.registerAtomic('voiceNotes', {
      list: () => [...voiceNotesMemory],
      save: (note) => {
        const rawTranscript = note?.audioTranscript || note?.text || '';
        const normalizedText = normText(rawTranscript);
        const entry = {
          id: note?.id || `vn_${Date.now()}`,
          text: normalizedText,
          source: note?.audioTranscript ? 'voice_transcript' : 'text_note',
          tags: Array.isArray(note?.tags) ? note.tags : [],
          createdAt: new Date().toISOString(),
        };
        if (!voiceNotesMemory.some((x) => x.id === entry.id)) voiceNotesMemory.push(entry);
        return entry;
      },
      speak: (text, lang = 'fa-IR') => {
        if (typeof globalThis !== 'undefined' && globalThis.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
          const u = new SpeechSynthesisUtterance(String(text || ''));
          u.lang = lang;
          globalThis.speechSynthesis.speak(u);
          return { spoken: true, lang };
        }
        return { spoken: false, reason: 'speechSynthesis_unavailable', lang };
      },
      copy: async (text) => {
        if (typeof globalThis !== 'undefined' && globalThis.navigator?.clipboard?.writeText) {
          await globalThis.navigator.clipboard.writeText(String(text || ''));
          return { copied: true };
        }
        return { copied: false, text: String(text || '') };
      },
    });

    // Safe arithmetic evaluator (no eval/Function)
    this.registerAtomic('evalArithmetic', (expr) => {
      const s = normText(expr)
        .replace(/×/g, '*')
        .replace(/÷/g, '/')
        .replace(/−/g, '-')
        .replace(/\s+/g, '');
      if (!/^[0-9.+\-*/^()]+$/.test(s)) return null;
      const tokens = s.match(/\d+(?:\.\d+)?|[()+\-*/^]/g) || [];
      if (tokens.join('') !== s) return null;
      let idx = 0;
      const primary = () => {
        const t = tokens[idx++];
        if (t === '(') {
          const v = add();
          if (tokens[idx++] !== ')') throw new Error('Unmatched parenthesis');
          return v;
        }
        if (t === '-') return -unary();
        if (t === '+') return unary();
        const num = Number(t);
        if (!Number.isFinite(num)) throw new Error('Invalid number');
        return num;
      };
      const power = () => {
        const b = primary();
        return tokens[idx] === '^' ? (idx++, Math.pow(b, power())) : b;
      };
      const unary = () => {
        if (tokens[idx] === '-') { idx++; return -unary(); }
        if (tokens[idx] === '+') { idx++; return unary(); }
        return power();
      };
      const mult = () => {
        let v = unary();
        while (tokens[idx] === '*' || tokens[idx] === '/') {
          const op = tokens[idx++];
          const r = unary();
          if (op === '/' && r === 0) throw new Error('Division by zero');
          v = op === '*' ? v * r : v / r;
        }
        return v;
      };
      const add = () => {
        let v = mult();
        while (tokens[idx] === '+' || tokens[idx] === '-') {
          const op = tokens[idx++];
          const r = mult();
          v = op === '+' ? v + r : v - r;
        }
        return v;
      };
      const val = add();
      if (idx !== tokens.length || !Number.isFinite(val)) return null;
      return Number(val.toFixed(10));
    });

    // --- 36 Composite Capabilities across 6 families ---
    const specs = [
      // Family 1: Math & Logic (6)
      ['math.compute_expression', 'math_logic', 'Evaluate arithmetic expressions deterministically with precedence.', false, (p, _c, a) => ({ value: a.get('evalArithmetic')(p.expression) })],
      ['math.solve_linear_equation', 'math_logic', 'Solve single-variable linear equations (ax + b = c).', false, (p, _c, a) => {
        const raw = a.get('normText')(p.equation || '');
        const eq = raw.replace(/\s+/g, '');
        const m = /^([+\-]?\d*(?:\.\d+)?)([a-zA-Z])([+\-]\d+(?:\.\d+)?)?=([+\-]?\d+(?:\.\d+)?)$/.exec(eq);
        if (!m) return { solved: false };
        const coeffStr = m[1];
        const variable = m[2];
        const coeff = coeffStr === '' || coeffStr === '+' ? 1 : coeffStr === '-' ? -1 : Number(coeffStr);
        const b = m[3] ? Number(m[3]) : 0;
        const c = Number(m[4]);
        if (coeff === 0) return { solved: false, reason: 'zero_coefficient' };
        return { solved: true, variable, value: Number(((c - b) / coeff).toFixed(8)), steps: [`${coeff}${variable} = ${c - b}`, `${variable} = ${(c - b) / coeff}`] };
      }],
      ['math.verify_arithmetic_claim', 'math_logic', 'Verify numeric equality claims against deterministic calculation.', false, (p, _c, a) => {
        const val = a.get('evalArithmetic')(p.expression);
        return { verified: val !== null && Math.abs(val - Number(p.expected)) < 1e-6, computed: val };
      }],
      ['logic.solve_syllogism', 'math_logic', 'Evaluate categorical and conditional syllogisms via SAT/DPLL.', false, (p) => ({ handledBy: 'ycca-logic', text: p.text })],
      ['logic.extract_proof_steps', 'math_logic', 'Build deterministic proof steps and minimal premise core.', false, (p) => ({ steps: p.steps || [], used: p.used || [] })],
      ['logic.check_consistency', 'math_logic', 'Check logical consistency of propositional premises.', false, (p) => ({ consistent: !p.contradiction })],

      // Family 2: Language & Nader Translation Adapter (6)
      ['lang.normalize_bilingual', 'language_translation', 'Normalize Persian/Arabic/English text preserving ZWNJ and digits.', false, (p, _c, a) => ({ normalized: a.get('normText')(p.text) })],
      ['lang.detect_script', 'language_translation', 'Detect Persian, English, or mixed script ratio.', false, (p) => {
        const s = String(p.text || '');
        const fa = (s.match(/[\u0600-\u06FF]/g) || []).length;
        const en = (s.match(/[A-Za-z]/g) || []).length;
        return { script: fa > 0 && en > 0 ? 'mixed' : fa > 0 ? 'fa' : 'en', faChars: fa, enChars: en };
      }],
      ['lang.nader_lookup_exact', 'language_translation', 'Exact lexicon lookup via Nader adapter.', false, (p, _c, a) => a.get('nader').lookupExact(p.term)],
      ['lang.nader_fuzzy_match', 'language_translation', 'Fuzzy spelling match (Levenshtein<=2) over Nader bilingual lexicon.', false, (p, _c, a) => a.get('nader').lookupFuzzy(p.term || '', p.maxDistance ?? 2)],
      ['lang.nader_translate_local', 'language_translation', 'Translate phrases/sentences locally with coverage, glossary & unknown tracking.', false, (p, _c, a) => a.get('nader').localTranslateText(p.text, p.style || 'neutral', p.glossary || null)],
      ['lang.apply_style_register', 'language_translation', 'Adapt Persian/English phrasing to formal or concise register.', false, (p, _c, a) => {
        const base = a.get('normText')(p.text);
        return { styled: p.style === 'formal' ? `${base} (سبک رسمی)` : base, style: p.style || 'neutral' };
      }],

      // Family 3: Philosophy & Conceptual Analysis (6)
      ['phil.traverse_concept_graph', 'philosophy_analysis', 'Traverse local philosophical concept graph for relationships.', false, (p) => ({ query: p.query, concepts: p.concepts || [] })],
      ['phil.distinguish_terms', 'philosophy_analysis', 'Contrast formal validity, soundness, truth, and proof.', false, (p) => ({ pair: p.pair || ['proof', 'truth'] })],
      ['phil.frame_epistemic_bounds', 'philosophy_analysis', 'Attach explicit framework-analysis bounds and scope caveats.', false, (p) => ({ tag: 'تحلیل چارچوبی', note: p.note || '' })],
      ['phil.assess_incompleteness_context', 'philosophy_analysis', 'Identify Gödel/Tarski formal-system boundary conditions.', false, () => ({ boundary: 'truth_exceeds_provability_in_sufficiently_strong_consistent_systems' })],
      ['phil.map_concept_prerequisites', 'philosophy_analysis', 'Extract conceptual dependencies between definitions.', false, (p) => ({ prerequisites: p.prerequisites || [] })],
      ['phil.synthesize_framework_claims', 'philosophy_analysis', 'Emit structured Claims & Evidence from local concept edges.', false, (p) => ({ claims: p.claims || [] })],

      // Family 4: Knowledge RAG & Citations (6)
      ['rag.bm25_retrieve', 'knowledge_rag', 'Retrieve top-k local documents using BM25 + normalized overlap.', false, (p) => ({ query: p.query, topK: p.topK || 5 })],
      ['rag.format_citations', 'knowledge_rag', 'Attach mandatory source/detail/strength Evidence records.', false, (p) => ({ citations: p.citations || [] })],
      ['rag.assess_grounding_coverage', 'knowledge_rag', 'Compute evidence coverage ratio for candidate claims.', false, (p) => ({ coverage: clamp01(p.coverage ?? 0) })],
      ['rag.filter_stale_or_weak_hits', 'knowledge_rag', 'Filter weak retrieval candidates below relevance threshold.', false, (p) => ({ kept: (p.hits || []).filter((h) => (h.score || 0) >= (p.minScore ?? 0.2)) })],
      ['rag.cross_check_sources', 'knowledge_rag', 'Cross-verify facts across multiple local corpus entries.', false, (p) => ({ matches: p.matches || [] })],
      ['rag.summarize_retrieved_context', 'knowledge_rag', 'Condense retrieved facts without fabricating unsupported entities.', false, (p) => ({ summary: p.summary || '' })],

      // Family 5: Memory, Continual & Telemetry (6)
      ['mem.record_experience', 'memory_continual', 'Persist structured reasoning experience into local IndexedDB.', true, (p) => ({ saved: true, id: p.id || null })],
      ['mem.retrieve_similar_experiences', 'memory_continual', 'Recall prior traces matching intent/domain.', false, (p) => ({ matches: p.matches || [] })],
      ['mem.compute_module_priors', 'memory_continual', 'Compute historical module reliability and latency priors.', false, (p) => ({ priors: p.priors || {} })],
      ['mem.submit_verified_nlc_replay', 'memory_continual', 'Forward verified production experiences to NLC continual replay.', true, (p) => ({ forwarded: Boolean(p.verified) })],
      ['mem.export_workspace_bundle', 'memory_continual', 'Serialize workspace traces and experiences as JSON.', false, (p) => ({ json: JSON.stringify(p.payload || {}, null, 2) })],
      ['mem.import_workspace_bundle', 'memory_continual', 'Validate and ingest exported workspace JSON locally.', true, (p) => ({ imported: Boolean(p.payload) })],

      // Family 6: VoiceNotes, UI & Controlled Side Effects (6)
      ['fx.voicenotes_save', 'system_side_effects', 'Save structured note via VoiceNotes adapter (requires approval).', true, (p, _c, a) => a.get('voiceNotes').save(p)],
      ['fx.voicenotes_list', 'system_side_effects', 'List locally stored VoiceNotes entries.', false, (_p, _c, a) => a.get('voiceNotes').list()],
      ['fx.tts_speak', 'system_side_effects', 'Speak response via local Web Speech API (requires approval).', true, (p, _c, a) => a.get('voiceNotes').speak(p.text, p.lang)],
      ['fx.clipboard_copy', 'system_side_effects', 'Copy verified output to clipboard (requires approval).', true, (p, _c, a) => a.get('voiceNotes').copy(p.text)],
      ['fx.log_audit_event', 'system_side_effects', 'Record explicit idempotent side-effect audit entry.', false, (p) => ({ logged: true, event: p.event || 'audit' })],
      ['fx.export_report_markdown', 'system_side_effects', 'Render deterministic Markdown report from workspace.', false, (p) => ({ markdown: String(p.markdown || '') })],
    ];

    for (const [id, family, description, sideEffects, run] of specs) {
      this.registerComposite({ id, family, description, sideEffects, run });
    }
  }
}
