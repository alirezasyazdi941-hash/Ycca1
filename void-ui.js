/**
 * Stage 9 & Stage 11–18: VOID / Obsidian Ice UI Controller
 * Responsive mobile/tablet/desktop detection, FA/EN RTL/LTR switching, Worker-isolated execution,
 * NLC Cortex status & connect action, Embedding Health diagnostics, Retrieval Trace inspector,
 * Whitening trigger, online Calibration accept/reject feedback, and Markdown export.
 */

import { APCA_FEATURE_NAMES } from './ycca-apca-router.js';
import { CognitiveOrchestrator } from './ycca-cog-core.js';

const el = (id) => document.getElementById(id);

const I18N = {
  fa: {
    title: 'YCCA · فضای کاری شناختی VOID',
    rail: 'ریل ماژول‌ها',
    install: 'نصب ماژول محلی JS (آفلاین)',
    ragUpload: 'افزودن دانش محلی به RAG',
    caps: 'توانمندی‌های مرکب',
    ws: 'ردپای فضای کاری مشترک',
    claims: 'ادعاها (Claims)',
    evidence: 'شواهد و ارجاعات (Evidence)',
    retrieval: 'ردپای بازیابی (BM25F · Dense · RRF · CSLS · PPR)',
    conflicts: 'تعارض‌ها (Conflicts)',
    traces: 'گام‌های اجرا (Tool Traces)',
    gutter: 'ناظر فراشناختی و APCA',
    health: 'سلامت قشر Embedding',
    feat: '۱۶ ویژگی استاندارد APCA',
    mem: 'حافظهٔ تجربه‌های اخیر',
    sideFx: 'مجوز اثرات جانبی',
    run: 'اجرا',
    runSample: 'اجرای نمونه',
    connectNlc: 'اتصال NLC',
    fitWhite: 'بهینه‌سازی Whitening',
    exportMd: 'گزارش Markdown',
    fbLbl: 'بازخورد کالیبراسیون:',
  },
  en: {
    title: 'YCCA · VOID COGNITIVE WORKSPACE',
    rail: 'Module Rail',
    install: 'Install Local JS Module (Offline)',
    ragUpload: 'Ingest Local Corpus (RAG)',
    caps: 'Composite Capabilities',
    ws: 'Workspace Trace',
    claims: 'Claims',
    evidence: 'Evidence',
    retrieval: 'Retrieval Trace (BM25F · Dense · RRF · CSLS · PPR)',
    conflicts: 'Conflicts',
    traces: 'Tool Traces',
    gutter: 'Metacognitive Gutter',
    health: 'Embedding Health',
    feat: 'APCA 16 Features',
    mem: 'Recent Experiences',
    sideFx: 'Allow Side Effects',
    run: 'Run',
    runSample: 'Run Sample',
    connectNlc: 'Connect NLC',
    fitWhite: 'Fit Whitening',
    exportMd: 'Export MD Report',
    fbLbl: 'Calibration Feedback:',
  },
};

let currentLang = 'fa';
let lastRunResult = null;
const moduleStates = new Map();
const orchestrator = new CognitiveOrchestrator();

function updateDeviceMode() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const tier = w <= 640 ? 'mobile' : w <= 1024 ? 'tablet' : 'desktop';
  document.body.dataset.device = tier;
  el('meta-device').textContent = `device: ${tier} (${w}×${h})`;
}

function applyLang(lang) {
  currentLang = lang === 'en' ? 'en' : 'fa';
  document.documentElement.lang = currentLang;
  document.documentElement.dir = currentLang === 'fa' ? 'rtl' : 'ltr';
  const t = I18N[currentLang];
  el('ui-title').textContent = t.title;
  el('t-rail-title').textContent = t.rail;
  el('t-install-title').textContent = t.install;
  el('t-rag-upload-title').textContent = t.ragUpload;
  el('t-cap-title').textContent = t.caps;
  el('t-ws-title').textContent = t.ws;
  el('t-claims-title').textContent = t.claims;
  el('t-evidence-title').textContent = t.evidence;
  el('t-retrieval-title').textContent = t.retrieval;
  el('t-conflicts-title').textContent = t.conflicts;
  el('t-traces-title').textContent = t.traces;
  el('t-gutter-title').textContent = t.gutter;
  el('t-health-title').textContent = t.health;
  el('t-feat-title').textContent = t.feat;
  el('t-mem-title').textContent = t.mem;
  el('t-side-fx').textContent = t.sideFx;
  el('btn-run').textContent = t.run;
  el('btn-sample-run').textContent = t.runSample;
  el('btn-connect-nlc').textContent = t.connectNlc;
  el('btn-fit-whitening').textContent = t.fitWhite;
  el('btn-export-md').textContent = t.exportMd;
  el('t-feedback-lbl').textContent = t.fbLbl;
}

