(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const DRAFT_KEY = "briefready.draft.v2";
  const OLLAMA_URL = "http://localhost:11434";

  // Listed in question priority order. "vague" words only affect their own category.
  const FIELDS = [
    { id: "deliverables", label: "Deliverables", q: "What exactly should we deliver (which pages or designs, and how many)?",
      re: /\b(web ?sites?|web ?pages?|landing page|pages?|apps?|logos?|flyers?|posters?|brochures?|online store|shop|blog|portfolio|banners?|videos?)\b/i,
      vague: ["a few", "some", "something", "etc"] },
    { id: "goal", label: "Goal", q: "What is the main result you want this project to achieve?",
      re: /\b(goal|objective|purpose|so that|we want to|i want to|aim|increase|attract|get more|sell)\b/i, vague: ["better", "something"] },
    { id: "timeline", label: "Timeline", q: "What is the exact date you need this by?",
      re: /\b(deadline|due|by (the )?(\d+|end|next|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun)|asap|soon|quickly|sometime|weeks?|months?|days?|today|tomorrow|launch|urgent)/i,
      vague: ["asap", "soon", "quickly", "sometime"],
      firm: /\b(\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|(in|within) \d+ (days?|weeks?|months?))\b/i },
    { id: "budget", label: "Budget", q: "What budget or price range have you set aside?",
      re: /(₹|\$|€|£|\b(budget|cost|price|rs|inr|usd|cheap|affordable)\b)/i, vague: ["cheap", "affordable", "not too big"],
      firm: /(₹|\$|€|£|\brs\.?|\binr|\busd)\s?\d|\b\d[\d,]*\s?(k|rupees|dollars|inr|usd|lakh)\b/i },
    { id: "audience", label: "Target audience", q: "Who is the main audience or customer?",
      re: /\b(audience|customers?|users?|clients|visitors|students|couples|parents|businesses)\b/i, vague: ["some"] },
    { id: "features", label: "Features", q: "Which features are must-haves (contact form, payments, booking)?",
      re: /\b(forms?|gallery|ordering|payments?|checkout|booking|login|search|chat|newsletter|map)\b/i, vague: ["some", "something", "etc"] },
    { id: "content", label: "Content and assets", q: "Who will provide the text, photos and logo, and when?",
      re: /\b(content|copy|text|photos?|images?|pictures?|assets|brand guide)\b/i, vague: ["some"] },
    { id: "style", label: "Style and brand", q: "Can you share two or three examples of a look you like, plus brand colours?",
      re: /\b(style|design|look|feel|colou?rs?|modern|clean|minimal|sleek|professional|brand|pop|nice|simple|cool|fresh)\b/i,
      vague: ["nice", "modern", "clean", "simple", "sleek", "pop", "cool", "good", "professional", "fresh"] }
  ];
  const byId = (id) => FIELDS.find((f) => f.id === id);
  const VAGUE = [...new Set(FIELDS.flatMap((f) => f.vague).concat("maybe", "probably"))];
  const HEDGE = /\b(maybe|probably|possibly|might|not sure|no idea|not decided|tbd|depends)\b/i;
  // Real words one letter away from a vague word.
  const REAL = new Set(["clear", "simply", "cheat", "cheer", "flesh", "fresher", "modem"]);

  // Edit distance where swapping two neighbouring letters counts as one edit.
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }

  function findVague(text) {
    const hits = [];
    const re = /\b(not too big|a few|[a-z]+)\b/gi;
    for (const m of text.matchAll(re)) {
      const word = m[0].toLowerCase();
      let term = VAGUE.includes(word) ? word : null;
      if (!term && word.length >= 5 && !REAL.has(word)) {
        term = VAGUE.find((v) => v.length >= 5 && v[0] === word[0] && distance(word, v) === 1) || null;
      }
      if (term) hits.push({ at: m.index, raw: m[0], term });
    }
    return hits;
  }

  // Replace typos with the intended word so category rules still match.
  const fix = (s) => findVague(s).reverse().reduce((out, h) => out.slice(0, h.at) + h.term + out.slice(h.at + h.raw.length), s);

  function sentences(text) {
    // Hide the dot in "Rs.", "e.g." so it does not end a sentence (same length keeps positions).
    const safe = text.replace(/\b(rs|e\.g|i\.e)\./gi, (m) => m.replace(/\./g, "_"));
    return [...safe.matchAll(/(?:[^.!?\n]|[.!?](?![\s.!?]|$))+[.!?]*/g)]
      .map((m) => text.slice(m.index, m.index + m[0].length).trim()).filter(Boolean);
  }

  function blank() {
    return FIELDS.map((f) => ({ id: f.id, value: "", quote: "", note: "", status: "missing", done: false }));
  }

  function analyzeLocal(text) {
    const parts = sentences(text);
    return blank().map((item) => {
      const f = byId(item.id);
      const hits = parts.filter((s) => f.re.test(fix(s)));
      if (!hits.length) return item;
      const isVague = (s) => HEDGE.test(s) || findVague(s).some((h) => f.vague.includes(h.term));
      const ok = hits.some((s) => f.firm ? f.firm.test(s) && !HEDGE.test(s) : !isVague(s));
      item.value = item.quote = hits.join(" ");
      item.status = ok ? "confirmed" : "unclear";
      if (ok && f.id === "timeline" && hits.some(isVague)) {
        item.value = item.quote.match(f.firm)?.[0] || item.value;
        item.note = "A date and a vague time word both appear. Verify the date with the client.";
      }
      return item;
    });
  }

  async function analyzeOllama(text) {
    const signal = AbortSignal.timeout(60000);
    const tags = await (await fetch(OLLAMA_URL + "/api/tags", { signal })).json();
    const names = (tags.models || []).map((m) => m.name);
    const model = names.find((n) => /llama3\.1|qwen2\.5-coder/.test(n)) || names[0];
    if (!model) throw new Error("no model installed");
    const prompt = "Extract a project brief from the client request. Reply with JSON only, with keys " +
      FIELDS.map((f) => f.id).join(", ") + '. Each is {"value": string}. Each value must be copied word for word ' +
      "from the request, or empty. Never invent details.\n\nRequest:\n" + text;
    const res = await fetch(OLLAMA_URL + "/api/generate", {
      method: "POST", signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt, stream: false, format: "json" })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = JSON.parse((await res.json()).response);
    // The AI may only fill gaps the rules missed, with exact quotes, marked unclear for review.
    return analyzeLocal(text).map((item) => {
      const v = String(data[item.id]?.value || "").trim();
      if (item.status === "missing" && v && text.includes(v)) Object.assign(item, { value: v, quote: v, status: "unclear", note: "Found by Ollama. Please check." });
      return item;
    });
  }

  let items = blank(), analyzed = false, source = "", custom = {}, run = 0, timer;

  function el(tag, props, ...kids) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids);
    return node;
  }

  function toast(msg) {
    $("toast").textContent = msg;
    $("toast").classList.remove("hidden");
    clearTimeout(timer);
    timer = setTimeout(() => $("toast").classList.add("hidden"), 2200);
  }

  function questions() {
    if (!analyzed) return [];
    const list = ["missing", "unclear"].flatMap((s) => items.filter((i) => i.status === s))
      .map((i) => ({ key: i.id, text: byId(i.id).q }));
    items.filter((i) => i.status === "confirmed" && i.note)
      .forEach((i) => list.push({ key: i.id + "-check", text: `Can you confirm that ${i.value} is the firm deadline?` }));
    return list.map((q) => ({ key: q.key, text: custom[q.key] ?? q.text }));
  }

  function renderSource() {
    $("highlightBox").classList.toggle("hidden", !analyzed);
    const marks = new Array(source.length).fill("");
    items.filter((i) => i.quote && i.status !== "missing").forEach((i) => sentences(i.quote).forEach((s) => {
      const at = source.indexOf(s);
      if (at >= 0) marks.fill(i.status, at, at + s.length);
    }));
    const vague = findVague(source);
    vague.forEach((h) => marks.fill("unclear", h.at, h.at + h.raw.length));
    const out = [];
    for (let a = 0, b; a < source.length; a = b) {
      for (b = a + 1; b < source.length && marks[b] === marks[a]; b++);
      const chunk = source.slice(a, b);
      out.push(marks[a] ? el("mark", { className: marks[a], textContent: chunk }) : chunk);
    }
    $("highlightedText").replaceChildren(...out);
    const words = [...new Set(vague.map((h) => h.raw.toLowerCase() === h.term ? h.term : `${h.raw} (${h.term})`))];
    $("vagueList").replaceChildren(...(words.length ? words.map((w) => el("li", { className: "tag unclear", textContent: w }))
      : [el("li", { className: "muted", textContent: analyzed ? "No vague words found." : "Analyze a request to scan it." })]));
  }

  function renderSummary() {
    $("summary").replaceChildren(...["confirmed", "unclear", "missing"].map((s) =>
      el("span", { className: "tag " + s, textContent: `${analyzed ? items.filter((i) => i.status === s).length : 0} ${s}` })));
    const qs = questions();
    $("questions").replaceChildren(...(qs.length ? qs.map((q) => {
      const box = el("textarea", { rows: 2, value: q.text, ariaLabel: "Client question" });
      box.addEventListener("input", () => { custom[q.key] = box.value; });
      return el("li", {}, box);
    }) : [el("li", { className: "muted", textContent: analyzed ? "Nothing left to ask." : "Questions will appear here." })]));
  }

  function renderChecklist() {
    if (!analyzed) return $("checklist").replaceChildren(el("p", { className: "card muted", textContent: "Paste a request and select Analyze request to build the brief." }));
    $("checklist").replaceChildren(...items.map((item) => {
      const label = byId(item.id).label;
      const check = el("input", { type: "checkbox", checked: item.done });
      check.addEventListener("change", () => { item.done = check.checked; });
      const select = el("select", { ariaLabel: label + " status", className: item.status },
        ...["confirmed", "unclear", "missing"].map((s) => el("option", { value: s, textContent: s })));
      select.value = item.status;
      const area = el("textarea", { rows: 2, value: item.value, ariaLabel: label, placeholder: "To be confirmed" });
      const refresh = () => { select.className = item.status; renderSummary(); renderSource(); };
      select.addEventListener("change", () => { item.status = select.value; refresh(); });
      area.addEventListener("input", () => {
        item.value = area.value;
        item.note = "";
        item.status = select.value = area.value.trim() ? "unclear" : "missing";
        refresh();
      });
      return el("div", { className: "card" },
        el("div", { className: "row spread" }, el("label", {}, check, " " + label), select), area,
        el("p", { className: "quote", textContent: item.quote ? `Client wrote: “${item.quote}”` : "Not mentioned by the client." }),
        el("p", { className: "note", textContent: item.note }));
    }));
  }

  function renderAll() {
    const n = ($("requestInput").value.match(/\S+/g) || []).length;
    $("wordCount").textContent = n + (n === 1 ? " word" : " words");
    renderSource(); renderChecklist(); renderSummary();
  }

  async function analyze() {
    const text = $("requestInput").value.trim();
    if (!text) return toast("Paste a client request first.");
    const mine = ++run;
    let result, msg = "Analyzed with local rules";
    if ($("ollamaToggle").checked) {
      $("analyzeBtn").disabled = true;
      $("engineStatus").textContent = "Asking Ollama…";
      try { result = await analyzeOllama(text); msg = "Analyzed with rules and Ollama"; }
      catch (e) { msg = "Ollama unavailable, used local rules"; }
      if (mine !== run) return;
      $("analyzeBtn").disabled = false;
    }
    items = result || analyzeLocal(text);
    analyzed = true; source = text; custom = {};
    $("engineStatus").textContent = msg;
    renderAll();
  }

  function reset(text) {
    run++;
    items = blank(); analyzed = false; source = ""; custom = {};
    $("requestInput").value = text;
    $("analyzeBtn").disabled = false;
    $("engineStatus").textContent = "Ready";
    renderAll();
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast("Copied."); }
    catch (e) { toast("Copy was blocked. Open the page with Live Server or HTTPS."); }
  }

  function brief(md) {
    const b = md ? "**" : "";
    const lines = [md ? "# Project Brief" : "PROJECT BRIEF", ""];
    items.forEach((i) => {
      const value = i.value.replace(/\s+/g, " ").trim();
      const shown = i.status === "confirmed" && value ? value : value ? value + " (To be confirmed)" : "To be confirmed";
      lines.push(`${md ? "- " : ""}[${i.done ? "x" : " "}] ${b}${byId(i.id).label}${b}: ${shown}`);
      if (i.quote) lines.push(`    Client wrote: "${i.quote.replace(/\s+/g, " ")}"`);
      if (i.note) lines.push(`    Note: ${i.note}`);
    });
    const qs = questions().filter((q) => q.text.trim());
    if (qs.length) lines.push("", md ? "## Open Questions" : "OPEN QUESTIONS", ...qs.map((q, n) => `${n + 1}. ${q.text}`));
    return lines.join("\n");
  }

  $("analyzeBtn").addEventListener("click", analyze);
  $("requestInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) analyze(); });
  $("requestInput").addEventListener("input", () => {
    const n = ($("requestInput").value.match(/\S+/g) || []).length;
    $("wordCount").textContent = n + (n === 1 ? " word" : " words");
  });
  $("clearBtn").addEventListener("click", () => { reset(""); $("sampleSelect").value = ""; });
  (window.BRIEF_SAMPLES || []).forEach((s, i) => $("sampleSelect").add(new Option(s.name, i)));
  $("sampleSelect").addEventListener("change", (e) => { if (e.target.value !== "") reset(window.BRIEF_SAMPLES[e.target.value].text); });
  $("saveDraftBtn").addEventListener("click", () => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ text: $("requestInput").value, source, analyzed, items, custom }));
      toast("Draft saved in this browser.");
    } catch (e) { toast("This browser blocked saving."); }
  });
  $("loadDraftBtn").addEventListener("click", () => {
    let d;
    try { d = JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch (e) { d = null; }
    if (!d || !Array.isArray(d.items)) return toast("No saved draft found.");
    reset(d.text || "");
    ({ items, analyzed, source, custom } = d);
    renderAll();
    toast("Draft loaded.");
  });
  $("copyBriefBtn").addEventListener("click", () => analyzed ? copy(brief(true)) : toast("Analyze a request first."));
  $("copyPlainBtn").addEventListener("click", () => analyzed ? copy(brief(false)) : toast("Analyze a request first."));
  $("copyQuestionsBtn").addEventListener("click", () => {
    const qs = questions().filter((q) => q.text.trim());
    qs.length ? copy(qs.map((q, n) => `${n + 1}. ${q.text}`).join("\n")) : toast("No questions to copy.");
  });
  reset("");
})();