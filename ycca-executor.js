/**
 * Stage 4 & Stage 6+: Plan Executor (Sequential/Parallel, Budget, Retries, Fallback, Plan Reuse)
 * and Hybrid Metacognitive Supervisor (Symbolic + Embedding Contradiction + NLC Uncertainty).
 * @module ycca-executor
 */

import { clamp01 } from './ycca-registry.js';

export class PlanExecutor {
  constructor(registry) {
    this.registry = registry;
  }

  /**
   * Execute a Plan DSL against a CognitiveWorkspace, honoring maxSteps & maxLatencyMs.
   */
  async execute(plan, workspace, options = {}) {
    const maxSteps = Number(options.maxSteps ?? workspace.budget.maxSteps ?? 8);
    const maxLatencyMs = Number(options.maxLatencyMs ?? workspace.budget.maxLatencyMs ?? 4000);
    const maxRetries = Number(options.maxRetries ?? 1);
    const allowSideEffects = Boolean(options.allowSideEffects ?? false);
    const onStepEvent = typeof options.onStepEvent === 'function' ? options.onStepEvent : null;

    workspace.setStatus('executing');
    workspace.setIntent(plan.strategy);

    const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const steps = (plan.steps || []).slice(0, maxSteps);

    const groups = [];
    const groupMap = new Map();
    for (const step of steps) {
      const gKey = step.parallelGroup || step.stepId;
      if (!groupMap.has(gKey)) {
        const arr = [];
        groupMap.set(gKey, arr);
        groups.push(arr);
      }
      groupMap.get(gKey).push(step);
    }

    for (const group of groups) {
      const elapsedSoFar = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart;
      if (elapsedSoFar > maxLatencyMs) {
        workspace.addTrace({
          stepId: 'budget_guard',
          moduleId: 'executor',
          status: 'budget_exhausted',
          ms: 0,
          detail: `Stopped before group: elapsed ${elapsedSoFar.toFixed(1)}ms > maxLatencyMs ${maxLatencyMs}ms`,
        });
        break;
      }

      await Promise.all(
        group.map(async (step) => {
          if (workspace.toolTraces.length >= maxSteps) return;
          if (onStepEvent) onStepEvent({ phase: 'running', moduleId: step.moduleId, stepId: step.stepId });

          let attempt = 0;
          let result = null;
          while (attempt <= maxRetries) {
            attempt += 1;
            const remaining = Math.max(200, maxLatencyMs - ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart));
            result = await this.registry.invoke(step.moduleId, step.input, {
              timeoutMs: Math.min(Number(options.stepTimeoutMs ?? 2000), remaining),
              allowSideEffects: Boolean(allowSideEffects || step.sideEffectApproval),
              workspace,
              registry: this.registry,
              capability: step.capability,
              nlcAdapter: options.nlcAdapter || null,
              embeddingCortex: options.embeddingCortex || null,
            });
            if (result.ok) break;
          }

          const claimsProduced = result.output?.claims?.length || 0;
          const conflictsProduced = result.output?.conflicts?.length || 0;
          const stepVerifier = result.output?.meta?.verifier || null;
          const stepTraceSteps = Array.isArray(result.output?.meta?.steps) ? result.output.meta.steps : [];

          workspace.addTrace({
            stepId: step.stepId,
            moduleId: step.moduleId,
            capability: step.capability,
            status: result.ok ? (result.usedFallback ? 'fallback_ok' : 'ok') : 'error',
            attempts: attempt,
            usedFallback: Boolean(result.usedFallback),
            fallbackModuleId: result.fallbackModuleId || null,
            ms: result.ms,
            error: result.error || result.primaryError || null,
            claimsProduced,
            conflictsProduced,
            verifier: stepVerifier,
            stepsCount: stepTraceSteps.length,
            effective: claimsProduced > 0,
            meta: result.output?.meta || {},
          });

          if (result.ok && (claimsProduced > 0 || conflictsProduced > 0 || stepVerifier === 'reject')) {
            workspace.addModuleResult(step.moduleId, result.output);
          }

          if (onStepEvent) {
            onStepEvent({
              phase: result.ok ? 'done' : 'error',
              moduleId: step.moduleId,
              stepId: step.stepId,
              ms: result.ms,
              claimsProduced,
              error: result.error || null,
            });
          }
        })
      );
    }

    workspace.setStatus('executed');
    return workspace;
  }
}

/**
 * Hybrid Metacognitive Supervisor: Symbolic + Semantic Embedding Conflict Check + Calibrated Uncertainty
 */
