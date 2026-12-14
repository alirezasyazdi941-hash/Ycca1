/**
 * Stage 9: VOID / Obsidian Ice UI Controller
 * Responsive mobile/desktop detection, FA/EN RTL/LTR switching, Worker-isolated execution,
 * Module Rail live status, Metacognitive Gutter, and safe local JS module installer.
 */

import { APCA_FEATURE_NAMES } from './ycca-apca-router.js';
import { CognitiveOrchestrator } from './ycca-cog-core.js';

const el = (id) => document.getElementById(id);

const I18N = {
  fa: {
    title: 'YCCA · فضای کاری شناختی VOID',
    rail: 'ریل ماژول‌ها',
    install: 'نصب ماژول محلی JS (آفلاین)',
    caps: 'توانمندی‌های مرکب',
    ws: 'ردپای فضای کاری مشترک',
    claims: 'ادعاها (Claims)',
    evidence: 'شواهد و ارجاعات (Evidence)',
    conflicts: 'تعارض‌ها (Conflicts)',
    traces: 'گام‌های اجرا (Tool Traces)',
    gutter: 'ناظر فراشناختی و APCA',
    feat: '۱۶ ویژگی استاندارد APCA',
    mem: 'حافظهٔ تجربه‌های اخیر',
    sideFx: 'مجوز اثرات جانبی',
    run: 'اجرا',
  },
  en: {
    title: 'YCCA · VOID COGNITIVE WORKSPACE',
    rail: 'Module Rail',
    install: 'Install Local JS Module (Offline)',
    caps: 'Composite Capabilities',
    ws: 'Workspace Trace',
    claims: 'Claims',
    evidence: 'Evidence',
    conflicts: 'Conflicts',
    traces: 'Tool Traces',
    gutter: 'Metacognitive Gutter',
    feat: 'APCA 16 Features',
    mem: 'Recent Experiences',
    sideFx: 'Allow Side Effects',
    run: 'Run',
  },
};

let currentLang = 'fa';
const moduleStates = new Map();
const orchestrator = new CognitiveOrchestrator();

function updateDeviceMode() {
  const isMobile = window.innerWidth <= 980;
  document.body.dataset.device = isMobile ? 'mobile' : 'desktop';
  el('meta-device').textContent = `device: ${isMobile ? 'mobile' : 'desktop'}`;
}

function applyLang(lang) {
  currentLang = lang === 'en' ? 'en' : 'fa';
  document.documentElement.lang = currentLang;
  document.documentElement.dir = currentLang === 'fa' ? 'rtl' : 'ltr';
  const t = I18N[currentLang];
  el('ui-title').textContent = t.title;
  el('t-rail-title').textContent = t.rail;
  el('t-install-title').textContent = t.install;
  el('t-cap-title').textContent = t.caps;
  el('t-ws-title').textContent = t.ws;
  el('t-claims-title').textContent = t.claims;
  el('t-evidence-title').textContent = t.evidence;
  el('t-conflicts-title').textContent = t.conflicts;
  el('t-traces-title').textContent = t.traces;
  el('t-gutter-title').textContent = t.gutter;
  el('t-feat-title').textContent = t.feat;
  el('t-mem-title').textContent = t.mem;
  el('t-side-fx').textContent = t.sideFx;
  el('btn-run').textContent = t.run;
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
  el('cap-summary').textContent = `${capCount} composite capabilities active across 6 domain families (atomic tools hidden).`;
}

function renderList(containerId, items, formatter, emptyText) {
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
    li.textContent = formatter(item);
    ul.appendChild(li);
  }
}

