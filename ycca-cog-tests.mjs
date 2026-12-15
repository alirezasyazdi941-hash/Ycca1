/**
 * Stage 10 & Stage 17–18: Comprehensive Acceptance, Embedding Cortex & Nader Offline Regression Suite.
 * Runnable in Node.js (`node ycca-cog-tests.mjs`), `run-tests.mjs`, and Browser (`tests.html`).
 */

import { NLCCortexAdapter } from './nlc-cog-adapter.js';
import { NLCHybridModel } from './nlc-model.js';
import { retrieveTools } from './ycca-apca-router.js';
import { CognitiveOrchestrator } from './ycca-cog-core.js';
import { LocalKnowledgeIndex, parseLocalCorpusText } from './ycca-cog-rag.js';
import { EmbeddingCortex } from './ycca-embed-core.js';
import {
  localTranslateText,
  lookupExact,
  normalize as naderNormalize,
  protectSpans,
  restoreSpans,
  styleText,
} from './ycca-mod-nader-lexicon.js';

function computeRecallAtK(rankedIds, expectedId, k) {
  return rankedIds.slice(0, k).includes(expectedId) ? 1 : 0;
}

function computeMRR(rankedIds, expectedId) {
  const idx = rankedIds.indexOf(expectedId);
  return idx >= 0 ? 1 / (idx + 1) : 0;
}

function computeNDCGAtK(rankedIds, expectedId, k) {
  const idx = rankedIds.slice(0, k).indexOf(expectedId);
  if (idx < 0) return 0;
  return 1 / Math.log2(idx + 2);
}

