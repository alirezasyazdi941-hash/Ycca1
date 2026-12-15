/**
 * ماژول قطعی و آفلاین اعتبارسنجی پاسخ (Deterministic Response Verifier Module)
 *   - verify.response: دریافت پاسخ نامزد + دامنه/پرسش، فراخوانی ماژول قطعی متناظر در Registry،
 *     سنجش تطابق عددی/منطقی/متنی و صدور meta.verifier in { "accept", "reject", "partial" }.
 * بدون فراخوانی شبکه‌ای، بدون eval، سازگار با VOID Output Contract.
 * @module ycca-mod-verify
 */

const MODULE_ID = 'verification.verifier';

function normalizeStr(s) {
  let out = String(s ?? '').normalize('NFC');
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  const ar = '٠١٢٣٤٥٦٧٨٩';
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(fa[i], String(i)).replaceAll(ar[i], String(i));
  }
  return out.replace(/ي/g, 'ی').replace(/ك/g, 'ک').toLowerCase().trim();
}

function makeReject(reason, steps = [], conflicts = []) {
  return {
    claims: [],
    evidence: [],
    conflicts: conflicts.length
      ? conflicts
      : [{ id: 'cf:verify:response:reject', type: 'verification_failed', between: ['candidate_response', reason], confidence: 1.0 }],
    confidence: 0,
    meta: { module: MODULE_ID, capability: 'verify.response', steps: steps.length ? steps : [`Reject: ${reason}`], verifier: 'reject', error: reason },
  };
}

function selectTargetModule(registry, domain, capability) {
  if (!registry) return null;
  if (capability) {
    const byCap = registry.list({ enabledOnly: true, capability });
    if (byCap.length > 0) return byCap[0].id;
  }
  const d = String(domain || '').toLowerCase();
  if (d) {
    const byDom = registry.list({ enabledOnly: true, domain: d });
    const nonVerify = byDom.find((m) => m.id !== MODULE_ID);
    if (nonVerify) return nonVerify.id;
  }
  return null;
}