function renderRunResult(res) {
  const sup = res.supervisor;
  const ws = res.workspace;
  const banner = el('verdict-banner');
  banner.className = `verdict-line ${sup.verdict}`;
  banner.textContent =
    `verdict=${sup.verdict} · strategy=${res.plan.strategy} · confidence=${sup.confidence} · ` +
    `coverage=${sup.evidenceCoverage} · elapsed=${res.elapsedMs}ms`;

  el('answer-output').textContent = res.answer || '';

  renderList(
    'claims-list',
    ws.claims,
    (c) => `[${c.id}] (${c.module} · ${Math.round(c.confidence * 100)}%) ${currentLang === 'en' && c.textEn ? c.textEn : c.text}`,
    '—'
  );
  renderList(
    'evidence-list',
    ws.evidence,
    (e) => `[${e.id}] ${e.source} (${e.strength}): ${e.detail}`,
    '—'
  );
  renderList(
    'conflicts-list',
    ws.conflicts,
    (c) => `[${c.id}] ${c.type}: ${c.detail}`,
    currentLang === 'fa' ? 'تعارضی شناسایی نشد.' : 'No conflicts detected.'
  );
  renderList(
    'traces-list',
    ws.toolTraces,
    (t) => `${t.stepId} · ${t.moduleId} (${t.capability || ''}) -> ${t.status} [${t.ms}ms]${t.error ? ` err=${t.error}` : ''}`,
    '—'
  );

  // Metacognitive Gutter
  el('apca-decision').textContent =
    `APCA Strategy: ${res.plan.strategy}\n` +
    `Reasons: ${(sup.reasons || []).join(' | ')}\n` +
    `Epistemic Score: ${sup.epistemicScore}\n` +
    `NLC Cortex: ${res.plan.nlcCalibration ? 'active' : 'deterministic-fallback'}`;

  el('gutter-warnings').textContent =
    sup.warnings?.length ? `Warnings: ${sup.warnings.join(' | ')}` : 'Warnings: none';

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

  renderModuleRail();
  void renderExperiences();
}

async function renderExperiences() {
  const exps = await orchestrator.memory.listExperiences(8);
  renderList(
    'memory-list',
    exps,
    (e) => `[${e.verdict}] ${e.strategy} · ${e.query.slice(0, 48)} (${e.elapsedMs}ms)`,
    currentLang === 'fa' ? 'هنوز تجربه‌ای ثبت نشده.' : 'No recorded experiences yet.'
  );
}

async function executeQuery(query) {
  const runBtn = el('btn-run');
  runBtn.disabled = true;
  el('verdict-banner').textContent = 'running in worker...';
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

  await orchestrator.init({ hydrateCorpora: true, hydrateMemoryStats: true });
  const hasNlc = Boolean(window.YCCA_NLC);
  el('meta-nlc').textContent = `NLC cortex: ${hasNlc ? 'window.YCCA_NLC' : 'deterministic fallback'}`;
  renderModuleRail();
  await renderExperiences();

  el('btn-lang').addEventListener('click', () => {
    applyLang(currentLang === 'fa' ? 'en' : 'fa');
  });

  el('btn-run').addEventListener('click', () => {
    void executeQuery(el('query-input').value);
  });
  el('query-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void executeQuery(el('query-input').value);
  });

  el('btn-sample-math').addEventListener('click', () => {
    el('query-input').value = '2x+3=7';
    void executeQuery('2x+3=7');
  });
  el('btn-sample-tr').addEventListener('click', () => {
    el('query-input').value = 'Hello friend';
    void executeQuery('Hello friend');
  });
  el('btn-sample-ambig').addEventListener('click', () => {
    el('query-input').value = 'این چیست؟';
    void executeQuery('این چیست؟');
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

  document.querySelectorAll('.mobile-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = btn.dataset.view;
      document.querySelectorAll('.mobile-tabs button').forEach((b) => b.classList.toggle('primary', b === btn));
      el('view-workspace').classList.toggle('mobile-active', v === 'workspace');
      el('view-rail').classList.toggle('mobile-active', v === 'rail');
      el('view-gutter').classList.toggle('mobile-active', v === 'gutter');
    });
  });
});
