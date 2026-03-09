import { useState, useRef, useEffect, useCallback } from "react";

const API_BASE = "http://localhost:8000";

const generateId = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// ─── Icons ─────────────────────────────────────────────────────────────────────
const Icon = ({ d, size = 16, className = "" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d={d} />
  </svg>
);

const Icons = {
  Plus: () => <Icon d="M12 5v14M5 12h14" />,
  Send: () => <Icon d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z" />,
  Trash: () => <Icon d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />,
  Download: () => <Icon d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" />,
  FileText: () => <Icon d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8" />,
  Zap: () => <Icon d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />,
  Check: () => <Icon d="M20 6L9 17l-5-5" />,
  Settings: () => <Icon d="M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />,
  ChevronDown: () => <Icon d="M6 9l6 6 6-6" />,
  Bot: () => <Icon d="M12 2a2 2 0 012 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 017 7H3a7 7 0 017-7h1V5.73c-.6-.34-1-.99-1-1.73a2 2 0 012-2zM3 14h18v2a2 2 0 01-2 2h-1v2a1 1 0 01-2 0v-2H8v2a1 1 0 01-2 0v-2H5a2 2 0 01-2-2v-2z" />,
  Message: () => <Icon d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />,
};

// ─── Markdown renderer (simple) ────────────────────────────────────────────────
function renderMarkdown(text) {
  if (!text) return "";
  return text
    .replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) =>
      `<pre class="code-block"><code class="lang-${lang}">${code.replace(/</g, "&lt;")}</code></pre>`)
    .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    .replace(/^- (.+)$/gm, "<li>$1</li>")
    .replace(/(<li>.*<\/li>\n?)+/gs, m => `<ul>${m}</ul>`)
    .replace(/\n\n/g, "</p><p>")
    .replace(/^(?!<[h|p|u|l|p|c])/gm, (m) => m);
}

