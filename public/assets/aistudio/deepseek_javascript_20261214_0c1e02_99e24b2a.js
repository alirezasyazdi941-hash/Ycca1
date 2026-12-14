// modules/custom.example.js
window.YCCA.registerModule({
  id: 'custom.example',
  version: '1.0.0',
  domains: ['general', 'math'],
  capabilities: ['echo', 'check'],
  deterministic: true,
  sideEffects: false,
  description: 'ماژول نمونه برای تست نصب',
  handler: async (args, ctx) => {
    return {
      claims: [
        { id: ctx.id('c'), text: 'پاسخ نمونه برای: ' + args.query, textEn: 'Example answer for: ' + args.query, confidence: 0.6, evidence: [ctx.id('e')] }
      ],
      evidence: [
        { id: ctx.id('e'), source: 'local:custom.example', detail: args.query, strength: 0.6 }
      ],
      confidence: 0.6
    };
  },
  tests: []
});