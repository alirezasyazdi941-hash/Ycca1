# راهنمای افزودن ماژول شناختی محلی (YCCA Cognitive Architecture · Stages 1–17)

این سامانه از ۷ ماژول تخصصی داخلی (`math.logic`, `language.translation`, `philosophy.analysis`, `knowledge.rag`, `science.physics`, `astronomy.aerospace`, `engineering.coding`)، آداپتور قشر زبانی NLC 50M (`nlc-cog-adapter.js`)، موتور RAG محلی (`ycca-cog-rag.js`) و ۳۶ توانمندی مرکب پشتیبانی می‌کند.

## ۱. قرارداد خروجی استاندارد ماژول

هر ماژول باید یک `manifest` استاندارد و یک `handler(input, context, compositeCatalog)` صادر کند:

```js
export const manifest = {
  id: 'my.domain.module',
  version: '1.0.0',
  domain: ['my_domain'],
  capabilities: ['rag.bm25_retrieve'],
  description: 'Offline local analyzer for my_domain',
  input_schema: {
    type: 'object',
    required: ['query'],
    properties: { query: { type: 'string' } },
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
  sideEffects: false,
  permissions: ['compute'],
  fallback: ['knowledge.rag'],
  enabled: true,
  tests: ['نمونه ورودی'],
  examples: ['نمونه ورودی'],
};

export async function handler(input, context, capabilities) {
  return {
    claims: [
      {
        id: 'my.domain.module:cl:1',
        module: 'my.domain.module',
        text: 'نتیجهٔ بررسی محلی',
        confidence: 0.9,
        evidence: ['my.domain.module:ev:1'],
      },
    ],
    evidence: [
      {
        id: 'my.domain.module:ev:1',
        source: 'local-source',
        detail: 'جزئیات شاهد',
        strength: 0.9,
      },
    ],
    conflicts: [],
    confidence: 0.9,
  };
}
```

## ۲. نصب آفلاین در VOID یا کد
- در `void.html` فایل `.js/.mjs` ماژول را در بخش **Install Local JS Module (Offline)** انتخاب کنید تا بدون شبکه روی رجیستری و Web Worker نصب شود.
- همچنین می‌توانید فایل‌های دانش محلی (`.json`, `.jsonl`, `.csv`, `.md`, `.txt`) را در بخش **Ingest Local Corpus (RAG)** بارگذاری کنید (با فیلتر خودکار ضدنشت `val`/`test`/`ood`).
- برای اتصال مدل ۵۰M آموزش‌دیده در `nlc.html` به فضای کاری، دکمهٔ **اتصال NLC** در هدر `void.html` را بزنید.

## ۳. دسترسی به قشر Embedding و دیکشنری نادر
- هر ماژول از طریق `context.embeddingCortex` به متدهای `embed(text)`, `embedBatch(texts)`, `search(query, opts)`, `health()`, و `measureShift(query)` دسترسی آفلاین دارد.
- فیلد `sideEffects` در `manifest` می‌تواند `boolean` (`false`/`true`) یا آرایهٔ رشته‌ای باشد (`[]` یعنی بدون اثر جانبی).
- ماژول `language.translation` از طریق `ycca-mod-nader-lexicon.js` با نسخهٔ `1.2.0` و ذخیره‌ساز `obsidian-ice-rare` اجرا می‌شود و دارای صفحهٔ مستقل `Nader.html` بدون هیچ درخواست شبکه‌ای است.

## ۴. ابزارهای قطعی دامنه‌محور (`ycca-mod-*.js` و الگوی `build<Domain>Module()`)
تمام ابزارهای محاسباتی و استنتاجی جدید از خروجی استاندارد زیر پیروی می‌کنند:
- `claims`: `[{ id, text, value, confidence, module, capability, evidence }]` (هیچ `claim` بدون شاهد معتبر پذیرفته نمی‌شود)
- `evidence`: `[{ ref: "ev:<domain>:<capability>:<id>", source, quote, score }]`
- `conflicts`: `[{ id, type, between, confidence }]` (در ورودی نامعتبر پر می‌شود و `claims=[]` و `confidence=0`)
- `meta`: دارای `steps` (آرایهٔ گام‌های قطعی) و `verifier` در مجموعهٔ `{"accept", "reject", "partial"}`

ماژول‌های ثبت‌شده:
1. `ycca-mod-math.js` (`math.engine`): `math.ast_eval`, `math.solve_linear`, `math.solve_quadratic`, `math.unit_convert`
2. `ycca-mod-chemistry.js` (`science.chemistry`): `chem.periodic_lookup`, `chem.molar_mass`, `chem.balance_equation`
3. `ycca-mod-physics.js` (`science.physics`): `phys.dim_check`, `phys.constant_lookup`, `phys.unit_convert`
4. `ycca-mod-logic.js` (`logic.engine`): `logic.truth_table`, `logic.natural_deduce`, `logic.dpll`
5. `ycca-mod-literature.js` (`literature.persian`): `lit.aruz_analyze`, `lit.rhyme_detect`, `lit.rhetoric_detect`
6. `ycca-mod-philosophy.js` (`philosophy.argument`): `phil.fallacy_detect`, `phil.arg_structure`
7. `ycca-mod-verify.js` (`verification.verifier`): `verify.response`