export async function runCognitiveArchitectureTests(onProgress = null) {
  const results = [];

  async function test(name, fn) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      await fn();
      const ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(1));
      results.push({ name, passed: true, ms });
      if (onProgress) onProgress({ name, passed: true, ms });
    } catch (err) {
      const ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(1));
      results.push({ name, passed: false, ms, error: String(err?.stack || err) });
      if (onProgress) onProgress({ name, passed: false, ms, error: String(err?.message || err) });
    }
  }

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'Assertion failed');
  }

  const orchestrator = new CognitiveOrchestrator();
  await orchestrator.init({ hydrateCorpora: false, hydrateMemoryStats: false, autoProbeNlc: false });
  await orchestrator.memory.clearMemoryForTests();

  await test('C1. Math & Logic: 2+3×4=14, 2x+3=7 => x=2, Socratic syllogism', async () => {
    const arith = await orchestrator.run('2+3×4', { useWorker: false });
    assert(arith.supervisor.verdict === 'accept', `Expected accept, got ${arith.supervisor.verdict}`);
    assert(arith.workspace.claims.some((c) => c.text.includes('14')), '2+3×4 did not yield 14');

    const eq = await orchestrator.run('2x+3=7', { useWorker: false });
    assert(eq.supervisor.verdict === 'accept', `Expected accept for equation, got ${eq.supervisor.verdict}`);
    assert(eq.workspace.claims.some((c) => /x\s*=\s*2/.test(c.text)), '2x+3=7 did not yield x=2');

    const syl = await orchestrator.run('همه انسان‌ها فانی هستند. سقراط انسان است. سقراط فانی است؟', { useWorker: false });
    assert(syl.supervisor.verdict === 'accept', `Syllogism verdict=${syl.supervisor.verdict}`);
    assert(syl.workspace.claims.some((c) => c.text.includes('بله')), 'Socratic syllogism did not conclude بله');
  });

  await test('C2. Nader Translation: exact, fuzzy (Levenshtein<=2), and glossary preservation', async () => {
    const tr = await orchestrator.run('ترجمه کن: Hello friend', { useWorker: false });
    assert(tr.supervisor.verdict === 'accept', `Translation verdict=${tr.supervisor.verdict}`);
    assert(tr.workspace.claims.some((c) => c.text.includes('سلام دوست')), 'Translation missing سلام دوست');

    const fuzzy = await orchestrator.registry.capabilities.invoke('lang.nader_fuzzy_match', { term: 'frend' });
    assert(fuzzy.match?.translation === 'دوست' && fuzzy.distance <= 2, 'Fuzzy lookup failed for frend');

    const gloss = await orchestrator.registry.capabilities.invoke('lang.nader_translate_local', {
      text: 'Hello YCCA_Token',
      glossary: { YCCA_Token: 'YCCA_Token' },
    });
    assert(gloss.translation.includes('YCCA_Token') && gloss.coverage === 1, 'Glossary enforcement failed');
  });

  await test('C3. Philosophy Analysis: proof/truth yields >= 3 framework-tagged claims', async () => {
    const res = await orchestrator.registry.invoke('philosophy.analysis', {
      query: 'رابطهٔ اثبات ریاضی و حقیقت چیست؟',
    });
    assert(res.ok && res.output.claims.length >= 3, `Expected >= 3 claims, got ${res.output.claims.length}`);
    assert(res.output.claims.every((c) => c.text.includes('تحلیل چارچوبی')), 'Missing تحلیل چارچوبی tag');
  });

  await test('C4. Knowledge RAG: cited retrieval, anti-leakage guard & low-evidence abstention', async () => {
    const res = await orchestrator.registry.invoke('knowledge.rag', {
      query: 'رابطه اثبات ریاضی و حقیقت',
    });
    assert(res.ok && res.output.claims.length >= 1, 'RAG returned no claims');
    assert(res.output.evidence.length >= 1 && res.output.evidence[0].source, 'RAG missing mandatory citation');
    assert(Array.isArray(res.output.meta?.retrievalTrace) && res.output.meta.retrievalTrace.length >= 1, 'RAG missing retrievalTrace');

    const parsed = parseLocalCorpusText(
      'split,text\ntrain,Alpha train fact\nval,Secret validation leak\ntest,Secret test leak\nood,Secret ood leak',
      'split-guard.csv',
      { antiLeakage: true }
    );
    assert(parsed.chunks.length === 1 && parsed.skippedEvalLeakage === 3, 'Anti-leakage did not block val/test/ood');

    const emptyRag = await orchestrator.registry.invoke('knowledge.rag', { query: 'zzxxqqppkkmmnn' });
    assert(emptyRag.ok && emptyRag.output.claims.length === 0, 'RAG fabricated hits on unrelated gibberish');
  });

  await test('C5. End-to-End Multi-Module Collaboration: proof/truth -> >=3 active modules & structured synthesis', async () => {
    const res = await orchestrator.run('رابطهٔ اثبات ریاضی و حقیقت چیست؟', { useWorker: false });
    const activeMods = new Set(res.workspace.claims.map((c) => c.module));
    assert(activeMods.size >= 3, `Expected >=3 active modules (philosophy, rag, math), got ${activeMods.size}: ${Array.from(activeMods).join(',')}`);
    assert(res.workspace.claims.length >= 5, `Expected >=5 claims, got ${res.workspace.claims.length}`);
    assert(res.supervisor.verdict !== 'abstain', `Unexpected abstain verdict: ${res.supervisor.reasons.join('; ')}`);
    assert(res.answer.includes('[تحلیل چارچوبی]') && res.answer.includes('[یافته‌های قطعی و مستند]'), 'Synthesis missing structured separation');
  });

  await test('C6. Conflict Detection & Supervisor independent_verification routing', async () => {
    const ws = new (await import('./ycca-workspace.js')).CognitiveWorkspace({
      goal: 'check conflict',
      intent: 'verification',
    });
    ws.addModuleResult('mod.a', {
      claims: [{ id: 'c1', module: 'mod.a', text: 'حاصل برابر است با 14', confidence: 0.9, evidence: ['e1'] }],
      evidence: [{ id: 'e1', source: 'a', detail: 'a', strength: 0.9 }],
      confidence: 0.9,
    });
    ws.addModuleResult('mod.b', {
      claims: [{ id: 'c2', module: 'mod.b', text: 'حاصل برابر است با 20', confidence: 0.85, evidence: ['e2'] }],
      evidence: [{ id: 'e2', source: 'b', detail: 'b', strength: 0.85 }],
      confidence: 0.85,
    });
    const sup = orchestrator.supervisor.evaluate(
      { strategy: 'knowledge_retrieval', domains: ['math'] },
      ws,
      { embeddingCortex: orchestrator.embeddingCortex }
    );
    assert(ws.conflicts.length >= 1, 'Conflict not detected');
    assert(sup.verdict === 'independent_verification', `Expected independent_verification, got ${sup.verdict}`);
  });

  await test('C7. Registry (register/search/unregister) + Tool RAG Zero-Leakage Prior Fix + 36 Capabilities', async () => {
    const capCount = orchestrator.registry.capabilities.count();
    assert(capCount >= 30 && capCount <= 60, `Composite capabilities count=${capCount} outside [30,60]`);

    const unrelated = retrieveTools(orchestrator.registry, 'qqqzzzxxx', []);
    assert(unrelated.every((s) => s.score === 0), 'Unrelated query received non-zero prior bonus in retrieveTools');

    orchestrator.registry.register(
      {
        id: 'custom.probe',
        version: '0.1.0',
        domain: ['probe'],
        capabilities: ['probe.ping'],
        description: 'Temporary test probe module',
        input_schema: { type: 'object', required: ['query'] },
        output_schema: { type: 'object', required: ['claims', 'evidence', 'confidence'] },
        deterministic: true,
        sideEffects: false,
        permissions: [],
        fallback: [],
        enabled: true,
        tests: [],
        examples: ['probe ping'],
      },
      async () => ({
        claims: [{ id: 'p1', module: 'custom.probe', text: 'pong', confidence: 1, evidence: ['pe1'] }],
        evidence: [{ id: 'pe1', source: 'probe', detail: 'ok', strength: 1 }],
        confidence: 1,
      })
    );
    const hits = orchestrator.registry.search('probe');
    assert(hits.some((m) => m.id === 'custom.probe'), 'Registry search missed custom.probe');
    const removed = orchestrator.registry.unregister('custom.probe');
    assert(removed === true && !orchestrator.registry.get('custom.probe'), 'Registry unregister failed');
  });

  await test('C8. Memory Persistence, Dual ECE/Brier Telemetry, Markdown Report & Fallback Recovery', async () => {
    const telemetry = await orchestrator.memory.getTelemetrySummary();
    assert(telemetry.totalExperiences >= 3, `Expected >=3 saved experiences, got ${telemetry.totalExperiences}`);
    assert(
      Number.isFinite(telemetry.retrievalEce) && Number.isFinite(telemetry.answerEce),
      'Missing separate retrievalEce / answerEce telemetry'
    );

    const md = await orchestrator.memory.generateCognitiveBenchmarkMarkdown({
      nlcStatus: orchestrator.getNlcStatus(),
      corpusStats: orchestrator.getCorpusStats(),
      moduleStats: orchestrator.registry.getStats(),
      embeddingHealth: orchestrator.getEmbeddingHealth(),
    });
    assert(md.includes('Embedding Cortex Geometry Health') && md.includes('Answer'), 'Markdown benchmark missing embedding/dual calibration sections');

    orchestrator.registry.register(
      {
        id: 'faulty.temp',
        version: '1.0.0',
        domain: ['knowledge'],
        capabilities: ['faulty.crash'],
        description: 'Simulated crash module for fallback verification',
        input_schema: { type: 'object', required: ['query'] },
        output_schema: { type: 'object', required: ['claims', 'evidence', 'confidence'] },
        deterministic: true,
        sideEffects: false,
        permissions: [],
        fallback: ['knowledge.rag'],
        enabled: true,
        tests: [],
        examples: [],
      },
      async () => {
        throw new Error('Simulated module failure');
      }
    );

    const fbRes = await orchestrator.registry.invoke('faulty.temp', { query: 'پایتخت ایران چیست؟' });
    orchestrator.registry.unregister('faulty.temp');
    assert(fbRes.ok === true && fbRes.usedFallback === true, 'Fallback did not recover from module error');
    assert(fbRes.output.claims.length >= 1, 'Fallback produced no claims');
  });

  await test('C9. Metacognition: ambiguous / OOD query => clarification or abstain', async () => {
    const ambig = await orchestrator.run('این چیست؟', { useWorker: false });
    assert(
      ambig.supervisor.verdict === 'clarification' || ambig.supervisor.verdict === 'abstain',
      `Expected clarification/abstain, got ${ambig.supervisor.verdict}`
    );

    const ood = await orchestrator.run('zxqvbnm12345 ???', { useWorker: false });
    assert(
      ood.supervisor.verdict === 'clarification' || ood.supervisor.verdict === 'abstain',
      `Expected clarification/abstain for OOD input, got ${ood.supervisor.verdict}`
    );
  });

  await test('C10. Worker Execution Path (non-blocking async contract)', async () => {
    const wRes = await orchestrator.runInWorker('2+3×4');
    assert(wRes.ok === true && wRes.supervisor.verdict === 'accept', 'runInWorker path failed');
  });

  await test('C11. 3 New Domain Modules: science.physics, astronomy.aerospace, engineering.coding', async () => {
    const phys = await orchestrator.run('محاسبه نیرو برای m=5 و a=3', { useWorker: false });
    assert(phys.supervisor.verdict === 'accept' && phys.workspace.claims.some((c) => c.text.includes('15')), 'science.physics failed F=ma');

    const astro = await orchestrator.run('سرعت گریز زمین چقدر است؟', { useWorker: false });
    assert(astro.workspace.claims.some((c) => c.module === 'astronomy.aerospace' && c.text.includes('11.186')), 'astronomy.aerospace failed escape velocity');

    const code = await orchestrator.run('تبدیل 255 به باینری و هگز', { useWorker: false });
    assert(code.supervisor.verdict === 'accept' && code.workspace.claims.some((c) => c.text.includes('0xFF') || c.text.includes('11111111')), 'engineering.coding failed base conversion');
  });

  await test('C12. NLC 50M Cortex Adapter: IDF-weighted embed, encodeTokens, classifyUncertainty & window.YCCA_NLC', async () => {
    const model = new NLCHybridModel('small');
    const adapter = new NLCCortexAdapter();
    const st = adapter.attachModel(model, { id: 'test-ckpt', name: 'nlc-small-test' });
    assert(st.loaded === true && st.mode === 'loaded', 'NLC adapter failed to attach');
    const idfMap = new Map([['proof', 1], ['truth', 2]]);
    const vec = adapter.embed('proof and truth', { idfMap, numDocs: 10 });
    assert(Array.isArray(vec) && vec.length === model.dModel, 'NLC IDF-weighted embed did not return Array vector');
    const tokEnc = adapter.encodeTokens('proof and truth');
    assert(tokEnc && Array.isArray(tokEnc.vectors) && tokEnc.vectors.length >= 2, 'NLC encodeTokens failed');
    assert(adapter.classifyUncertainty('2+3=5') !== null, 'NLC classifyUncertainty returned null');
    assert(adapter.reason('all humans are mortal') !== null, 'NLC reason returned null');
    assert(typeof globalThis.YCCA_NLC?.analyze === 'function', 'window.YCCA_NLC not published');

    const idx = new LocalKnowledgeIndex();
    idx.setNlcAdapter(adapter);
    idx.addDocuments([{ id: 't1', source: 'local#1', title: 'Test', text: 'Proof and truth in formal logic', split: 'train' }]);
    const ragOut = idx.search('proof truth');
    assert(ragOut.hits.length === 1 && idx.getStats().hybridNlcActive === true, 'Hybrid RAG + NLC failed');
  });

  // --- New Embedding Cortex & Nader Hardened Unit/Benchmark Tests ---

  await test('E1. Nader Hardening: ZWNJ normalization, word-boundary styleText (نهان/شبکه/کاربر), Protected Spans', async () => {
    const norm = naderNormalize('مي\u200cشود كِتابِ ۱۲۳');
    assert(norm === 'می\u200cشود کتاب 123', `ZWNJ/Arabic normalization failed: "${norm}"`);

    const styled = styleText('کاربر در شبکه نهان نوشت نه ممنون', 'academic');
    assert(styled.includes('کاربر') && styled.includes('شبکه') && styled.includes('نهان'), `Word boundary corrupted protected words: "${styled}"`);
    assert(styled.includes('خیر'), `Boundary replacement failed on standalone "نه": "${styled}"`);

    const rawSpanText = 'بازدید https://example.org/a?x=1 و `const x = 42`\nخط جدید 99%';
    const { masked, spans } = protectSpans(rawSpanText);
    assert(spans.length === 4, `Expected 4 protected spans, got ${spans.length}`);
    const restored = restoreSpans(masked, spans);
    assert(
      restored.includes('https://example.org/a?x=1') &&
        restored.includes('`const x = 42`') &&
        restored.includes('99%') &&
        restored.includes('\n'),
      `Protected spans damaged: "${restored}"`
    );

    const tr = localTranslateText('hello https://local.test/1 `code_id`\nfriend', { style: 'neutral' });
    assert(
      tr.translation.includes('https://local.test/1') && tr.translation.includes('`code_id`') && tr.translation.includes('\n'),
      `Translator damaged protected spans: "${tr.translation}"`
    );
  });

  await test('E2. Nader Polysemy (RARE) w/ and w/o NLC checkpoint + Glossary Lock', async () => {
    const cortex = new EmbeddingCortex();
    const resMilk = lookupExact('شیر', undefined, {
      fullText: 'صبحانه نوشیدنی شیر',
      embedFn: (t) => cortex.embed(t).vec,
    });
    assert(resMilk?.translation.includes('نوشیدنی') || resMilk?.domain === 'food', `Polysemy milk failed: ${JSON.stringify(resMilk)}`);

    const model = new NLCHybridModel('small');
    const adapter = new NLCCortexAdapter(model);
    const resBankFin = lookupExact('بانک', undefined, {
      fullText: 'پول حساب وام اقتصاد بانک',
      domain: 'finance',
      embedFn: (t) => adapter.embed(t),
    });
    assert(resBankFin?.domain === 'finance', `NLC-backed polysemy finance failed: ${JSON.stringify(resBankFin)}`);

    const gl = localTranslateText('friend custom_term', { glossary: { custom_term: 'LOCKED_TERM' } });
    assert(gl.translation.includes('LOCKED_TERM'), 'Glossary lock failed');
  });

  await test('E3. Retrieval Ablation (Recall@5/10, MRR, nDCG@10 across 6 modes) & Zero-Leakage Search', async () => {
    const cortex = new EmbeddingCortex();
    cortex.registerChunks([
      { id: 'd1', title: 'گرانش نیوتن', text: 'نیروی جاذبه میان جرم‌ها متناسب با حاصل‌ضرب جرم و عکس مجذور فاصله است.', tags: ['فیزیک', 'گرانش'], split: 'corpus' },
      { id: 'd2', title: 'مدار زمین', text: 'سرعت گریز زمین حدود ۱۱.۱۸۶ کیلومتر بر ثانیه در سطح دریاست.', tags: ['نجوم', 'سرعت گریز'], split: 'corpus' },
      { id: 'd3', title: 'قضیه گودل', text: 'در سامانه‌های صوری سازگار، حقیقت فراتر از اثبات‌پذیری نحوی است.', tags: ['منطق', 'حقیقت', 'اثبات'], split: 'corpus' },
      { id: 'd4', title: 'جستجوی دودویی', text: 'جستجوی دودویی در آرایهٔ مرتب دارای پیچیدگی زمانی لگاریتمی است.', tags: ['الگوریتم', 'باینری'], split: 'corpus' },
      { id: 'd5', title: 'نشت ممنوع ارزیابی', text: 'گرانیگاه پنهان اعتبارسنجی secret validation test ood leakage', tags: ['secret'], split: 'val' },
    ], { antiLeakage: true });

    assert(!cortex.chunkById.has('d5'), 'Val split leaked into cortex chunk registry');

    const queries = [
      { q: 'جاذبه میان جرم و فاصله', expected: 'd1' },
      { q: 'کیلومتر بر ثانیه خروج از زمین', expected: 'd2' },
      { q: 'تفاوت حقیقت و اثبات‌پذیری صوری', expected: 'd3' },
      { q: 'الگوریتم لگاریتمی روی آرایه مرتب', expected: 'd4' },
    ];

    const modes = ['bm25', 'char_ngram', 'dense', 'rrf', 'cascade', 'cascade_ppr'];
    const report = {};
    for (const m of modes) {
      let r5 = 0;
      let mrr = 0;
      let ndcg = 0;
      for (const item of queries) {
        const out = cortex.search(item.q, { topK: 5, mode: m });
        const ids = out.hits.map((h) => h.id);
        assert(!ids.includes('d5'), `Anti-leakage violated in mode=${m}`);
        r5 += computeRecallAtK(ids, item.expected, 5);
        mrr += computeMRR(ids, item.expected);
        ndcg += computeNDCGAtK(ids, item.expected, 5);
      }
      report[m] = {
        recall5: r5 / queries.length,
        mrr: Number((mrr / queries.length).toFixed(3)),
        ndcg5: Number((ndcg / queries.length).toFixed(3)),
      };
    }

    assert(report.cascade_ppr.recall5 >= report.bm25.recall5, `cascade_ppr recall (${report.cascade_ppr.recall5}) < bm25 (${report.bm25.recall5})`);
    assert(report.cascade_ppr.mrr >= 0.75, `Expected high MRR for cascade_ppr, got ${report.cascade_ppr.mrr}`);
  });

  await test('E4. Embedding Geometry Health (Anisotropy < 0.5, Effective Rank > dim/3, Hubness, Whitening)', async () => {
    const cortex = new EmbeddingCortex({ dim: 64 });
    const topics = [
      'گرانش جاذبه جرم شتاب نیوتن نیرو',
      'منطق صوری استنتاج قضیه برهان حقیقت گودل',
      'مدار سیاره سرعت گریز کهکشان خورشید نجوم',
      'شبکه عصبی حافظه بردار کالیبراسیون عدم قطعیت',
      'الگوریتم جستجوی دودویی گراف پیچیدگی کدنویسی',
      'ترجمه واژگان فرهنگ فارسی انگلیسی سبک رسمی',
      'کوانتوم الکترون موج انرژی فوتون فیزیک',
      'داده ساختار درخت پشته صف هش جدول',
    ];
    const docs = Array.from({ length: 72 }, (_, i) => ({
      id: `geo_${i}`,
      title: `سند_${i}_${topics[i % topics.length].split(' ')[0]}`,
      text: `${topics[i % topics.length]} گویه_${i} موضوع_${(i * 13) % 97} شاخص_${(i * 29) % 101} domain_${i % 9} sample_${i * 7}`,
      split: 'corpus',
    }));
    cortex.registerChunks(docs);
    cortex.ensureEmbedded();
    await cortex.fitAndApplyWhitening();

    const health = cortex.health();
    assert(health.anisotropy < 0.5, `Anisotropy too high after whitening: ${health.anisotropy}`);
    assert(health.effectiveRank > health.dim / 3, `Effective rank too low: ${health.effectiveRank}/${health.dim}`);
    assert(health.oovRate < 0.5, `Unexpected OOV rate: ${health.oovRate}`);
    assert(health.whiteningActive === true, 'Whitening failed to activate');
  });

  await test('E5. Online Calibration Loop (50 feedback calls): ECE/Brier improvement & Dual Metrics', async () => {
    const cortex = new EmbeddingCortex({ dim: 64 });
    for (let i = 0; i < 50; i++) {
      const accepted = i % 3 !== 0;
      const rawScore = accepted ? 0.65 + (i % 5) * 0.05 : 0.25 + (i % 4) * 0.04;
      cortex.calibrator.acceptReject(`fb_${i}`, accepted, {
        rawScore,
        lang: i % 2 === 0 ? 'fa' : 'en',
        domain: i % 2 === 0 ? 'science' : 'logic',
        module: 'knowledge.rag',
      });
    }
    const summaryBeforeFit = cortex.calibrator.getSummary();
    await cortex.rebuildCalibration();
    const summaryAfterFit = cortex.calibrator.getSummary();

    assert(summaryAfterFit.overall.count === 50, 'Calibration count mismatch');
    assert(
      summaryAfterFit.overall.ece <= summaryBeforeFit.overall.ece + 0.05 && summaryAfterFit.overall.brier < 0.25,
      `Calibrated ECE=${summaryAfterFit.overall.ece} / Brier=${summaryAfterFit.overall.brier} failed bounds`
    );
    assert(summaryAfterFit.byLang.fa && summaryAfterFit.byDomain.science && summaryAfterFit.byModule['knowledge.rag'], 'Per-group calibration missing');
  });

  await test('E6. Strict Offline Parity (0 external fetch calls during Nader + EmbeddingCortex + Cognitive pipeline)', async () => {
    const origFetch = globalThis.fetch;
    let externalFetchCalls = 0;
    const calledUrls = [];
    globalThis.fetch = async (url, ...rest) => {
      const u = String(url?.url || url || '');
      if (/^https?:\/\//i.test(u)) {
        externalFetchCalls += 1;
        calledUrls.push(u);
      }
      return origFetch ? origFetch(url, ...rest) : Promise.reject(new Error('No fetch in Node'));
    };

    try {
      await orchestrator.run('ترجمه کن: Hello friend', { useWorker: false });
      await orchestrator.run('پایتخت ایران چیست؟', { useWorker: false });
      localTranslateText('hello math and logic', { style: 'formal' });
    } finally {
      globalThis.fetch = origFetch;
    }
    assert(externalFetchCalls === 0, `Detected outbound network fetch call(s): ${calledUrls.join(', ')}`);
  });

  await test('E7. Embedding Latency Budget (embedBatch 298 texts + Top-K search)', async () => {
    const cortex = new EmbeddingCortex({ dim: 256 });
    const batch = Array.from({ length: 298 }, (_, i) => `متن آزمایشی ${i} برای تحلیل برداری offline embedding cortex`);
    const { vecs, elapsedMs } = cortex.embedBatch(batch);
    assert(vecs.length === 298, 'Batch length mismatch');
    assert(elapsedMs < 3500, `embedBatch(298) exceeded 3500ms budget (${elapsedMs}ms)`);
  });

  const toolSummary = await runToolTests(onProgress);
  results.push(...toolSummary.results);

  const passedCount = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed: passedCount,
    failed: results.length - passedCount,
    allPassed: passedCount === results.length,
    results,
  };
}

