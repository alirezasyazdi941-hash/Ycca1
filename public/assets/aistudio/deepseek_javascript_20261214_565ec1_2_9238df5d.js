/* ================== Model + Dictionary Bridge ================== */

const MODEL_CONFIG = {
  endpoint: localStorage.getItem("rare-model-endpoint") || "",
  apiKey: localStorage.getItem("rare-model-key") || "",
  model: localStorage.getItem("rare-model-name") || "qwen2.5:7b",
  autoCopy: localStorage.getItem("rare-auto-copy") !== "0"
};

// ۱) استخراج واژه‌نامهٔ تطبیق‌خورده از دیکشنری نادر
function extractGlossary(text, from, to, style) {
  const tokens = tokenize(text);
  const norm = tokens.map(normalize);
  const glossary = [];
  const unknown = [];
  const seen = new Set();

  let i = 0;
  while (i < norm.length) {
    let matched = null;
    for (let len = Math.min(7, norm.length - i); len >= 1; len--) {
      const phrase = norm.slice(i, i + len).join(" ");
      const hit = len === 1
        ? (lookupExact(from, phrase, style) || fuzzyLookup(from, phrase, style))
        : lookupExact(from, phrase, style);

      if (!hit) continue;
      const targetTerm = getTerm(hit.concept, to, style);
      if (!targetTerm) continue;

      matched = { len, source: tokens.slice(i, i + len).join(" "), target: targetTerm };
      break;
    }

    if (matched) {
      const key = normalize(matched.source) + "=>" + matched.target;
      if (!seen.has(key)) {
        seen.add(key);
        glossary.push({ source: matched.source, target: matched.target });
      }
      i += matched.len;
    } else {
      unknown.push(tokens[i]);
      i++;
    }
  }

  return { glossary, unknown };
}

// ۲) ساخت Prompt فشرده برای مدل
function buildGlossaryPrompt(text, from, to, style, glossary, unknown) {
  const g = glossary.map(x => `${x.source} = ${x.target}`).join("\n");
  return [
    `زبان مبدأ: ${from} | مقصد: ${to} | سبک: ${style}`,
    `متن: ${text}`,
    g ? `واژه‌نامهٔ اجباری (عیناً استفاده کن):\n${g}` : "واژه‌نامه: خالی",
    unknown.length ? `واژه‌های ناشناخته: ${unknown.join("، ")}` : "واژه‌های ناشناخته: ندارد",
    `فقط JSON بده: {"translation":"...","unknown_terms":[]}`
  ].join("\n\n");
}

// ۳) فراخوانی مدل (Ollama یا OpenAI-compatible)
async function callModelForTranslation(prompt) {
  const ep = (MODEL_CONFIG.endpoint || "").trim();
  if (!ep) return null;

  const isOllama = /:11434|ollama/i.test(ep);
  const url = isOllama
    ? ep.replace(/\/+$/, "") + "/api/chat"
    : ep.replace(/\/+$/, "") + "/chat/completions";

  const headers = { "Content-Type": "application/json" };
  if (!isOllama && MODEL_CONFIG.apiKey) {
    headers["Authorization"] = "Bearer " + MODEL_CONFIG.apiKey;
  }

  const body = isOllama
    ? {
        model: MODEL_CONFIG.model,
        stream: false,
        messages: [
          { role: "system", content: "تو مترجم دقیق و JSON-only هستی." },
          { role: "user", content: prompt }
        ]
      }
    : {
        model: MODEL_CONFIG.model,
        temperature: 0.2,
        messages: [
          { role: "system", content: "تو مترجم دقیق و JSON-only هستی." },
          { role: "user", content: prompt }
        ]
      };

  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error("Model HTTP " + res.status);

  const data = await res.json();
  const raw = isOllama
    ? (data.message && data.message.content)
    : (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content);

  if (!raw) return null;

  // استخراج JSON از خروجی (حتی اگر مدل متن اضافه گذاشته باشد)
  const m = String(raw).match(/\{[\s\S]*\}/);
  if (!m) return { translation: String(raw).trim(), unknown_terms: [] };

  try {
    return JSON.parse(m[0]);
  } catch {
    return { translation: String(raw).trim(), unknown_terms: [] };
  }
}

// ۴) اجرای زنجیره: دیکشنری → مدل → کپی
async function translateWithDictAndModel() {
  const text = el.source.value.trim();
  if (!text) return;

  syncState();
  const from = state.sourceLang;
  const to = state.targetLang;
  const style = state.style;

  // مرحلهٔ ۱: دیکشنری نادر
  const local = localTranslateText(text, from, to, style);
  const { glossary, unknown } = extractGlossary(text, from, to, style);

  // پوشش کامل → نیازی به مدل نیست
  if (local.text && !local.unknown.length && local.engine !== "none") {
    el.target.textContent = local.text;
    setEngine(local.engine);
    setStatus("ترجمهٔ کامل با دیکشنری نادر");
    if (MODEL_CONFIG.autoCopy) await copyText(local.text);
    return;
  }

  // مرحلهٔ ۲: مدل با واژه‌نامه
  try {
    setStatus("ارسال به مدل با واژه‌نامه…", true);
    const prompt = buildGlossaryPrompt(text, from, to, style, glossary, unknown);
    const result = await callModelForTranslation(prompt);

    if (result && result.translation) {
      // اعمال اجباری واژه‌نامه روی خروجی مدل (جلوگیری از تغییر اصطلاحات)
      let finalText = result.translation;
      for (const { source, target } of glossary) {
        finalText = finalText.replace(new RegExp(source, "gi"), target);
      }
      finalText = styleText(finalText, to, style);

      el.target.textContent = finalText;
      setEngine("model+dict");
      el.unknownInfo.textContent = (result.unknown_terms || unknown).length
        ? "ناشناخته‌ها: " + (result.unknown_terms || unknown).slice(0, 8).join("، ")
        : "";
      setStatus("ترجمه با مدل + واژه‌نامه");
      if (MODEL_CONFIG.autoCopy) await copyText(finalText);
      return;
    }
  } catch (err) {
    console.warn("Model translate failed:", err);
    showToast("مدل جواب نداد؛ خروجی دیکشنری استفاده شد.", "error");
  }

  // مرحلهٔ ۳: Fallback به دیکشنری
  if (local.text) {
    el.target.textContent = local.text;
    setEngine(local.engine);
    setStatus("Fallback دیکشنری نادر");
    if (MODEL_CONFIG.autoCopy) await copyText(local.text);
  }
}

// ۵) API بیرونی برای NLC / کنترلر APCA / کنسول
window.NaderTool = {
  translateDict: (text, from, to, style = "default") =>
    localTranslateText(text, from, to, style),
  glossary: (text, from, to, style = "default") =>
    extractGlossary(text, from, to, style),
  copy: (text) => copyText(text),
  translateAndCopy: translateWithDictAndModel,
  getDictionarySize: () => state.concepts.size
};