// ─── Streaming hook ────────────────────────────────────────────────────────────
function useStreaming() {
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef(null);

  const stream = useCallback(async (prompt, systemPrompt, onChunk, onDone, onError) => {
    abortRef.current = new AbortController();
    setIsStreaming(true);

    try {
      const res = await fetch(`${API_BASE}/chat/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, system_prompt: systemPrompt, conversation_id: generateId() }),
        signal: abortRef.current.signal,
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const event = JSON.parse(line.slice(6));
            if (event.type === "chunk") onChunk(event.text);
            else if (event.type === "done") onDone(event.full_text);
            else if (event.type === "error") onError(event.message);
          } catch {}
        }
      }
    } catch (err) {
      if (err.name !== "AbortError") onError(err.message);
    } finally {
      setIsStreaming(false);
    }
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
  }, []);

  return { stream, stop, isStreaming };
}

// ─── Export helpers ────────────────────────────────────────────────────────────
async function exportConversation(format, conversation) {
  try {
    const res = await fetch(`${API_BASE}/export/${format}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversation_id: conversation.id,
        messages: conversation.messages.map(m => ({ role: m.role, content: m.content })),
        format,
        title: conversation.title,
      }),
    });
    if (!res.ok) throw new Error("Export failed");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `conversation.${format === "pdf" ? "pdf" : "md"}`;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

// ─── Components ────────────────────────────────────────────────────────────────

function Cursor() {
  return <span className="cursor" />;
}

function Message({ msg }) {
  const isUser = msg.role === "user";
  return (
    <div className={`message ${isUser ? "message--user" : "message--ai"}`}>
      <div className="message__avatar">
        {isUser ? <span className="avatar-user">U</span> : <span className="avatar-ai">◈</span>}
      </div>
      <div className="message__body">
        <div className="message__meta">
          <span className="message__role">{isUser ? "You" : "Claude"}</span>
          <span className="message__time">{msg.time}</span>
        </div>
        {isUser ? (
          <div className="message__content message__content--user">{msg.content}</div>
        ) : (
          <div
            className="message__content message__content--ai markdown"
            dangerouslySetInnerHTML={{ __html: `<p>${renderMarkdown(msg.content || "")}</p>` }}
          />
        )}
        {msg.streaming && <Cursor />}
      </div>
    </div>
  );
}

function ConversationItem({ conv, active, onSelect, onDelete }) {
  return (
    <div className={`conv-item ${active ? "conv-item--active" : ""}`} onClick={() => onSelect(conv.id)}>
      <div className="conv-item__icon"><Icons.Message /></div>
      <div className="conv-item__info">
        <div className="conv-item__title">{conv.title}</div>
        <div className="conv-item__count">{conv.messages.length} messages</div>
      </div>
      <button className="conv-item__delete" onClick={e => { e.stopPropagation(); onDelete(conv.id); }}>
        <Icons.Trash />
      </button>
    </div>
  );
}

function ExportMenu({ conversation, onClose }) {
  const [status, setStatus] = useState("");

  const handle = async (fmt) => {
    setStatus("exporting...");
    const ok = await exportConversation(fmt, conversation);
    setStatus(ok ? "✓ done" : "✗ failed (is backend running?)");
    setTimeout(() => { setStatus(""); onClose(); }, 1500);
  };

  return (
    <div className="export-menu">
      <div className="export-menu__title">Export Conversation</div>
      <button className="export-btn" onClick={() => handle("markdown")}>
        <Icons.FileText /> <span>Markdown (.md)</span>
      </button>
      <button className="export-btn" onClick={() => handle("pdf")}>
        <Icons.Download /> <span>PDF Document</span>
      </button>
      {status && <div className="export-status">{status}</div>}
      <button className="export-cancel" onClick={onClose}>Cancel</button>
    </div>
  );
}

function SettingsPanel({ systemPrompt, onSave, onClose }) {
  const [val, setVal] = useState(systemPrompt);
  return (
    <div className="settings-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="settings-panel">
        <h3>Agent Settings</h3>
        <label>System Prompt</label>
        <textarea
          value={val}
          onChange={e => setVal(e.target.value)}
          placeholder="You are a helpful assistant..."
          rows={6}
        />
        <div className="settings-actions">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" onClick={() => { onSave(val); onClose(); }}>Save</button>
        </div>
      </div>
    </div>
  );
}

// ─── Main App ──────────────────────────────────────────────────────────────────

export default function App() {
  const [conversations, setConversations] = useState([{
    id: generateId(),
    title: "New Conversation",
    messages: [],
    createdAt: Date.now(),
  }]);
  const [activeId, setActiveId] = useState(conversations[0].id);
  const [input, setInput] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("You are a helpful AI assistant with access to tools.");
  const [showExport, setShowExport] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);
  const { stream, stop, isStreaming } = useStreaming();

  const active = conversations.find(c => c.id === activeId);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [active?.messages]);

  const updateConv = useCallback((id, updater) => {
    setConversations(prev => prev.map(c => c.id === id ? updater(c) : c));
  }, []);

  const newConversation = () => {
    const conv = { id: generateId(), title: "New Conversation", messages: [], createdAt: Date.now() };
    setConversations(prev => [conv, ...prev]);
    setActiveId(conv.id);
  };

  const deleteConversation = (id) => {
    setConversations(prev => {
      const next = prev.filter(c => c.id !== id);
      if (next.length === 0) {
        const fresh = { id: generateId(), title: "New Conversation", messages: [], createdAt: Date.now() };
        setActiveId(fresh.id);
        return [fresh];
      }
      if (activeId === id) setActiveId(next[0].id);
      return next;
    });
  };

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || isStreaming) return;
    setInput("");

    const userMsg = { id: generateId(), role: "user", content: text, time: now() };
    const aiMsg = { id: generateId(), role: "assistant", content: "", time: now(), streaming: true };

    updateConv(activeId, c => ({
      ...c,
      title: c.messages.length === 0 ? text.slice(0, 40) + (text.length > 40 ? "…" : "") : c.title,
      messages: [...c.messages, userMsg, aiMsg],
    }));

    const convId = activeId;

    await stream(
      text,
      systemPrompt,
      (chunk) => {
        updateConv(convId, c => ({
          ...c,
          messages: c.messages.map(m =>
            m.id === aiMsg.id ? { ...m, content: m.content + chunk } : m
          ),
        }));
      },
      () => {
        updateConv(convId, c => ({
          ...c,
          messages: c.messages.map(m =>
            m.id === aiMsg.id ? { ...m, streaming: false } : m
          ),
        }));
      },
      (errMsg) => {
        updateConv(convId, c => ({
          ...c,
          messages: c.messages.map(m =>
            m.id === aiMsg.id
              ? { ...m, content: `⚠️ Error: ${errMsg}\n\n*Make sure the backend is running:* \`uvicorn claude_agent_backend:app --port 8000\``, streaming: false }
              : m
          ),
        }));
      }
    );
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  };

  return (
    <>
      <style>{CSS}</style>
      <div className="app">
        {/* Sidebar */}
        <aside className={`sidebar ${sidebarOpen ? "" : "sidebar--closed"}`}>
          <div className="sidebar__header">
            <div className="brand">
              <span className="brand__icon">◈</span>
              <span className="brand__name">ClaudeAgent</span>
            </div>
            <button className="btn-icon" onClick={() => setSidebarOpen(false)}>×</button>
          </div>

          <button className="new-conv-btn" onClick={newConversation}>
            <Icons.Plus /> New Conversation
          </button>

          <div className="conv-list">
            {conversations.map(c => (
              <ConversationItem
                key={c.id}
                conv={c}
                active={c.id === activeId}
                onSelect={setActiveId}
                onDelete={deleteConversation}
              />
            ))}
          </div>

          <div className="sidebar__footer">
            <button className="footer-btn" onClick={() => setShowSettings(true)}>
              <Icons.Settings /> Settings
            </button>
          </div>
        </aside>

        {/* Main */}
        <main className="main">
          {/* Top bar */}
          <div className="topbar">
            {!sidebarOpen && (
              <button className="btn-icon" onClick={() => setSidebarOpen(true)}>
                <Icons.Message />
              </button>
            )}
            <div className="topbar__title">
              {active?.title || "Conversation"}
            </div>
            <div className="topbar__actions">
              <div style={{ position: "relative" }}>
                <button className="topbar-btn" onClick={() => setShowExport(v => !v)} disabled={!active?.messages.length}>
                  <Icons.Download /> Export
                </button>
                {showExport && active && (
                  <div className="export-popup">
                    <ExportMenu conversation={active} onClose={() => setShowExport(false)} />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Messages */}
          <div className="messages">
            {!active?.messages.length && (
              <div className="empty-state">
                <div className="empty-icon">◈</div>
                <h2>Claude Agent</h2>
                <p>Your intelligent assistant, backed by Claude CLI with all your MCPs connected.</p>
                <div className="empty-tips">
                  <div className="tip">Ask anything — the agent will use your tools automatically</div>
                </div>
              </div>
            )}
            {active?.messages.map(msg => <Message key={msg.id} msg={msg} />)}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className="input-area">
            <div className="input-box">
              <textarea
                ref={textareaRef}
                className="input-textarea"
                placeholder="Message Claude Agent…"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKey}
                rows={1}
                style={{ resize: "none" }}
              />
              <div className="input-actions">
                {isStreaming ? (
                  <button className="send-btn send-btn--stop" onClick={stop}>
                    ⏹
                  </button>
                ) : (
                  <button className="send-btn" onClick={sendMessage} disabled={!input.trim()}>
                    <Icons.Send />
                  </button>
                )}
              </div>
            </div>
            <div className="input-hint">Press Enter to send · Shift+Enter for newline</div>
          </div>
        </main>

        {/* Settings */}
        {showSettings && (
          <SettingsPanel
            systemPrompt={systemPrompt}
            onSave={setSystemPrompt}
            onClose={() => setShowSettings(false)}
          />
        )}
      </div>
    </>
  );
}