function renderEmbeddingHealth(healthOverride = null) {
  const h = healthOverride || orchestrator.getEmbeddingHealth();
  el('meta-embed').textContent = `embed: ${h.method} (${h.indexType}, rank=${h.effectiveRank}/${h.dim})`;
  const warnTxt = h.warnings?.length ? h.warnings.join(' | ') : 'healthy';
  el('embedding-health-box').textContent =
    `method=${h.method} · index=${h.indexType} (${h.indexSize} vecs · f16 OPFS)\n` +
    `anisotropy=${h.anisotropy} · effectiveRank=${h.effectiveRank}/${h.dim}\n` +
    `hubness=${h.hubness} · oovRate=${(h.oovRate * 100).toFixed(1)}%\n` +
    `whitening=${h.whiteningActive ? h.whiteningVersion : 'off'} · status=${warnTxt}`;
}

function renderNlcHeader() {
  const st = orchestrator.getNlcStatus();
  if (st.loaded) {
    el('meta-nlc').textContent = `NLC cortex: loaded (${st.checkpointName || st.preset} · ep=${st.epochsTrained})`;
  } else {
    el('meta-nlc').textContent = 'NLC cortex: deterministic fallback';
  }
  const cStats = orchestrator.getCorpusStats();
  el('meta-corpus').textContent = `corpus: ${cStats.totalChunks} chunks`;
}

function renderModuleRail() {
  const list = el('module-rail-list');
  list.innerHTML = '';
  const stats = orchestrator.registry.getStats();
  const mods = orchestrator.registry.list();

  for (const m of mods) {
    const li = document.createElement('li');
    li.className = 'void-item';
    const st = stats[m.id];
    const runtimeState = moduleStates.get(m.id) || (st?.lastStatus === 'error' ? 'error' : m.enabled ? 'active' : 'idle');

    const row = document.createElement('div');
    row.className = 'void-mod-row';
    const left = document.createElement('span');
    const dot = document.createElement('span');
    dot.className = `status-dot ${runtimeState}`;
    left.append(dot, document.createTextNode(m.id));

    const right = document.createElement('span');
    right.className = 'mono-small';
    right.textContent = `${runtimeState} · ${st ? `${st.successes}/${st.calls}` : '0/0'}`;
    row.append(left, right);

    const desc = document.createElement('div');
    desc.className = 'mono-small';
    desc.textContent = `domains: ${m.domain.join(', ')} · v${m.version}`;
    li.append(row, desc);
    list.appendChild(li);
  }

  const capCount = orchestrator.registry.capabilities.count();
  el('meta-caps').textContent = `capabilities: ${capCount}`;
  el('cap-summary').textContent = `${capCount} composite capabilities across 6 domain families · ${mods.length} modules registered.`;
  renderNlcHeader();
}

function renderList(containerId, items, renderItemFn, emptyText) {
  const ul = el(containerId);
  ul.innerHTML = '';
  if (!items || items.length === 0) {
    const li = document.createElement('li');
    li.className = 'void-item mono-small';
    li.textContent = emptyText;
    ul.appendChild(li);
    return;
  }
  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'void-item';
    renderItemFn(li, item);
    ul.appendChild(li);
  }
}

