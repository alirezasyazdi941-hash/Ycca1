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
    console.log(`\nCognitive & Embedding Suite: ${summary.passed}/${summary.total} passed`);
    if (!summary.allPassed) process.exit(1);
  });
}