// ─── CSS ───────────────────────────────────────────────────────────────────────
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Syne:wght@400;500;600;700;800&family=DM+Mono:wght@300;400;500&display=swap');

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

:root {
  --bg: #09090b;
  --surface: #111113;
  --surface2: #18181b;
  --surface3: #27272a;
  --border: #27272a;
  --border2: #3f3f46;
  --text: #fafafa;
  --text2: #a1a1aa;
  --text3: #71717a;
  --accent: #a78bfa;
  --accent2: #7c3aed;
  --accent-glow: rgba(167,139,250,0.15);
  --green: #4ade80;
  --red: #f87171;
  --radius: 12px;
  --radius-sm: 8px;
  --font: 'Syne', sans-serif;
  --mono: 'DM Mono', monospace;
}

html, body, #root { height: 100%; overflow: hidden; }
body { font-family: var(--font); background: var(--bg); color: var(--text); }

.app { display: flex; height: 100vh; overflow: hidden; }

/* ── Sidebar ── */
.sidebar {
  width: 280px; min-width: 280px;
  background: var(--surface);
  border-right: 1px solid var(--border);
  display: flex; flex-direction: column;
  transition: all 0.3s ease;
  overflow: hidden;
}
.sidebar--closed { width: 0; min-width: 0; border-right: none; }