async function handleVerifyResponse(input = {}, context = {}) {
  const query = String(input.query ?? '').trim();
  const candidate = input.response ?? input.candidate ?? input.answer;
  const domain = input.domain || '';
  const targetCap = input.targetCapability || null;
  const registry = context?.registry || null;

  if (!query && candidate === undefined) {
    return makeReject('Both query and response are missing for verification');
  }

  const steps = [`Verify candidate response for domain="${domain || 'auto'}" on query="${query}"`];
  const targetModuleId = input.moduleId || selectTargetModule(registry, domain, targetCap);
  if (!targetModuleId || !registry?.get(targetModuleId)) {
    steps.push('No deterministic target module resolved in registry');
    const ref = 'ev:verify:response:unresolved';
    return {
      claims: [
        {
          id: 'verification.verifier:cl:partial',
          module: MODULE_ID,
          capability: 'verify.response',
          text: `راستی‌آزمایی جزئی: ابزار تخصصی مشخصی برای دامنهٔ «${domain || 'نامشخص'}» یافت نشد.`,
          value: { verified: false, status: 'partial' },
          confidence: 0.4,
          evidence: [ref],
        },
      ],
      evidence: [{ ref, id: ref, source: 'ycca-mod-verify#router', quote: steps.join(' ; '), detail: steps.join(' ; '), score: 0.4, strength: 0.4 }],
      conflicts: [],
      confidence: 0.4,
      meta: { module: MODULE_ID, capability: 'verify.response', steps, verifier: 'partial' },
    };
  }

  steps.push(`Invoking deterministic verifier module "${targetModuleId}"${targetCap ? ` (${targetCap})` : ''}`);
  const toolRes = await registry.invoke(
    targetModuleId,
    { ...input, query: query || String(candidate), capability: targetCap || undefined },
    { ...context, capability: targetCap || undefined }
  );

  const out = toolRes?.output;
  if (!toolRes?.ok || !out || out.meta?.verifier === 'reject' || out.claims.length === 0) {
    steps.push(`Target module "${targetModuleId}" rejected input or produced no claims`);
    return makeReject(
      out?.meta?.error || toolRes?.error || 'Target module rejected input',
      steps,
      out?.conflicts || []
    );
  }

  const groundClaim = out.claims[0];
  const groundVal = groundClaim.value;
  let agreed = true;
  let matchMode = 'tool_executed';

  if (candidate !== undefined && candidate !== null && String(candidate).trim() !== '') {
    const candNorm = normalizeStr(candidate);
    if (typeof groundVal === 'number') {
      const nums = candNorm.match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
      agreed = nums.some((n) => Math.abs(n - groundVal) <= Math.max(1e-3, Math.abs(groundVal) * 1e-3));
      matchMode = 'numeric_compare';
    } else if (groundVal && typeof groundVal === 'object' && typeof groundVal.root === 'number') {
      const nums = candNorm.match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
      agreed = nums.some((n) => Math.abs(n - groundVal.root) < 1e-4);
      matchMode = 'root_compare';
    } else if (groundVal && typeof groundVal === 'object' && typeof groundVal.compatible === 'boolean') {
      const expectedStr = String(groundVal.compatible);
      agreed = candNorm.includes(expectedStr) || (groundVal.compatible ? /هم‌ارز|true|match/.test(candNorm) : /نیست|false|mismatch/.test(candNorm));
      matchMode = 'boolean_compare';
    } else {
      const refTextNorm = normalizeStr(groundClaim.text);
      const refTokens = new Set(refTextNorm.split(/\s+/).filter((w) => w.length >= 2));
      const candTokens = candNorm.split(/\s+/).filter((w) => w.length >= 2);
      const overlap = candTokens.filter((w) => refTokens.has(w)).length;
      agreed = candTokens.length === 0 ? true : overlap / Math.max(1, candTokens.length) >= 0.35;
      matchMode = 'token_overlap';
    }
  }

  steps.push(`Verification (${matchMode}): agreed=${agreed}`);
  if (!agreed) {
    return makeReject(
      `Candidate response "${candidate}" disagrees with deterministic result (${groundClaim.text})`,
      steps,
      [
        {
          id: 'cf:verify:response:mismatch',
          type: 'verification_mismatch',
          between: [String(candidate), groundClaim.text],
          confidence: 1.0,
        },
      ]
    );
  }

  const ref = 'ev:verify:response:1';
  const childVerifier = out.meta?.verifier || 'accept';
  const finalVerifier = childVerifier === 'partial' ? 'partial' : 'accept';
  return {
    claims: [
      {
        id: 'verification.verifier:cl:1',
        module: MODULE_ID,
        capability: 'verify.response',
        text: `تأیید راستی‌آزمایی توسط ${targetModuleId}: ${groundClaim.text}`,
        textEn: `Verified by ${targetModuleId}: ${groundClaim.textEn || groundClaim.text}`,
        value: { verified: true, targetModuleId, matchMode, groundValue: groundVal },
        confidence: out.confidence,
        evidence: [ref],
      },
    ],
    evidence: [
      {
        ref,
        id: ref,
        source: `ycca-mod-verify->${targetModuleId}`,
        quote: `${matchMode}: ${groundClaim.text}`,
        detail: steps.join(' ; '),
        score: out.confidence,
        strength: out.confidence,
      },
    ],
    conflicts: [],
    confidence: out.confidence,
    meta: {
      module: MODULE_ID,
      capability: 'verify.response',
      verifiedModule: targetModuleId,
      verifiedDomain: domain || targetModuleId,
      steps,
      verifier: finalVerifier,
    },
  };
}

export function buildVerifyModule() {
  const manifest = {
    id: MODULE_ID,
    version: '1.0.0',
    domain: ['verification', 'audit', 'metacognition'],
    capabilities: ['verify.response'],
    description: 'Deterministic cross-module verifier checking candidate responses against authoritative offline domain solvers.',
    input_schema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string' },
        response: { type: ['string', 'number', 'object'] },
        domain: { type: 'string' },
        moduleId: { type: 'string' },
        targetCapability: { type: 'string' },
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
    sideEffects: [],
    permissions: ['compute', 'registry:read'],
    fallback: ['knowledge.rag'],
    enabled: true,
    tests: ['verify 0.5*2*(3+4)^2 == 49 => accept'],
    examples: ['verify.response(domain="math", query="2x+3=7", response="x=2")'],
  };

  const handlers = {
    'verify.response': (input, ctx) => handleVerifyResponse(input, ctx),
  };

  const handler = async (input, ctx = {}) => handleVerifyResponse(input, ctx);
  return { manifest, handlers, handler };
}