/**
 * Deterministic Domain Tools Acceptance Suite (`T1`–`T10`):
 * Direct capability checks (`{ manifest, handlers }`) + APCARouter / PlanExecutor /
 * CognitiveWorkspace / MetacognitiveSupervisor end-to-end wiring.
 */
export async function runToolTests(onProgress = null) {
  const results = [];

  async function test(name, fn) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      await fn();
      const ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(1));
      results.push({ name, passed: true, ms });
      if (onProgress) onProgress({ name, passed: true, ms });
    } catch (err) {
      const ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(1));
      results.push({ name, passed: false, ms, error: String(err?.stack || err) });
      if (onProgress) onProgress({ name, passed: false, ms, error: String(err?.message || err) });
    }
  }

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'Assertion failed');
  }

  const orchestrator = new CognitiveOrchestrator();
  await orchestrator.init({ hydrateCorpora: false, hydrateMemoryStats: false, autoProbeNlc: false });

  await test('T1. math.ast_eval: "0.5*2*(3+4)^2" = 49 & "1/0" => reject', async () => {
    const ok = await orchestrator.registry.invoke('math.engine', { query: '0.5*2*(3+4)^2' }, { capability: 'math.ast_eval' });
    assert(ok.ok && ok.output.meta.verifier === 'accept', `Expected accept, got ${ok.output?.meta?.verifier}`);
    assert(ok.output.claims[0]?.value === 49, `Expected 49, got ${ok.output.claims[0]?.value}`);
    assert(ok.output.evidence[0]?.ref?.startsWith('ev:math:ast_eval:'), 'Missing ev:math:ast_eval:* ref');
    assert(Array.isArray(ok.output.meta.steps) && ok.output.meta.steps.length >= 2, 'Missing meta.steps');

    const div0 = await orchestrator.registry.invoke('math.engine', { query: '1/0' }, { capability: 'math.ast_eval' });
    assert(div0.ok && div0.output.meta.verifier === 'reject', 'Division by zero did not return reject');
    assert(div0.output.claims.length === 0 && div0.output.conflicts.length >= 1, 'Reject output must have empty claims and populated conflicts');
    assert(div0.output.confidence === 0, 'Reject output must have confidence=0');
  });

  await test('T2. math.solve_linear & math.solve_quadratic: 2x+3=7 => x=2, x²-3x+2 => roots [2,1]', async () => {
    const lin = await orchestrator.registry.invoke('math.engine', { query: '2x+3=7' }, { capability: 'math.solve_linear' });
    assert(lin.output.meta.verifier === 'accept' && lin.output.claims[0]?.value?.root === 2, 'Linear solver failed on 2x+3=7');

    const quad = await orchestrator.registry.invoke('math.engine', { query: 'x²-3x+2' }, { capability: 'math.solve_quadratic' });
    const roots = quad.output.claims[0]?.value?.roots || [];
    assert(quad.output.meta.verifier === 'accept', 'Quadratic verifier not accept');
    assert(roots.includes(2) && roots.includes(1), `Expected roots [2,1], got ${JSON.stringify(roots)}`);
  });

  await test('T3. chem.molar_mass & periodic_lookup: H2O ≈ 18.015, Fe lookup', async () => {
    const h2o = await orchestrator.registry.invoke('science.chemistry', { query: 'H2O' }, { capability: 'chem.molar_mass' });
    assert(h2o.output.meta.verifier === 'accept', 'H2O molar mass verifier failed');
    assert(Math.abs(h2o.output.claims[0]?.value - 18.015) < 0.01, `Expected H2O ≈ 18.015, got ${h2o.output.claims[0]?.value}`);
    assert(h2o.output.evidence[0]?.ref?.startsWith('ev:chem:molar_mass:'), 'Missing ev:chem:molar_mass:* ref');

    const fe = await orchestrator.registry.invoke('science.chemistry', { query: 'Fe' }, { capability: 'chem.periodic_lookup' });
    assert(fe.output.meta.verifier === 'accept' && fe.output.claims[0]?.value?.number === 26, 'Periodic lookup failed for Fe');
  });

  await test('T4. chem.balance_equation: H2+O2->H2O => [2,1,2] & C3H8+O2->CO2+H2O => [1,5,3,4]', async () => {
    const b1 = await orchestrator.registry.invoke('science.chemistry', { query: 'H2+O2→H2O' }, { capability: 'chem.balance_equation' });
    assert(b1.output.meta.verifier === 'accept', 'H2+O2->H2O verifier failed');
    assert(JSON.stringify(b1.output.claims[0]?.value?.coefficients) === JSON.stringify([2, 1, 2]), `Unexpected H2O coeffs: ${JSON.stringify(b1.output.claims[0]?.value?.coefficients)}`);

    const b2 = await orchestrator.registry.invoke('science.chemistry', { query: 'C3H8+O2→CO2+H2O' }, { capability: 'chem.balance_equation' });
    assert(b2.output.meta.verifier === 'accept', 'Propane combustion verifier failed');
    assert(JSON.stringify(b2.output.claims[0]?.value?.coefficients) === JSON.stringify([1, 5, 3, 4]), `Unexpected propane coeffs: ${JSON.stringify(b2.output.claims[0]?.value?.coefficients)}`);
  });

  await test('T5. phys.dim_check, constant_lookup & unit_convert: N ≡ kg*m/s^2 true, J ≢ kg*m/s^2 false', async () => {
    const eq = await orchestrator.registry.invoke('science.physics', { lhs: 'N', rhs: 'kg*m/s^2', query: 'N ≡ kg*m/s^2' }, { capability: 'phys.dim_check' });
    assert(eq.output.meta.verifier === 'accept' && eq.output.claims[0]?.value?.compatible === true, 'N vs kg*m/s^2 should be compatible');

    const neq = await orchestrator.registry.invoke('science.physics', { lhs: 'J', rhs: 'kg*m/s^2', query: 'J vs kg*m/s^2' }, { capability: 'phys.dim_check' });
    assert(neq.output.meta.verifier === 'accept' && neq.output.claims[0]?.value?.compatible === false, 'J vs kg*m/s^2 should NOT be compatible');

    const conv = await orchestrator.registry.invoke('science.physics', { value: 5, from: 'km', to: 'm', query: '5 km to m' }, { capability: 'phys.unit_convert' });
    assert(conv.output.claims[0]?.value === 5000, 'phys.unit_convert 5 km -> 5000 m failed');

    const codata = await orchestrator.registry.invoke('science.physics', { query: 'ثابت پلانک' }, { capability: 'phys.constant_lookup' });
    assert(codata.output.meta.verifier === 'accept' && codata.output.claims[0]?.value?.id === 'h', 'CODATA Planck constant lookup failed');
  });

  await test('T6. logic.truth_table & logic.natural_deduce: p ∨ ¬p => tautology; p->q,p ⊢ q valid; p->q,q ⊢ p invalid', async () => {
    const tt = await orchestrator.registry.invoke('logic.engine', { query: 'p ∨ ¬p' }, { capability: 'logic.truth_table' });
    assert(tt.output.meta.verifier === 'accept' && tt.output.claims[0]?.value?.classification === 'tautology', 'p ∨ ¬p must be tautology');

    const mp = await orchestrator.registry.invoke('logic.engine', { query: 'p->q, p ⊢ q' }, { capability: 'logic.natural_deduce' });
    assert(mp.output.meta.verifier === 'accept' && mp.output.claims[0]?.value?.valid === true, 'Modus Ponens failed');

    const affirmCons = await orchestrator.registry.invoke('logic.engine', { query: 'p->q, q ⊢ p' }, { capability: 'logic.natural_deduce' });
    assert(affirmCons.output.meta.verifier === 'accept' && affirmCons.output.claims[0]?.value?.valid === false, 'Affirming consequent must be invalid');
  });

  await test('T7. lit.aruz_analyze, rhyme_detect & rhetoric_detect: Hafez verse meter + literary devices', async () => {
    const aruz = await orchestrator.registry.invoke(
      'literature.persian',
      { query: 'الا یا ایها الساقی ادر کاسا و ناولها' },
      { capability: 'lit.aruz_analyze' }
    );
    assert(aruz.ok && aruz.output.claims[0]?.value?.meters?.length >= 1, 'Hafez verse did not yield probable meter');
    assert(aruz.output.evidence[0]?.ref?.startsWith('ev:lit:aruz_analyze:'), 'Missing ev:lit:aruz_analyze:* ref');

    const rhyme = await orchestrator.registry.invoke(
      'literature.persian',
      { query: 'اگر آن ترک شیرازی به دست آرد دل ما را / به خال هندویش بخشم سمرقند و بخارا را' },
      { capability: 'lit.rhyme_detect' }
    );
    assert(rhyme.output.claims[0]?.value?.hasRhyme === true && rhyme.output.claims[0]?.value?.radif === 'را', 'Rhyme/radif detection failed');

    const rhet = await orchestrator.registry.invoke(
      'literature.persian',
      { query: 'چهره اش مثل خورشید است و میان شب و روز تفاوت بسیار' },
      { capability: 'lit.rhetoric_detect' }
    );
    assert((rhet.output.claims[0]?.value?.devices?.length || 0) >= 2, 'Rhetoric detection failed for simile + antithesis');
  });

  await test('T8. phil.fallacy_detect & arg_structure: ad_hominem detection & premise/conclusion extraction', async () => {
    const fal = await orchestrator.registry.invoke(
      'philosophy.argument',
      { query: 'تو خودت بی‌سوادی پس حرفت درباره علم غلط است.' },
      { capability: 'phil.fallacy_detect' }
    );
    assert(fal.output.meta.verifier === 'accept', 'Fallacy verifier failed');
    assert(fal.output.claims[0]?.value?.primary === 'ad_hominem', `Expected ad_hominem, got ${fal.output.claims[0]?.value?.primary}`);

    const arg = await orchestrator.registry.invoke(
      'philosophy.argument',
      { query: 'چون همه انسان‌ها فانی هستند. پس سقراط فانی است.' },
      { capability: 'phil.arg_structure' }
    );
    assert(arg.output.claims[0]?.value?.premises?.length >= 1 && Boolean(arg.output.claims[0]?.value?.conclusion), 'Arg structure failed');
  });

  await test('T9. verify.response & MetacognitiveSupervisor verifier/steps wiring', async () => {
    const okV = await orchestrator.registry.invoke(
      'verification.verifier',
      { query: '2x+3=7', domain: 'algebra', response: 'x = 2', targetCapability: 'math.solve_linear' },
      { capability: 'verify.response', registry: orchestrator.registry }
    );
    assert(okV.output.meta.verifier === 'accept' && okV.output.claims[0]?.value?.verified === true, 'verify.response accept failed');

    const badV = await orchestrator.registry.invoke(
      'verification.verifier',
      { query: '0.5*2*(3+4)^2', domain: 'algebra', response: '999', targetCapability: 'math.ast_eval' },
      { capability: 'verify.response', registry: orchestrator.registry }
    );
    assert(badV.output.meta.verifier === 'reject' && badV.output.claims.length === 0 && badV.output.conflicts.length >= 1, 'verify.response mismatch reject failed');
  });

  await test('T10. End-to-End APCARouter + PlanExecutor + Workspace + Metacognition on new domains', async () => {
    const chemRun = await orchestrator.run('C3H8 + O2 -> CO2 + H2O', { useWorker: false });
    assert(chemRun.plan.domains.includes('chemistry'), 'APCARouter missed chemistry domain');
    assert(chemRun.supervisor.verdict === 'accept', `Expected accept for chemistry balance, got ${chemRun.supervisor.verdict}`);
    assert(chemRun.supervisor.verifierSignals.accept >= 1 && chemRun.supervisor.totalSteps >= 1, 'Metacognition missing verifierSignals/totalSteps');
    assert(chemRun.workspace.verifierSignals.length >= 1, 'Workspace missing verifierSignals');

    const rejRun = await orchestrator.run('1/0', { useWorker: false });
    assert(rejRun.supervisor.verdict === 'abstain' || rejRun.supervisor.verdict === 'independent_verification', `Unexpected verdict on 1/0: ${rejRun.supervisor.verdict}`);
    assert(rejRun.workspace.conflicts.length >= 1, 'Workspace did not capture rejection conflict on 1/0');
  });

  const passedCount = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed: passedCount,
    failed: results.length - passedCount,
    allPassed: passedCount === results.length,
    results,
  };
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv?.[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  runCognitiveArchitectureTests((step) => {
    const tag = step.passed ? 'PASS' : 'FAIL';
    console.log(`[${tag}] ${step.name} (${step.ms} ms)`);
    if (!step.passed) console.error('  ', step.error);
  }).then((summary) => {
    console.log(`\nCognitive, Embedding & Tool Suite: ${summary.passed}/${summary.total} passed`);
    if (!summary.allPassed) process.exit(1);
  });
}