.sidebar__header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 20px 16px 16px;
  border-bottom: 1px solid var(--border);
}
.brand { display: flex; align-items: center; gap: 10px; }
.brand__icon { font-size: 20px; color: var(--accent); }
.brand__name { font-size: 16px; font-weight: 700; letter-spacing: -0.5px; }

.new-conv-btn {
  display: flex; align-items: center; gap: 8px;
  margin: 12px; padding: 10px 14px;
  background: var(--accent-glow);
  border: 1px solid rgba(167,139,250,0.3);
  border-radius: var(--radius-sm);
  color: var(--accent); font-family: var(--font);
  font-size: 13px; font-weight: 600;
  cursor: pointer; transition: all 0.2s;
}
.new-conv-btn:hover { background: rgba(167,139,250,0.25); }

.conv-list { flex: 1; overflow-y: auto; padding: 4px 8px; }
.conv-list::-webkit-scrollbar { width: 4px; }
.conv-list::-webkit-scrollbar-thumb { background: var(--border2); border-radius: 2px; }

.conv-item {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: var(--radius-sm);
  cursor: pointer; transition: all 0.15s;
  group: true;
}
.conv-item:hover { background: var(--surface2); }
.conv-item--active { background: var(--surface3); }
.conv-item__icon { color: var(--text3); flex-shrink: 0; }
.conv-item--active .conv-item__icon { color: var(--accent); }
.conv-item__info { flex: 1; min-width: 0; }
.conv-item__title { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.conv-item__count { font-size: 11px; color: var(--text3); margin-top: 2px; }
.conv-item__delete {
  opacity: 0; background: none; border: none;
  color: var(--text3); cursor: pointer; padding: 4px;
  border-radius: 4px; transition: all 0.15s;
}
.conv-item:hover .conv-item__delete { opacity: 1; }
.conv-item__delete:hover { color: var(--red); background: rgba(248,113,113,0.1); }

.sidebar__footer { padding: 12px; border-top: 1px solid var(--border); }
.footer-btn {
  display: flex; align-items: center; gap: 8px;
  width: 100%; padding: 8px 12px;
  background: none; border: none;
  color: var(--text2); font-family: var(--font);
  font-size: 13px; cursor: pointer;
  border-radius: var(--radius-sm); transition: all 0.15s;
}
.footer-btn:hover { background: var(--surface2); color: var(--text); }

/* ── Main ── */
.main { flex: 1; display: flex; flex-direction: column; overflow: hidden; min-width: 0; }

.topbar {
  display: flex; align-items: center; gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.topbar__title { flex: 1; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.topbar__actions { display: flex; align-items: center; gap: 8px; }
.topbar-btn {
  display: flex; align-items: center; gap: 6px;
  padding: 7px 14px;
  background: var(--surface2); border: 1px solid var(--border2);
  border-radius: var(--radius-sm);
  color: var(--text2); font-family: var(--font);
  font-size: 13px; font-weight: 500;
  cursor: pointer; transition: all 0.15s;
}
.topbar-btn:hover { color: var(--text); border-color: var(--border2); }
.topbar-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.btn-icon {
  background: none; border: none; color: var(--text2);
  cursor: pointer; padding: 6px; border-radius: 6px;
  display: flex; transition: all 0.15s;
}
.btn-icon:hover { background: var(--surface2); color: var(--text); }

/* ── Messages ── */
.messages { flex: 1; overflow-y: auto; padding: 32px 20px; display: flex; flex-direction: column; gap: 8px; }
.messages::-webkit-scrollbar { width: 5px; }
.messages::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }

.empty-state {
  margin: auto; text-align: center;
  max-width: 420px; padding: 40px 20px;
}
.empty-icon { font-size: 48px; color: var(--accent); margin-bottom: 16px; opacity: 0.6; }
.empty-state h2 { font-size: 24px; font-weight: 800; margin-bottom: 8px; }
.empty-state p { color: var(--text2); font-size: 14px; line-height: 1.6; margin-bottom: 24px; }
.empty-tips { display: flex; flex-direction: column; gap: 8px; }
.tip {
  padding: 10px 16px;
  background: var(--surface2); border: 1px solid var(--border);
  border-radius: var(--radius-sm); font-size: 13px; color: var(--text2);
}

.message {
  display: flex; gap: 12px; max-width: 800px;
  animation: fadeIn 0.2s ease;
}
@keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }

.message--user { margin-left: auto; flex-direction: row-reverse; }
.message--ai { margin-right: auto; }

.message__avatar { flex-shrink: 0; margin-top: 2px; }
.avatar-user, .avatar-ai {
  width: 32px; height: 32px; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  font-size: 13px; font-weight: 700;
}
.avatar-user { background: var(--accent2); color: white; }
.avatar-ai { background: var(--surface3); color: var(--accent); border: 1px solid var(--border2); font-size: 16px; }

.message__body { flex: 1; min-width: 0; }
.message__meta { display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; }
.message--user .message__meta { flex-direction: row-reverse; }
.message__role { font-size: 12px; font-weight: 700; color: var(--text2); }
.message__time { font-size: 11px; color: var(--text3); }

.message__content {
  padding: 12px 16px; border-radius: 12px;
  font-size: 14px; line-height: 1.65;
  word-break: break-word;
}
.message__content--user {
  background: var(--accent2);
  color: white; border-radius: 12px 12px 4px 12px;
}
.message__content--ai {
  background: var(--surface2); border: 1px solid var(--border);
  border-radius: 12px 12px 12px 4px; color: var(--text);
}

/* Markdown styles */
.markdown h1, .markdown h2, .markdown h3 { font-weight: 700; margin: 12px 0 6px; }
.markdown h1 { font-size: 18px; }
.markdown h2 { font-size: 16px; }
.markdown h3 { font-size: 14px; color: var(--accent); }
.markdown p { margin-bottom: 8px; }
.markdown ul { padding-left: 20px; margin: 8px 0; }
.markdown li { margin: 4px 0; }
.markdown strong { font-weight: 700; }
.markdown em { font-style: italic; color: var(--text2); }
.inline-code {
  font-family: var(--mono); font-size: 12px;
  background: var(--surface3); padding: 2px 6px;
  border-radius: 4px; color: var(--green);
}
.code-block {
  font-family: var(--mono); font-size: 12px;
  background: var(--bg); border: 1px solid var(--border2);
  border-radius: var(--radius-sm); padding: 12px 14px;
  overflow-x: auto; margin: 8px 0; line-height: 1.5;
  color: var(--accent);
}

/* Streaming cursor */
.cursor {
  display: inline-block; width: 7px; height: 14px;
  background: var(--accent); border-radius: 1px;
  margin-left: 2px; vertical-align: middle;
  animation: blink 0.8s step-end infinite;
}
@keyframes blink { 50% { opacity: 0; } }

/* ── Input ── */
.input-area {
  padding: 16px 20px 20px;
  border-top: 1px solid var(--border);
  background: var(--surface);
}
.input-box {
  display: flex; align-items: flex-end; gap: 10px;
  background: var(--surface2);
  border: 1px solid var(--border2);
  border-radius: 14px; padding: 10px 12px 10px 16px;
  transition: border-color 0.2s;
}
.input-box:focus-within { border-color: var(--accent); }
.input-textarea {
  flex: 1; background: none; border: none; outline: none;
  font-family: var(--font); font-size: 14px; color: var(--text);
  line-height: 1.5; max-height: 120px; overflow-y: auto;
}
.input-textarea::placeholder { color: var(--text3); }
.input-actions { display: flex; gap: 6px; align-items: flex-end; }
.send-btn {
  width: 34px; height: 34px; border-radius: 8px;
  background: var(--accent2); border: none;
  display: flex; align-items: center; justify-content: center;
  color: white; cursor: pointer; transition: all 0.15s;
  flex-shrink: 0;
}
.send-btn:hover { background: #6d28d9; transform: scale(1.05); }
.send-btn:disabled { opacity: 0.4; cursor: not-allowed; transform: none; }
.send-btn--stop { background: var(--red); font-size: 12px; }
.send-btn--stop:hover { background: #dc2626; }
.input-hint { font-size: 11px; color: var(--text3); margin-top: 8px; text-align: center; }

/* ── Export popup ── */
.export-popup {
  position: absolute; top: calc(100% + 8px); right: 0;
  z-index: 100;
  background: var(--surface2); border: 1px solid var(--border2);
  border-radius: var(--radius); padding: 12px;
  min-width: 220px; box-shadow: 0 16px 40px rgba(0,0,0,0.5);
}
.export-menu__title { font-size: 11px; font-weight: 700; color: var(--text3); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 10px; }
.export-btn {
  display: flex; align-items: center; gap: 8px;
  width: 100%; padding: 10px 12px; margin-bottom: 6px;
  background: var(--surface3); border: 1px solid var(--border);
  border-radius: var(--radius-sm); color: var(--text);
  font-family: var(--font); font-size: 13px; font-weight: 500;
  cursor: pointer; transition: all 0.15s;
}
.export-btn:hover { border-color: var(--accent); color: var(--accent); }
.export-status { font-size: 12px; color: var(--green); text-align: center; padding: 4px; }
.export-cancel {
  display: block; width: 100%; padding: 8px;
  background: none; border: none; color: var(--text3);
  font-family: var(--font); font-size: 12px; cursor: pointer;
}
.export-cancel:hover { color: var(--text); }

/* ── Settings ── */
.settings-overlay {
  position: fixed; inset: 0; z-index: 200;
  background: rgba(0,0,0,0.7); backdrop-filter: blur(4px);
  display: flex; align-items: center; justify-content: center;
}
.settings-panel {
  background: var(--surface2); border: 1px solid var(--border2);
  border-radius: var(--radius); padding: 28px;
  width: 480px; max-width: 90vw;
}
.settings-panel h3 { font-size: 18px; font-weight: 700; margin-bottom: 20px; }
.settings-panel label { display: block; font-size: 12px; font-weight: 600; color: var(--text2); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em; }
.settings-panel textarea {
  width: 100%; padding: 12px; background: var(--surface3);
  border: 1px solid var(--border2); border-radius: var(--radius-sm);
  color: var(--text); font-family: var(--font); font-size: 13px;
  line-height: 1.5; outline: none; transition: border-color 0.2s;
}
.settings-panel textarea:focus { border-color: var(--accent); }
.settings-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px; }
.btn-ghost {
  padding: 8px 18px; background: none;
  border: 1px solid var(--border2); border-radius: var(--radius-sm);
  color: var(--text2); font-family: var(--font); font-size: 13px;
  cursor: pointer; transition: all 0.15s;
}
.btn-ghost:hover { color: var(--text); border-color: var(--border2); }
.btn-primary {
  padding: 8px 18px; background: var(--accent2);
  border: none; border-radius: var(--radius-sm);
  color: white; font-family: var(--font); font-size: 13px; font-weight: 600;
  cursor: pointer; transition: all 0.15s;
}
.btn-primary:hover { background: #6d28d9; }

/* Scrollbar */
::-webkit-scrollbar { width: 5px; height: 5px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }
`;
