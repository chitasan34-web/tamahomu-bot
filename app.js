(function () {
  "use strict";

  const MODEL = window.TAMAHOME_MODEL;
  const ENGINE = window.TamahomeEngine;
  const STORAGE_KEY = "tamahomu_chat_v1";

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
    modelName: document.querySelector(".model-name"),
  };

  /** @type {{id:string,title:string,messages:{role:string,content:string}[],createdAt:number}[]} */
  let conversations = [];
  let activeId = null;
  let generating = false;

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function load() {
    try {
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
    const nearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160;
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
  }

  function autoResizeInput() {
    el.input.style.height = "auto";
    el.input.style.height = Math.min(el.input.scrollHeight, 200) + "px";
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function sendMessage(rawText) {
    const text = (rawText != null ? rawText : el.input.value).trim();
    if (!text || generating) return;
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

    const { row, content } = makeAssistantRow();
    const dots = document.createElement("span");
    dots.className = "typing-dots";
    dots.innerHTML = "<span></span><span></span><span></span>";
    content.appendChild(dots);
    el.messages.appendChild(row);
    scrollToBottom(true);

    try {
      await sleep(450 + Math.random() * 700);
      const recent = conv.messages
        .filter((m) => m.role === "assistant")
        .slice(-6)
        .map((m) => m.content);
      const result = ENGINE.generateReply(MODEL, text, { recent: recent, topic: conv.topic || null });
      const replyText = result && result.text ? result.text : "そう。";
      if (result && result.topic) conv.topic = result.topic;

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
  if (!conversations.length) {
    createConversation(true);
  } else {
    ensureActive();
    renderSidebar();
    renderChat();
  }
  autoResizeInput();
  updateSendButton();
})();
