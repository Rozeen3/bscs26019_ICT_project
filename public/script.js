const chat = document.getElementById("chat");
const welcomeState = document.getElementById("welcome-state");
const chatForm = document.getElementById("chat-form");
const input = document.getElementById("input");
const sendButton = document.getElementById("send");
const newChatButton = document.getElementById("new-chat-btn");
const themeToggleButton = document.getElementById("theme-toggle");
const scrollBottomButton = document.getElementById("scroll-bottom-btn");
const promptChips = document.querySelectorAll(".prompt-chip");

const THEME_STORAGE_KEY = "pdf-chatbot-theme";

function generateSessionId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "session-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}

// One id per chat session. Refreshing or clicking "New Chat" starts a new chat.
let sessionId = generateSessionId();
let isSending = false;

function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      return saved;
    }
  } catch (error) {
    // Ignore storage access errors in restricted browser contexts.
  }
  const prefersDark =
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  return prefersDark ? "dark" : "light";
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const isDark = theme === "dark";
  themeToggleButton.setAttribute("aria-pressed", String(isDark));
  themeToggleButton.setAttribute(
    "title",
    isDark ? "Switch to light mode" : "Switch to dark mode"
  );
  themeToggleButton.setAttribute(
    "aria-label",
    isDark ? "Switch to light mode" : "Switch to dark mode"
  );
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme");
  const next = current === "dark" ? "light" : "dark";
  applyTheme(next);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch (error) {
    // Ignore storage access errors in restricted browser contexts.
  }
}

function formatTime() {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function updateScrollButton() {
  const distanceFromBottom =
    chat.scrollHeight - chat.scrollTop - chat.clientHeight;
  scrollBottomButton.classList.toggle("is-visible", distanceFromBottom > 80);
}

function scrollToBottom() {
  chat.scrollTop = chat.scrollHeight;
  updateScrollButton();
}

function autoResizeInput() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 140) + "px";
}

function updateControlStates() {
  sendButton.disabled = isSending || input.value.trim().length === 0;
  newChatButton.disabled = isSending;
  promptChips.forEach((chip) => {
    chip.disabled = isSending;
  });
  chat.querySelectorAll(".retry-btn").forEach((btn) => {
    btn.disabled = isSending;
  });
}

function createTypingIndicator() {
  const wrapper = document.createElement("div");
  wrapper.className = "typing-indicator";
  wrapper.setAttribute("aria-label", "Thinking");

  const dots = document.createElement("div");
  dots.className = "typing-dots";
  for (let i = 0; i < 3; i += 1) {
    dots.appendChild(document.createElement("span"));
  }

  const label = document.createElement("span");
  label.className = "typing-label";
  label.textContent = "Thinking...";

  wrapper.appendChild(dots);
  wrapper.appendChild(label);
  return wrapper;
}

async function copyToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return;
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.className = "clipboard-helper";
  helper.setAttribute("readonly", "");
  document.body.appendChild(helper);
  helper.select();
  document.execCommand("copy");
  document.body.removeChild(helper);
}

function attachCopyButton(metaContainer, bubble) {
  const existing = metaContainer.querySelector(".copy-btn");
  if (existing) existing.remove();

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "message-action-btn copy-btn";
  copyBtn.textContent = "Copy";
  copyBtn.setAttribute("aria-label", "Copy answer");

  let resetTimer = null;
  copyBtn.addEventListener("click", async () => {
    const text = bubble.textContent || "";
    if (!text) return;

    try {
      await copyToClipboard(text);
      copyBtn.textContent = "Copied";
      copyBtn.classList.add("is-copied");
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        copyBtn.textContent = "Copy";
        copyBtn.classList.remove("is-copied");
      }, 1800);
    } catch (error) {
      copyBtn.textContent = "Failed";
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        copyBtn.textContent = "Copy";
      }, 1800);
    }
  });

  metaContainer.appendChild(copyBtn);
}

