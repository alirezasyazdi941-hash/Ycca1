// ycca-nlc-adapter.js
import { NLCHybridModel } from './nlc-model.js';
import { BilingualTokenizer, normalizePersianText } from './nlc-tokenizer.js';
import { evaluateReasoning } from './nlc-reasoning.js';
import { loadLatestCheckpoint } from './nlc-storage.js';

const tokenizer = new BilingualTokenizer();
let model = null;

(async () => {
  const ckpt = await loadLatestCheckpoint().catch(() => null);
  if (ckpt) model = await NLCHybridModel.fromCheckpoint(ckpt);

  window.YCCA_NLC = {
    normalize: normalizePersianText,

    async analyze(text) {
      if (!model) return null;
      const ids = tokenizer.encode(text).ids;
      const y = model.forward(ids); // مطابق API واقعی مدل خودتان تطبیق دهید
      return {
        lang: /[\u0600-\u06FF]/.test(text) ? 'fa' : 'en',
        domains: [y.category || 'general'],
        category: y.category || 'general',
        ambiguity: Math.max(0, 1 - (y.confidence || 0.5)),
        uncertainty: Math.max(0, 1 - (y.confidence || 0.5)),
        relations: y.relations || [],
        entities: y.entities || []
      };
    },

    async reason(premise, hypothesis) {
      if (!model) return null;
      return evaluateReasoning(model, premise, hypothesis);
    },

    async generate(prompt, constraints) {
      if (!model || typeof model.generate !== 'function') return null;
      return model.generate(prompt, constraints);
    },

    async embed(text) {
      if (!model || typeof model.encode !== 'function') return null;
      return model.encode(text);
    }
  };
})();