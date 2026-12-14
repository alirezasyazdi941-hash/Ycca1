/**
 * Stage 10 & Stage 17: Comprehensive Acceptance & Regression Tests for YCCA Cognitive Architecture.
 * Runnable in Node.js (`node ycca-cog-tests.mjs`), `run-tests.mjs`, and Browser (`tests.html`).
 */

import { NLCCortexAdapter } from './nlc-cog-adapter.js';
import { CognitiveOrchestrator } from './ycca-cog-core.js';
import { LocalKnowledgeIndex, parseLocalCorpusText } from './ycca-cog-rag.js';
import { NLCHybridModel } from './nlc-model.js';
import { retrieveTools } from './ycca-apca-router.js';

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
    const sup = orchestrator.supervisor.evaluate({ strategy: 'knowledge_retrieval', domains: ['math'] }, ws);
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

  await test('C8. Memory Persistence, ECE/Brier Telemetry, Markdown Report & Fallback Recovery', async () => {
    const telemetry = await orchestrator.memory.getTelemetrySummary();
    assert(telemetry.totalExperiences >= 3, `Expected >=3 saved experiences, got ${telemetry.totalExperiences}`);
    assert(Number.isFinite(telemetry.ece) && Number.isFinite(telemetry.brier), 'Invalid ECE/Brier telemetry');

    const md = await orchestrator.memory.generateCognitiveBenchmarkMarkdown({
      nlcStatus: orchestrator.getNlcStatus(),
      corpusStats: orchestrator.getCorpusStats(),
      moduleStats: orchestrator.registry.getStats(),
    });
    assert(md.includes('Expected Calibration Error (ECE)') && md.includes('Brier Score'), 'Markdown benchmark missing calibration table');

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

  await test('C12. NLC 50M Cortex Adapter: attach, embed, classifyUncertainty, reason & window.YCCA_NLC', async () => {
    const model = new NLCHybridModel('small');
    const adapter = new NLCCortexAdapter();
    const st = adapter.attachModel(model, { id: 'test-ckpt', name: 'nlc-small-test' });
    assert(st.loaded === true && st.mode === 'loaded', 'NLC adapter failed to attach');
    assert(Array.isArray(adapter.embed('proof and truth')), 'NLC embed did not return vector');
    assert(adapter.classifyUncertainty('2+3=5') !== null, 'NLC classifyUncertainty returned null');
    assert(adapter.reason('all humans are mortal') !== null, 'NLC reason returned null');
    assert(typeof globalThis.YCCA_NLC?.analyze === 'function', 'window.YCCA_NLC not published');

    const idx = new LocalKnowledgeIndex();
    idx.setNlcAdapter(adapter);
    idx.addDocuments([{ id: 't1', source: 'local#1', title: 'Test', text: 'Proof and truth in formal logic', split: 'train' }]);
    const ragOut = idx.search('proof truth');
    assert(ragOut.hits.length === 1 && idx.getStats().hybridNlcActive === true, 'Hybrid RAG + NLC failed');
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
    console.log(`\nCognitive Suite: ${summary.passed}/${summary.total} passed`);
    if (!summary.allPassed) process.exit(1);
  });
}