function renderRunResult(res) {
  lastRunResult = res;
  const sup = res.supervisor;
  const ws = res.workspace;
  const banner = el('verdict-banner');
  banner.className = `verdict-line ${sup.verdict}`;
  banner.textContent =
    `verdict=${sup.verdict} · strategy=${res.plan.strategy} · confidence=${sup.confidence} · ` +
    `coverage=${sup.evidenceCoverage} · elapsed=${res.elapsedMs}ms`;

  const stepSummary = (res.plan.steps || []).map((s) => `${s.stepId}:${s.moduleId}`).join(' → ') || 'none (direct gate)';
  const reuseTag = res.plan.reusedPattern ? ` · reusedPattern=${res.plan.reusedPattern.experienceId}` : '';
  el('plan-dsl-line').textContent =
    `Plan DSL: ${stepSummary} · Budget: ${ws.budget?.stepsUsed || 0}/${ws.budget?.maxSteps || 8} steps (${ws.budget?.elapsedMs || 0}ms)${reuseTag}`;

  el('answer-output').textContent = res.answer || '';
  el('feedback-status').textContent = '';

  renderList(
    'claims-list',
    ws.claims,
    (li, c) => {
      const txt = currentLang === 'en' && c.textEn ? c.textEn : c.text;
      li.appendChild(document.createTextNode(`[${c.id}] (${c.module} · ${Math.round(c.confidence * 100)}%) ${txt}`));
      if (Array.isArray(c.evidence) && c.evidence.length > 0) {
        const badge = document.createElement('span');
        badge.className = 'ev-ref';
        badge.textContent = `ev:${c.evidence.join(',')}`;
        li.appendChild(badge);
      }
    },
    '—'
  );

  renderList(
    'evidence-list',
    ws.evidence,
    (li, e) => {
      li.textContent = `[${e.id}] ${e.source} (${e.strength}): ${e.detail}`;
    },
    '—'
  );

  renderList(
    'retrieval-trace-list',
    res.retrievalTrace || [],
    (li, r) => {
      li.className = 'void-item mono-small';
      li.textContent =
        `${r.id} (${r.source}) · bm25Rank=${r.bm25Rank ?? '—'} · denseRank=${r.denseRank ?? '—'} · ` +
        `RRF=${r.rrfScore ?? '—'} · CSLS=${r.cslsScore ?? '—'} · calConf=${r.calibratedConfidence ?? '—'} · ` +
        `PPR=${r.pprContribution ?? 0} · MaxSim=${r.maxSimScore ?? '—'}`;
    },
    currentLang === 'fa' ? 'در این اجرا ماژول RAG فراخوانی نشد یا سندی بازیابی نگردید.' : 'No RAG retrieval trace in this run.'
  );

  renderList(
    'conflicts-list',
    ws.conflicts,
    (li, c) => {
      li.className = 'void-item conflict-highlight';
      li.textContent = `[${c.id}] ${c.type}: ${c.detail}`;
    },
    currentLang === 'fa' ? 'تعارضی شناسایی نشد.' : 'No conflicts detected.'
  );

  renderList(
    'traces-list',
    ws.toolTraces,
    (li, t) => {
      li.textContent = `${t.stepId} · ${t.moduleId} (${t.capability || ''}) -> ${t.status} [${t.ms}ms, claims=${t.claimsProduced ?? 0}]${t.error ? ` err=${t.error}` : ''}`;
    },
    '—'
  );

  const nlcStatus = res.nlcStatus || orchestrator.getNlcStatus();
  const cStats = res.corpusStats || orchestrator.getCorpusStats();
  el('apca-decision').textContent =
    `APCA Strategy: ${res.plan.strategy}\n` +
    `Effective Modules: ${(sup.effectiveModules || []).join(', ') || 'none'}\n` +
    `Reasons: ${(sup.reasons || []).join(' | ')}\n` +
    `Epistemic Score: ${sup.epistemicScore} · OOD=${Boolean(res.plan.meta?.ood)} (shift=${res.plan.meta?.shiftScore ?? 0})\n` +
    `NLC Cortex: ${nlcStatus.loaded ? `loaded (${nlcStatus.checkpointName})` : 'deterministic-fallback'}\n` +
    `Worker: isolated · Corpus Chunks: ${cStats.totalChunks}`;

  el('gutter-warnings').textContent =
    sup.warnings?.length ? `Warnings: ${sup.warnings.join(' | ')}` : 'Warnings: none';

  const topTools = (res.toolScores || []).slice(0, 5);
  el('tool-scores-box').textContent = topTools.length
    ? `Tool RAG top capabilities: ${topTools.map((t) => `${t.id}(${t.score})`).join(', ')}`
    : '';

  const featDiv = el('apca-features');
  featDiv.innerHTML = '';
  (res.plan.features16 || []).forEach((val, idx) => {
    const row = document.createElement('div');
    row.className = 'feature-row';
    const name = document.createElement('span');
    name.textContent = APCA_FEATURE_NAMES[idx] || `f${idx}`;
    const bar = document.createElement('div');
    bar.className = 'feature-bar';
    const fill = document.createElement('span');
    fill.style.width = `${Math.round(val * 100)}%`;
    bar.appendChild(fill);
    const num = document.createElement('span');
    num.textContent = val.toFixed(2);
    row.append(name, bar, num);
    featDiv.appendChild(row);
  });

  renderEmbeddingHealth(res.embeddingHealth || null);
  renderModuleRail();
  void renderExperiencesAndTelemetry(res.telemetry);
}