export class MetacognitiveSupervisor {
  evaluate(plan, workspace, options = {}) {
    const reasons = [];
    const warnings = [];
    const nlc = plan?.nlcCalibration || null;
    const strategy = plan?.strategy || 'knowledge_retrieval';

    const conflicts = workspace.detectConflicts(nlc, {
      embeddingCortex: options.embeddingCortex || null,
    });
    if (conflicts.length > 0) {
      reasons.push(`Detected ${conflicts.length} contradiction(s) across claims.`);
    }

    if (plan?.meta?.ood) {
      warnings.push(`Distribution shift detected (Mahalanobis=${Number(plan.meta.mahalanobis || 0).toFixed(2)}).`);
    }

    const claims = workspace.claims || [];
    const evidence = workspace.evidence || [];
    const claimsWithEvidence = claims.filter((c) => Array.isArray(c.evidence) && c.evidence.length > 0);
    const evidenceCoverage = claims.length > 0 ? claimsWithEvidence.length / claims.length : 0;

    if (claims.length > 0 && evidenceCoverage < 0.5) {
      warnings.push(`Low evidence coverage (${Math.round(evidenceCoverage * 100)}%).`);
    }

    const ragTrace = workspace.toolTraces.find((t) => t.moduleId === 'knowledge.rag' && t.status !== 'error');
    const hasRagCitation = evidence.some((e) => e.module === 'knowledge.rag' && e.source);
    if (ragTrace && !hasRagCitation && claims.length === 0) {
      warnings.push('RAG returned no cited documents above relevance threshold.');
    }

    const budgetExhausted = workspace.toolTraces.some((t) => t.status === 'budget_exhausted');
    if (budgetExhausted) {
      warnings.push('Execution hit latency/step budget ceiling.');
    }

    const sideEffectBlocked = workspace.toolTraces.some((t) =>
      String(t.error || '').includes('allowSideEffects')
    );
    if (sideEffectBlocked) {
      warnings.push('One or more side-effecting steps blocked pending user confirmation.');
    }

    const meanClaimConf =
      claims.length > 0
        ? claims.reduce((s, c) => s + clamp01(c.confidence), 0) / claims.length
        : 0;
    const nlcConf = nlc?.uncertainty?.confidence;
    const epistemicScore = nlc?.uncertainty?.epistemicScore ?? (1 - meanClaimConf);

    let calibratedConfidence =
      typeof nlcConf === 'number' && claims.length > 0
        ? clamp01(0.78 * meanClaimConf + 0.22 * nlcConf)
        : clamp01(meanClaimConf);

    if (conflicts.length > 0) calibratedConfidence = Math.min(calibratedConfidence, 0.45);
    if (evidenceCoverage < 0.5 && claims.length > 0) calibratedConfidence *= 0.7;

    const verifierCounts = { accept: 0, partial: 0, reject: 0 };
    let totalVerifierSteps = 0;
    for (const tr of workspace.toolTraces) {
      const v = tr.verifier || tr.meta?.verifier;
      if (v === 'accept' || v === 'partial' || v === 'reject') verifierCounts[v] += 1;
      const sc = tr.stepsCount ?? (Array.isArray(tr.meta?.steps) ? tr.meta.steps.length : 0);
      totalVerifierSteps += sc;
    }

    const totalExplicitVerifiers = verifierCounts.accept + verifierCounts.partial + verifierCounts.reject;
    if (verifierCounts.reject > 0) {
      warnings.push(`Deterministic verifier rejected ${verifierCounts.reject} step(s).`);
    }

    let verdict = 'accept';
    const effectiveModules = Array.from(new Set(claims.map((c) => c.module)));

    if (strategy === 'clarification') {
      verdict = 'clarification';
      reasons.push(...(plan.reasons || ['Query is ambiguous and requires user clarification.']));
    } else if (strategy === 'abstention') {
      verdict = 'abstain';
      reasons.push(...(plan.reasons || ['Router flagged high risk or invalid input for abstention.']));
    } else if (verifierCounts.reject > 0 && claims.length === 0) {
      verdict = 'abstain';
      reasons.push('Deterministic module verifier rejected input (no valid claims).');
    } else if (conflicts.length > 0) {
      verdict = 'independent_verification';
    } else if (claims.length === 0 || evidence.length === 0) {
      if ((plan?.domains || []).length === 0) {
        verdict = 'clarification';
        reasons.push('No domain modules matched and query intent is unclear.');
      } else {
        verdict = 'abstain';
        reasons.push('No verified claims or supporting evidence produced.');
      }
    } else if (calibratedConfidence < (options.minAcceptConfidence ?? 0.35)) {
      verdict = 'abstain';
      reasons.push(`Calibrated confidence (${calibratedConfidence.toFixed(2)}) below safe threshold.`);
    } else if (evidenceCoverage < 0.5 || (epistemicScore > 0.75 && claims.length < 2) || (verifierCounts.partial > 0 && verifierCounts.accept === 0)) {
      verdict = 'independent_verification';
      reasons.push('Partial evidence coverage, partial verifier status, or elevated epistemic uncertainty.');
    } else {
      verdict = 'accept';
      reasons.push(
        `Verified ${claims.length} claim(s) backed by ${evidence.length} evidence item(s) across ${effectiveModules.length} effective module(s).`
      );
    }

    const apcaFeedback = {
      verifierCounts,
      totalSteps: totalVerifierSteps,
      verificationStrength:
        totalExplicitVerifiers > 0
          ? Number(((verifierCounts.accept + 0.5 * verifierCounts.partial) / totalExplicitVerifiers).toFixed(3))
          : Number(evidenceCoverage.toFixed(3)),
    };

    return {
      verdict,
      confidence: Number(clamp01(calibratedConfidence).toFixed(4)),
      evidenceCoverage: Number(evidenceCoverage.toFixed(4)),
      epistemicScore: Number(clamp01(epistemicScore).toFixed(4)),
      conflictCount: conflicts.length,
      effectiveModules,
      ragStats: ragTrace?.meta || null,
      verifierSignals: verifierCounts,
      totalSteps: totalVerifierSteps,
      apcaFeedback,
      reasons,
      warnings,
      auditTrail: {
        strategy,
        stepsExecuted: workspace.toolTraces.length,
        budgetExhausted,
        sideEffectBlocked,
        oodDetected: Boolean(plan?.meta?.ood),
        verifierSignals: verifierCounts,
        totalVerifierSteps,
      },
    };
  }
}
