// Keeps the gold answer out of the encoder and measures reasoning on question-only prompts.
import { REASONING_CLASSES, SPECIAL_IDS } from './nlc-constants.js';
import { AutogradTape } from './nlc-tensor.js';

const CANON = { yes: 'yes', no: 'no', unknown: 'unknown', 'بله': 'yes', 'خیر': 'no', 'نامشخص': 'unknown' };
const CHOICES = { en: ['yes', 'no', 'unknown'], fa: ['بله', 'خیر', 'نامشخص'] };
const ANSWER_RE = /^([\s\S]*[?؟])\s*(yes|no|unknown|بله|خیر|نامشخص)\s*[.]?\s*$/iu;

export function splitAnswer(text) {
  const m = ANSWER_RE.exec(String(text || ''));
  if (!m) return null;
  const answer = m[2].toLowerCase();
  return { question: m[1], answer, label: CANON[answer] };
}

export function questionOnly(text) {
  return splitAnswer(text)?.question ?? String(text || '');
}

function logProb(logits, ids, start) {
  const [, V] = logits.shape;
  let sum = 0;
  for (let t = start; t < ids.length; t++) {
    const o = (t - 1) * V;
    let max = -Infinity;
    for (let v = 0; v < V; v++) max = Math.max(max, logits.data[o + v]);
    let z = 0;
    for (let v = 0; v < V; v++) z += Math.exp(logits.data[o + v] - max);
    sum += logits.data[o + ids[t]] - max - Math.log(z);
  }
  return sum;
}

function pickSpread(list, max) {
  if (list.length <= max) return list;
  return Array.from({ length: max }, (_, i) => list[Math.floor((i * list.length) / max)]);
}

/** Decoder: 3-way choice after the question. Head: reasoning classifier on the question only. */
export async function evaluateReasoning(model, records, maxSamples = 60) {
  const usable = pickSpread((records || []).filter((r) => splitAnswer(r.input)), maxSamples);
  const enc = (s, addEos) =>
    model.tokenizer.encode(s, { addBos: true, addEos, addLangTag: true, maxLen: model.maxSeqLen });
  let decoder = 0;
  let head = 0;
  for (let i = 0; i < usable.length; i++) {
    const { question, answer, label } = splitAnswer(usable[i].input);
    const choices = CHOICES[CHOICES.en.includes(answer) ? 'en' : 'fa'];
    const prompt = enc(question, false);
    const scores = choices.map((choice) => {
      const full = enc(`${question} ${choice}`, false);
      const tape = new AutogradTape();
      tape.evalMode = true;
      return logProb(model.decodeCausal(tape, full.filter((id) => id !== SPECIAL_IDS.PAD).slice(0, -1)).logits, full, prompt.length);
    });
    if (choices[scores.indexOf(Math.max(...scores))] === answer) decoder++;

    const tape = new AutogradTape();
    tape.evalMode = true;
    const out = model.forwardSingle(tape, enc(question, true), { runDecoder: false }).reasoningLogits.data;
    let best = 0;
    for (let j = 1; j < REASONING_CLASSES.length; j++) if (out[j] > out[best]) best = j;
    if (REASONING_CLASSES[best] === label) head++;
    if (i % 5 === 4) await new Promise((r) => setTimeout(r, 0));
  }
  const n = usable.length;
  return { total: n, decoderAcc: n ? (100 * decoder) / n : null, headAcc: n ? (100 * head) / n : null };
}
