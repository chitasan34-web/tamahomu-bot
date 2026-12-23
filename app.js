(function () {
  "use strict";

  const MODEL = window.TAMAHOME_MODEL;
  const ENGINE = window.TamahomeEngine;
  const LLM = window.TamahomeLLM;
  const STORAGE_KEY = "tamahomu_chat_v1";
  const MODE_KEY = "tamahomu_reply_mode_v1";
  const LLM_MODEL_KEY = "tamahomu_llm_model_v1";

  const el = {
    sidebar: document.getElementById("sidebar"),
    sidebarBackdrop: document.getElementById("sidebarBackdrop"),
    menuBtn: document.getElementById("menuBtn"),
    newChatBtn: document.getElementById("newChatBtn"),
    historyList: document.getElementById("historyList"),
    clearBtn: document.getElementById("clearBtn"),
    chatScroll: document.getElementById("chatScroll"),
    emptyState: document.getElementById("emptyState"),
    messages: document.getElementById("messages"),
    input: document.getElementById("input"),
    sendBtn: document.getElementById("sendBtn"),
    randomBtn: document.getElementById("randomBtn"),
    modeSelect: document.getElementById("modeSelect"),
    modelBadge: document.getElementById("modelBadge"),
    llmBar: document.getElementById("llmBar"),
    llmDot: document.getElementById("llmDot"),
    llmStatus: document.getElementById("llmStatus"),
    llmLoadBtn: document.getElementById("llmLoadBtn"),
    llmModelSelect: document.getElementById("llmModelSelect"),
    modelName: document.querySelector(".model-name"),
  };

  /** @type {{id:string,title:string,messages:{role:string,content:string}[],topic:string|null,createdAt:number}[]} */
  let conversations = [];
  let activeId = null;
  let generating = false;
  let replyMode = "llm";
  /** @type {"idle"|"loading"|"ready"|"error"|"unsupported"} */
  let llmState = "idle";
  let llmError = "";
  let llmProgressText = "";
  let lastProgressAt = 0;
  let llmModelKey = "lfm350";
  let llmLoadStartedAt = 0;
  let llmLoadTimer = null;

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function showToast(msg, isErr) {
    let toast = document.getElementById("appToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "appToast";
      toast.className = "toast";
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.className = "toast";
    }, 3200);
  }

  function load() {
    try {
      const savedMode = localStorage.getItem(MODE_KEY);
      if (savedMode === "markov" || savedMode === "llm") replyMode = savedMode;
      const savedModel = localStorage.getItem(LLM_MODEL_KEY);
      if (savedModel && LLM && LLM.MODELS && LLM.MODELS[savedModel]) llmModelKey = savedModel;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.conversations)) return;
      conversations = data.conversations.filter(
        (c) => c && typeof c.id === "string" && Array.isArray(c.messages)
      );
      conversations.forEach((c) => {
        c.messages = c.messages.filter(
          (m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string"
        );
        if (typeof c.title !== "string" || !c.title) c.title = "新しいチャット";
        if (typeof c.topic !== "string") c.topic = null;
      });
      activeId = data.activeId && conversations.some((c) => c.id === data.activeId) ? data.activeId : null;
    } catch (e) {
      conversations = [];
      activeId = null;
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ conversations, activeId }));
    } catch (e) {
      /* ignore quota errors */
    }
  }

  function activeConversation() {
    return conversations.find((c) => c.id === activeId) || null;
  }

  function createConversation(switchTo) {
    const conv = { id: uid(), title: "新しいチャット", messages: [], topic: null, createdAt: Date.now() };
    conversations.unshift(conv);
    if (switchTo !== false) {
      activeId = conv.id;
      save();
      renderSidebar();
      renderChat();
      closeSidebar();
      el.input.focus();
    }
    return conv;
  }

  function ensureActive() {
    let conv = activeConversation();
    if (!conv) {
      if (conversations.length) {
        activeId = conversations[0].id;
        conv = conversations[0];
      } else {
        conv = createConversation(true);
      }
    }
    return conv;
  }

  function renderSidebar() {
    el.historyList.innerHTML = "";
    if (!conversations.length) {
      const empty = document.createElement("div");
      empty.className = "history-empty";
      empty.textContent = "会話はまだありません";
      el.historyList.appendChild(empty);
      return;
    }
    for (const conv of conversations) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "history-item" + (conv.id === activeId ? " active" : "");
      btn.textContent = conv.title || "新しいチャット";
      btn.title = conv.title || "新しいチャット";
      btn.addEventListener("click", () => {
        if (generating) return;
        activeId = conv.id;
        save();
        renderSidebar();
        renderChat();
        closeSidebar();
        el.input.focus();
      });
      el.historyList.appendChild(btn);
    }
  }

  function scrollToBottom(force) {
    const scroller = el.chatScroll;
    const nearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 180;
    if (force || nearBottom) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }

  function makeAssistantRow() {
    const row = document.createElement("div");
    row.className = "msg assistant";
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = "タ";
    const content = document.createElement("div");
    content.className = "content";
    row.append(avatar, content);
    return { row, content };
  }

  function appendMessageElement(msg) {
    if (msg.role === "user") {
      const row = document.createElement("div");
      row.className = "msg user";
      const bubble = document.createElement("div");
      bubble.className = "bubble";
      bubble.textContent = msg.content;
      row.appendChild(bubble);
      el.messages.appendChild(row);
    } else {
      const { row, content } = makeAssistantRow();
      content.textContent = msg.content;
      el.messages.appendChild(row);
    }
  }

  function renderChat() {
    const conv = activeConversation();
    el.messages.innerHTML = "";
    if (!conv || !conv.messages.length) {
      el.emptyState.style.display = "";
      return;
    }
    el.emptyState.style.display = "none";
    for (const msg of conv.messages) appendMessageElement(msg);
    scrollToBottom(true);
  }

  function updateSendButton() {
    const hasText = el.input.value.trim().length > 0;
    el.sendBtn.disabled = generating || !hasText;
    if (el.randomBtn) el.randomBtn.disabled = generating;
    if (el.llmModelSelect) {
      el.llmModelSelect.disabled = generating || llmState === "loading" || llmState === "unsupported";
    }
  }

  function currentModelSpec() {
    if (LLM && LLM.getModel) return LLM.getModel(llmModelKey);
    return { key: "lfm350", label: "LFM2.5 350M", size: "約280MB" };
  }

  function autoResizeInput() {
    el.input.style.height = "auto";
    el.input.style.height = Math.min(el.input.scrollHeight, 200) + "px";
  }

  function updateLlmUI() {
    if (!el.llmBar) return;
    const spec = currentModelSpec();
    el.llmBar.hidden = replyMode !== "llm";
    el.modelBadge.textContent = replyMode === "llm" ? "ローカルLLM" : "ランダム生成";
    el.randomBtn.hidden = replyMode !== "markov";
    el.llmLoadBtn.classList.remove("pulse");
    el.llmDot.className = "llm-dot";
    if (el.llmModelSelect) el.llmModelSelect.value = llmModelKey;
    if (llmState === "unsupported") {
      el.llmStatus.textContent = "このブラウザはWebGPU非対応です。ランダム生成（マルコフ）に切り替えてお使いください。";
      el.llmLoadBtn.hidden = true;
      el.llmDot.classList.add("error");
      updateSendButton();
      return;
    }
    if (llmState === "loading") {
      const elapsed = llmLoadStartedAt ? Math.max(0, Math.floor((Date.now() - llmLoadStartedAt) / 1000)) : 0;
      const timeText = elapsed >= 60 ? Math.floor(elapsed / 60) + "分" + (elapsed % 60) + "秒" : elapsed + "秒";
      let note = "初回は" + spec.size + "のダウンロードで1〜3分かかることがあります";
      if (elapsed >= 180) {
        note = "3分以上かかっています。通信環境を確認するか、再読み込みしてください";
      }
      el.llmStatus.textContent =
        "モデルを準備中… " + spec.label + " / " + (llmProgressText || "読み込み中") +
        "（" + timeText + "経過）— " + note;
      el.llmLoadBtn.hidden = true;
      el.llmDot.classList.add("loading");
      updateSendButton();
      return;
    }
    if (llmState === "ready") {
      el.llmStatus.textContent = "LLM準備完了（" + spec.label + "・" + spec.size + "／ブラウザ内）";
      el.llmLoadBtn.hidden = true;
      el.llmDot.classList.add("ready");
      updateSendButton();
      return;
    }
    if (llmState === "error") {
      el.llmStatus.textContent = "LLMエラー: " + (llmError || "読み込みに失敗しました");
      el.llmLoadBtn.hidden = false;
      el.llmLoadBtn.textContent = "再試行";
      el.llmDot.classList.add("error");
      updateSendButton();
      return;
    }
    el.llmStatus.textContent = "モデル未読み込み（" + spec.label + "・" + spec.size + "）— 初回のみダウンロード";
    el.llmLoadBtn.hidden = false;
    el.llmLoadBtn.textContent = "モデルを読み込む";
    updateSendButton();
  }

  function updateModeUI() {
    el.modeSelect.value = replyMode;
    updateLlmUI();
    updateSendButton();
  }

  async function loadModel() {
    if (!LLM || !LLM.isSupported()) {
      llmState = "unsupported";
      updateLlmUI();
      return;
    }
    if (llmState === "loading" || llmState === "ready") return;
    const spec = currentModelSpec();
    llmState = "loading";
    llmError = "";
    llmProgressText = "ダウンロード準備中…";
    llmLoadStartedAt = Date.now();
    if (llmLoadTimer) clearInterval(llmLoadTimer);
    llmLoadTimer = setInterval(() => {
      if (llmState === "loading") updateLlmUI();
    }, 1000);
    updateLlmUI();
    try {
      await LLM.load(llmModelKey, (p) => {
        const now = Date.now();
        if (now - lastProgressAt < 120 && p.status === "progress") return;
        lastProgressAt = now;
        try {
          if (p.status === "progress" && typeof p.progress === "number") {
            const file = String(p.file || p.name || "").split("/").pop() || "model";
            llmProgressText = `ダウンロード中… ${file} ${Math.round(p.progress)}%`;
          } else if (p.status === "initiate") {
            llmProgressText = "ダウンロード準備中…";
          } else if (p.status === "done") {
            llmProgressText = "読み込み中…";
          } else if (p.status === "ready") {
            llmProgressText = "準備完了";
          }
          updateLlmUI();
        } catch (e) {
          /* ignore */
        }
      });
      llmState = "ready";
      llmProgressText = "";
      if (llmLoadTimer) {
        clearInterval(llmLoadTimer);
        llmLoadTimer = null;
      }
      updateLlmUI();
      showToast(spec.label + " の準備ができました。話しかけてみてください。");
    } catch (err) {
      console.warn("LLM load failed", err);
      llmError = (err && err.message ? err.message : String(err)).slice(0, 200);
      llmState = "error";
      if (llmLoadTimer) {
        clearInterval(llmLoadTimer);
        llmLoadTimer = null;
      }
      updateLlmUI();
    }
  }

  async function streamInto(content, replyText) {
    content.textContent = "";
    const textNode = document.createTextNode("");
    const cursor = document.createElement("span");
    cursor.className = "cursor";
    content.append(textNode, cursor);
    let shown = 0;
    while (shown < replyText.length) {
      shown = Math.min(replyText.length, shown + 1 + (Math.random() < 0.35 ? 1 : 0));
      textNode.nodeValue = replyText.slice(0, shown);
      scrollToBottom(false);
      await sleep(12 + Math.random() * 24);
    }
    cursor.remove();
    content.textContent = replyText;
  }

  function makePendingRow() {
    const { row, content } = makeAssistantRow();
    const dots = document.createElement("span");
    dots.className = "typing-dots";
    dots.innerHTML = "<span></span><span></span><span></span>";
    content.appendChild(dots);
    el.messages.appendChild(row);
    scrollToBottom(true);
    return { row, content };
  }

  async function sendMessage(rawText) {
    const text = (rawText != null ? rawText : el.input.value).trim();
    if (!text || generating) return;

    if (replyMode === "llm" && (llmState !== "ready" || !LLM || !LLM.isLoaded(llmModelKey))) {
      const spec = currentModelSpec();
      if (llmState === "loading") {
        showToast("モデルを読み込み中です。準備が終わるまでお待ちください。");
      } else if (llmState === "unsupported") {
        showToast("このブラウザはWebGPU非対応です。「ランダム生成（マルコフ）」に切り替えてください。", true);
      } else if (llmState === "error") {
        showToast("LLMの読み込みに失敗しました。再試行するか、ランダム生成に切り替えてください。", true);
      } else {
        showToast("先に「モデルを読み込む」を押してください（" + spec.size + "・初回のみ）。", true);
        el.llmLoadBtn.classList.remove("pulse");
        void el.llmLoadBtn.offsetWidth;
        el.llmLoadBtn.classList.add("pulse");
      }
      return;
    }

    const conv = ensureActive();
    generating = true;
    updateSendButton();

    if (!conv.messages.length) {
      conv.title = text.length > 26 ? text.slice(0, 26) + "…" : text;
    }
    conv.messages.push({ role: "user", content: text });
    el.input.value = "";
    autoResizeInput();
    save();
    renderSidebar();
    renderChat();

    const { content } = makePendingRow();

    try {
      let replyText = "";
      if (replyMode === "llm") {
        try {
          replyText = await LLM.generate(text, conv.messages);
        } catch (err) {
          console.warn("LLM generation failed", err);
          showToast("LLMで生成できなかったため、簡易応答に切り替えました。", true);
          const recent = conv.messages
            .filter((m) => m.role === "assistant")
            .slice(-6)
            .map((m) => m.content);
          const fallback = ENGINE.generateReply(MODEL, text, { recent: recent, topic: conv.topic || null });
          replyText = fallback && fallback.text ? fallback.text : "そう。";
          if (fallback && fallback.topic) conv.topic = fallback.topic;
        }
      } else {
        await sleep(320 + Math.random() * 450);
        const recent = conv.messages
          .filter((m) => m.role === "assistant")
          .slice(-6)
          .map((m) => m.content);
        const result = ENGINE.generateReply(MODEL, text, { recent: recent, topic: conv.topic || null });
        replyText = result && result.text ? result.text : "そう。";
        if (result && result.topic) conv.topic = result.topic;
      }
      replyText = (replyText || "そう。").trim();
      await streamInto(content, replyText);
      conv.messages.push({ role: "assistant", content: replyText });
      save();
    } catch (err) {
      content.textContent = "ごめん、うまく返事が作れなかった。";
      conv.messages.push({ role: "assistant", content: "ごめん、うまく返事が作れなかった。" });
      save();
    } finally {
      generating = false;
      updateSendButton();
      el.input.focus();
    }
  }

  async function generateRandomMessage() {
    if (generating || replyMode !== "markov") return;
    const conv = ensureActive();
    generating = true;
    updateSendButton();
    const { content } = makePendingRow();
    try {
      await sleep(250 + Math.random() * 350);
      const recent = conv.messages
        .filter((m) => m.role === "assistant")
        .slice(-10)
        .map((m) => m.content);
      const result = ENGINE.generateRandom(MODEL, { recent: recent });
      const replyText = (result && result.text ? result.text : "そう。").trim();
      await streamInto(content, replyText);
      conv.messages.push({ role: "assistant", content: replyText });
      save();
    } catch (err) {
      content.textContent = "ごめん、うまく生成できなかった。";
      conv.messages.push({ role: "assistant", content: "ごめん、うまく生成できなかった。" });
      save();
    } finally {
      generating = false;
      updateSendButton();
      el.input.focus();
    }
  }

  function closeSidebar() {
    el.sidebar.classList.remove("open");
    el.sidebarBackdrop.classList.remove("show");
  }

  function openSidebar() {
    el.sidebar.classList.add("open");
    el.sidebarBackdrop.classList.add("show");
  }

  // Events
  el.sendBtn.addEventListener("click", () => sendMessage());
  if (el.randomBtn) el.randomBtn.addEventListener("click", generateRandomMessage);
  if (el.llmLoadBtn) el.llmLoadBtn.addEventListener("click", loadModel);
  if (el.modeSelect) {
    el.modeSelect.addEventListener("change", () => {
      if (generating) {
        el.modeSelect.value = replyMode;
        return;
      }
      replyMode = el.modeSelect.value === "markov" ? "markov" : "llm";
      try {
        localStorage.setItem(MODE_KEY, replyMode);
      } catch (e) {
        /* ignore */
      }
      updateModeUI();
      el.input.focus();
    });
  }
  if (el.llmModelSelect) {
    el.llmModelSelect.addEventListener("change", () => {
      if (generating || llmState === "loading") {
        el.llmModelSelect.value = llmModelKey;
        return;
      }
      const next = el.llmModelSelect.value;
      if (!LLM || !LLM.MODELS || !LLM.MODELS[next]) return;
      llmModelKey = next;
      try {
        localStorage.setItem(LLM_MODEL_KEY, llmModelKey);
      } catch (e) {
        /* ignore */
      }
      llmError = "";
      llmProgressText = "";
      llmState = LLM.isLoaded && LLM.isLoaded(llmModelKey) ? "ready" : "idle";
      updateLlmUI();
    });
  }
  el.input.addEventListener("input", () => {
    autoResizeInput();
    updateSendButton();
  });
  el.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendMessage();
    }
  });
  el.newChatBtn.addEventListener("click", () => {
    if (generating) return;
    const cur = activeConversation();
    if (cur && cur.messages.length === 0) {
      closeSidebar();
      el.input.focus();
      return;
    }
    createConversation(true);
  });
  el.clearBtn.addEventListener("click", () => {
    if (generating) return;
    const conv = ensureActive();
    if (!conv.messages.length) return;
    if (!window.confirm("この会話を削除しますか？")) return;
    conv.messages = [];
    conv.title = "新しいチャット";
    conv.topic = null;
    save();
    renderSidebar();
    renderChat();
    el.input.focus();
  });
  el.menuBtn.addEventListener("click", openSidebar);
  el.sidebarBackdrop.addEventListener("click", closeSidebar);
  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (generating) return;
      sendMessage(chip.getAttribute("data-prompt") || chip.textContent || "");
    });
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeSidebar();
  });

  // Init
  load();
  if (!LLM || !LLM.isSupported()) {
    llmState = "unsupported";
    if (replyMode === "llm") replyMode = "markov";
  }
  if (!conversations.length) {
    createConversation(true);
  } else {
    ensureActive();
    renderSidebar();
    renderChat();
  }
  updateModeUI();
  autoResizeInput();
})();