async function renderExperiencesAndTelemetry(telemetryOverride = null) {
  const [exps, telemetry] = await Promise.all([
    orchestrator.memory.listExperiences(8),
    telemetryOverride ? Promise.resolve(telemetryOverride) : orchestrator.memory.getTelemetrySummary(),
  ]);

  el('calibration-summary').textContent =
    `Calibration (N=${telemetry.totalExperiences}):\n` +
    `Answer ECE=${telemetry.answerEce ?? telemetry.ece} · Brier=${telemetry.answerBrier ?? telemetry.brier}\n` +
    `Retrieval ECE=${telemetry.retrievalEce ?? telemetry.ece} · Brier=${telemetry.retrievalBrier ?? telemetry.brier}\n` +
    `Accept=${Math.round(telemetry.acceptRate * 100)}% · Abstain=${Math.round(telemetry.abstentionRate * 100)}% · Fallback=${Math.round(telemetry.fallbackRate * 100)}%`;

  renderList(
    'memory-list',
    exps,
    (li, e) => {
      li.textContent = `[${e.verdict}] ${e.strategy} · ${e.query.slice(0, 44)} (${e.elapsedMs}ms)`;
    },
    currentLang === 'fa' ? 'هنوز تجربه‌ای ثبت نشده.' : 'No recorded experiences yet.'
  );
}

