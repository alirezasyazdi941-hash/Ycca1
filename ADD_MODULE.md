# افزودن ماژول جدید به معماری شناختی YCCA (`ADD_MODULE.md`)

این سند راهنمای فنی افزودن ماژول‌های تخصصی جدید، قرارداد فضای کاری مشترک (`CognitiveWorkspace`)، رجیستری مرکزی (`ModuleRegistry`)، روتر `APCA`، ناظر فراشناختی (`MetacognitiveSupervisor`) و لایهٔ حافظه (`CognitiveMemoryStore`) در نسخهٔ ارتقایافتهٔ YCCA-APCA است.

---

## ۱) محدودیت‌های علمی و دامنهٔ اعتبار مدل ۵۰M

- مدل زبانی **NLC Hybrid-Plus (~۵۰M پارامتر در پریست XL)** یک «هستهٔ زبانی کوچک و کنترلر محلی» است، **نه یک AGI** و نه مدعی درک عمومی یا آگاهی.
- این معماری هوش مؤثر را از ترکیب زیر می‌سازد:
  `مدل کوچک NLC × حافظه و ابزارهای قطعی × مسیریابی APCA × اعتبارسنجی نمادین × حلقهٔ کنترل`
- در دامنه‌های پوشش‌داده‌شده (محاسبات و منطق صوری `ycca-logic.js`، ترجمهٔ واژگانی نادر، گراف مفاهیم فلسفی با برچسب **«تحلیل چارچوبی»**، و بازیابی محلی `BM25` با ارجاع اجباری)، خروجی‌ها قابل‌ممیزی و نزدیک به سیستم‌های بزرگ هستند.
- در کمبود شواهد یا ابهام بالا، ناظر فراشناختی خروجی را به‌صورت صریح به `clarification` یا `abstain` هدایت می‌کند.

---

## ۲) قرارداد استاندارد ماژول (Manifest + Output)

هر ماژول باید دو چیز صادر کند: `manifest` و `handler(input, context, capabilities)`.

### نمونهٔ کامل یک ماژول محلی آمادهٔ نصب در `void.html`

```js
export const manifest = {
  id: 'science.units',
  version: '1.0.0',
  domain: ['science', 'physics'],
  capabilities: ['science.convert_units'],
  description: 'تبدیل واحدهای علمی به‌صورت قطعی و بدون نیاز به اینترنت.',
  input_schema: {
    type: 'object',
    required: ['query'],
    properties: {
      query: { type: 'string' },
      lang: { type: 'string' },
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
  sideEffects: false,
  permissions: ['compute'],
  fallback: ['knowledge.rag'],
  enabled: true,
  tests: ['100 C to K'],
  examples: ['100 C to K', 'تبدیل دما'],
};

export async function handler(input, _context, capabilities) {
  const norm = (await capabilities.invoke('lang.normalize_bilingual', { text: input.query })).normalized;
  const evId = 'science.units:ev:kelvin';
  return {
    claims: [
      {
        id: 'science.units:cl:1',
        module: 'science.units',
        text: `فرمول تبدیل سلسیوس به کلوین برای «${norm}»: K = C + 273.15`,
        textEn: `Celsius to Kelvin conversion for "${norm}": K = C + 273.15`,
        confidence: 0.95,
        evidence: [evId],
      },
    ],
    evidence: [
      {
        id: evId,
        source: 'SI-definition-kelvin',
        detail: 'Exact SI offset 273.15 K',
        strength: 0.95,
      },
    ],
    conflicts: [],
    confidence: 0.95,
    meta: { deterministic: true },
  };
}
```

> **نکتهٔ امنیتی**: ماژول‌های محلی نصب‌شده از طریق رابط VOID (`void.html`) به‌صورت کاملاً آفلاین و از طریق `Blob URL` بررسی می‌شوند و هرگونه ارجاع به آدرس بیرونی (`http://`, `https://`, `wss://`, `XMLHttpRequest`) رد می‌شود.

---

## ۳) معماری لایه‌ها

1. **رجیستری و توانمندی‌های مرکب (`ycca-registry.js`)**:
   - ابزارهای اتمی (نرمال‌سازی، جستجوی واژگانی، حل‌گر حسابی، آداپترهای نادر و VoiceNotes) پشت **۳۶ توانمندی مرکب** پنهان شده‌اند تا روتر با صدها ابزار خام اشباع نشود.
   - هر فراخوانی شامل `try/catch`، `timeoutMs`، اعتبارسنجی ورودی/خروجی، `fallback[]` و ثبت آمار موفقیت/خطا است.
2. **روتر APCA و Tool RAG (`ycca-apca-router.js`)**:
   - با ترکیب BM25، تطابق دامنه و (در صورت موجود بودن `window.YCCA_NLC`) بردار معنایی NLC، کوتاه‌لیست ۵ تا ۱۵ ماژول می‌سازد.
   - ۱۶ ویژگی استاندارد APCA (`SCHEMA.md`) را استخراج کرده و یکی از ۶ استراتژی (`direct_answer`, `knowledge_retrieval`, `tool_calculation`, `independent_verification`, `clarification`, `abstention`) و یک **Plan DSL** قطعی می‌سازد.
3. **اجراکننده و ناظر فراشناختی (`ycca-executor.js`)**:
   - مراحل Plan را با بودجهٔ `maxSteps` / `maxLatencyMs`، اجرای موازی بر پایهٔ `parallelGroup`، `retry` و کنترل صریح `sideEffects` اجرا می‌کند.
   - ناظر ترکیبی پس از تشخیص تعارض‌ها و بررسی پوشش شواهد و کالیبراسیون NLC، یکی از احکام `accept | independent_verification | clarification | abstain` را صادر می‌کند.
4. **فضای کاری مشترک (`ycca-workspace.js`)**:
   - تختهٔ سیاه ساخت‌یافته (`taskId`, `goal`, `intent`, `claims[]`, `evidence[]`, `conflicts[]`, `toolTraces[]`, `budget`, `status`) که سنتز نهایی فقط بر پایهٔ ادعاها و شواهد ثبت‌شده در آن ساخته می‌شود.
5. **حافظه و ایزوله‌سازی Worker (`ycca-cog-memory.js`، `ycca-cog-worker.js`)**:
   - ذخیره‌سازی محلی در `ycca-cog-memory-db` (IndexedDB) + قلاب سبک به `NLC.continual` برای تجربه‌های تأییدشده بدون تحمیل آموزش سنگین.
   - اجرای غیرمسدودکنندهٔ خط لوله در Web Worker اختصاصی (`ycca-cog-worker.js`).

---

## ۴) راهنمای مهاجرت بدون شکستن قابلیت‌های موجود

- تمام فایل‌های پیشین (`index.html`, `nlc.html`, `bridge.js`, `widget.js`, `ycca-logic.js`, `nlc-*.js`, `tests.html`) بدون تغییر در APIهای صادراتی یا چیدمان flat دست‌نخورده حفظ شده‌اند.
- رابط جدید **VOID / Obsidian Ice** از مسیر `./void.html` در دسترس است و لینک آن به‌صورت افزایشی به `index.html` و `nlc.html` اضافه شده است.
- تست‌های جدید در `ycca-cog-tests.mjs` به `run-tests.mjs` و `nlc-tests.js` متصل شده‌اند تا اجرای `npm test` هم خط لولهٔ قبلی NLC و هم ۱۰ معیار پذیرش معماری شناختی جدید را هم‌زمان تأیید کند.
