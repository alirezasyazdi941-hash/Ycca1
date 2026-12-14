/**
 * Stage 5: Shared Cognitive Workspace (Blackboard)
 *
 * Holds structured taskId, goal, intent, claims[], evidence[], conflicts[],
 * toolTraces[], budget, status, and deterministic contradiction detection + synthesis.
 * @module ycca-workspace
 */

import { clamp01 } from './ycca-registry.js';

export class CognitiveWorkspace {
  constructor({ taskId = null, goal = '', intent = 'general', maxSteps = 8, maxLatencyMs = 4000 } = {}) {
    this.taskId = taskId || `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.goal = String(goal || '');
    this.intent = String(intent || 'general');
    this.claims = [];
    this.evidence = [];
    this.conflicts = [];
    this.toolTraces = [];
    this.budget = {
      maxSteps,
      stepsUsed: 0,
      maxLatencyMs,
      elapsedMs: 0,
    };
    this.status = 'initialized';
    this.createdAt = new Date().toISOString();
    this.updatedAt = this.createdAt;
  }

  setIntent(intent) {
    this.intent = String(intent || 'general');
    this.updatedAt = new Date().toISOString();
  }

  setStatus(status) {
    this.status = String(status);
    this.updatedAt = new Date().toISOString();
  }

  addModuleResult(moduleId, normalizedOutput) {
    if (!normalizedOutput) return;
    const seenEv = new Set(this.evidence.map((e) => e.id));
    for (const ev of normalizedOutput.evidence || []) {
      const evId = seenEv.has(ev.id) ? `${moduleId}:${ev.id}:${this.evidence.length}` : ev.id;
      seenEv.add(evId);
      this.evidence.push({ ...ev, id: evId, module: moduleId });
    }

    for (const cl of normalizedOutput.claims || []) {
      this.claims.push({
        ...cl,
        id: cl.id || `${moduleId}:cl:${this.claims.length + 1}`,
        module: cl.module || moduleId,
        confidence: clamp01(cl.confidence),
      });
    }

    if (Array.isArray(normalizedOutput.conflicts) && normalizedOutput.conflicts.length > 0) {
      for (const cf of normalizedOutput.conflicts) {
        this.conflicts.push({ ...cf, detectedAt: new Date().toISOString() });
      }
    }
    this.updatedAt = new Date().toISOString();
  }

  addTrace(trace) {
    this.toolTraces.push({
      ...trace,
      timestamp: trace.timestamp || new Date().toISOString(),
    });
    this.budget.stepsUsed = this.toolTraces.length;
    this.budget.elapsedMs = Number(
      this.toolTraces.reduce((s, t) => s + (Number(t.ms) || 0), 0).toFixed(2)
    );
    this.updatedAt = new Date().toISOString();
  }

  /**
   * Rule-based + calibrated contradiction detection across claims from all modules.
   * Detects:
   * - Explicit opposing boolean/polarity answers (yes vs no, بله vs خیر)
   * - Conflicting scalar values for the same subject/equation/expression
   * - Negation polarity opposition on overlapping concepts ("است" vs "نیست", "is" vs "is not")
   */
  detectConflicts(nlcCalibration = null) {
    const found = [];
    const seenPairs = new Set();

    const extractNumber = (txt) => {
      const m = /(?:=|برابر است با|equals)\s*(-?\d+(?:\.\d+)?)/i.exec(String(txt || ''));
      return m ? Number(m[1]) : null;
    };

    const extractPolarity = (txt) => {
      const t = String(txt || '').toLowerCase();
      if (/\b(yes|true)\b|پاسخ:\s*بله|درست است/u.test(t)) return 'pos';
      if (/\b(no|false)\b|پاسخ:\s*خیر|نادرست است|نیست/u.test(t)) return 'neg';
      return null;
    };

    const topicTokens = (txt) =>
      String(txt || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !['است', 'نیست', 'بله', 'خیر', 'yes', 'no', 'the', 'and', 'پاسخ'].includes(w));

    for (let i = 0; i < this.claims.length; i++) {
      for (let j = i + 1; j < this.claims.length; j++) {
        const a = this.claims[i];
        const b = this.claims[j];
        const pairKey = `${a.id}|${b.id}`;
        if (seenPairs.has(pairKey)) continue;

        // 1. Numeric value contradiction on overlapping topic
        const numA = extractNumber(a.text);
        const numB = extractNumber(b.text);
        if (numA !== null && numB !== null && Math.abs(numA - numB) > 1e-6) {
          const tokA = new Set(topicTokens(a.text));
          const overlap = topicTokens(b.text).filter((t) => tokA.has(t));
          if (overlap.length > 0 || (a.module === b.module && a.module === 'math.logic')) {
            seenPairs.add(pairKey);
            found.push({
              id: `conflict_${found.length + 1}`,
              type: 'numeric_contradiction',
              claimA: a.id,
              claimB: b.id,
              detail: `Conflicting numeric claims: ${numA} vs ${numB}`,
              severity: 'high',
            });
            continue;
          }
        }

        // 2. Polarity contradiction on shared topic tokens (or explicit yes/no polarity)
        const polA = extractPolarity(a.text);
        const polB = extractPolarity(b.text);
        if (polA && polB && polA !== polB) {
          const tokA = new Set(topicTokens(a.text));
          const tokB = topicTokens(b.text);
          const overlap = tokB.filter((t) => tokA.has(t));
          const minOverlap = tokA.size > 0 && tokB.length > 0 ? 1 : 0;
          if (overlap.length >= minOverlap || (tokA.size === 0 && tokB.length === 0)) {
            seenPairs.add(pairKey);
            found.push({
              id: `conflict_${found.length + 1}`,
              type: 'polarity_contradiction',
              claimA: a.id,
              claimB: b.id,
              detail: `Opposing polarity (${polA} vs ${polB}) across "${a.module}" and "${b.module}"`,
              severity: 'high',
            });
          }
        }
      }
    }

    // Attach NLC uncertainty note if epistemic score is elevated alongside conflicts
    if (nlcCalibration?.uncertainty?.isUncertain && found.length > 0) {
      for (const c of found) {
        c.epistemicScore = nlcCalibration.uncertainty.epistemicScore;
      }
    }

    // Merge uniquely
    const existingIds = new Set(this.conflicts.map((c) => `${c.claimA}|${c.claimB}`));
    for (const f of found) {
      if (!existingIds.has(`${f.claimA}|${f.claimB}`)) {
        this.conflicts.push(f);
      }
    }
    return this.conflicts;
  }

  /**
   * Build structured grounded bilingual synthesis separating deterministic/measured findings
   * from framework analysis ([تحلیل چارچوبی]), referencing claims & evidence, with optional
   * faithful NLC rewrite when trained.
   */
  synthesize(verdictResult, { lang = 'fa', nlcAdapter = null } = {}) {
    const verdict = verdictResult?.verdict || 'abstain';

    if (verdict === 'abstain') {
      return lang === 'en'
        ? `Abstention: Insufficient verified evidence to answer reliably (${(verdictResult?.reasons || []).join('; ')}).`
        : `امتناع صادقانه: شواهد معتبر و کافی برای پاسخ مطمئن وجود ندارد (${(verdictResult?.reasons || []).join('؛ ')}).`;
    }

    if (verdict === 'clarification') {
      return lang === 'en'
        ? `Clarification needed: Your query is ambiguous or underspecified (${(verdictResult?.reasons || []).join('; ')}). Please specify the exact question or domain.`
        : `نیاز به شفاف‌سازی: پرسش شما مبهم است یا اطلاعات کافی ندارد (${(verdictResult?.reasons || []).join('؛ ')}). لطفاً صورت دقیق‌تر مسئله یا دامنه را مشخص کنید.`;
    }

    const lines = [];
    if (verdict === 'independent_verification') {
      lines.push(
        lang === 'en'
          ? 'Verification Warning: Multi-source cross-check or conflict inspection active:'
          : 'پایش اعتبارسنجی: تحلیل چندماژولی و بررسی تعارض فعال است:'
      );
    }

    const sortedClaims = [...this.claims].sort((a, b) => b.confidence - a.confidence);
    const deterministicClaims = sortedClaims.filter(
      (c) => !c.text.includes('تحلیل چارچوبی') && !(c.textEn || '').includes('Framework Analysis')
    );
    const frameworkClaims = sortedClaims.filter(
      (c) => c.text.includes('تحلیل چارچوبی') || (c.textEn || '').includes('Framework Analysis')
    );

    if (deterministicClaims.length > 0) {
      lines.push(lang === 'en' ? '[Measured / Grounded Findings]' : '[یافته‌های قطعی و مستند]');
      for (const cl of deterministicClaims) {
        const evRefs = cl.evidence?.length ? ` [ev: ${cl.evidence.join(', ')}]` : '';
        const text = lang === 'en' && cl.textEn ? cl.textEn : cl.text;
        lines.push(`• (${cl.module} · ${Math.round(cl.confidence * 100)}%) ${text}${evRefs}`);
      }
    }

    if (frameworkClaims.length > 0) {
      lines.push(lang === 'en' ? '[Framework Analysis]' : '[تحلیل چارچوبی]');
      for (const cl of frameworkClaims) {
        const evRefs = cl.evidence?.length ? ` [ev: ${cl.evidence.join(', ')}]` : '';
        const text = lang === 'en' && cl.textEn ? cl.textEn : cl.text;
        lines.push(`• (${cl.module} · ${Math.round(cl.confidence * 100)}%) ${text}${evRefs}`);
      }
    }

    if (this.conflicts.length > 0) {
      lines.push(
        lang === 'en'
          ? `Conflicts (${this.conflicts.length}): ${this.conflicts.map((c) => c.detail).join(' | ')}`
          : `تعارض‌های شناسایی‌شده (${this.conflicts.length}): ${this.conflicts.map((c) => c.detail).join(' | ')}`
      );
    }

    const baseText = lines.join('\n');
    if (nlcAdapter && typeof nlcAdapter.faithfulRewrite === 'function' && verdict === 'accept') {
      const rw = nlcAdapter.faithfulRewrite(baseText, sortedClaims, { lang });
      return rw.text;
    }
    return baseText;
  }

  toJSON() {
    return {
      taskId: this.taskId,
      goal: this.goal,
      intent: this.intent,
      claims: this.claims,
      evidence: this.evidence,
      conflicts: this.conflicts,
      toolTraces: this.toolTraces,
      budget: { ...this.budget },
      status: this.status,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