async function executeQuery(query) {
  const runBtn = el('btn-run');
  runBtn.disabled = true;
  el('verdict-banner').textContent = currentLang === 'fa' ? 'در حال اجرا در Worker ایزوله...' : 'running in worker...';
  try {
    const res = await orchestrator.runInWorker(query, {
      lang: currentLang,
      allowSideEffects: el('chk-side-fx').checked,
      onStepEvent: (ev) => {
        if (ev?.moduleId) {
          moduleStates.set(ev.moduleId, ev.phase === 'running' ? 'running' : ev.phase === 'error' ? 'error' : 'active');
          renderModuleRail();
        }
      },
    });
    renderRunResult(res);
  } catch (err) {
    el('verdict-banner').className = 'verdict-line abstain';
    el('verdict-banner').textContent = `error: ${String(err?.message || err)}`;
  } finally {
    runBtn.disabled = false;
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  updateDeviceMode();
  window.addEventListener('resize', updateDeviceMode);
  applyLang('fa');

  await orchestrator.init({ hydrateCorpora: true, hydrateMemoryStats: true, autoProbeNlc: true });
  renderModuleRail();
  renderEmbeddingHealth();
  await renderExperiencesAndTelemetry();

  el('btn-lang').addEventListener('click', () => {
    applyLang(currentLang === 'fa' ? 'en' : 'fa');
  });

  el('btn-connect-nlc').addEventListener('click', async () => {
    el('btn-connect-nlc').disabled = true;
    try {
      await orchestrator.connectNlc({ fallbackInitPreset: 'small' });
      renderNlcHeader();
      renderEmbeddingHealth();
      renderModuleRail();
    } finally {
      el('btn-connect-nlc').disabled = false;
    }
  });

  el('btn-fit-whitening').addEventListener('click', async () => {
    el('btn-fit-whitening').disabled = true;
    try {
      await orchestrator.fitWhitening();
      renderEmbeddingHealth();
    } finally {
      el('btn-fit-whitening').disabled = false;
    }
  });

  async function submitFeedback(accepted) {
    if (!lastRunResult) return;
    const rawScore = lastRunResult.retrievalTrace?.[0]?.rawCosine ?? lastRunResult.supervisor?.confidence ?? 0.5;
    const summary = await orchestrator.recordFeedback(lastRunResult.experience?.id || `fb_${Date.now()}`, accepted, {
      rawScore,
      lang: lastRunResult.lang || currentLang,
      domain: lastRunResult.plan?.domains?.[0] || 'general',
      module: lastRunResult.supervisor?.effectiveModules?.[0] || 'knowledge.rag',
    });
    el('feedback-status').textContent = `saved (ECE=${summary.overall.ece}, Brier=${summary.overall.brier})`;
    renderEmbeddingHealth();
    await renderExperiencesAndTelemetry();
  }

  el('btn-fb-accept').addEventListener('click', () => void submitFeedback(true));
  el('btn-fb-reject').addEventListener('click', () => void submitFeedback(false));

  el('btn-run').addEventListener('click', () => {
    void executeQuery(el('query-input').value);
  });
  el('btn-sample-run').addEventListener('click', () => {
    const sample = 'رابطهٔ اثبات ریاضی و حقیقت چیست؟';
    el('query-input').value = sample;
    void executeQuery(sample);
  });
  el('query-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      void executeQuery(el('query-input').value);
    }
  });

  el('btn-sample-math').addEventListener('click', () => {
    el('query-input').value = '2x+3=7';
    void executeQuery('2x+3=7');
  });
  el('btn-sample-phys').addEventListener('click', () => {
    el('query-input').value = 'محاسبه نیرو برای m=5 و a=3';
    void executeQuery('محاسبه نیرو برای m=5 و a=3');
  });
  el('btn-sample-tr').addEventListener('click', () => {
    el('query-input').value = 'Hello friend';
    void executeQuery('Hello friend');
  });
  el('btn-sample-ambig').addEventListener('click', () => {
    el('query-input').value = 'این چیست؟';
    void executeQuery('این چیست؟');
  });

  el('btn-export-md').addEventListener('click', async () => {
    const md = await orchestrator.memory.generateCognitiveBenchmarkMarkdown({
      nlcStatus: orchestrator.getNlcStatus(),
      corpusStats: orchestrator.getCorpusStats(),
      moduleStats: orchestrator.registry.getStats(),
      embeddingHealth: orchestrator.getEmbeddingHealth(),
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ycca-cognitive-report-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  });

  el('local-module-file').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const manifest = await orchestrator.installLocalModuleFromCode(text, file.name);
      el('install-status').textContent = `Installed: ${manifest.id} v${manifest.version}`;
      renderModuleRail();
    } catch (err) {
      el('install-status').textContent = `Rejected: ${String(err?.message || err)}`;
    }
  });

  el('local-corpus-file').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await orchestrator.ingestLocalCorpusText(text, file.name);
      el('corpus-status').textContent =
        `Added ${res.added} chunks (blocked eval leakage: ${res.skippedEvalLeakage}) · total=${res.totalChunks}`;
      renderNlcHeader();
      renderEmbeddingHealth();
    } catch (err) {
      el('corpus-status').textContent = `Corpus error: ${String(err?.message || err)}`;
    }
  });

  document.querySelectorAll('.mobile-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.view;
      document.querySelectorAll('.mobile-tabs button').forEach((b) => b.classList.toggle('primary', b === btn));
      el('view-workspace').classList.toggle('mobile-active', v === 'workspace');
      el('view-rail').classList.toggle('mobile-active', v === 'rail');
      el('view-gutter').classList.toggle('mobile-active', v === 'gutter');
    });
  });

  // Auto-run initial sample query on load
  void executeQuery(el('query-input').value);
});