function attachRetryButton(metaContainer, replyTarget, originalMessage) {
  const existing = metaContainer.querySelector(".retry-btn");
  if (existing) existing.remove();

  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.className = "message-action-btn retry-btn";
  retryBtn.textContent = "Retry";
  retryBtn.setAttribute("aria-label", "Retry sending message");

  retryBtn.addEventListener("click", () => {
    if (isSending) return;
    requestAnswer(originalMessage, replyTarget);
  });

  metaContainer.appendChild(retryBtn);
}

function addMessage(text, who, options = {}) {
  const { loading = false, error = false } = options;

  if (welcomeState) {
    welcomeState.classList.add("is-hidden");
  }

  const row = document.createElement("div");
  row.className = "message-row " + who;

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = who === "user" ? "You" : "AI";

  const content = document.createElement("div");
  content.className = "message-content";

  const bubble = document.createElement("div");
  bubble.className = "bubble" + (error ? " error" : "");

  if (loading) {
    bubble.appendChild(createTypingIndicator());
  } else {
    bubble.textContent = text;
  }

  const meta = document.createElement("div");
  meta.className = "message-meta";

  const timestamp = document.createElement("span");
  timestamp.className = "timestamp";
  timestamp.textContent = loading ? "Just now" : formatTime();

  meta.appendChild(timestamp);
  content.appendChild(bubble);
  content.appendChild(meta);

  row.appendChild(avatar);
  row.appendChild(content);

  chat.appendChild(row);
  scrollToBottom();

  return { row, bubble, meta, timestamp };
}

async function requestAnswer(message, replyTarget) {
  isSending = true;
  updateControlStates();

  replyTarget.bubble.classList.remove("error");
  replyTarget.bubble.textContent = "";
  replyTarget.bubble.appendChild(createTypingIndicator());
  replyTarget.timestamp.textContent = "Just now";

  const oldCopy = replyTarget.meta.querySelector(".copy-btn");
  if (oldCopy) oldCopy.remove();
  const oldRetry = replyTarget.meta.querySelector(".retry-btn");
  if (oldRetry) oldRetry.remove();

  scrollToBottom();

  try {
    const response = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message, session_id: sessionId }),
    });

    if (!response.ok) {
      throw new Error("Server error " + response.status);
    }

    const data = await response.json();
    replyTarget.bubble.textContent = data.answer ?? "";
    replyTarget.timestamp.textContent = formatTime();
    attachCopyButton(replyTarget.meta, replyTarget.bubble);
  } catch (error) {
    replyTarget.bubble.classList.add("error");
    replyTarget.bubble.textContent =
      "Sorry, something went wrong (" + error.message + "). Please try again.";
    replyTarget.timestamp.textContent = formatTime();
    attachRetryButton(replyTarget.meta, replyTarget, message);
  } finally {
    isSending = false;
    updateControlStates();
    scrollToBottom();
    input.focus();
  }
}

async function send(customMessage) {
  if (isSending) return;

  const rawText = typeof customMessage === "string" ? customMessage : input.value;
  const message = rawText.trim();
  if (!message) return;

  addMessage(message, "user");

  if (typeof customMessage !== "string") {
    input.value = "";
    autoResizeInput();
  }

  const reply = addMessage("", "bot", { loading: true });
  await requestAnswer(message, reply);
}

function resetChat() {
  if (isSending) return;

  const messages = chat.querySelectorAll(".message-row");
  messages.forEach((msg) => msg.remove());

  if (welcomeState) {
    welcomeState.classList.remove("is-hidden");
  }

  sessionId = generateSessionId();
  input.value = "";
  autoResizeInput();
  updateControlStates();
  updateScrollButton();
  input.focus();
}

chatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  send();
});

input.addEventListener("input", () => {
  autoResizeInput();
  updateControlStates();
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send();
  }
});

promptChips.forEach((chip) => {
  chip.addEventListener("click", () => {
    const promptText = chip.getAttribute("data-prompt") || chip.textContent;
    send(promptText);
  });
});

newChatButton.addEventListener("click", resetChat);
themeToggleButton.addEventListener("click", toggleTheme);
chat.addEventListener("scroll", updateScrollButton);
scrollBottomButton.addEventListener("click", scrollToBottom);

applyTheme(getSavedTheme());
updateControlStates();
updateScrollButton();
input.focus();
