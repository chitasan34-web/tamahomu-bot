/* タマホーム風マルコフ連鎖エンジン（ブラウザ / Node 共用） */
(function (global) {
  const END_PUNCT = "。！？!?";
  const SENTENCE_CHAR = /[0-9A-Za-z\u3040-\u30ff\u4e00-\u9fff]/;

  function decodeB64Utf8(b64) {
    const bin = atob(b64 || "");
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }

  function pickWeighted(options) {
    let total = 0;
    for (let i = 0; i < options.length; i++) total += options[i][1];
    let r = Math.random() * total;
    for (let i = 0; i < options.length; i++) {
      r -= options[i][1];
      if (r <= 0) return options[i][0];
    }
    return options[options.length - 1][0];
  }

  function truncateAtPunct(text, maxChars) {
    if (text.length <= maxChars) return text;
    const cut = text.slice(0, maxChars);
    for (let i = cut.length - 1; i >= Math.max(2, Math.floor(maxChars / 2)); i--) {
      if (END_PUNCT.includes(cut[i])) return cut.slice(0, i + 1);
    }
    return cut;
  }

  function validReply(text, model, ng) {
    if (!text) return false;
    if (text.length < model.minChars || text.length > model.maxChars) return false;
    if (!END_PUNCT.includes(text[text.length - 1])) return false;
    if (/[\r\n]/.test(text)) return false;
    if (/[<>]|https?:\/\/|@/.test(text)) return false;
    if (!SENTENCE_CHAR.test(text)) return false;
    for (let i = 0; i < ng.length; i++) {
      if (text.includes(ng[i])) return false;
    }
    return true;
  }

  function generateOnce(model, startState) {
    let state = startState || model.bos;
    let out = startState || "";
    const maxSteps = model.maxChars * 3;
    for (let step = 0; step < maxSteps && out.length < model.maxChars; step++) {
      const options = model.table[state];
      if (!options || !options.length) break;
      const ch = pickWeighted(options);
      if (ch === model.eos) break;
      out += ch;
      state = (state + ch).slice(-model.order);
      if (END_PUNCT.includes(ch) && out.length >= 5) break;
    }
    return out;
  }

  function getSentenceStarts(model) {
    if (model._starts) return model._starts;
    const set = new Set();
    for (const s of model.sentences) {
      if (s.length >= model.order) set.add(s.slice(0, model.order));
    }
    model._starts = set;
    return set;
  }

  function generateReply(model, userText) {
    if (!model || !model.table || !model.sentences || !model.sentences.length) {
      return { text: "そう。", source: "fallback" };
    }
    if (!model._ng) {
      try {
        model._ng = JSON.parse(decodeB64Utf8(model.ngWordsB64));
      } catch (e) {
        model._ng = [];
      }
    }
    const ng = model._ng;
    const cleanUser = (userText || "").trim();
    let seeded = null;
    if (cleanUser.length >= model.order && Math.random() < 0.35) {
      const starts = getSentenceStarts(model);
      for (let i = 0; i + model.order <= cleanUser.length; i++) {
        const sub = cleanUser.slice(i, i + model.order);
        if (starts.has(sub)) {
          seeded = sub;
          break;
        }
      }
    }

    let shortest = null;
    for (let attempt = 0; attempt < 90; attempt++) {
      const useSeed = !!seeded && attempt < 35;
      const useEcho = !useSeed && Math.random() < 0.18;
      let raw;
      let source;
      if (useEcho) {
        raw = model.sentences[Math.floor(Math.random() * model.sentences.length)];
        source = "echo";
      } else {
        raw = generateOnce(model, useSeed ? seeded : null);
        source = useSeed ? "seeded" : "markov";
      }
      if (!raw) continue;
      raw = raw.replace(/^[\s\u3000、。,.!！?？]+/, "").replace(/[\s\u3000]+$/, "");
      if (raw.length > model.maxChars) raw = truncateAtPunct(raw, model.maxChars);
      if (!validReply(raw, model, ng)) continue;
      if (cleanUser && raw === cleanUser) continue;
      const result = { text: raw, source: source };
      if (raw.length >= model.minChars) return result;
      if (!shortest) shortest = result;
    }
    if (shortest) return shortest;

    const indices = Array.from(model.sentences.keys());
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    for (let k = 0; k < Math.min(60, indices.length); k++) {
      const s = model.sentences[indices[k]];
      if (validReply(s, model, ng)) return { text: s, source: "sentence-fallback" };
    }
    return { text: "そう。", source: "fallback" };
  }

  const api = { generateReply, decodeB64Utf8 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.TamahomeEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
